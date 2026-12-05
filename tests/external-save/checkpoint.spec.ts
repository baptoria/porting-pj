import { test, expect } from "@playwright/test";
import { setup, register, appName } from "./fixture";
test("failed internal transaction leaves mirror untouched; playing checkpoint restores absent external copy at 2x", async ({
  page, request,
}) => {
  if(process.env.ED4_CHECKPOINT_RELEASE){
    expect((await request.post('/__release?app='+appName+'&version='+process.env.ED4_CHECKPOINT_RELEASE)).ok()).toBe(true);
  }
  await page.addInitScript(() => {
    const w = window as any;
    w.audioContexts = [];
    const Context = AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) {
        super(options);
        w.audioContexts.push(this);
      }
    };
  });
  await setup(page);
  await page.evaluate(async () => {
    const parent = await (window as any).showDirectoryPicker(),
      save = await parent.getDirectoryHandle("SAVE", { create: true });
    for (let i = 0; i < 12; i++) {
      const file = await save.getFileHandle("S" + i + ".DAT", { create: true }),
        out = await file.createWritable();
      await out.write(new Uint8Array(65536).fill(i + 1));
      await out.close();
    }
  });
  await register(page);
  await page.locator("#play").click();
  await expect(page.locator("#logs")).toContainText("ED4 TEST READY");
  await expect(page.locator("#external-state")).toContainText("백업 완료");
  await page.locator("#speed-toggle").click();
  await expect(page.locator("#speed-toggle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.evaluate(async () => {
    const w = window as any,
      web = await (
        await w.showDirectoryPicker()
      ).getDirectoryHandle("WEB_SAVE");
    for await (const dir of web.values())
      if (dir.kind === "directory") w.mirror = dir;
    for (let i = 0; i < 12; i++) await w.mirror.removeEntry("S" + i + ".DAT");
    const put = IDBObjectStore.prototype.put;
    w.rejectSave = true;
    IDBObjectStore.prototype.put = function (...args) {
      if (w.rejectSave && this.name === "saves")
        throw new DOMException("synthetic quota", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  if (!(await page.locator("#stop").isVisible()))
    await page.locator("#player-menu").click();
  await page.locator("#stop").click();
  await expect(page.locator("#status")).toContainText("종료하지 않았습니다");
  expect(
    await page.evaluate(async () => {
      try {
        await (window as any).mirror.getFileHandle("S0.DAT");
        return true;
      } catch {
        return false;
      }
    }),
  ).toBe(false);
  // Trigger the launcher's existing visibility checkpoint and count animation callbacks throughout its backup.
  await page.evaluate(() => {
    const w = window as any;
    w.rejectSave = false;
    w.frames = [];
    w.sampling = true;
    const sample = (t: number) => {
      if (w.sampling) {
        w.frames.push(t);
        requestAnimationFrame(sample);
      }
    };
    requestAnimationFrame(sample);
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        try {
          return (
            await (
              await (window as any).mirror.getFileHandle("S11.DAT")
            ).getFile()
          ).size;
        } catch {
          return 0;
        }
      }),
    )
    .toBe(65536);
  await expect(page.locator("#external-state")).toContainText("백업 완료");
  const metrics = await page.evaluate(() => {
    const w = window as any;
    w.sampling = false;
    const op = performance.getEntriesByName("ed4-r1-backup").at(-1)!;
    const frames = (w.frames as number[]).filter(
      (t) => t >= op.startTime && t <= op.startTime + op.duration,
    );
    return {
      backupMs: op.duration,
      callbacks: frames.length,
      maxGapMs:
        frames.length > 1
          ? Math.max(...frames.slice(1).map((t, i) => t - frames[i]))
          : null,
      audio: (w.audioContexts as AudioContext[]).map((c) => c.state),
      checkpoint: performance.getEntriesByName("ed4-r1-checkpoint").at(-1)
        ?.duration,
    };
  });
  console.log("R1 playing checkpoint", JSON.stringify(metrics));
  expect(metrics.audio).toContain("running");
  await expect(page.locator("#speed-toggle")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#stop").click();
  await expect(page.locator("#run-state")).toHaveText("종료됨");
});
