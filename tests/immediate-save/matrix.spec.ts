import {test,expect,chromium,type Page} from '@playwright/test';
import {mkdtemp,appendFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {guest,original,baseline} from '../exit-mode/guest';
import {register,stored} from '../tent-save-fixture';
import {prepareNative,readWindowsMirror,allowTrialPermission,trialTitle} from '../exit-mode/native-folder';
const sleep=(ms:number)=>new Promise(ok=>setTimeout(ok,ms));
const out='artifacts/immediate-save/';
const root='/porting-pj/ed4-dev/';
async function inventory(page:Page) {
 const count=((await page.locator('#logs').textContent())||'').split('VIEW-END').length;
 await page.locator('#canvas').focus();await page.keyboard.press('v');
 await page.waitForFunction(n=>(document.querySelector('#logs')!.textContent||'').split('VIEW-END').length>n,count);
 const chunk=((await page.locator('#logs').textContent())||'').split('VIEW-BEGIN').at(-1)!;
 if(!chunk.includes('DOS|'))console.log('DOS inventory',chunk);
 return Object.fromEntries([...chunk.matchAll(/DOS\|([A-Z0-9_.]+)=([^|\r\n]*)\|/g)].map(m=>[m[1],m[2]]));
}
const modes=(process.env.ED4_IM_MODES||'tab,crash,reload,back,window,switch-tab,switch-app').split(',');
const waits=(process.env.ED4_IM_TIMES||'0,100,250,500,1000,2000,5000,done,0,done').split(',');
const version=process.env.ED4_IM_BUILD||'current';
const linked=process.env.ED4_IM_LINK==='1';
for(const mode of modes)for(const [trial,wait] of waits.entries())test([version,linked,mode,wait,trial].join(' '),async({baseURL,request})=>{
 test.setTimeout(1800000);
 await request.post('/__release?app=ed4-dev&version='+version);
 const profile=await mkdtemp(resolve(out,'chrome-')), native=linked?await mkdtemp(resolve(out,'windows-')):undefined;
 const open=()=>chromium.launchPersistentContext(profile,{channel:'chrome',headless:!linked && modes.every(m=>['tab','crash','reload','back'].includes(m)),baseURL,viewport:{width:1000,height:700},
 args:['--disable-session-crashed-bubble','--force-renderer-accessibility']});
 const helper=spawn('python',['-u','tests/immediate-save/window.py'],{windowsHide:true});
 const ready=once(helper.stdout,'data');
 let ctx=await open(),page=ctx.pages()[0];
 const title=trialTitle();
 let trialPid=0;
 async function win(action:string){
   const reply=once(helper.stdout,'data');helper.stdin.write(action+' '+trialPid+'\n');expect(String((await reply)[0]).trim()).toBe('ok');
 }
 async function launch(){
   await page.bringToFront();await page.evaluate(t=>document.title=t,title);
   await page.locator('#play').click();
   if(linked){
     for(let i=0;i<6;i++){
       if(await page.locator('#run-state').innerText()==='실행 중')break;
       const review=page.locator('#external-review[open]');
       if(await review.count())await review.locator('button[value=internal]').click();
       if(await page.locator('#run-state').innerText()==='실행 중')break;
       await sleep(450);
       if(await page.locator('#run-state').innerText()!=='실행 중')await allowTrialPermission(title).catch(error=>{if(!String(error).includes('Expected one synthetic trial window'))throw error;});
     }
   }
   await expect(page.locator('#logs')).toContainText('ED4 TEST READY',{timeout:12000});
 }
 const currentFiles=async()=>{
   const save=await stored(page),files:Record<string,string>={...original};
   for(const path of save.deleted||[])delete files[path.slice(5)];
   for(const [path,b] of Object.entries(save.files))if(path.startsWith('SAVE/'))files[path.slice(5)]=Buffer.from(b as number[]).toString();
   return files;
 };
 async function reopen(){
   if(page.isClosed()){page=await ctx.newPage();}
   page.removeAllListeners('dialog');page.on('dialog',d=>void d.accept().catch(()=>{}));
   await page.goto('/__stats');await page.goto(root);
   await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
 }
 try{
   expect(String((await ready)[0]).trim()).toBe('ready');
   await register(page,{'GAME.BAT':Buffer.from('@echo off\r\nTRIAL.COM\r\n'),'TRIAL.COM':guest(),
     ...Object.fromEntries(Object.entries(original).map(([k,v])=>['SAVE/'+k,Buffer.from(v)]))});
   if(native)await prepareNative(page,native);
   const build=await page.evaluate(async()=>(await (await fetch('./build-manifest.json')).json()).build.id);
   await launch(); await page.locator('#canvas').focus(); await page.keyboard.press('b');await expect(page.locator('#logs')).toContainText('previous-overwrite');await page.keyboard.press('x');await expect(page.locator('#logs')).toContainText('first-complete');
   const {menu}=await import('../phase9-8i/helpers');
   const stop=async(p:Page)=>{
     await menu(p);await p.locator('#stop').click();
     try{await expect(p.locator('#run-state')).toHaveText('종료됨',{timeout:18000});}
     catch(e){console.log('Stop state:',await p.locator('#status').textContent(),await p.locator('dialog[open]').allTextContents());throw e;}
   };
   await stop(page);
   const points=()=>page.evaluate(async()=>{
     const req=<T>(r:IDBRequest<T>)=>new Promise<T>((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
     const db=await req(indexedDB.open('ed4-mobile-dev-v1'));
     try{return (await req(db.transaction('recovery').objectStore('recovery').getAll())).map(x=>JSON.stringify(x));}finally{db.close();}
   });
   const recovery=await points();expect(recovery.length).toBeGreaterThan(0);
   const before='first-complete';
   {
     await reopen();await launch();
     expect(await inventory(page)).toEqual({...baseline,'SLOT.DAT':before});
     const worker=page.workers().find(w=>w.url().includes('dos-worker-save'))!;
     // Observe the guest's real writable close, before the launcher's next worker task.
     await worker.evaluate(`{const fs=runtime.FS,close=fs.close,write=fs.write,written=new WeakSet();fs.write=function(s,...args){const n=write.call(this,s,...args);if(n)written.add(s);return n;};fs.close=function(s){const hit=written.has(s)&&s.path.toUpperCase().endsWith('/SLOT.DAT');const result=close.call(this,s);if(hit)console.log('ED4-TRIAL-CLOSE',performance.timeOrigin+performance.now());return result;}}`);
     await page.bringToFront();
     const cdp=await ctx.newCDPSession(page);
     trialPid=(ctx as any)._connection.toImpl(ctx)._browser.options.browserProcess.process.pid;
     const other=['switch-tab','switch-app','tab'].includes(mode)?await ctx.newPage():undefined;
     if(other){await other.goto('/__stats');await page.bringToFront();}
     if(mode.startsWith('switch'))for(const target of other?[page,other]:[page])
       await (target as any)._connection.toImpl(target).delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled',{enabled:false});
     await page.locator('#canvas').focus();
     const requestClose=page.waitForEvent('console',{predicate:m=>m.text().startsWith('ED4-TRIAL-CLOSE')});
     const next=before==='first-complete'?'second-complete':'first-complete';
     const key=page.keyboard.press(next==='first-complete'?'x':'y').catch(()=>{});
     const closeAt=Number((await requestClose).text().split(' ').at(-1));
     if(wait==='done')await page.waitForFunction(()=>document.querySelector('#internal-save-state')?.textContent==='저장 완료');
     else {const left=closeAt+Number(wait)-Date.now();if(left>0)await sleep(left);}
     const requestedMs=Date.now()-closeAt;
     let newBrowser=false, browserLostFocus:boolean|undefined;
     if(mode==='crash'||mode==='window'){
       const closed=ctx.waitForEvent('close');
       if(mode==='crash')void cdp.send('Browser.crash').catch(()=>{});else await win('close');
       await closed;newBrowser=true;
     }else if(mode==='tab'){await page.close({runBeforeUnload:false});}
     else if(mode==='reload'){await page.reload();}
     else if(mode==='back'){await page.goBack();expect(page.url()).toContain('/__stats');}
     else {
       if(mode==='switch-tab'){await other!.bringToFront();await expect.poll(()=>page.evaluate(()=>document.hidden)).toBe(true);}
       else {await win('app');browserLostFocus=await page.evaluate(()=>!document.hasFocus());}
       await page.close();
     }
     await key;
     const external=native?await readWindowsMirror(native):null;
     if(newBrowser){ctx=await open();page=await ctx.newPage();for(const spare of ctx.pages())if(spare!==page)await spare.close();}
     if(other&&!other.isClosed()&&page.isClosed())page=other;
     await reopen();
     expect(await points()).toEqual(expect.arrayContaining(recovery));
     const idb=await currentFiles(),latest=idb['SLOT.DAT']===next;
     expect(idb).toEqual({...baseline,'SLOT.DAT':latest?next:before});
     if(external){expect([next,before]).toContain(external['SLOT.DAT']);expect(external).toEqual({...baseline,'SLOT.DAT':external['SLOT.DAT']});}
     await launch();expect(await inventory(page)).toEqual(idb);
     await appendFile(out+'timed-matrix-'+version+'-'+linked+'.jsonl',JSON.stringify({independent:true,build,mode,wait,trial,requestedMs,latest,browserLostFocus,externalLatest:external?external['SLOT.DAT']===next:null,dos:true})+'\n');
     if(wait==='done')expect(latest).toBe(true);

     if(other&&other!==page&&!other.isClosed())await other.close();
   }
 }finally{helper.stdin.end();await ctx.close().catch(()=>{});}
});
