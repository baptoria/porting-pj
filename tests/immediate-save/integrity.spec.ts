import {test,expect,chromium,type Page} from '@playwright/test';
import {mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import {guest,original} from '../exit-mode/guest';
import {register,run,key,stored,holdFixtureSave} from '../tent-save-fixture';
import {menu,stop} from '../phase9-8i/helpers';
import {appName,launcher} from '../external-save/fixture';
import {prepareNative,readWindowsMirror} from '../exit-mode/native-folder';
const root=launcher,slot='SAVE/SLOT.DAT';
const bytes=(s:string)=>Array.from(Buffer.from(s));
async function seed(page:Page){
 await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nTRIAL.COM\r\n'),'TRIAL.COM':guest(),
   ...Object.fromEntries(Object.entries(original).map(([name,v])=>['SAVE/'+name,Buffer.from(v)]))});
}
async function confirm(page:Page,path:string,content:string){
 await expect.poll(async()=>(await stored(page)).files[path]).toEqual(bytes(content));
}
test('open handle blocks every checkpoint, close commits full bytes, subsequent operations merge and retry',async({page,request})=>{
 await request.post('/__release?app='+appName+'&version=current');
 await seed(page);await run(page);await key(page,'x','first-complete');await confirm(page,slot,'first-complete');
 await key(page,'h','OPEN-WRITE');
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
 await menu(page);await page.locator('#stop').click();
 await expect(page.locator('#status')).toContainText('게임을 종료하지 않았습니다');await confirm(page,slot,'first-complete');
 expect(await page.locator('#internal-save-state').textContent()).toBe('저장 중');
 await key(page,'c','PART-COMPLETE');await confirm(page,slot,'PART-COMPLETE');
 await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put,w=window as any;w.attempts=0;w.exact=[];
   IDBObjectStore.prototype.put=function(...args){
     if(this.name==='saves'){
       w.attempts++;
       if(w.fail)throw new DOMException('synthetic full','QuotaExceededError');
       if(w.hold){this.transaction.addEventListener('complete',()=>w.exact.push(new TextDecoder().decode(args[0].files['SAVE/SLOT.DAT'])));
         const gate=()=>{if(w.hold)this.get('__test__').onsuccess=gate;};gate();w.gated=true;}
     }return put.apply(this,args);
   };
   w.hold=true;
 });
 await key(page,'x','first-complete');await page.waitForFunction(()=>(window as any).gated);
 await key(page,'y','second-complete');
 expect(await page.locator('#internal-save-state').textContent()).toBe('저장 중');
 await page.evaluate(()=>{(window as any).hold=false;});await confirm(page,slot,'second-complete');
 await expect(page.locator('#internal-save-state')).toHaveText('저장 완료');
 expect(await page.evaluate(()=>(window as any).exact)).toEqual(['first-complete']);
 const attempts=await page.evaluate(()=>(window as any).attempts);
 await page.locator('#canvas').focus();await page.keyboard.press('y');await page.waitForTimeout(180);
 expect(await page.evaluate(()=>(window as any).attempts)).toBe(attempts);
 await page.evaluate(()=>{(window as any).fail=true;});
 await key(page,'t','renamed-replacement');await expect(page.locator('#internal-save-state')).toHaveText('저장 실패');
 await confirm(page,slot,'second-complete');
 await page.evaluate(()=>{(window as any).fail=false;});await confirm(page,slot,'renamed-replacement');
 await key(page,'d','with-consumption');await confirm(page,slot,'with-consumption');
 await expect.poll(async()=>(await stored(page)).deleted).toContain('SAVE/ED4_S99_.DAT');
 await key(page,'r','fresh-intermediate');await confirm(page,'SAVE/ED4_S99_.DAT','fresh-intermediate');
 expect((await stored(page)).deleted).not.toContain('SAVE/ED4_S99_.DAT');
 await stop(page);await run(page);await key(page,'v','DOS|SLOT.DAT=with-consumption|');
 await expect(page.locator('#logs')).toContainText('DOS|ED4_S99_.DAT=fresh-intermediate|');await stop(page);
});
for(const stage of ['open','transaction','external'])test('process crash during '+stage,async({baseURL,request})=>{
 await request.post('/__release?app='+appName+'&version=current');
 const dir=await mkdtemp(resolve('artifacts/immediate-save','fault-'));
 const native=stage==='external'?await mkdtemp(resolve('artifacts/immediate-save','fault-disk-')):undefined;
 const open=()=>chromium.launchPersistentContext(dir,{baseURL,channel:'chrome',headless:!native,args:['--force-renderer-accessibility']});
 let ctx=await open(),p=ctx.pages()[0];
 try{
   await seed(p);if(native)await prepareNative(p,native);
   await run(p);await key(p,'x','first-complete');await stop(p);await run(p);
   if(stage==='open')await key(p,'h','OPEN-WRITE');
   else {
     if(stage==='transaction')await holdFixtureSave(p);
     else await p.evaluate(()=>{
       const orig=FileSystemFileHandle.prototype.createWritable;
       FileSystemFileHandle.prototype.createWritable=async function(opts){
         const stream=await orig.call(this,opts);
         if(this.name.toUpperCase()==='SLOT.DAT')stream.close=async()=>{(window as any).mirrorGate=true;await new Promise(()=>{});};
         return stream;
       };
     });
     await key(p,'y','second-complete');
     await p.waitForFunction(s=>s==='transaction'?(window as any).holdingFixtureSave:(window as any).mirrorGate,stage);
     if(native){await expect(p.locator('#internal-save-state')).toHaveText('저장 완료');expect((await readWindowsMirror(native))['SLOT.DAT']).toBe('first-complete');}
   }
   const session=await ctx.newCDPSession(p), closed=ctx.waitForEvent('close');
   void session.send('Browser.crash').catch(()=>{});await closed;
   ctx=await open();p=ctx.pages()[0];p.on('dialog',d=>void d.accept());
   await p.goto(root);await expect(p.locator('#offline')).toHaveText('오프라인 준비 완료');
   const expected=native?'second-complete':'first-complete';await confirm(p,slot,expected);
   if(native){
     expect((await readWindowsMirror(native))['SLOT.DAT']).toBe('first-complete');
     // The mirror was inspected on disk. Unlink only the synthetic handle so the
     // following guest read is independent of a new permission prompt.
     await p.locator('#settings-toggle').click();await p.locator('#manager-folder summary').click();
     await p.locator('#unlink-backup').click();await p.locator('#manager-close').click();
   }
   await run(p);await key(p,'v','DOS|SLOT.DAT='+expected+'|');await stop(p);
 }finally{await ctx.close().catch(()=>{});}
});

