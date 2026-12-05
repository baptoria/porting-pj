import {expect,test,type Page} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {strToU8} from 'fflate';
import {bat,key,payload,register,run,seed,slot,stored} from '../tent-save-fixture';
import {stop} from '../phase9-8i/helpers';

async function catalog(page:Page){
  return page.evaluate(async()=>{
    const req=<T>(q:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });
    const db=await req(indexedDB.open('ed4-mobile-dev-v1'));
    try{
      const data:Record<string,unknown[]>={};
      for(const name of ['archives','profiles','saves','recovery'])
        data[name]=await req(db.transaction(name).objectStore(name).getAll());
      return JSON.parse(JSON.stringify(data,(_,v)=>v instanceof Uint8Array?[...v]:v));
    }finally{db.close();}
  });
}
for(const [version,root] of [
  ['mobileUx','artifacts/external-save-r1/previous-ed4-dev'],
  ['beforeTent','artifacts/tent-save-hotfix/previous-developer'],
]){
  test('ordinary slot loss in archived '+version+' and in-place update',async({page,request},info)=>{
    const switchTo=async(v:string)=>expect((await request.post('/__release?app=ed4-dev&version='+v)).ok()).toBe(true);
    const warnings:string[]=[];
    page.on('dialog',d=>warnings.push(d.message()));
    await switchTo(version);
    await register(page,{'GAME.BAT':bat('cd SAVE','if exist SEED.DAT ren SEED.DAT ED4_S000.DAT','cd ..'),
      [seed]:strToU8(payload),'SAVE/ED4_S99_.DAT':strToU8('UNCONSUMED')});
    const old=JSON.parse(await readFile(root+'/build-manifest.json','utf8')).build.id;
    await expect(page.locator('#launcher-build')).toContainText(old);
    await run(page);await key(page,'l',payload.trim());await stop(page);
    const lost=await stored(page);
    expect(lost.deleted).toEqual([seed]);expect(lost.files[slot]).toBeUndefined();
    await run(page);await key(page,'l','NO SAVE FILE');
    expect(warnings.some(w=>w.includes('파일 1개에 우선')&&w.includes(seed+' → 확인되지 않은 저장 삭제'))).toBe(true);
    // Keep one previously lost state and one genuine pre-update ordinary save.
    if(version==='beforeTent')await key(page,'s','SAVE WRITTEN');
    await stop(page);
    const before=await catalog(page);
    expect(before.recovery.length).toBeGreaterThan(0);
    const current=JSON.parse(await readFile('docs/ed4-dev/build-manifest.json','utf8')).build.id;
    await switchTo('current');await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await expect(page.locator('#launcher-build')).toContainText('현재 코드: '+current+'\n',{timeout:60000});
    expect(await catalog(page)).toEqual(before);
    await run(page);await key(page,'l',version==='beforeTent'?'ED4_SAVE_OK!':'NO SAVE FILE');
    await key(page,'s','SAVE WRITTEN');await stop(page);
    await run(page);await key(page,'l','ED4_SAVE_OK!');await stop(page);
    await writeFile(info.outputPath('transition.json'),JSON.stringify({old,current,warnings,lost,
      records:Object.fromEntries(Object.entries(before).map(([k,v])=>[k,(v as unknown[]).length]))},null,2));
  });
}
