import {expect,type Page} from '@playwright/test';
import {testProgram} from '../../scripts/test-program.mjs';
export const publicRelease=process.env.ED4_TEST_PUBLIC==='1';
export const launcher=publicRelease?'/porting-pj/ed4/':'/porting-pj/ed4-dev/';
export const otherLauncher=publicRelease?'/porting-pj/ed4-dev/':'/porting-pj/ed4/';
export const dbName=publicRelease?'ed4-mobile-v1':'ed4-mobile-dev-v1';
export async function setup(page:Page, target=launcher) {
  page.on('dialog',d=>d.accept());
  await page.addInitScript(()=>{
    const w=window as any;
    w.denied=false;w.requests=[];
    w.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('synthetic-game',{create:true});
    Object.defineProperty(FileSystemDirectoryHandle.prototype,'requestPermission',{value:async function(){
      w.requests.push(navigator.userActivation.isActive);return w.denied?'denied':'granted';}});
    Object.defineProperty(FileSystemDirectoryHandle.prototype,'queryPermission',{value:async()=>w.denied?'denied':'granted'});
  });
  await page.goto(target);
  await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
  await page.evaluate(async bytes=>{
    const root=await (window as any).showDirectoryPicker();
    for(const [name,data] of [['GAME.BAT','TEST.COM\r\n'],['TEST.COM',new Uint8Array(bytes)]] as const){
      const f=await root.getFileHandle(name,{create:true}),w=await f.createWritable();await w.write(data);await w.close();
    }
  },Array.from(testProgram([],false)) as number[]);
}
export async function register(page:Page){
  await page.locator('#simple-import').click();
  await page.locator('#folder-with-backup').click();
  await expect(page.locator('#simple-import-dialog')).not.toBeVisible();
}
