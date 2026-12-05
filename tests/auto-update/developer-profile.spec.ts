import { chromium, expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderFixture } from '../folder-fixture';
import { tempSaveProgram } from '../../scripts/temp-save-program.mjs';
import { stop } from '../phase9-8i/helpers';

const publicRelease = process.env.ED4_TEST_PUBLIC === '1';
const app = publicRelease ? 'ed4' : 'ed4-dev';
const path = '/porting-pj/' + app + '/';
const prefix = publicRelease ? '' : 'ed4-dev:';
const preference = prefix + 'ed4-play-ui-v1';
const roots = {
  preButton: 'artifacts/phase9-8r-hf2/previous-developer',
  mobileUx: publicRelease ? 'artifacts/r1-public-release/previous-public' : 'artifacts/external-save-r1/previous-ed4-dev',
  published: 'docs/ed4',
  current: (publicRelease && process.env.ED4_EXIT_PUBLIC_CANDIDATE) || 'docs/' + app,
};

async function serve(request: APIRequestContext, version: keyof typeof roots) {
  expect((await request.post('/__release?app=' + app + '&version=' + version)).ok()).toBe(true);
  return JSON.parse(await readFile(roots[version] + '/build-manifest.json', 'utf8')).build.id as string;
}

async function loaded(page: Page, id: string) {
  await expect(page.locator('#launcher-build')).toContainText('현재 코드: ' + id + '\n', {timeout: 60000});
  await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
}

async function register(page: Page, name: string) {
  const encode = (s: string) => new TextEncoder().encode(s);
  await page.locator('#simple-import').click();
  await page.locator('#simple-folder').setInputFiles(await folderFixture({
    'GAME.BAT': encode('TEMP.COM\r\n'), 'TEMP.COM': tempSaveProgram(),
    'SAVE/ED4_S99_.DAT': encode('TEMP_A'), 'SAVE/ED4_98.CFG': encode(name),
  }, name));
  await expect(page.locator('#simple-import-dialog')).toBeHidden();
  await expect(page.locator('#exe-label')).toContainText('GAME.BAT');
}

async function play(page: Page) {
  await page.locator('#play').click();
  await expect(page.locator('#logs')).toContainText('J TEMP READY');
  await expect(page.locator('#speed-toggle')).toBeEnabled();
}

async function state(page: Page) {
  return page.evaluate(async ({dbName,selectedKey,key}) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open(dbName);
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    const records: Record<string, any[]> = {};
    try {
      for (const store of ['archives', 'profiles', 'saves', 'recovery']) {
        records[store] = await new Promise((resolve, reject) => {
          const q = db.transaction(store).objectStore(store).getAll();
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => reject(q.error);
        });
      }
      const json = JSON.stringify(records, (_, v) =>
        ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) :
        v instanceof ArrayBuffer ? Array.from(new Uint8Array(v)) : v);
      return { records: JSON.parse(json), ui: localStorage.getItem(key),
        selected: localStorage.getItem(selectedKey) };
    } finally { db.close(); }
  }, {dbName: publicRelease ? 'ed4-mobile-v1' : 'ed4-mobile-dev-v1', selectedKey:prefix+'ed4-selected', key:preference});
}

async function toolbar(page: Page) {
  const button = page.locator('#fullscreen');
  await expect(button).toHaveCount(1);
  await expect(button).toHaveAccessibleName('전체화면 진입');
  const layout = await button.evaluate(el => {
    const a = el.getBoundingClientRect(), b = document.querySelector('#speed-toggle')!.getBoundingClientRect();
    return { width: a.width, height: a.height, gap: b.left - a.right, aligned: a.top === b.top,
      hit: el.contains(document.elementFromPoint(a.left+a.width/2, a.top+a.height/2)) };
  });
  expect(layout.width).toBeGreaterThanOrEqual(44);
  expect(layout.height).toBeGreaterThanOrEqual(44);
  expect(layout).toMatchObject({gap:8, aligned:true, hit:true});
  await button.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('play-area');
  await expect(button).toHaveAccessibleName('전체화면 해제');
  await button.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  await expect(button).toHaveAccessibleName('전체화면 진입');
  return layout;
}

