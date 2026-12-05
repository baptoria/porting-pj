import {test,expect,type Page} from '@playwright/test';
import {setup,register,launcher} from '../external-save/fixture';
import {stop} from '../phase9-8i/helpers';
import {readFile} from 'node:fs/promises';
async function snapshot(page:Page){
  return page.evaluate(async()=>{
    const req=<T>(r:IDBRequest<T>)=>new Promise<T>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    const inside=await req(indexedDB.open('ed4-mobile-v1'));
    const db=await req(indexedDB.open('ed4-mobile-external-save-v1'));
    try{
      const [link]=await req(db.transaction('links').objectStore('links').getAll());
      const parent=await (window as any).showDirectoryPicker();
      const dir=await (await parent.getDirectoryHandle('WEB_SAVE')).getDirectoryHandle(link.leaf);
      const dat=async(d:FileSystemDirectoryHandle,n:string)=>Array.from(new Uint8Array(await (await (await d.getFileHandle(n)).getFile()).arrayBuffer()));
      const records:Record<string,unknown[]>={};
      for(const key of ['archives','profiles','saves','recovery'])records[key]=await req(inside.transaction(key).objectStore(key).getAll());
      return {records:JSON.parse(JSON.stringify(records,(_,v)=>v instanceof Uint8Array?[...v]:v)),
        id:link.id,leaf:link.leaf,parentMatches:await link.parent.isSameEntry(parent),directoryMatches:await link.directory.isSameEntry(dir),
        mirrors:await req(db.transaction('mirrors').objectStore('mirrors').getAll()),
        save:await dat(dir,'ED4_S000.DAT'),backup:await dat(await dir.getDirectoryHandle('BACKUP'),'ED4_S000_20261201_010203.DAT')};
    }finally{db.close();inside.close();}
  });
}
test('published external directory, prior DAT and backup survive the real shell update',async({page,request})=>{
  test.skip(process.env.ED4_TEST_PUBLIC!=='1'||!(process.env.ED4_EXIT_PUBLIC_CANDIDATE || process.env.ED4_PUBLIC_PREVIOUS));
  await request.post('/__release?app=ed4&version=published');
  await setup(page,launcher);
  await page.evaluate(async()=>{
    const game=await (window as any).showDirectoryPicker();
    const dir=await game.getDirectoryHandle('SAVE',{create:true});
    for(const name of ['ED4_S000.DAT','ED4_S99_.DAT']){
      const s=await (await dir.getFileHandle(name,{create:true})).createWritable();await s.write(new Uint8Array([255,0,13,7]));await s.close();
    }
  });
  await register(page);
  await expect(page.locator('#external-state')).toContainText('백업 완료');
  await page.evaluate(async()=>{
    const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');
    for await(const dir of web.values())if(dir.kind==='directory'){
      const bak=await dir.getDirectoryHandle('BACKUP',{create:true});
      const s=await (await bak.getFileHandle('ED4_S000_20261201_010203.DAT',{create:true})).createWritable();
      await s.write(new Uint8Array([0,255,111]));await s.close();
    }
  });
  await page.locator('#play').click();await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
  await page.locator('#canvas').focus();await page.keyboard.press('s');
  await expect(page.locator('#logs')).toContainText('SAVE WRITTEN');await stop(page);
  await expect(page.locator('#external-state')).toContainText('백업 완료');
  const before=await snapshot(page);expect(before.parentMatches&&before.directoryMatches).toBe(true);
  expect(before.records.recovery.length).toBeGreaterThan(0);expect(before.mirrors.length).toBeGreaterThan(0);
  const id=JSON.parse(await readFile((process.env.ED4_EXIT_PUBLIC_CANDIDATE || 'docs/ed4')+'/build-manifest.json','utf8')).build.id;
  await request.post('/__release?app=ed4&version=current');
  await page.evaluate(()=>dispatchEvent(new Event('online')));
  await expect(page.locator('#launcher-build')).toContainText('서비스 워커: '+id,{timeout:60000});
  expect(await snapshot(page)).toEqual(before);
});
