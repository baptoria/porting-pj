import { leaveDeferredBackup } from "./fixture";
import { test, expect, type Page } from "@playwright/test";
import { zipSync, strToU8 } from "fflate";
import { readFile } from "node:fs/promises";
import { setup, register, otherLauncher, publicRelease, dbName } from "./fixture";

const slot = "ED4_S001.DAT",
  second = "ED4_S002.DAT",
  cfg = "ED4_98.CFG";
async function seed(page: Page, files: Record<string, string>) {
  await setup(page);
  await page.clock.setFixedTime(new Date("2026-12-04T01:26:00+09:00"));
  await page.evaluate(async (files) => {
    const w = window as any,
      save = await (
        await w.showDirectoryPicker()
      ).getDirectoryHandle("SAVE", { create: true });
    for (const [name, value] of Object.entries(files)) {
      const h = await save.getFileHandle(name, { create: true }),
        out = await h.createWritable();
      await out.write(value);
      await out.close();
    }
    w.profileDir = async () => {
      const parent = await w.showDirectoryPicker(),
        web = await parent.getDirectoryHandle("WEB_SAVE");
      for await (const child of web.values())
        if (child.kind === "directory") return child;
      throw Error("no profile");
    };
  }, files);
  await register(page);
  await expect(page.locator("#external-state")).toContainText("백업 완료");
}
async function setExternal(page: Page, files: Record<string, string>) {
  await page.evaluate(async (files) => {
    const dir = await (window as any).profileDir();
    for (const [name, text] of Object.entries(files)) {
      const f = await dir.getFileHandle(name, { create: true }),
        out = await f.createWritable();
      await out.write(text);
      await out.close();
    }
  }, files);
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const dir = await (window as any).profileDir();
    const read = async (d: any) => {
      const files: Record<string, string> = {};
      for await (const entry of d.values())
        if (entry.kind === "file" && !entry.name.startsWith("."))
          files[entry.name] = await (await entry.getFile()).text();
      return files;
    };
    const files = await read(dir);
    let backups: Record<string, string> | null = null;
    try {
      backups = await read(await dir.getDirectoryHandle("BACKUP"));
    } catch (e) {
      if ((e as DOMException).name !== "NotFoundError") throw e;
    }
    return { files, backups };
  });
}
const start = async (p: Page) => {
  await p.locator("#play").click();
};
const ready = async (p: Page) => {
  await expect(p.locator("#logs")).toContainText("ED4 TEST READY");
};
const stop = async (p: Page, deferred=false) => {
  if (!(await p.locator("#stop").isVisible()))
    await p.locator("#player-menu").click();
  await p.locator("#stop").click();
  if(deferred)await leaveDeferredBackup(p);
  await expect(p.locator("#run-state")).toHaveText("종료됨");
  await expect(p.locator("#external-state")).not.toContainText("확인 중");
};
async function recovery(p: Page) {
  await p.locator("#settings-toggle").click();
  await p.locator("#recovery-open").click();
  await p.locator("#conflict-recovery > button").click();
}
test("flat DAT archives protect both directions, restore, download and delete", async ({
  page,
}) => {
  await seed(page, { [slot]: "original", [cfg]: "cfg-a" });
  await start(page);
  await ready(page);
  await stop(page);
  expect((await snapshot(page)).backups).toBeNull();
  await setExternal(page, {
    [slot]: "pc-one",
    [cfg]: "cfg-b",
    [second]: "new slot",
  });
  await start(page);
  await page.locator("#external-review button[value=import]").click();
  await ready(page);
  await stop(page);
  const first = (await snapshot(page)).backups!;
  expect(Object.values(first)).toEqual(["original"]);
  const original = Object.keys(first)[0];
  expect(original).toMatch(/^ED4_S001_\d{8}_\d{6}\.DAT$/);
  await start(page);
  await ready(page);
  await stop(page);
  expect((await snapshot(page)).backups).toEqual(first);
  await setExternal(page, { [slot]: "pc-two" });
  await start(page);
  await page.locator("#external-review button[value=local]").click();
  await ready(page);
  await stop(page);
  let state = await snapshot(page);
  expect(state.files[slot]).toBe("pc-one");
  expect(state.backups![original.replace(".DAT", "_1.DAT")]).toBe("pc-two");
  await start(page);
  await ready(page);
  await stop(page);
  await setExternal(page, { [slot]: "other program" });
  await recovery(page);
  const archive = page
    .locator("#conflict-recovery .backup-entry")
    .filter({ has: page.getByText(original, { exact: false }) })
    .filter({ hasText: " B" });
  const download = page.waitForEvent("download");
  await archive.locator("[data-action=download]").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(original);
  expect(await readFile((await file.path())!, "utf8")).toBe("original");
  await page
    .locator("#recovery-dialog")
    .screenshot({ path: publicRelease ? test.info().outputPath('recovery.png') : "artifacts/external-save-r1-hf1/recovery.png" });
  await archive.locator("[data-action=restore]").click();
  await expect(page.locator("#recovery-dialog")).not.toBeVisible();
  state = await snapshot(page);
  expect(state.files[slot]).toBe("original");
  expect(Object.values(state.backups!).sort()).toEqual(
    ["original", "other program", "pc-one", "pc-two"].sort(),
  );
  console.log("HF1 BACKUP example", JSON.stringify(state.backups));
  await recovery(page);
  await archive.locator("[data-action=delete]").click();
  await expect(archive).toHaveCount(0);
  await page.locator("#recovery-close").click();
  await start(page);
  await ready(page);
  await stop(page);
  expect(Object.keys((await snapshot(page)).backups!)).toHaveLength(3);
});
test("partial archive failure keeps both sides, permits defer and retry without duplicates", async ({
  page,
}) => {
  await seed(page, { [slot]: "internal1", [second]: "internal2" });
  await setExternal(page, { [slot]: "outside1", [second]: "outside2" });
  await page.evaluate(() => {
    const proto = FileSystemFileHandle.prototype,
      open = proto.createWritable;
    const w = window as any;
    w.block = true;
    proto.createWritable = function (options) {
      if (w.block && this.name.startsWith("ED4_S002_"))
        return Promise.reject(
          new DOMException("synthetic quota", "QuotaExceededError"),
        );
      return open.call(this, options);
    };
  });
  await start(page);
  await page.locator("#external-review button[value=local]").click();
  await expect(page.locator("#external-review [role=status]")).toContainText(
    "QuotaExceededError",
  );
  let s = await snapshot(page);
  expect(s.files[slot]).toBe("outside1");
  expect(s.files[second]).toBe("outside2");
  expect(Object.values(s.backups!)).toEqual(["outside1"]);
  await page.locator("#external-review button[value=internal]").click();
  await ready(page);
  await stop(page,true);
  expect((await snapshot(page)).files).toEqual(s.files);
  await page.evaluate(() => {
    (window as any).block = false;
  });
  await start(page);
  await page
    .locator("#external-review")
    .getByLabel(slot, { exact: true })
    .selectOption("local");
  await page
    .locator("#external-review")
    .getByLabel(second, { exact: true })
    .selectOption("local");
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("#external-review")
    .screenshot({ path: publicRelease ? test.info().outputPath('choices.png') : "artifacts/external-save-r1-hf1/choices.png" });
  await page.locator("#external-review button[value=local]").click();
  await ready(page);
  await stop(page);
  s = await snapshot(page);
  expect(s.files[slot]).toBe("internal1");
  expect(s.files[second]).toBe("internal2");
  expect(Object.values(s.backups!).sort()).toEqual(["outside1", "outside2"]);
});
test("new slots and CFG alone do not create BACKUP; imported BACKUP trees are ignored", async ({
  page,
}) => {
  await seed(page, { [cfg]: "cfg" });
  await setExternal(page, { [cfg]: "other", [slot]: "added" });
  await start(page);
  await page.locator("#external-review button[value=import]").click();
  await ready(page);
  await stop(page);
  expect((await snapshot(page)).backups).toBeNull();
  await page.evaluate(async () => {
    const root = await (window as any).profileDir(),
      d = await root.getDirectoryHandle("BACKUP", { create: true });
    for (const n of [
      "ED4_S003.DAT",
      "ED4_S003_20260231_010000.DAT",
      "ED4_S003_20261204_012600.DAT",
    ]) {
      const f = await d.getFileHandle(n, { create: true }),
        w = await f.createWritable();
      await w.write("old copy");
      await w.close();
    }
  });
  await start(page);
  await ready(page);
  if (!(await page.locator("#play-save-manager").isVisible()))
    await page.locator("#player-menu").click();
  await page.locator("#play-save-manager").click();
  await page.locator("#recovery-open").click();
  await page.locator("#conflict-recovery > button").click();
  const rows = page.locator(".backup-entry");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("[data-action=restore]")).toBeDisabled();
  await page.locator("#recovery-close").click();
  await stop(page);
  expect((await snapshot(page)).files).not.toHaveProperty("ED4_S003.DAT");
});

