import {test,expect} from '@playwright/test';
import {register,run,key,stored,bat,slot} from '../tent-save-fixture';
import {stop} from '../phase9-8i/helpers';
import {readFile} from 'node:fs/promises';

test('previous exit hotfix upgrades in place and immediately commits the next DOS save',async({page,request})=>{
 await request.post('/__release?app=ed4-dev&version=priorImmediate');
 await register(page,{'GAME.BAT':bat('md SAVE'),'SAVE/ED4_S99_.DAT':Buffer.from('recovery')});
 await run(page);await key(page,'s','SAVE WRITTEN');await stop(page);
 const catalog=()=>page.evaluate(async()=>{
   const req=<T>(r:IDBRequest<T>)=>new Promise<T>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
   const db=await req(indexedDB.open('ed4-mobile-dev-v1'));
   try{const state:Record<string,unknown>={};for(const k of ['archives','profiles','saves','recovery'])state[k]=await req(db.transaction(k).objectStore(k).getAll());
     return JSON.stringify(state,(_,v)=>v instanceof Uint8Array?[...v]:v);
   }finally{db.close();}
 });
 const before=await catalog(),build=JSON.parse(await readFile('docs/ed4-dev/build-manifest.json','utf8')).build.id;
 await request.post('/__release?app=ed4-dev&version=current');await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.locator('#launcher-build')).toContainText('현재 코드: '+build+'\n',{timeout:60000});
 expect(await catalog()).toBe(before);await run(page);await key(page,'l','ED4_SAVE_OK!');
 await key(page,'d','SAVE DELETED');await expect(page.locator('#internal-save-state')).toHaveText('저장 완료');
 expect((await stored(page)).deleted).toContain(slot);await stop(page);
});
test('nested SAVE, root SAV and temporary replacement under an open writer',async({page,request})=>{
 await request.post('/__release?app=ed4-dev&version=current');
 await register(page,{'GAME.BAT':bat('if exist DEEP\\SAVE\\FILE.CFG type DEEP\\SAVE\\FILE.CFG'),
   'DEEP/BASE.TXT':Buffer.from('directory fixture'),'DEEP/SAVE/FILE.CFG':Buffer.from('original\r\n')});
 await run(page);
 const w=page.workers().find(w=>w.url().includes('dos-worker-save'))!;
 await w.evaluate(`{
 const fs=runtime.FS,root='/home/web_user/';
 fs.writeFile(root+'MUSIC.RAW',new Uint8Array([9]));fs.writeFile(root+'TEMP.DAT',new Uint8Array([1]));
 fs.writeFile(root+'DEEP/SAVE/TMP.BIN',new Uint8Array([8]));
 }`);
 await page.waitForTimeout(120);
 expect(await page.locator('#internal-save-state').textContent()).toBe('');
 await w.evaluate(`{const fs=runtime.FS,root='/home/web_user/';
 const stream=fs.open(root+'DEEP/SAVE/SWAP.TMP','w+');globalThis.trialStream=stream;
 fs.write(stream,new TextEncoder().encode('partial'),0,7);
 fs.rename(root+'DEEP/SAVE/SWAP.TMP',root+'DEEP/SAVE/FILE.CFG');
 }`);
 await expect(page.locator('#internal-save-state')).toHaveText('저장 중');
 await page.waitForTimeout(150);await expect(page.locator('#internal-save-state')).toHaveText('저장 중');
 await w.evaluate(`{const fs=runtime.FS,stream=globalThis.trialStream;
 fs.write(stream,new TextEncoder().encode('-finished\\r\\n'),0,11);fs.close(stream);
 fs.writeFile('/home/web_user/ROOT.SAV',new Uint8Array([0,255,17]));}`);
 await expect(page.locator('#internal-save-state')).toHaveText('저장 완료');
 const nested=await page.evaluate(async()=>{
   const q=indexedDB.open('ed4-mobile-dev-v1');const db=await new Promise<IDBDatabase>((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
   try{const r=db.transaction('saves').objectStore('saves').getAll();
     const [s]=await new Promise<any[]>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
     return Array.from(({...s.resources,...s.files})['DEEP/SAVE/FILE.CFG'] as Uint8Array);
   }finally{db.close();}
 });
 expect(nested).toEqual([...Buffer.from('partial-finished\r\n')]);
 expect((await stored(page)).files['ROOT.SAV']).toEqual([0,255,17]);
 await stop(page);await run(page);await expect(page.locator('#logs')).toContainText('partial-finished');await stop(page);
});
