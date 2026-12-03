import { test, expect } from "@playwright/test";
import { setup, register, launcher } from "./fixture";
import { tempSaveProgram } from "../../scripts/temp-save-program.mjs";

test("a managed consumed S99 is removed; reintroduced external S99 stays excluded unless explicitly selected", async ({
  page,
  context,
}) => {
  await setup(page);
  await page.evaluate(
    async (program) => {
      const root = await (window as any).showDirectoryPicker();
      const test = await root.getFileHandle("TEST.COM"),
        binary = await test.createWritable();
      await binary.write(new Uint8Array(program));
      await binary.close();
      const dir = await root.getDirectoryHandle("SAVE", { create: true }),
        file = await dir.getFileHandle("ED4_S99_.DAT", { create: true });
      const out = await file.createWritable();
      await out.write("TEMP_A");
      await out.close();
    },
    Array.from(tempSaveProgram()) as number[],
  );
  await register(page);
  await expect(page.locator("#external-state")).toContainText("백업 완료");
  const secondary = await context.newPage();
  await secondary.goto(launcher);
  await expect(secondary.locator("#status")).toContainText("다른 탭");
  await secondary.close();
  await page.locator("#play").click();
  await expect(page.locator("#logs")).toContainText("J TEMP READY");
  await page.locator("#canvas").focus();
  await page.keyboard.press("c");
  await expect(page.locator("#logs")).toContainText("TEMP_A CONSUMED");
  await page.locator("#stop").click();
  await page.locator("#temp-exit-confirm").click();
  await expect(page.locator("#external-state")).toContainText("백업 완료");
  await page.evaluate(async () => {
    const web = await (
      await (window as any).showDirectoryPicker()
    ).getDirectoryHandle("WEB_SAVE");
    for await (const dir of web.values())
      if (dir.kind === "directory") {
        try {
          await dir.getFileHandle("ED4_S99_.DAT");
          throw Error("consumed file remains");
        } catch (e) {
          if ((e as DOMException).name !== "NotFoundError") throw e;
        }
        const f = await dir.getFileHandle("ED4_S99_.DAT", { create: true }),
          out = await f.createWritable();
        await out.write("OLD");
        await out.close();
      }
  });
  await page.locator("#play").click();
  await expect(page.locator("#external-review [value=import]")).toBeDisabled();
  await page.locator("#external-review [value=internal]").click();
  await expect(page.locator("#logs")).toContainText("J TEMP READY");
  await page.locator("#canvas").focus();
  await page.keyboard.press("c");
  await expect(page.locator("#logs")).toContainText("NO TEMP FILE");
});
