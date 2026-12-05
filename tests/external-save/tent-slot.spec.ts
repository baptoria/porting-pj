import {launcher} from './fixture';
import {holdFixtureSave} from '../tent-save-fixture';
import { test, expect } from '@playwright/test';
import { unzipSync, strToU8 } from 'fflate';
import { writeFile } from 'node:fs/promises';
import { menu, stop } from '../phase9-8i/helpers';

import {slot,seed,payload,bat,register,run,key,stored} from '../tent-save-fixture';
test('renamed ordinary DOS slot survives a real checkpoint and relaunch',async({page},info)=>{
  await page.addInitScript(()=>{
    const w=window as any, Native=Worker;
    window.Worker=class extends Native {
      constructor(url:string|URL, options?:WorkerOptions){
        super(url,options);
        this.addEventListener('message',e=>{
          if(e.data.name==='ws-persist'){
            const p=e.data.props;
            w.slotSnapshot={paths:p.ed4Snapshot.paths, zip:Array.from(new Uint8Array(p.bundle))};
          }
        });
      }
    };
  });
  await register(page,{'GAME.BAT':bat('cd SAVE','if exist SEED.DAT ren SEED.DAT ED4_S000.DAT','cd ..'),[seed]:strToU8(payload)});
  await run(page);
  await key(page,'l',payload.trim());
  await stop(page);
  const state=await stored(page);
  const wire=await page.evaluate(()=>(window as any).slotSnapshot);
  const changed=Object.keys(unzipSync(Uint8Array.from(wire.zip)));
  await writeFile(info.outputPath('snapshot.json'),JSON.stringify({paths:wire.paths,changed,state},null,2));
  expect(wire.paths.map((p:string)=>p.toUpperCase())).toContain(slot);
  expect(state.deleted).toContain(seed);
  expect(state.files[slot]).toEqual(Array.from(strToU8(payload)));
  await page.reload();
  await run(page);
  await key(page,'l',payload.trim());
  await stop(page);
});
const second = 'SAVE/ED4_S001.DAT';
const bytes = (s:string) => [...strToU8(s)];
for (const linked of [false,true]) for(const populated of [false,true]){
  test(`normal slot create, overwrite, second slot and tombstone recreation: linked=${linked} populated=${populated}`, async({page})=>{
    const files:Record<string,Uint8Array> = {'GAME.BAT':bat('md SAVE')};
    if(populated){files[slot]=strToU8('ORIGINAL_SLOT\r\n');files['SAVE/ED4_98.CFG']=strToU8('config');}
    await register(page,files,linked);
    await run(page);
    await key(page,'l',populated?'ORIGINAL_SLOT':'NO SAVE FILE');
    await key(page,'s','SAVE WRITTEN');
    await key(page,'r','RESOURCE WRITTEN');
    await stop(page);
    let saved=await stored(page);
    expect(saved.files[slot]).toEqual(bytes('ED4_SAVE_OK!\r\n'));
    expect(saved.files[second]).toEqual(bytes('RESOURCE_CHANGED\r\n'));
    expect(saved.files['SAVE/ED4_98.CFG']).toBeUndefined();
    if(linked){
      await expect.poll(()=>page.evaluate(async()=>{
        const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');
        for await(const dir of web.values())if(dir.kind==='directory'){
          const f=await dir.getFileHandle('ED4_S000.DAT').catch(()=>null);
          return f ? (await f.getFile()).text() : null;
        }
      })).toBe('ED4_SAVE_OK!\r\n');
    }
    await page.reload();await run(page);
    await key(page,'l','ED4_SAVE_OK!');await key(page,'d','SAVE DELETED');
    await stop(page);
    saved=await stored(page);
    expect(saved.deleted).toContain(slot);
    expect(saved.files[slot]).toBeUndefined();
    await run(page);await key(page,'l','NO SAVE FILE');
    await key(page,'s','SAVE WRITTEN');await stop(page);
    saved=await stored(page);
    expect(saved.deleted).not.toContain(slot);
    expect(saved.files[slot]).toEqual(bytes('ED4_SAVE_OK!\r\n'));
    expect(saved.files[second]).toEqual(bytes('RESOURCE_CHANGED\r\n'));
    await page.reload();await run(page);await key(page,'l','ED4_SAVE_OK!');await stop(page);
  });
}
for (const engine of ['stable','phase9-7']){
  test('renamed ordinary slot in compatibility engine '+engine,async({page})=>{
    await register(page,{'GAME.BAT':bat('cd SAVE','if exist SEED.DAT ren SEED.DAT ED4_S000.DAT','cd ..'),[seed]:strToU8(payload)});
    await page.locator('#play-engine').selectOption(engine,{force:true});
    await run(page);await key(page,'l',payload.trim());await stop(page);
    expect((await stored(page)).files[slot]).toEqual(bytes(payload));
    await run(page);await key(page,'l',payload.trim());await stop(page);
  });
}
test('renderer loss preserves the last committed slot, with and without a later checkpoint',async({page,context})=>{
  await register(page,{'GAME.BAT':bat('md SAVE')});
  await run(page);await key(page,'s','SAVE WRITTEN');await stop(page);
  let current=page;
  for(const commit of [false,true]){
    await run(current);if(!commit)await holdFixtureSave(current);await key(current,'r','RESOURCE WRITTEN');
    if(commit){
      await current.evaluate(()=>{
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect.poll(async()=>(await stored(current)).files[second]).toEqual(bytes('RESOURCE_CHANGED\r\n'));
    } else await current.waitForFunction(()=>(window as any).holdingFixtureSave);
    const cdp=await context.newCDPSession(current);
    const crashed=current.waitForEvent('crash');
    void cdp.send('Page.crash').catch(()=>{});
    await crashed;await current.close();
    current=await context.newPage();current.on('dialog',d=>void d.accept());
    await current.goto(launcher);
    await expect(current.locator('#offline')).toHaveText('오프라인 준비 완료');
    const recovered=await stored(current);
    expect(recovered.files[slot]).toEqual(bytes('ED4_SAVE_OK!\r\n'));
    expect(recovered.files[second]).toEqual(commit?bytes('RESOURCE_CHANGED\r\n'):undefined);
  }
  await run(current);await key(current,'l','ED4_SAVE_OK!');await stop(current);
});

test('linked rename replaces an older ordinary slot in both stores',async({page})=>{
  await register(page,{'GAME.BAT':bat('cd SAVE','if not exist SEED.DAT goto DONE','del ED4_S000.DAT','ren SEED.DAT ED4_S000.DAT',':DONE','cd ..'),
    [seed]:strToU8(payload),[slot]:strToU8('OLDER_SLOT\r\n')},true);
  await run(page);await key(page,'l',payload.trim());await stop(page);
  expect((await stored(page)).files[slot]).toEqual(bytes(payload));
  await expect.poll(()=>page.evaluate(async()=>{
    const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');
    for await(const dir of web.values())if(dir.kind==='directory'){
      const file=await dir.getFileHandle('ED4_S000.DAT').catch(()=>null);
      return file ? (await file.getFile()).text() : null;
    }
  })).toBe(payload);
  await run(page);await key(page,'l',payload.trim());await stop(page);
});
test('incomplete live payload preserves prior commit and allows retry',async({page})=>{
  await page.addInitScript(()=>{
    const Native=Worker;
    window.Worker=class extends Native {
      constructor(url:string|URL,options?:WorkerOptions){
        super(url,options);
        this.addEventListener('message',e=>{
          if((window as any).omitSlot && e.data.name==='ws-persist'){
            const files=e.data.props.ed4Snapshot.saveFiles;
            for(const name of Object.keys(files))if(name.toUpperCase()==='SAVE/ED4_S001.DAT')delete files[name];
          }
        });
      }
    };
  });
  await register(page,{'GAME.BAT':bat('md SAVE')});
  await run(page);await key(page,'s','SAVE WRITTEN');await stop(page);
  await run(page);await key(page,'r','RESOURCE WRITTEN');
  await expect.poll(async()=>(await stored(page)).files[second]).toEqual(bytes('RESOURCE_CHANGED\r\n'));
  const first=await stored(page);
  await page.evaluate(()=>{(window as any).omitSlot=true;});
  await menu(page);await page.locator('#stop').click();
  await expect(page.locator('#status')).toContainText('게임을 종료하지 않았습니다');
  await expect(page.locator('#run-state')).toHaveText('실행 중');
  expect(await stored(page)).toEqual(first);
  await page.evaluate(()=>{(window as any).omitSlot=false;});
  await stop(page);
  expect((await stored(page)).files[second]).toEqual(bytes('RESOURCE_CHANGED\r\n'));
});
