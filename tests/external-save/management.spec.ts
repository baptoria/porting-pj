import { test, expect } from "@playwright/test";
import { setup, register } from "./fixture";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

for (const count of [1, 32]) {
  test(
    "managed downloads and backup cost for " +
      count +
      " synthetic 64 KiB files",
    async ({ page }) => {
      await setup(page);
      await page.evaluate(async (n) => {
        const root = await (window as any).showDirectoryPicker(),
          save = await root.getDirectoryHandle("SAVE", { create: true });
        for (let i = 0; i < n; i++) {
          const name = "ED4_S" + String(i).padStart(3, "0") + ".DAT",
            f = await save.getFileHandle(name, { create: true }),
            out = await f.createWritable();
          await out.write(new Uint8Array(65536).fill(i + 1));
          await out.close();
        }
      }, count);
      await register(page);
      await expect(page.locator("#external-state")).toContainText("백업 완료");
      const measure = (name: string) =>
        page.evaluate(
          (n) => performance.getEntriesByName(n).at(-1)?.duration,
          name,
        );
      const initial = await measure("ed4-r1-backup");
      await page.locator("#settings-toggle").click();
      await page.locator("#manager-files summary").click();
      const rows = page.locator("#manager-list .save-file");
      await expect(rows).toHaveCount(count);
      const download = page.waitForEvent("download");
      await rows.first().getByRole("button").click();
      const first = await download;
      expect(first.suggestedFilename()).toBe("ED4_S000.DAT");
      expect(
        (await readFile((await first.path())!)).equals(Buffer.alloc(65536, 1)),
      ).toBe(true);
      await rows.first().locator("input").check();
      if (count > 1) await rows.last().locator("input").check();
      const zipped = page.waitForEvent("download");
      await page.locator("#manager-selection").click();
      const zip = await zipped;
      expect(zip.suggestedFilename()).toBe("ED4_PC_SAVE.zip");
      expect(
        Object.keys(unzipSync(await readFile((await zip.path())!))),
      ).toHaveLength(count > 1 ? 2 : 1);
      await page.locator("#manager-close").click();
      await page.locator("#play").click();
      await expect(page.locator("#logs")).toContainText("ED4 TEST READY");
      if (!(await page.locator("#play-save-manager").isVisible()))
        await page.locator("#player-menu").click();
      await page.locator("#play-save-manager").click();
      await expect(page.locator("#manager-playing")).toBeVisible();
      await page.locator("#manager-close").click();
      await page.locator("#stop").click();
      await expect(page.locator("#run-state")).toHaveText("종료됨");
      await expect(page.locator("#external-state")).toContainText("백업 완료");
      console.log(
        "R1 timings ms",
        JSON.stringify({
          count,
          bytes: 65536 * count,
          initialBackup: initial,
          beforePlay: await measure("ed4-r1-before-play"),
          scan: await measure("ed4-r1-scan"),
          unchangedBackup: await measure("ed4-r1-backup"),
          checkpoint: await measure("ed4-r1-checkpoint"),
        }),
      );
    },
  );
}
test("Chrome exclusive writer allows hash reread and rejects a second writer", async ({
  page,
}) => {
  await page.route("**/__write_probe", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__write_probe");
  const result = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory(),
      f = await root.getFileHandle("SYNTH.DAT", { create: true });
    const init = await f.createWritable();
    await init.write("saved");
    await init.close();
    const exclusive = { mode: "exclusive" } as FileSystemCreateWritableOptions;
    const lock = await f.createWritable(exclusive);
    try {
      const same = (await (await f.getFile()).text()) === "saved";
      try {
        const other = await f.createWritable(exclusive);
        await other.abort();
        return { same, second: "opened" };
      } catch (error) {
        return { same, second: (error as DOMException).name };
      }
    } finally {
      await lock.abort();
    }
  });
  expect(result).toEqual({ same: true, second: "NoModificationAllowedError" });
});
