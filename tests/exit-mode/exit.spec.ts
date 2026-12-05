import { test, expect, chromium, type Page } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { register, run } from '../tent-save-fixture';
import { stop } from '../phase9-8i/helpers';
import { guest, original, baseline, latest } from './guest';

import {prepareNative,readWindowsMirror,allowTrialPermission,trialTitle} from './native-folder';
const native=process.env.ED4_EXIT_NATIVE==='1';
const root='/porting-pj/ed4-dev/';
const out=resolve(process.env.ED4_EXIT_RESULTS || 'artifacts/save-exit-hotfix',native?'exit-native':'exit-modes');
const version=process.env.ED4_EXIT_BUILD || 'current';
const cases=['launcher','guest','tab','window','wait5','wait15','wait35','switch-tab','switch-app','reload','back','crash','internal','external'];
const shell=promisify(execFile);
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function view(page:Page,k:string){
  const logs=page.locator('#logs');
  const previous=(await logs.textContent())||'';
  const count=(previous.match(/VIEW-END/g)||[]).length;
  await page.locator('#canvas').focus();await page.keyboard.press(k);
  await expect.poll(async()=>((await logs.textContent())?.match(/VIEW-END/g)||[]).length).toBeGreaterThan(count);
  const chunk=((await logs.textContent())||'').split('VIEW-BEGIN').at(-1)!;
  return Object.fromEntries([...chunk.matchAll(/DOS\|([A-Z0-9_.]+)=([^|\r\n]*)\|/g)].map(m=>[m[1],m[2]]));
}
async function disk(page:Page){
  return page.evaluate(async original=>{
    const req=<T>(r:IDBRequest<T>)=>new Promise<T>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    const db=await req(indexedDB.open('ed4-mobile-dev-v1'));
    const [save]=await req(db.transaction('saves').objectStore('saves').getAll());
    const pts=await req(db.transaction('recovery').objectStore('recovery').getAll());
    db.close();
    const raw={...save?.resources,...save?.files}, effective={...original};
    const removed=[...(save?.tombstones||[]),...(save?.resourceTombstones||[])];
    for(const p of removed) if(p.startsWith('SAVE/')) delete effective[p.slice(5)];
    for(const [p,b] of Object.entries(raw))if(p.startsWith('SAVE/'))effective[p.slice(5)]=new TextDecoder().decode(b as Uint8Array);
    let external:Record<string,string>|null=null;
    const game=await (await navigator.storage.getDirectory()).getDirectoryHandle('synthetic-game').catch(()=>null);
    const web=await game?.getDirectoryHandle('WEB_SAVE').catch(()=>null);
    if(web)for await(const sub of (web as any).values())if(sub.kind==='directory'){
      external={};for await(const f of sub.values())if(f.kind==='file'&&/\.(DAT|CFG|SAV)$/i.test(f.name))external![f.name.toUpperCase()]=await (await f.getFile()).text();
    }
    return {effective,removed,external,recovery:JSON.parse(JSON.stringify(pts,(_,v)=>v instanceof Uint8Array?[...v]:v))};
  },original);
}
function observe(page:Page, dialogs:string[], accept:boolean){
  page.on('dialog',d=>{dialogs.push(d.type()+' '+d.message());if(accept)void d.accept().catch(()=>{});});
}
async function gate(page:Page,stage:string){
 await page.evaluate(stage=>{
   const w=window as any;
   if(stage==='internal'){
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(...args:Parameters<typeof put>){
       const request=put.apply(this,args);
       if(this.name==='saves')request.addEventListener('success',()=>{
         // Keep this real readwrite transaction pending until the process dies.
         const hold=()=>{this.get('__synthetic_hold__').onsuccess=hold;};hold();w.exitStage='saves-put-before-commit';
       });return request;
     };
   }else if(stage==='external'){
     const open=FileSystemFileHandle.prototype.createWritable;
     FileSystemFileHandle.prototype.createWritable=async function(opts){
       const stream=await open.call(this,opts);
       if(/\.DAT$/i.test(this.name)){
         const close=stream.close.bind(stream);
         stream.close=async()=>{w.exitStage='external-write-before-close:'+this.name;await new Promise(()=>{});return close();};
       }return stream;
     };
   }
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
 },stage);
}
const matrix = cases.filter(n=>!process.env.ED4_EXIT_CASES || process.env.ED4_EXIT_CASES.split(',').includes(n));
for(const mode of matrix)for(const linked of native?[true]:[false,true]){
 test(version+' '+mode+' '+(linked?'linked':'internal'),async({request,baseURL})=>{
  expect((await request.post('/__release?app=ed4-dev&version='+version)).ok()).toBe(true);
  await mkdir(out,{recursive:true});
  const profile=await mkdtemp(resolve('artifacts','exit-'));
  const nativeRoot=native?await mkdtemp(resolve('artifacts','exit-save-')):undefined;
  const inspect=async(p:Page)=>{const state=await disk(p);if(nativeRoot)state.external=await readWindowsMirror(nativeRoot);return state;};
  const headed=native||['window','wait5','wait15','wait35','switch-tab','switch-app'].includes(mode);
  const open=()=>chromium.launchPersistentContext(profile,{channel:'chrome',headless:!headed,baseURL,
    viewport:{width:1080,height:720},args:['--disable-session-crashed-bubble','--window-size=1080,790',...(native?['--force-renderer-accessibility']:[])]});
  let ctx=await open(), page=await ctx.newPage();
  const start=async()=>{
    if(!nativeRoot){await run(page);return;}
    const title=trialTitle();await page.evaluate(t=>{document.title=t;},title);
    const permission=async()=>{
      for(let i=0;i<4;i++){
        await delay(900);
        if(await page.locator('#run-state').innerText()==='실행 중')return;
        const review=page.locator('#external-review[open]');
        if(await review.count()){
          (report.reviews??=[]).push(await review.innerText());
          await review.locator('[value=internal]').click();
          continue;
        }
        const buttons=await allowTrialPermission(title);
        console.log('Native permission UI',buttons.split(/\r?\n/).filter(s=>s.startsWith('button64=')).map(s=>Buffer.from(s.slice(9),'base64').toString('utf8')).filter(s=>/허용|방문|변경|계속|이번|방지|Allow|grant|permission|액세스|권한|폴더/.test(s)));
      }
    };
    await page.locator('#play').click();
    const monitor=async()=>{
      await permission();
      await expect(page.locator('#run-state')).toHaveText('실행 중',{timeout:12000});
      await expect(page.locator('#logs')).toContainText('ED4 TEST READY');
    };
    try{await monitor();}catch(error){
      console.log('Launch diagnostics',await page.locator('dialog[open]').allTextContents(),await page.locator('#status').textContent(),await page.locator('#logs').textContent().then(v=>v?.slice(-1000)));throw error;
    }
  };
  const dialogs:string[]=[], report:any={version,mode,linked};
  const rec=resolve(out,version+'-'+mode+'-'+(linked?'linked':'internal')+'.json');
  try {
   // One launcher window. A spare tab exists only for the single-tab close trial.
   for(const p of ctx.pages())if(p!==page)await p.close();
   observe(page,dialogs,false);
   const files:Record<string,Uint8Array>={'GAME.BAT':Buffer.from('@echo off\r\nTRIAL.COM\r\nRETURN.COM\r\n'),'TRIAL.COM':guest(),
     'RETURN.COM':Uint8Array.from([0xba,12,1,0xb4,9,0xcd,0x21,0xb8,0,0x4c,0xcd,0x21,...Buffer.from('GUEST-RETURNED\r\n$')])};
   for(const [name,val] of Object.entries(original))files['SAVE/'+name]=Buffer.from(val);
   await register(page,files,linked&&!nativeRoot);
   if(nativeRoot)await prepareNative(page,nativeRoot);
   await start();
   expect(await view(page,'b')).toEqual(baseline);await stop(page);
   if(linked)await expect.poll(async()=>(await inspect(page)).external).toEqual(baseline);
   report.nativeFolder=nativeRoot;report.before=await inspect(page);expect(report.before.effective).toEqual(baseline);
   expect(report.before.recovery.length).toBeGreaterThan(0);
   await page.goto('/__stats');await page.goto(root);await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
   report.build=await page.evaluate(async()=>(await (await fetch('./build-manifest.json')).json()).build.id);
   let other:Page|undefined;
   if(['switch-tab','tab','guest'].includes(mode)){other=await ctx.newPage();await other.goto('/__stats');await page.bringToFront();}
   await start();expect(await view(page,'v')).toEqual(baseline);
   dialogs.length=0;
   const title='ED4-EXIT-'+randomUUID();
   await page.evaluate(title=>{document.title=title;},title);
   if(['switch-tab','switch-app'].includes(mode)){
     for(const tab of other?[page,other]:[page]){
       const session=await ctx.newCDPSession(tab);
       // Release the same CDP session that enabled Playwright's synthetic focus.
       const driver=(tab as any)._connection.toImpl(tab).delegate._mainFrameSession._client;
       await driver.send('Emulation.setFocusEmulationEnabled',{enabled:false});
       const win=await session.send('Browser.getWindowForTarget');
       (report.windows??=[]).push(win.windowId);
     }
   }
   report.live=await view(page,'m');expect(report.live).toEqual(latest);
   const savedAt=Date.now();
   const crash=async()=>{
     const cdp=await ctx.newCDPSession(page),closed=ctx.waitForEvent('close');
     void cdp.send('Browser.crash').catch(()=>{});await closed;
   };
   const closeWindow=async()=>{
     const alive=ctx.waitForEvent('close',{timeout:16000});
     // Match the unique trial window only. CloseMainWindow sends WM_CLOSE.
     const result=await shell('powershell.exe',['-NoProfile','-NonInteractive','-Command',
       "$p=@(Get-Process -Name chrome | Where-Object {$_.MainWindowTitle -like '"+title+"*'}); if($p.Count -ne 1){throw 'trial window missing'}; $p[0].CloseMainWindow()"],{windowsHide:true});
     expect(result.stdout.trim()).toBe('True');await alive;
   };
   let reopen=false;
   if(mode==='launcher'){
     await stop(page);
     if(linked){
       report.atLauncherStop=await inspect(page);
       if(version==='current')expect(report.atLauncherStop.external).toEqual(latest);
       await expect.poll(async()=>{const s=await inspect(page);return JSON.stringify(Object.entries(s.external!).sort())===JSON.stringify(Object.entries(s.effective).sort());},{timeout:12000}).toBe(true);
     }
   }
   else if(mode==='guest'){
     await page.locator('#canvas').focus();await page.keyboard.press('q');
     await expect(page.locator('#logs')).toContainText('GUEST-RETURNED');
     if(version==='current')await expect(page.locator('#run-state')).toHaveText('종료됨');
     report.launcherAfterGuest=await page.locator('#run-state').innerText();
     report.afterGuest=await inspect(page);
     if(version==='current'){
       expect(report.afterGuest.effective).toEqual(latest);
       if(linked)expect(report.afterGuest.external).toEqual(latest);
     }
     await page.close({runBeforeUnload:true});await expect.poll(()=>page.isClosed()).toBe(true);
   }else if(mode==='tab'){
     await page.close({runBeforeUnload:true});await expect.poll(()=>page.isClosed()).toBe(true);
   }else if(mode==='reload'){await page.reload();}
   else if(mode==='back'){await page.goBack();expect(page.url()).toContain('/__stats');}
   else if(mode==='crash'){await crash();reopen=true;}
   else if(mode==='internal'||mode==='external'){
     if(mode==='external'&&!linked){
       await gate(page,'control');await expect.poll(async()=>(await disk(page)).effective).toMatchObject({'ED4_S002.DAT':'slot-overwritten'});
       report.stage='internal-commit-no-external-task';
     }else{
       await gate(page,mode);await expect.poll(()=>page.evaluate(()=>(window as any).exitStage)).toBeTruthy();
       report.stage=await page.evaluate(()=>(window as any).exitStage);
     }
     await crash();reopen=true;
   }else{
     if(mode.startsWith('wait'))await delay(Number(mode.slice(4))*1000);
     if(mode==='switch-tab'){
       await other!.evaluate(title=>{document.title=title;},title);
       await other!.bringToFront();await expect.poll(()=>page.evaluate(()=>document.hidden)).toBe(true);
       report.background=await page.evaluate(()=>({hidden:document.hidden,focus:document.hasFocus()}));
     }
     if(mode==='switch-app'){
       await page.bringToFront();await expect.poll(()=>page.evaluate(()=>document.hasFocus())).toBe(true);
       const app=spawn('powershell.exe',['-NoProfile','-STA','-File',resolve('tests/exit-mode/focus-app.ps1')],{windowsHide:true});
       const [msg]=await once(app.stdout!,'data');expect(String(msg).trim().toLowerCase()).toBe('foreground=true');
       report.nativeAppForeground=true;
       report.background=await page.evaluate(()=>({hidden:document.hidden,focus:document.hasFocus()}));
     }
     report.windowCloseRequestedMs=Date.now()-savedAt;
     await closeWindow();reopen=true;
   }
   report.elapsedMs=Date.now()-savedAt;
   if(nativeRoot)report.nativeAtExit=await readWindowsMirror(nativeRoot);
   if(reopen)ctx=await open();
   const next=await ctx.newPage();
   if(!page.isClosed()&&!reopen)await page.close();
   page=next;observe(page,dialogs,true);await page.goto(root);
   await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료',{timeout:20000});
   report.after=await inspect(page);
   await start();
   report.dosAfter=await view(page,'v');
   report.warnings=dialogs.filter(s=>s.includes('원본/모드 파일'));
   report.beforeunload=dialogs.filter(s=>s.startsWith('beforeunload')).length;
   expect(report.dosAfter).toEqual(report.after.effective);
   for(const pt of report.before.recovery)expect(report.after.recovery).toContainEqual(pt);
   report.verified=true;
  }finally{
    await writeFile(rec,JSON.stringify(report,null,2));
    await ctx.close().catch(()=>{});
    // Only this trial's newly allocated, closed browser profile is disposable.
    if(report.verified && dirname(profile)===resolve('artifacts') && /^exit-[A-Za-z0-9]{6}$/.test(basename(profile)))
      await rm(profile,{recursive:true,force:true,maxRetries:4});
  }
 });
}
