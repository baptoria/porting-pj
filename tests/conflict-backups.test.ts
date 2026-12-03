import { expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { buildBundle } from "../src/archive";
import { DEFAULT_SETTINGS, type Profile } from "../src/model";
import { registrationFiles, type Folder } from "../src/external-folder";
vi.mock("../src/build-policy", () => ({ DEVELOPER_TOOLS: true }));
import { backupStamp, parseBackup } from "../src/conflict-backups";
import { isMirrorPath } from "../src/external-path";
it("uses local wall-clock components, validates the DOS original and calendar, and parses a serial", () => {
  expect(backupStamp(new Date(2026, 11, 4, 1, 26, 0))).toBe("20261204_012600");
  expect(parseBackup("Ed4_S001_20261204_012600_12.Dat")).toEqual({
    original: "Ed4_S001.Dat",
    date: "2026-12-04 01:26:00",
  });
  expect(parseBackup("ED4_S99__20240229_235959.DAT")?.original).toBe(
    "ED4_S99_.DAT",
  );
  for (const bad of [
    "NUL_20261204_012600.DAT",
    "../A_20261204_012600.DAT",
    "A_20260229_012600.DAT",
    "A_20261204_242600.DAT",
    "A_20261204_012600_0.DAT",
    "A_20261204_012600.CFG",
    "TOOLONGNAME_20261204_012600.DAT",
    "A_20261204_016000.DAT",
  ])
    expect(parseBackup(bad)).toBeUndefined();
});
it("excludes backup directory components across registration and execution paths", () => {
  expect(isMirrorPath("ED4/SAVE/backup/FILE.DAT")).toBe(true);
  expect(isMirrorPath("BACKUP\\A.DAT")).toBe(true);
  expect(isMirrorPath("GAME/BACKUP2/A.DAT")).toBe(false);
});
it("skips the BACKUP directory during native registration and filters old backup paths from the DOS bundle", async () => {
  const bytes = new Uint8Array([0xc3]);
  const root = {
    name: "synthetic",
    async *values() {
      yield {
        kind: "directory",
        name: "BACKUP",
        values: () => {
          throw Error("backup tree was opened");
        },
      };
      yield {
        kind: "file",
        name: "PLAY.COM",
        getFile: async () => new File([bytes], "PLAY.COM"),
      };
    },
  } as unknown as Folder;
  expect(
    (await registrationFiles(root, new AbortController().signal)).map(
      (f) => f.webkitRelativePath,
    ),
  ).toEqual(["synthetic/PLAY.COM"]);
  const p: Profile = {
    id: "p",
    gameId: "ed4",
    engineId: "js-dos-v7",
    kind: "vanilla",
    baseId: "b",
    patchIds: [],
    name: "fixture",
    executable: "PLAY.COM",
    settings: { ...DEFAULT_SETTINGS },
    createdAt: 0,
  };
  const files = {
    "PLAY.COM": bytes,
    "SAVE/ED4_S001.DAT": bytes,
    "SAVE/BACKUP/A.DAT": bytes,
    BACKUP: bytes,
  };
  const zip = unzipSync(
    buildBundle(
      p,
      [{ id: "b", name: "synthetic", size: 4, createdAt: 0, files }],
      { "BACKUP/B.DAT": bytes },
    ),
  );
  expect(zip).toHaveProperty("BACKUP");
  expect(zip["SAVE/ED4_S001.DAT"]).toEqual(bytes);
  expect(Object.keys(zip).some((p) => p.includes("BACKUP/"))).toBe(false);
});
