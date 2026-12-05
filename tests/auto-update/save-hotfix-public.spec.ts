import {test,expect,chromium,type Page} from '@playwright/test';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {guest,original} from '../exit-mode/guest';
import {prepareNative,readWindowsMirror,allowTrialPermission,trialTitle} from '../exit-mode/native-folder';
import {register,run,key,stored} from '../tent-save-fixture';
import {stop} from '../phase9-8i/helpers';
import {testProgram} from '../../scripts/test-program.mjs';

const previous=process.env.ED4_PUBLIC_PREVIOUS;
test.skip(!previous || process.env.ED4_TEST_PUBLIC!=='1','Uses an archived public build and an isolated public profile.');

async function registration(page:Page,rootName:string){
  return page.evaluate(async rootName=>{
    const req=<T>(q:IDBRequest<T>)=>new Promise<T>((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
    const internal=await req(indexedDB.open('ed4-mobile-v1')),external=await req(indexedDB.open('ed4-mobile-external-save-v1'));
    try {
      const records:Record<string,unknown>={};
      for(const store of ['archives','profiles','saves','recovery'])records[store]=await req(internal.transaction(store).objectStore(store).getAll());
      const [link]=await req(external.transaction('links').objectStore('links').getAll());
      const profileDir=await (await link.parent.getDirectoryHandle('WEB_SAVE')).getDirectoryHandle(link.leaf);
      const marker=await (await (await link.parent.getFileHandle('trial.txt')).getFile()).text();
      return {records:JSON.parse(JSON.stringify(records,(_,v)=>v instanceof Uint8Array?Array.from(v):v)),id:link.id,leaf:link.leaf,
        same:await profileDir.isSameEntry(link.directory),rootMatches:link.parent.name===rootName,marker,
        mirrors:await req(external.transaction('mirrors').objectStore('mirrors').getAll())};
    }finally{internal.close();external.close();}
  },rootName);
}

test('archived public installation keeps its Windows directory through update, next immediate save and DOS return',async({request,baseURL},info)=>{
  const priorId=JSON.parse(await readFile(join(previous!,'build-manifest.json'),'utf8')).build.id;
  const nextId=JSON.parse(await readFile('docs/ed4/build-manifest.json','utf8')).build.id;
  expect(priorId).not.toBe(nextId);
  expect((await request.post('/__release?app=ed4&version=published')).ok()).toBe(true);
  const dir=await mkdtemp(resolve('artifacts/immediate-save-public','native-'));
  const rootName=dir.split(/[\\/]/).at(-1)!;
  await writeFile(join(dir,'trial.txt'),rootName);
  const browser=await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']});
  try {
    const page=await browser.newPage({baseURL});
    await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nTRIAL.COM\r\n'),'TRIAL.COM':guest(),
      ...Object.fromEntries(Object.entries(original).map(([k,v])=>['SAVE/'+k,Buffer.from(v)]))});
    await expect(page.locator('#launcher-build')).toContainText(priorId);
    await prepareNative(page,dir);await run(page);
    await key(page,'x','first-complete');await stop(page);
    await expect.poll(async()=>(await readWindowsMirror(dir))['SLOT.DAT']).toBe('first-complete');
    await expect(page.locator('#external-state')).toContainText('백업 완료');
    const before=await registration(page,rootName);
    expect(before.same&&before.rootMatches).toBe(true);expect(before.marker).toBe(rootName);
    expect(before.records.recovery.length).toBeGreaterThan(0);
    expect((await request.post('/__release?app=ed4&version=current')).ok()).toBe(true);
    await page.evaluate(()=>dispatchEvent(new Event('online')));
    await expect(page.locator('#launcher-build')).toContainText('현재 코드: '+nextId+'\n',{timeout:60000});
    await expect(page.locator('#launcher-build')).toContainText('서비스 워커: '+nextId);
    await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
    // A restored handle may require permission on Play. No picker or reconnection.
    const title=trialTitle();await page.evaluate(t=>document.title=t,title);
    await page.locator('#play').click();
    await expect.poll(async()=>{
      if((await page.locator('#run-state').innerText())==='실행 중')return true;
      await allowTrialPermission(title);return false;
    },{timeout:15000}).toBe(true);
    await key(page,'v','DOS|SLOT.DAT=first-complete|');
    await key(page,'y','DOS|SLOT.DAT=second-complete|');
    await expect(page.locator('#internal-save-state')).toHaveText('저장 완료');
    expect((await stored(page)).files['SAVE/SLOT.DAT']).toEqual([...Buffer.from('second-complete')]);
    await page.keyboard.press('q');await expect(page.locator('#run-state')).toHaveText('종료됨',{timeout:15000});
    expect(await page.locator('#status').innerText()).toContain('외부 백업 완료');
    expect((await readWindowsMirror(dir))['SLOT.DAT']).toBe('second-complete');
    const after=await registration(page,rootName);
    expect(after.id).toBe(before.id);expect(after.leaf).toBe(before.leaf);expect(after.marker).toBe(rootName);
    expect(after.same&&after.rootMatches).toBe(true);expect(after.records.profiles).toEqual(before.records.profiles);
    expect(after.records.archives).toEqual(before.records.archives);
    expect(after.records.recovery).toEqual(expect.arrayContaining(before.records.recovery));
    await info.attach('real-windows-update',{body:JSON.stringify({priorId,nextId,profile:before.id,leaf:before.leaf,recoveryPoints:before.records.recovery.length})});
  }finally{await browser.close();}
});

test('public periodic checkpoint commits ordinary out-of-scope resource while continuously visible',async({page,request})=>{
  expect((await request.post('/__release?app=ed4&version=current')).ok()).toBe(true);
  await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nSIDE.COM\r\n'),'SIDE.COM':testProgram([],false,'TEST.SAV','SIDE.DAT')});
  await run(page);await key(page,'r','RESOURCE WRITTEN');
  const read=()=>page.evaluate(async()=>{
    const q=indexedDB.open('ed4-mobile-v1');
    const db=await new Promise<IDBDatabase>((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});
    try{const query=db.transaction('saves').objectStore('saves').getAll();
      const [s]=await new Promise<any[]>((ok,no)=>{query.onsuccess=()=>ok(query.result);query.onerror=()=>no(query.error);});
      const data=s?.files?.['SIDE.DAT']??s?.resources?.['SIDE.DAT'];
      return data?new TextDecoder().decode(data):null;
    }finally{db.close();}
  });
  expect(await read()).toBeNull();expect(await page.evaluate(()=>document.hidden)).toBe(false);
  await expect.poll(read,{timeout:37000,intervals:[400]}).toBe('RESOURCE_CHANGED\r\n');
  await stop(page);
});