test("per-file decisions survive a partial active-file write and retry", async ({
  page,
}) => {
  await seed(page, { [slot]: "old-1", [second]: "old-2" });
  await setExternal(page, { [slot]: "pc-1", [second]: "pc-2" });
  await page.evaluate(() => {
    const w = window as any;
    w.block = true;
    const open = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (options) {
      if (this.name === "ED4_S002.DAT" && w.block)
        return Promise.reject(
          new DOMException("synthetic permission loss", "NotAllowedError"),
        );
      return open.call(this, options);
    };
  });
  await start(page);
  const d = page.locator("#external-review");
  await d.getByLabel(second, { exact: true }).selectOption("local");
  await d.locator("button[value=import]").click();
  await expect(d.locator("[role=status]")).toContainText(
    "적용 완료 " + slot + " / 보류 " + second,
  );
  let state = await snapshot(page);
  expect(Object.values(state.backups!).sort()).toEqual(["old-1", "pc-2"]);
  expect(state.files[second]).toBe("pc-2");
  await page.evaluate(() => {
    (window as any).block = false;
  });
  await d.locator("button[value=import]").click();
  await ready(page);
  await stop(page);
  state = await snapshot(page);
  expect(state.files).toEqual({ [slot]: "pc-1", [second]: "old-2" });
  expect(Object.keys(state.backups!)).toHaveLength(2);
  await start(page);
  await ready(page);
  await stop(page);
});
test("failed backup readback blocks import and retry preserves an occupied timestamped file", async ({
  page,
}) => {
  await seed(page, { [slot]: "inside" });
  await setExternal(page, { [slot]: "outside" });
  await page.evaluate(async () => {
    const root = await (window as any).profileDir(),
      d = await root.getDirectoryHandle("BACKUP", { create: true });
    const date = new Date(),
      pad = (n: number) => String(n).padStart(2, "0");
    const name =
      "ED4_S001_" +
      date.getFullYear() +
      pad(date.getMonth() + 1) +
      pad(date.getDate()) +
      "_" +
      pad(date.getHours()) +
      pad(date.getMinutes()) +
      pad(date.getSeconds()) +
      ".DAT";
    const h = await d.getFileHandle(name, { create: true }),
      out = await h.createWritable();
    await out.write("unrelated prior backup");
    await out.close();
    const w = window as any;
    w.breakHash = true;
    const open = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      const writer = await open.call(this, options);
      if (w.breakHash && this.name.startsWith("ED4_S001_")) {
        const write = writer.write.bind(writer);
        writer.write = () => write("bad provider bytes");
      }
      return writer;
    };
  });
  await start(page);
  const d = page.locator("#external-review");
  await d.locator("button[value=import]").click();
  await expect(d.locator("[role=status]")).toContainText("검증 실패");
  expect((await snapshot(page)).files[slot]).toBe("outside");
  await page.evaluate(() => {
    (window as any).breakHash = false;
  });
  await d.locator("button[value=import]").click();
  await ready(page);
  await stop(page);
  const state = await snapshot(page);
  expect(Object.values(state.backups!)).toContain("inside");
  expect(Object.values(state.backups!)).toContain("unrelated prior backup");
  await recovery(page);
  await expect(page.locator("#conflict-recovery .backup-entry")).toHaveCount(2);
});
test("separate profiles and the other launcher cannot see the selected profile archive", async ({
  page,
  context,
}) => {
  await seed(page, { [slot]: "mine" });
  await setExternal(page, { [slot]: "from PC" });
  await start(page);
  await page.locator("#external-review button[value=import]").click();
  await ready(page);
  await stop(page);
  const first = await snapshot(page);
  expect(Object.values(first.backups!)).toEqual(["mine"]);
  const firstId = await page.evaluate(key => localStorage.getItem(key)!,
    publicRelease ? "ed4-selected" : "ed4-dev:ed4-selected");
  await register(page);
  await recovery(page);
  await expect(page.locator("#conflict-recovery [role=status]")).toContainText(
    "외부 충돌 백업이 없습니다.",
  );
  const otherPage = await context.newPage();
  await setup(otherPage, otherLauncher);
  await expect(otherPage.locator("#offline")).toHaveText("오프라인 준비 완료");
  await expect(otherPage.locator("#profiles [data-profile]")).toHaveCount(0);
  // Deliberately give the two isolated catalogs the same synthetic profile ID.
  // Copy only its original game registration. Links and backups must stay independent.
  const otherDb = publicRelease ? "ed4-mobile-dev-v1" : "ed4-mobile-v1";
  await otherPage.evaluate(async ({firstId, dbName, otherDb, selectedKey}) => {
    const req = <T>(request: IDBRequest<T>) => new Promise<T>((resolve,reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const from = await req(indexedDB.open(dbName)), to = await req(indexedDB.open(otherDb));
    try {
      const profile = await req(from.transaction("profiles").objectStore("profiles").get(firstId));
      const archive = await req(from.transaction("archives").objectStore("archives").get(profile.baseId));
      const tx = to.transaction(["archives","profiles"], "readwrite");
      tx.objectStore("archives").add(archive);
      tx.objectStore("profiles").add(profile);
      await new Promise<void>((resolve,reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      localStorage.setItem(selectedKey, firstId);
    } finally { from.close(); to.close(); }
  }, {firstId, dbName, otherDb, selectedKey:publicRelease?"ed4-dev:ed4-selected":"ed4-selected"});
  await otherPage.reload();
  await expect(otherPage.locator("#external-state")).toHaveText("자동 백업 연결 안 됨");
  await otherPage.locator("#settings-toggle").click();
  await otherPage.locator("#manager-folder summary").click();
  await otherPage.locator("#link-game-folder").click();
  await expect(otherPage.locator("#external-state")).toContainText("백업 완료");
  await otherPage.locator("#manager-close").click();
  await recovery(otherPage);
  await expect(otherPage.locator("#conflict-recovery [role=status]")).toContainText("외부 충돌 백업이 없습니다.");
  const leaves = await otherPage.evaluate(async ({id,slot}) => {
    const web = await (await (window as any).showDirectoryPicker()).getDirectoryHandle("WEB_SAVE");
    const result: Record<string, {slot:string,backups:string[]}> = {};
    for await (const dir of web.values()) {
      if (dir.kind !== "directory" || !dir.name.endsWith(id)) continue;
      const text = async (f:FileSystemFileHandle) => (await f.getFile()).text();
      const owner = JSON.parse(await text(await dir.getFileHandle(".ed4-folder.json"))).owner;
      const backups: string[] = [];
      for await (const entry of dir.values()) if (entry.name === "BACKUP")
        for await (const item of entry.values()) backups.push(await text(item));
      result[owner] = {slot: await text(await dir.getFileHandle(slot)),backups};
    }
    return result;
  }, {id:firstId,slot});
  expect(leaves).toEqual({
    [(publicRelease?"public/":"developer/")+firstId]:{slot:"from PC",backups:["mine"]},
    [(publicRelease?"developer/":"public/")+firstId]:{slot:"mine",backups:[]},
  });
  await otherPage.close();
});
test("PC SAVE ZIP containing BACKUP imports only active DAT entries", async ({
  page,
}) => {
  await seed(page, {});
  await page.locator("#settings-toggle").click();
  await page.locator("#pc-save-import").click();
  const payload = zipSync({
    "SAVE/ED4_S002.DAT": strToU8("active"),
    "SAVE/BACKUP/ED4_S002_20261204_012600.DAT": strToU8("history"),
    "SAVE/BACKUP/A.DAT": strToU8("not active"),
  });
  await page
    .locator("#pc-save-zip")
    .setInputFiles({
      name: "SAVE.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(payload),
    });
  await page.locator("#pc-save-apply").click();
  await expect(page.locator("#pc-save-dialog")).not.toBeVisible();
  await expect
    .poll(async () => (await snapshot(page)).files)
    .toEqual({ [second]: "active" });
  expect((await snapshot(page)).backups).toBeNull();
});
