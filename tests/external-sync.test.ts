import { beforeEach, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { openDB } from "idb";
import {
  runMirror,
  savedMirror,
  applyIntent,
  decide,
  digest,
} from "../src/external-sync";
import type { PcExportPlan } from "../src/pc-save-export";
const fixtures = vi.hoisted(() => ({ dir: undefined as any }));
vi.mock("../src/external-folder", () => ({
  linkFor: () => ({}),
  resolveFolder: () => fixtures.dir,
  folderDatabase: () =>
    openDB("fixture-r1-sidecar", 1, {
      upgrade(db) {
        db.createObjectStore("mirrors");
      },
    }),
  folderJob: (fn: () => Promise<unknown>) => fn(),
}));
let entries: Map<string, Uint8Array>,
  writes: string[],
  fail = "",
  changeOnOpen = "";
const bytes = (s: string) => new TextEncoder().encode(s);
function handle(name: string) {
  return {
    name,
    kind: "file",
    isSameEntry: async (h: { name: string }) => h.name === name,
    getFile: async () =>
      new Blob([entries.get(name)! as Uint8Array<ArrayBuffer>]),
    createWritable: async (options: { mode: string }) => {
      expect(options.mode).toBe("exclusive");
      if (changeOnOpen === name) entries.set(name, bytes("other"));
      if (fail === name) throw Error("QuotaExceededError");
      let value: Uint8Array;
      return {
        write: async (b: Uint8Array) => {
          value = b;
        },
        close: async () => {
          writes.push(name);
          entries.set(name, value);
        },
        abort: async () => {},
      };
    },
  };
}
beforeEach(() => {
  writes = [];
  entries = new Map();
  fail = "";
  changeOnOpen = "";
  fixtures.dir = {
    async *values() {
      for (const name of entries.keys()) yield handle(name);
    },
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (!entries.has(name)) {
        if (!options?.create)
          throw new DOMException("missing", "NotFoundError");
        entries.set(name, bytes(""));
      }
      return handle(name);
    },
    removeEntry: async (name: string) => {
      entries.delete(name);
    },
  };
});
function plan(
  id: string,
  data: Record<string, string>,
  deleted: string[] = [],
): PcExportPlan {
  const rows = Object.keys(data).map((name) => ({
    path: "SAVE/" + name.toUpperCase(),
    output: "SAVE/" + name,
    size: data[name].length,
    known: true,
    allowed: true,
    reason: "",
  }));
  return {
    profileId: id,
    root: "SAVE/",
    rows,
    files: Object.fromEntries(
      rows.map((r) => [r.path, bytes(data[r.output.slice(5)])]),
    ),
    deleted: deleted.map((n) => "SAVE/" + n),
  };
}
it("backs up original bytes, skips equal files, defers divergent files, removes only managed tombstones", async () => {
  const id = crypto.randomUUID(),
    p = plan(id, { "a.dat": "a", "C.CFG": "c", "S99.DAT": "s" });
  entries.set("UNKNOWN.DAT", bytes("user"));
  await runMirror(p, () => {});
  expect(writes).toHaveLength(3);
  expect(entries.get("a.dat")).toEqual(bytes("a"));
  await runMirror(p, () => {});
  expect(writes).toHaveLength(3);
  entries.set("a.dat", bytes("external"));
  const changed = plan(id, { "a.dat": "local", "C.CFG": "d" }, [
    "S99.DAT",
    "UNKNOWN.DAT",
  ]);
  expect((await runMirror(changed, () => {})).message).toContain("변경 발견");
  expect(entries.has("S99.DAT")).toBe(false);
  expect(entries.get("a.dat")).toEqual(bytes("external"));
  expect(entries.has("UNKNOWN.DAT")).toBe(true);
  expect(entries.get("C.CFG")).toEqual(bytes("d"));
});
it("records partial writes and retries only pending operations after a failed close/open", async () => {
  const id = crypto.randomUUID(),
    p = plan(id, { "A.DAT": "a", "B.DAT": "b" });
  fail = "B.DAT";
  await expect(runMirror(p, () => {})).rejects.toThrow("1/2");
  expect((await savedMirror(id)).pending).toHaveLength(1);
  // The journal recognizes the verified empty placeholder left by this generation.
  fail = "";
  await runMirror(p, () => {});
  expect(writes).toEqual(["A.DAT", "B.DAT"]);
  expect((await savedMirror(id)).pending).toHaveLength(0);
});
it("aborts if the file changes while acquiring the exclusive writer", async () => {
  const id = crypto.randomUUID();
  await runMirror(plan(id, { "A.DAT": "initial" }), () => {});
  changeOnOpen = "A.DAT";
  await expect(
    runMirror(plan(id, { "A.DAT": "new" }), () => {}),
  ).rejects.toThrow("변경 발견");
  expect(entries.get("A.DAT")).toEqual(bytes("other"));
});
it("rechecks deletion hash and treats absence without a tombstone conservatively", async () => {
  entries.set("S99.DAT", bytes("external"));
  await expect(
    applyIntent(fixtures.dir, "S99.DAT", {
      key: "S99.DAT",
      name: "S99.DAT",
      before: await digest(bytes("managed")),
      after: null,
      managed: true,
    }),
  ).rejects.toThrow("변경 발견");
  expect(
    decide(null, "abc", { hash: "abc", managed: true }, false).action,
  ).not.toBe("remove");
  expect(
    decide(null, "abc", { hash: "abc", managed: false }, true).action,
  ).not.toBe("remove");
});
