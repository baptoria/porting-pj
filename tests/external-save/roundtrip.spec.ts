import { test, expect, type Page } from "@playwright/test";
import { setup, register, dbName, leaveDeferredBackup } from "./fixture";

async function external(page: Page, name: string, value?: string) {
  return page.evaluate(
    async ({ name, value }) => {
      const root = await (window as any).showDirectoryPicker(),
        web = await root.getDirectoryHandle("WEB_SAVE");
      for await (const folder of web.values()) {
        if (folder.kind !== "directory") continue;
        const handle = await folder.getFileHandle(name, {
          create: value !== undefined,
        });
        if (value !== undefined) {
          const out = await handle.createWritable();
          await out.write(value);
          await out.close();
        }
        return (await handle.getFile()).text();
      }
    },
    { name, value },
  );
}
const play = async (page: Page) => {
  await page.locator("#play").click();
  await expect(page.locator("#logs")).toContainText("ED4 TEST READY");
};
const stop = async (page: Page) => {
  await page.locator("#stop").click();
  await leaveDeferredBackup(page);
  await expect(page.locator("#run-state")).toHaveText("종료됨");
};
test("mirror, cancellation, internal-only launch, selected merge and immediate protected recovery", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(async () => {
    const root = await (window as any).showDirectoryPicker(),
      save = await root.getDirectoryHandle("SAVE", { create: true });
    const f = await save.getFileHandle("Ed4_98.cfg", { create: true }),
      out = await f.createWritable();
    await out.write("original");
    await out.close();
  });
  await register(page);
  await play(page);
  await expect(page.locator("#external-state")).toContainText("백업 완료");
  expect(await external(page, "Ed4_98.cfg")).toBe("original");
  await external(page, "Ed4_98.cfg", "from PC");
  await stop(page);
  await expect(page.locator("#external-state")).toContainText("변경 발견");
  await page.locator("#play").click();
  await page.locator("#external-review [value=cancel]").click();
  await expect(page.locator("#run-state")).toHaveText("대기 중");
  await page.locator("#play").click();
  await page.locator("#external-review [value=internal]").click();
  await expect(page.locator("#logs")).toContainText("ED4 TEST READY");
  await stop(page);
  expect(await external(page, "Ed4_98.cfg")).toBe("from PC");
  await external(page, "ED4_S001.DAT", "new slot");
  await page.locator("#play").click();
  await page.locator('#external-review').getByLabel('Ed4_98.cfg',{exact:true}).selectOption('external');
  await page.locator("#external-review [value=import]").click();
  await expect(page.locator("#logs")).toContainText("ED4 TEST READY");
  const fullscreen = page.locator("#game-tools #fullscreen");
  await expect(fullscreen).toHaveCount(1);
  await expect(fullscreen).toBeVisible();
  await fullscreen.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe("play-area");
  await expect(fullscreen).toHaveAccessibleName("전체화면 해제");
  await fullscreen.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  const result = await page.evaluate(async (database) => {
    function req<T>(r: IDBRequest<T>) {
      return new Promise<T>((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    const db = await req(indexedDB.open(database));
    try {
      const [saves, points] = await Promise.all(
        ["saves", "recovery"].map((name) =>
          req(db.transaction(name).objectStore(name).getAll()),
        ),
      );
      const dec = (b: Uint8Array) => new TextDecoder().decode(b);
      return {
        cfg: dec(saves[0].files["SAVE/ED4_98.CFG"]),
        slot: dec(saves[0].files["SAVE/ED4_S001.DAT"]),
        prior: points
          .filter((p) => p.kind === "before-restore")
          .map((p) => dec(p.save.files["SAVE/ED4_98.CFG"])),
      };
    } finally {
      db.close();
    }
  }, dbName);
  expect(result).toEqual({
    cfg: "from PC",
    slot: "new slot",
    prior: ["original"],
  });
});
