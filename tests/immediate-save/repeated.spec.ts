import {test,expect,chromium} from '@playwright/test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {appendFile} from 'node:fs/promises';
import {loadGuest} from './load-guest';
import {register,run} from '../tent-save-fixture';
const exec=promisify(execFile);
for(const version of ['priorImmediate','current'])test('isolated repeated writes '+version,async({request,baseURL})=>{
 await request.post('/__release?app=ed4-dev&version='+version);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const cdp=await browser.newBrowserCDPSession(),p=await browser.newPage({baseURL});
   await p.addInitScript(()=>{
     const w=window as any,Base=AudioWorkletNode;
     window.AudioWorkletNode=class extends Base{
       constructor(...args:ConstructorParameters<typeof Base>){super(...args);this.port.addEventListener('message',e=>{if(e.data.kind==='stats')w.render=e.data.stats;});}
     };
     w.frames=0;const frame=()=>{w.frames++;requestAnimationFrame(frame);};requestAnimationFrame(frame);
     w.puts=0;const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(...args){if(this.name==='saves')w.puts++;return put.apply(this,args);};
   });
   const l=loadGuest(40);
   await register(p,{'GAME.BAT':Buffer.from('@echo off\r\nBENCH.COM\r\n'),'BENCH.COM':l.com,'SAVE/SEED.DAT':Buffer.from('x')});
   await run(p);
   const sample=async()=>{
     const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
     const {stdout}=await exec('python',['tests/immediate-save/private-bytes.py',...processInfo.map(x=>String(x.id))],{windowsHide:true});
     return p.evaluate(s=>{const w=window as any;return {...s,at:performance.now(),frames:w.frames,puts:w.puts,underruns:w.render.underruns,gap:w.render.gapSeconds,rate:w.render.rate};},
       {cpu:processInfo.reduce((n,x)=>n+x.cpuTime,0),memory:Number(stdout)});
   };
   for(const speed of [1,2]){
     if(speed===2)await p.locator('#speed-toggle').click();
     await p.waitForFunction(rate=>(window as any).render?.rate===rate,speed);await p.waitForTimeout(500);
     for(let i=0;i<3;i++){
       const idleStart=await sample();await p.waitForTimeout(800);const idleEnd=await sample();
       const begin=await sample();
       for(const k of ['x','x','y','y']){
         const n=await p.locator('#logs').evaluate(e=>e.textContent!.split('ALL-CLOSED').length);
         await p.locator('#canvas').focus();await p.keyboard.press(k);
         await p.waitForFunction(n=>document.querySelector('#logs')!.textContent!.split('ALL-CLOSED').length>n,n);
         if(version==='current')await expect(p.locator('#internal-save-state')).toHaveText('저장 완료');
       }
       await p.waitForTimeout(800);const end=await sample();
       if(version==='current')expect(end.puts-begin.puts).toBe(2);
       expect(end.rate).toBe(speed);
       await appendFile('artifacts/immediate-save/repeated-final.jsonl',JSON.stringify({version,speed,i,idleStart,idleEnd,begin,end})+'\n');
     }
   }
 }finally{await browser.close();}
});
