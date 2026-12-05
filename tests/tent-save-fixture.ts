import {expect,type Page} from '@playwright/test';
import {strToU8} from 'fflate';
import {folderFixture} from './folder-fixture';
import {testProgram} from '../scripts/test-program.mjs';
import {setup,launcher,dbName} from './external-save/fixture';
export const slot = 'SAVE/ED4_S000.DAT';
export const seed = 'SAVE/SEED.DAT';
export const payload = 'NORMAL_SLOT_BYTES\r\n';
const program = () => testProgram([],false,slot.replace('/','\\'), 'SAVE\\ED4_S001.DAT');
export const bat = (...commands:string[]) => strToU8(['@echo off', ...commands, 'TEST.COM',''].join('\r\n'));
export async function register(page:Page, files:Record<string,Uint8Array>, linked=false) {
  if(linked) await setup(page);
  else page.on('dialog',d=>void d.accept());
  await page.goto(launcher);
  await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료',{timeout:20000});
  await page.locator('#simple-import').click();
  if(linked) {
    const items=Object.entries({...files,'TEST.COM':program()}).map(([path,bytes])=>({path,bytes:[...bytes]}));
    await page.evaluate(async items=>{
      const root=await (window as any).showDirectoryPicker();
      await root.getDirectoryHandle('SAVE',{create:true});
      for(const {path,bytes} of items){
        let dir=root;
        const parts=path.split('/'),name=parts.pop()!;
        for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});
        const out=await (await dir.getFileHandle(name,{create:true})).createWritable();
        await out.write(new Uint8Array(bytes));await out.close();
      }
    },items);
    await page.locator('#folder-with-backup').click();
  } else await page.locator('#simple-folder').setInputFiles(await folderFixture({...files,'TEST.COM':program()},'tent-slot'));
  const dialog=page.locator('#simple-import-dialog');
  await expect.poll(async()=>!await dialog.isVisible() || await page.locator('#simple-choice').isVisible() || await page.locator('#simple-folder-choice').isVisible()).toBe(true);
  if(await page.locator('#simple-folder-choice').isVisible()) await page.locator('#simple-folder-confirm').click();
  await expect.poll(async()=>!await dialog.isVisible() || await page.locator('#simple-choice').isVisible()).toBe(true);
  if(await page.locator('#simple-choice').isVisible()) {
    await page.locator('#simple-executable').selectOption('GAME.BAT');
    await page.locator('#simple-confirm').click();
  }
  await expect(dialog).toBeHidden();
}
export async function run(page:Page) {
  await page.locator('#play').click();
  await expect(page.locator('#run-state')).toHaveText('실행 중');
  await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
}
export async function key(page:Page, k:string, result:string) {
  await page.locator('#canvas').focus();
  await page.keyboard.press(k);
  await expect(page.locator('#logs')).toContainText(result);
}
export async function stored(page:Page){
  return page.evaluate(async name=>{
    const req = <T>(q:IDBRequest<T>) => new Promise<T>((resolve,reject)=>{
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });
    const db=await req(indexedDB.open(name));
    try {
      const [s]=await req(db.transaction('saves').objectStore('saves').getAll());
      return {files:Object.fromEntries(Object.entries(s.files).map(([k,v])=>[k,Array.from(v as Uint8Array)])),
        deleted:s.tombstones};
    } finally {db.close();}
  },dbName);
}

// Keep the protected transaction uncommitted until the isolated renderer dies.
export async function holdFixtureSave(page:Page) {
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const r=put.apply(this,args);
      if(this.name==='saves') r.addEventListener('success',()=>{
        const hold=()=>{this.get('__hold_synthetic_checkpoint__').onsuccess=hold;}; hold();
        (window as any).holdingFixtureSave=true;
      });
      return r;
    };
  });
}