for (const version of ['preButton', 'mobileUx','published'] as const) {
  if (publicRelease && version === 'preButton') continue;
  if(version==='published' && !(publicRelease && process.env.ED4_EXIT_PUBLIC_CANDIDATE))continue;
  test('upgrade an existing ' + app + ' profile from ' + version, async ({page, request, context}, info) => {
    const old = await serve(request, version);
    page.on('dialog', d => void d.accept());
    await page.setViewportSize({width:390, height:844});
    await page.goto(path);
    await loaded(page, old);
    // A real registered profile, with a legacy device preference record.
    await page.evaluate(key => localStorage.setItem(key,
      JSON.stringify({buttonSize:86, buttonX:83, buttonY:71, swap:true, opacity:42})), preference);
    await page.reload();
    await loaded(page, old);
    await register(page, 'existing');
    await play(page);
    await expect(page.locator('#game-tools #fullscreen')).toHaveCount(version === 'preButton' ? 0 : 1);
    await page.locator('#canvas').focus();
    await page.keyboard.press('s');
    await expect(page.locator('#logs')).toContainText('MANUAL SAVED');
    await stop(page);
    const before = await state(page);
    expect(before.records.profiles).toHaveLength(1);
    expect(before.selected).toBe(before.records.profiles[0].id);
    expect(before.records.archives.length).toBeGreaterThan(0);
    expect(before.records.saves[0].files['SAVE/MANUAL.DAT']).toEqual(Array.from(new TextEncoder().encode('MANUAL')));
    expect(before.records.recovery.length).toBeGreaterThan(0);

    const current = await serve(request, 'current');
    if (version === 'preButton') {
      // This archived updater requires a manual first transition.
      await page.locator('#launcher-advanced').click();
      await page.locator('#launcher-version > summary').click();
      await page.locator('#update-check').click();
      await expect(page.locator('#update-apply')).toBeEnabled({timeout:60000});
      await page.locator('#update-apply').click();
    } else {
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
    await loaded(page, current);
    await expect(page.locator('#launcher-build')).toContainText('서비스 워커: ' + current);
    expect(await state(page)).toEqual(before);
    await play(page);
    await expect(page.locator('#ui-buttonSize')).toHaveValue('86');
    await expect(page.locator('#ui-button-layout')).toHaveValue('horizontal');
    await expect(page.locator('#ui-haptics')).not.toBeChecked();
    const existing = await toolbar(page);
    await page.screenshot({path:info.outputPath('existing-profile.png')});
    // Model an Android task switch that drops native fullscreen.
    const button = page.locator('#fullscreen');
    await button.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('play-area');
    await page.evaluate(async () => {
      window.dispatchEvent(new Event('blur'));
      await document.exitFullscreen();
      window.dispatchEvent(new Event('focus'));
    });
    await expect(page.locator('#play-area')).toHaveClass(/immersive/);
    await expect(button).toHaveAccessibleName('전체화면 복원');
    await button.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('play-area');
    await button.click();
    await stop(page);
    await play(page);
    expect(await toolbar(page)).toEqual(existing);
    await stop(page);
    await page.close();

    const reopened = await context.newPage();
    reopened.on('dialog', d => void d.accept());
    await reopened.setViewportSize({width:390, height:844});
    await reopened.goto(path);
    await loaded(reopened, current);
    expect((await state(reopened)).selected).toBe(before.selected);
    await play(reopened);
    expect(await toolbar(reopened)).toEqual(existing);
    await stop(reopened);
    await register(reopened, 'new');
    const fresh = await state(reopened);
    expect(fresh.records.profiles).toHaveLength(2);
    expect(fresh.selected).not.toBe(before.selected);
    expect(fresh.ui).toBe(before.ui);
    const freshProfile = fresh.records.profiles.find((p: {id:string}) => p.id === fresh.selected);
    expect(freshProfile.settings).toEqual(before.records.profiles[0].settings);
    expect(freshProfile.executable).toBe(before.records.profiles[0].executable);
    await play(reopened);
    expect(await toolbar(reopened)).toEqual(existing);
    await reopened.screenshot({path:info.outputPath('new-profile.png')});
    await writeFile(info.outputPath('comparison.json'), JSON.stringify({
      old, current, viewport: reopened.viewportSize(), toolbar: existing,
      profileSettings: freshProfile.settings, executable: freshProfile.executable, legacyUi: before.ui,
      unchangedOnUpgrade: Object.fromEntries(Object.entries(before.records).map(([name,rows])=>[name,(rows as unknown[]).length])),
    }, null, 2));
    await stop(reopened);
    await reopened.close();
  });
}

test(app + ' running game survives a waiting real release until save and exit', async ({page,request}) => {
  const old = await serve(request,'mobileUx');
  await page.goto(path);
  await loaded(page,old);
  page.on('dialog',d=>void d.accept());
  await register(page,'running');
  await play(page);
  const current = await serve(request,'current');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting),
    {timeout:60000}).toBe(true);
  await expect(page.locator('#launcher-build')).toContainText('현재 코드: ' + old);
  await page.locator('#canvas').focus();
  await page.keyboard.press('s');
  await expect(page.locator('#logs')).toContainText('MANUAL SAVED');
  await page.locator('#stop').click();
  await loaded(page,current);
  const after = await state(page);
  expect(after.records.saves[0].files['SAVE/MANUAL.DAT']).toEqual(Array.from(new TextEncoder().encode('MANUAL')));
});

