import {launcher} from './fixture';
import {holdFixtureSave} from '../tent-save-fixture';
import { chromium, expect, test } from '@playwright/test';
import { strToU8 } from 'fflate';
import { mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bat, key, register, run, slot, stored } from '../tent-save-fixture';
import { stop } from '../phase9-8i/helpers';

test('browser process crash and restart keep exactly the last committed ordinary slots', async ({ baseURL }) => {
  const profile = await mkdtemp(resolve('artifacts', 'tent-chrome-'));
  const second = 'SAVE/ED4_S001.DAT';
  const launch = () => chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, baseURL });
  let context = await launch();
  try {
    let page = await context.newPage();
    await register(page, { 'GAME.BAT': bat('md SAVE') });
    await run(page);
    await key(page, 's', 'SAVE WRITTEN');
    await stop(page);
    for (const commit of [false, true]) {
      await run(page);
      if(!commit)await holdFixtureSave(page);
      await key(page, 'r', 'RESOURCE WRITTEN');
      if (commit) {
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect.poll(async () => (await stored(page)).files[second]).toEqual([...strToU8('RESOURCE_CHANGED\r\n')]);
      } else await page.waitForFunction(()=>(window as any).holdingFixtureSave);
      const cdp = await context.newCDPSession(page);
      const closed = context.waitForEvent('close', { timeout: 15000 });
      void cdp.send('Browser.crash').catch(() => {});
      await closed;
      context = await launch();
      page = await context.newPage();
      page.on('dialog', d => void d.accept());
      await page.goto(launcher);
      await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
      const saved = await stored(page);
      expect(saved.files[slot]).toEqual([...strToU8('ED4_SAVE_OK!\r\n')]);
      expect(saved.files[second]).toEqual(commit ? [...strToU8('RESOURCE_CHANGED\r\n')] : undefined);
    }
    await run(page);
    await key(page, 'l', 'ED4_SAVE_OK!');
    await stop(page);
  } finally {
    await context.close();
  }
});
