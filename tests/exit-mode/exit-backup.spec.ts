import {chromium, expect, test} from '@playwright/test';
import {mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import {bat,key,register,run,slot,stored} from '../tent-save-fixture';
import {menu} from '../phase9-8i/helpers';
import {appName} from '../external-save/fixture';
import {prepareNative,readWindowsMirror} from './native-folder';

for(const action of ['retry','leave','slow-readback','timeout-leave'] as const){
  test('final backup '+action,async({baseURL,request},info)=>{
    await request.post('/__release?app='+appName+'&version=current');
    const stalled=action==='slow-readback'||action==='timeout-leave';
    const native=process.env.ED4_EXIT_NATIVE==='1';
    const browser=await chromium.launch({channel:'chrome',headless:!native,args:native?['--force-renderer-accessibility']:[]});
    try{
      const page=await browser.newPage({baseURL});
      const dir=native?await mkdtemp(resolve('artifacts','exit-save-')):undefined;
      await register(page,{'GAME.BAT':bat('md SAVE'),[slot]:Buffer.from('original')},!native);
      if(dir)await prepareNative(page,dir);
      await run(page);

      await page.evaluate(mode=>{
        const w=window as any, proto=FileSystemFileHandle.prototype;
        let closed=false;
        w.exitWrites=0;w.exitFault=true;
        const open=proto.createWritable, get=proto.getFile;
        proto.createWritable=async function(opts){
          const stream=await open.call(this,opts);
          if(this.name.toUpperCase()!=='ED4_S001.DAT')return stream;
          w.exitWrites++;
          const close=stream.close.bind(stream);
          stream.close=async()=>{
            if(mode!=='slow-readback'&&w.exitFault){
              await stream.abort();throw new DOMException('synthetic disk full','QuotaExceededError');
            }
            await close();closed=true;
          };
          return stream;
        };
        proto.getFile=async function(){
          if(closed && w.exitFault && mode==='slow-readback' && this.name.toUpperCase()==='ED4_S001.DAT'){
            w.readbackStarted=true;
            await new Promise<void>(ok=>{w.releaseRead=()=>{w.exitFault=false;ok();};});
          }
          return get.call(this);
        };
      },stalled?'slow-readback':action);
      await key(page,'s','SAVE WRITTEN');await key(page,'r','RESOURCE WRITTEN');
      await menu(page);await page.locator('#stop').click();
      const panel=page.locator('#exit-backup');
      await expect(panel).toBeVisible();
      expect((await stored(page)).files[slot]).toEqual([...Buffer.from('ED4_SAVE_OK!\r\n')]);
      if(stalled){
        await expect.poll(()=>page.evaluate(()=>(window as any).readbackStarted)).toBe(true);
        if(dir)expect((await readWindowsMirror(dir))['ED4_S001.DAT']).toBe('RESOURCE_CHANGED\r\n');
        await expect(panel.locator('[role=status]')).toContainText('시간 초과',{timeout:17000});
        if(action==='timeout-leave'){
          await panel.locator('[value=leave]').click();
        }else{
          await panel.locator('[value=retry]').click();
          expect(await page.evaluate(()=>(window as any).exitWrites)).toBe(1);
          await expect(panel.locator('[role=status]')).toContainText('검증');
          await page.evaluate(()=>(window as any).releaseRead());
        }
      }else{
        await expect(panel.locator('[role=status]')).toContainText('QuotaExceededError');
        if(dir){
          const files=await readWindowsMirror(dir);
          expect(files['ED4_S000.DAT']).toBe('ED4_SAVE_OK!\r\n');
          expect(files['ED4_S001.DAT']).toBe('');
        }
        if(action==='retry')await page.evaluate(()=>{(window as any).exitFault=false;});
        await panel.locator('[value='+action+']').click();
      }
      await expect(page.locator('#run-state')).toHaveText('종료됨');
      const status=await page.locator('#status').innerText();
      expect(status).toContain('내부 저장 완료');
      expect(status).toContain(action==='timeout-leave'?'완료 미확인':action==='leave'?'보류':'외부 백업 완료');
      const bytes=(await stored(page)).files['SAVE/ED4_S001.DAT'];
      expect(bytes).toEqual([...Buffer.from('RESOURCE_CHANGED\r\n')]);
      const files=dir?await readWindowsMirror(dir):undefined;
      if(files)expect(files['ED4_S001.DAT']).toBe(action==='leave'?'':'RESOURCE_CHANGED\r\n');
      if(action==='timeout-leave')await page.evaluate(()=>(window as any).releaseRead());
      await info.attach('outcome',{body:JSON.stringify({status,files,writes:await page.evaluate(()=>(window as any).exitWrites)})});
    }finally{await browser.close();}
  });
}

for(const engine of ['phase9-8k','phase9-7','stable']){
  test('outer batch return only in '+engine,async({page,request})=>{
    await request.post('/__release?app='+appName+'&version=current');
    await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nmd SAVE\r\ncall CHILD.BAT\r\nTEST.COM\r\n'),
      'CHILD.BAT':Buffer.from('@echo off\r\necho ED4RETURN_NOT_THIS_SESSION\r\nTEST.COM\r\n')});
    await page.locator('#play-engine').selectOption(engine,{force:true});
    await run(page);
    await page.locator('#canvas').focus();await page.keyboard.press('q');
    await expect.poll(async()=>((await page.locator('#logs').textContent())?.match(/ED4 TEST READY/g)??[]).length).toBe(2);
    await expect(page.locator('#run-state')).toHaveText('실행 중');
    await key(page,'s','SAVE WRITTEN');
    await page.keyboard.press('q');
    await expect(page.locator('#run-state')).toHaveText('종료됨');
    expect((await stored(page)).files[slot]).toEqual([...Buffer.from('ED4_SAVE_OK!\r\n')]);
  });
}

test('direct COM return keeps the filesystem after an internal commit failure',async({page,request})=>{
  await request.post('/__release?app='+appName+'&version=current');
  await register(page,{'SAVE/ED4_S000.DAT':Buffer.from('base')});
  await run(page);await key(page,'s','SAVE WRITTEN');
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args:Parameters<typeof put>){
      if(this.name==='saves' && !(window as any).allowCommit)
        throw new DOMException('trial full','QuotaExceededError');
      return put.apply(this,args);
    };
  });
  await page.keyboard.press('q');
  await expect(page.locator('#status')).toContainText('게임을 종료하지 않았습니다');
  await expect(page.locator('#run-state')).toHaveText('실행 중');
  await page.evaluate(()=>{(window as any).allowCommit=true;});
  await menu(page);await page.locator('#stop').click();
  await expect(page.locator('#run-state')).toHaveText('종료됨');
  expect((await stored(page)).files[slot]).toEqual([...Buffer.from('ED4_SAVE_OK!\r\n')]);
});
test('return during startup commits even without the first input or a visible prompt',async({page,request})=>{
  await request.post('/__release?app='+appName+'&version=current');
  await register(page,{'GAME.BAT':Buffer.from('@echo off\r\necho fast> SAVE\\ED4_S000.DAT\r\n'),[slot]:Buffer.from('base')});
  await page.locator('#play').click();
  await expect(page.locator('#run-state')).toHaveText('종료됨');
  expect(Buffer.from((await stored(page)).files[slot]).toString().trim()).toBe('fast');
});
