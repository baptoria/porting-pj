import {test,expect,chromium} from '@playwright/test';
import {mkdtemp,appendFile,readdir,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {loadGuest} from './load-guest';
import {register,run} from '../tent-save-fixture';
import {stop} from '../phase9-8i/helpers';
import {prepareNative} from '../exit-mode/native-folder';
const out='artifacts/immediate-save/';
const version=process.env.ED4_IM_BUILD||'current';
for(const count of [1,10,40])test('timing '+version+' '+count,async({baseURL,request})=>{
 test.setTimeout(540000);
 await request.post('/__release?app=ed4-dev&version='+version);
 const browser=await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']});
 const dir=await mkdtemp(resolve(out,'perf-folder-'));
 try{
 const page=await browser.newPage({baseURL});
 await page.addInitScript(()=>{
   const w=window as any;w.commits=[];w.events=[];w.pack=[];w.frames=0;w.full=0;w.audio=0;
   w.raf=0;w.maxGap=0;let last=performance.now();
   function frame(at:number){w.raf++;w.maxGap=Math.max(w.maxGap,at-last);last=at;requestAnimationFrame(frame);}requestAnimationFrame(frame);
   const native=Worker;window.Worker=class extends native{constructor(url:string|URL,opts?:WorkerOptions){super(url,opts);this.addEventListener('message',e=>{
     const {name,props}=e.data;
     if(name==='ed4-save-closed')w.events.push({at:performance.timeOrigin+performance.now(),end:props.lastOperation,files:Object.keys(props.files).length});
     if(name==='ws-update-lines')w.frames++;
     if(name==='ed4-supply-stats')w.audio=props.frames;
     if(name==='ws-persist')w.full++;
   });}
   postMessage(message:any,transfer?:any){if(message?.name==='wc-pack-fs-to-bundle')w.pack.push(performance.timeOrigin+performance.now());super.postMessage(message,transfer);}
   };
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){
     const r=put.apply(this,args);
     if(this.name==='saves'){
       const files=args[0].files, names=Object.keys(files).filter(k=>/S\d{3}\.DAT$/.test(k)).sort();
       const mark=names.length&&files[names[names.length-1]][0];
       this.transaction.addEventListener('complete',()=>{w.commits.push({at:performance.timeOrigin+performance.now(),mark,count:names.length});});
     }return r;
   };
 });
 const load=loadGuest(count);
 await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nBENCH.COM\r\n'),'BENCH.COM':load.com,'SAVE/SEED.DAT':Buffer.from('seed')});
 await prepareNative(page,dir);
 await run(page);
 const sub=(await readdir(join(dir,'WEB_SAVE'),{withFileTypes:true})).find(d=>d.isDirectory())!.name;
 const worker=page.workers().find(w=>w.url().includes('dos-worker-save'))!;
 await worker.evaluate(`{const fs=runtime.FS,close=fs.close,write=fs.write,written=new WeakSet();fs.write=function(s,...args){const n=write.call(this,s,...args);if(n)written.add(s);return n;};fs.close=function(s){const name=s.path,hit=written.has(s)&&/S[0-9]{3}\\.DAT$/i.test(name);const result=close.call(this,s);if(hit && name.toUpperCase().endsWith('/${load.paths.at(-1)}'))console.log('LOAD-CLOSE',performance.timeOrigin+performance.now());return result;}}`);
 const metrics=await page.context().newCDPSession(page);await metrics.send('Performance.enable');
 const browserCDP=await browser.newBrowserCDPSession();
 async function sample(){
   const mem=Object.fromEntries((await metrics.send('Performance.getMetrics')).metrics.map(v=>[v.name,v.value]));
   const cpu=(await browserCDP.send('SystemInfo.getProcessInfo')).processInfo.reduce((sum,p)=>sum+p.cpuTime,0);
   return page.evaluate(v=>{const w=window as any;return {...v,at:performance.now(),frames:w.frames,raf:w.raf,audio:w.audio,full:w.full,events:w.events.length,maxGap:w.maxGap};},{cpu,heap:mem.JSHeapUsedSize});
 }
 for(const speed of [1,2]){
   if(speed===2){await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');}
   await page.evaluate(()=>{(window as any).maxGap=0;});
   const idleStart=await sample();await page.waitForTimeout(2000);const idleEnd=await sample();
   for(let i=0;i<3;i++){
     const odd=(speed===1?i%2===1:i%2===0),mark=odd?67:35;
     await page.evaluate(()=>{const w=window as any;w.commits=[];w.events=[];w.pack=[];w.maxGap=0;performance.clearMeasures('ed4-r1-backup');});
     const first=await sample(),signal=page.waitForEvent('console',{predicate:m=>m.text().startsWith('LOAD-CLOSE')});
     await page.locator('#canvas').focus();await page.keyboard.press(odd?'y':'x');
     const closeAt=Number((await signal).text().split(' ').at(-1));
     await page.waitForTimeout(2000);const after2s=await sample();
     await page.waitForFunction(({mark,count})=>(window as any).commits.some((x:any)=>x.mark===mark&&x.count===count),{mark,count},{timeout:45000});
     const commit=await page.evaluate(({mark,count})=>(window as any).commits.find((x:any)=>x.mark===mark&&x.count===count),{mark,count});
     await page.waitForFunction(at=>performance.getEntriesByName('ed4-r1-backup').some(e=>e.startTime+performance.timeOrigin+e.duration>=at),commit.at,{timeout:90000}).catch(async e=>{
       console.log('Mirror status:',await page.locator('#external-state').textContent());throw e;
     });
     const observations=await page.evaluate(()=>({events:(window as any).events,pack:(window as any).pack,mirrors:performance.getEntriesByName('ed4-r1-backup').map(e=>performance.timeOrigin+e.startTime+e.duration)}));
     for(const [j,path] of load.paths.entries()){
       const actual=await readFile(join(dir,'WEB_SAVE',sub,path));
       expect(actual.length).toBe(load.sizes[j]);
       const wrong=actual.findIndex((b,k)=>{const n=k%8192;return b!==(n===0?mark:((n*71+(n>>3))&255));});
       expect(wrong).toBe(-1);
     }
     const ended=await sample();
     await appendFile(out+'timed-performance-'+version+'.jsonl',JSON.stringify({version,count,speed,i,closeAt,commit:commit.at,observations,idleStart,idleEnd,first,after2s,ended})+'\n');
   }
 }
 await stop(page);await run(page);await page.locator('#canvas').focus();await page.keyboard.press('z');
 await expect(page.locator('#logs')).toContainText('BYTE-PASS',{timeout:20000});await stop(page);
 }finally{await browser.close();}
});