test(app + ' cold offline relaunch keeps the upgraded profile and shell', async ({request}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'ed4-hf1-synthetic-chrome-'));
  const launch = () => chromium.launchPersistentContext(profileDir, {
    channel:'chrome', headless:true, hasTouch:true, isMobile:true, viewport:{width:390,height:844},
  });
  let context = await launch();
  try {
    const old = await serve(request,'mobileUx');
    let page = await context.newPage();
    page.on('dialog',d=>void d.accept());
    await page.goto(new URL(path,'http://localhost:4177').href);
    await loaded(page,old);
    await register(page,'cold-start');
    await play(page);
    await page.locator('#canvas').focus();
    await page.keyboard.press('s');
    await expect(page.locator('#logs')).toContainText('MANUAL SAVED');
    await stop(page);
    const before = await state(page);
    const current = await serve(request,'current');
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await loaded(page,current);
    await context.close();
    context = await launch();
    await context.setOffline(true);
    page = await context.newPage();
    await page.goto(new URL(path,'http://localhost:4177').href);
    await loaded(page,current);
    expect(await state(page)).toEqual(before);
    await play(page);
    await expect(page.locator('#play-area')).toHaveClass(/immersive/);
    // Coarse-pointer launch can already have entered native fullscreen on the Play gesture.
    if (await page.evaluate(() => document.fullscreenElement?.id === 'play-area')) {
      await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 해제');
      await page.locator('#fullscreen').click();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
    }
    const requested: string[] = [];
    await page.exposeFunction('observeOrientationRequest', (value:string) => requested.push(value));
    await page.evaluate(() => {
      const report = (window as Window & {observeOrientationRequest?: (v:string)=>Promise<void>}).observeOrientationRequest!;
      Object.defineProperties(screen.orientation, {
        lock: {configurable:true, value: (value:string)=>report(value)},
        unlock: {configurable:true, value: ()=>void report('unlock')},
      });
    });
    await toolbar(page);
    await expect.poll(()=>requested).toEqual(['landscape','unlock']);
    await stop(page);
  } finally {
    await context.close();
    await rm(profileDir,{recursive:true,force:true,maxRetries:3});
  }
});
