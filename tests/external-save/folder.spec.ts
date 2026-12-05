import {expect,test,type Page} from '@playwright/test';
import {folderFixture} from '../folder-fixture';
import {testProgram} from '../../scripts/test-program.mjs';
import {launcher,publicRelease,setup,register,leaveDeferredBackup} from './fixture';
test('registration root, profile isolation, reconnection, play gesture and denied fallback',async({page})=>{
  await setup(page);await register(page);
  const folders=()=>page.evaluate(async()=>{const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');const names=[];for await(const e of web.values())if(e.kind==='directory')names.push(e.name);return names.sort();});
  const first=await folders();expect(first).toHaveLength(1);
  await register(page);expect(await folders()).toHaveLength(2);
  await page.reload();await expect(page.locator('#external-state')).toContainText('WEB_SAVE');
  await page.evaluate(()=>{(window as any).denied=true;});
  await page.locator('#play').click();await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
  await expect(page.locator('#external-state')).toContainText('권한');
  expect(await page.evaluate(()=>(window as any).requests)).toEqual([true]);
  await page.locator('#stop').click();await leaveDeferredBackup(page);await expect(page.locator('#run-state')).toHaveText('종료됨');
  await page.locator('#settings-toggle').click();await page.locator('#manager-folder summary').click();
  await page.locator('#unlink-backup').click();expect(await folders()).toHaveLength(2);
  await page.evaluate(()=>{(window as any).denied=false;});
  await page.locator('#link-game-folder').click();await expect(page.locator('#external-state')).toContainText('백업 완료');
  expect(await folders()).toHaveLength(2);
});
test('an unowned WEB_SAVE is preserved and registration succeeds',async({page})=>{
  await setup(page);
  await page.evaluate(async()=>{const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE',{create:true});
    const f=await web.getFileHandle('UNKNOWN.DAT',{create:true}),out=await f.createWritable();await out.write('outside');await out.close();});
  await register(page);
  expect(await page.evaluate(async()=>{const dir=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');
    const names=[];for await(const e of dir.values())names.push(e.name);return names;})).toEqual(['UNKNOWN.DAT']);
  await page.locator('#play').click();await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
});

test('registration permission refusal can be resolved from play after reload',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{(window as any).denied=true;});
  await register(page);
  await expect(page.locator('#external-state')).toContainText('권한 필요');
  await page.reload();
  await page.locator('#play').click();
  await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
  await page.locator('#stop').click();
  await expect(page.locator('#run-state')).toHaveText('종료됨');
  await page.locator('#settings-toggle').click();await page.locator('#manager-folder summary').click();
  const controls=page.locator('#save-manager');
  await page.setViewportSize({width:390,height:844});
  await controls.screenshot({path:publicRelease ? test.info().outputPath('manager-mobile.png') : 'artifacts/external-save-r1/completion/manager-mobile.png'});
  await page.setViewportSize({width:1440,height:1000});
  await controls.screenshot({path:publicRelease ? test.info().outputPath('manager-desktop.png') : 'artifacts/external-save-r1/completion/manager-desktop.png'});
  expect(await page.evaluate(()=>(window as any).requests)).toEqual([true]);
});

test('unsupported picker keeps the ordinary registration and internal launch available',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'showDirectoryPicker',{value:undefined}));
  await page.goto(launcher);
  await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
  await page.locator('#simple-import').click();
  await expect(page.locator('#folder-with-backup')).toHaveCount(0);
  await expect(page.locator('#simple-folder')).toHaveAttribute('webkitdirectory','');
  if(publicRelease){
    await page.locator('#simple-folder').setInputFiles(await folderFixture({'GAME.BAT':new TextEncoder().encode('TEST.COM\r\n'),'TEST.COM':testProgram([],false)},'fallback'));
  }else {
    await page.locator('#simple-zip').setInputFiles('docs/ed4-dev/test-program.zip');
    await expect(page.locator('#simple-choice')).toBeVisible();
    await page.locator('#simple-executable').selectOption('START.BAT');
    await page.locator('#simple-confirm').click();
  }
  await expect(page.locator('#simple-import-dialog')).not.toBeVisible();
  await expect(page.locator('#external-state')).toHaveText('자동 백업 연결 안 됨');
  await page.locator('#play').click();
  await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
});

