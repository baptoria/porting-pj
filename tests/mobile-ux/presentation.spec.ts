import {test,expect,Page} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {folderFixture} from '../folder-fixture';
import {testProgram} from '../../scripts/test-program.mjs';
import {menu,stop} from '../phase9-8i/helpers';
const developer = process.env.ED4_TEST_DEVELOPER === '1';
const launcher = developer ? '/porting-pj/ed4-dev/' : '/porting-pj/ed4/';
const preferenceKey = developer ? 'ed4-dev:ed4-play-ui-v1' : 'ed4-play-ui-v1';
async function setup(page:Page,audio=false){
 page.on('dialog',d=>void d.accept());
 await page.addInitScript(()=>{
  const w=window as any;w.ux={acks:[],workers:0,pulses:[],keys:[],contexts:[]};
  const Native=Worker;window.Worker=class extends Native{constructor(u:string|URL,o?:WorkerOptions){super(u,o);if(String(u).includes('dos-worker'))w.ux.workers++;this.addEventListener('message',e=>{if(e.data?.name==='ed4-speed-response')w.ux.acks.push(e.data.props);});}postMessage(...args:any[]){if(String(args[0]?.name).includes('key'))w.ux.keys.push(args[0]);return super.postMessage(args[0],args[1]);}};
  const Audio=AudioContext;window.AudioContext=class extends Audio{constructor(o?:AudioContextOptions){super(o);w.ux.contexts.push(this);}};
  Object.defineProperty(navigator,'vibrate',{configurable:true,value:(n:number)=>{w.ux.pulses.push(n);return true;}});
 });
 await page.goto(launcher);await expect(page.locator('#offline')).toHaveText('오프라인 준비 완료');
 await page.locator('#simple-import').click();await page.locator('#simple-folder').setInputFiles(await folderFixture({'GAME.BAT':new TextEncoder().encode('TEST.COM\r\n'),'TEST.COM':audio?new Uint8Array(Buffer.from((await readFile('tests/fixtures/phase9-7-audio.b64','utf8')).trim(),'base64')):testProgram([],false)},'ux-fixture'));
 await expect(page.locator('#simple-import-dialog')).not.toBeVisible();await page.locator('#play').click();if(!audio)await expect(page.locator('#logs')).toContainText('ED4 TEST READY');await expect(page.locator('#speed-toggle')).toBeEnabled();
}
async function background(page:Page,hidden:boolean){await page.evaluate(h=>{Object.defineProperty(document,'hidden',{configurable:true,value:h});Object.defineProperty(document,'visibilityState',{configurable:true,value:h?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'));},hidden);}
async function accessible(page:Page){
 const fullscreen=page.locator('#fullscreen'),speed=page.locator('#speed-toggle');
 await fullscreen.scrollIntoViewIfNeeded();
 for(const button of [fullscreen,speed]){
  const box=await button.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await button.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return [[5,5],[r.width/2,r.height/2],[r.width-5,r.height-5]].every(([x,y])=>
    el.contains(document.elementFromPoint(r.left+x,r.top+y)));
  })).toBe(true);
 }
 const f=(await fullscreen.boundingBox())!,s=(await speed.boundingBox())!;
 expect(s.x-(f.x+f.width)).toBe(8);
 expect(s.y).toBe(f.y);
}
async function pointer(page:Page,selector:string,type:string,id:number){await page.locator(selector).dispatchEvent(type,{pointerId:id,pointerType:'touch',buttons:type==='pointerup'?0:1,...await page.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return {clientX:r.x+r.width/2,clientY:r.y+r.height/2};})});}

test('one adjacent button enters and exits actual fullscreen from the game screen',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await setup(page);
 const button=page.locator('#game-tools #fullscreen');
 await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);
 await expect(page.getByRole('button',{name:/전체화면|전체 화면/})).toHaveCount(1);
 await expect(button).toHaveAccessibleName('전체화면 진입');
 await expect(button.locator('.fullscreen-enter')).toBeVisible();
 await expect(button.locator('.fullscreen-exit')).toBeHidden();
 await accessible(page);
 await button.click();
 await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.id)).toBe('play-area');
 await expect(button).toHaveAccessibleName('전체화면 해제');
 await expect(button.locator('.fullscreen-exit')).toBeVisible();
 await expect(button.locator('.fullscreen-enter')).toBeHidden();
 await accessible(page);
 await button.click();
 await expect.poll(()=>page.evaluate(()=>document.fullscreenElement)).toBeNull();
 await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);
 await expect(button).toHaveAccessibleName('전체화면 진입');
 await expect(button.locator('.fullscreen-enter')).toBeVisible();
 await expect(page.locator('#speed-toggle')).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).ux.workers)).toBe(1);
 await stop(page);
});

test('external Fullscreen exit synchronizes CSS without changing native 2x',async({page})=>{
 await page.setViewportSize({width:832,height:384});await setup(page);await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');
 await page.locator('#fullscreen').click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.id)).toBe('play-area');await page.evaluate(()=>document.exitFullscreen());
 await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 복원');await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await accessible(page);await stop(page);
});
for(const viewport of [{width:832,height:384},{width:1440,height:900}])test(`background, portrait, restore and same-session speed ACK ${viewport.width}`,async({page},info)=>{
 await page.setViewportSize(viewport);await setup(page);await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');
 await page.locator('#fullscreen').click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
 await pointer(page,'#direction-pad .up','pointerdown',41);await pointer(page,'#confirm-key','pointerdown',42);await expect(page.locator('#touch-controls .pressed')).toHaveCount(2);
 await background(page,true);await expect(page.locator('#touch-controls .pressed')).toHaveCount(0);await page.evaluate(()=>document.exitFullscreen());
 await page.evaluate(async()=>{for(const a of (window as any).ux.contexts)await a.suspend();});
 await page.setViewportSize({width:384,height:832});await background(page,false);await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await expect(page.locator('#presentation-status')).toContainText('소리가 일시 중단');expect(await page.evaluate(()=>document.fullscreenElement)).toBeNull();await accessible(page);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 복원');
 await page.setViewportSize(viewport);await page.locator('#fullscreen').click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.id)).toBe('play-area');await expect.poll(()=>page.evaluate(()=>(window as any).ux.contexts.every((a:AudioContext)=>a.state==='running'))).toBe(true);
 await accessible(page);await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','false');await expect(page.locator('#speed-toggle')).toBeEnabled();await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');
 await menu(page);await accessible(page);await page.screenshot({path:info.outputPath('restored-menu.png')});
 const result=await page.evaluate(()=>{const u=(window as any).ux;return {workers:u.workers,acks:u.acks,keys:u.keys,audio:u.contexts.map((a:AudioContext)=>a.state)};});expect(result.workers).toBe(1);for(const key of [265,257])expect(result.keys.filter((e:any)=>e.props.key===key).map((e:any)=>e.props.pressed)).toEqual([true,false]);expect(new Set(result.acks.filter((a:any)=>a.ok).map((a:any)=>a.session)).size).toBe(1);await writeFile(info.outputPath('restoration.json'),JSON.stringify(result,null,2));
 await stop(page);await page.locator('#play').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','false');await stop(page);
});

test('denied fullscreen/orientation keeps CSS fallback, speed access and intentional close',async({page})=>{
 await setup(page);await page.evaluate(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('denied'));Object.defineProperty(screen.orientation,'lock',{configurable:true,value:()=>Promise.reject(Error('denied'))});});
 await page.locator('#fullscreen').click();await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 진입');expect(await page.evaluate(()=>document.fullscreenElement)).toBeNull();await accessible(page);
 await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await menu(page);await page.locator('#immersive-close').click();await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await accessible(page);await stop(page);
});

test('vertical order, bounds, old preferences, opt-in haptics, multitouch and reload',async({page},info)=>{
 await page.setViewportSize({width:832,height:384});await page.addInitScript((key:string)=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({buttonSize:90,buttonX:83,buttonY:77,swap:true,opacity:40}));},preferenceKey);await setup(page);await page.locator('#fullscreen').click();await menu(page);await page.locator('#play-ui-open').click();
 await expect(page.locator('#ui-button-layout')).toHaveValue('horizontal');await expect(page.locator('#ui-haptics')).not.toBeChecked();await expect(page.locator('#ui-buttonSize')).toHaveValue('90');await page.locator('#ui-button-layout').selectOption('vertical');await expect(page.locator('#ui-swap-label')).toContainText('상하');await page.locator('#ui-haptics').check();await page.screenshot({path:info.outputPath('control-settings.png')});await page.locator('#play-ui-close').click();await page.locator('#player-menu').click();
 await expect(page.locator('.action-pad')).toHaveCSS('flex-direction','column-reverse');const enter=(await page.locator('#confirm-key').boundingBox())!,esc=(await page.locator('#cancel-key').boundingBox())!;expect(enter.y).toBeLessThan(esc.y);expect(enter.x).toBe(esc.x);
 const group=(await page.locator('.action-pad').boundingBox())!;expect(group.x+group.width).toBeLessThanOrEqual(832);expect(group.y+group.height).toBeLessThanOrEqual(384);await page.screenshot({path:info.outputPath('vertical.png')});
 await pointer(page,'#confirm-key','pointerdown',1);await pointer(page,'#confirm-key','pointerdown',1);await page.waitForTimeout(80);await pointer(page,'#direction-pad .up','pointerdown',2);await pointer(page,'#direction-pad .right','pointermove',2);await expect(page.locator('#touch-controls .pressed')).toHaveCount(2);expect(await page.evaluate(()=>(window as any).ux.pulses)).toEqual([12,12]);
 await pointer(page,'#confirm-key','pointerup',1);await pointer(page,'#direction-pad .right','pointercancel',2);await expect(page.locator('#touch-controls .pressed')).toHaveCount(0);
 for(const kind of ['throw','absent']){await page.evaluate(k=>Object.defineProperty(navigator,'vibrate',{configurable:true,value:k==='throw'?()=>{throw Error('unsupported');}:undefined}),kind);await page.waitForTimeout(80);await pointer(page,'#cancel-key','pointerdown',3);await expect(page.locator('#cancel-key')).toHaveClass(/pressed/);await page.evaluate(()=>window.dispatchEvent(new Event('orientationchange')));await expect(page.locator('#touch-controls .pressed')).toHaveCount(0);}
 await stop(page);await page.reload();await page.locator('#launcher-controls').click();await expect(page.locator('#ui-button-layout')).toHaveValue('vertical');await expect(page.locator('#ui-buttonSize')).toHaveValue('90');await expect(page.locator('#ui-haptics')).toBeChecked();await page.locator('#play-ui-reset').click();await expect(page.locator('#ui-button-layout')).toHaveValue('horizontal');await expect(page.locator('#ui-haptics')).not.toBeChecked();
});
test('pending screen restoration cannot relock orientation or mutate a stopped session',async({page})=>{
 await setup(page);await page.evaluate(()=>{const w=window as any;w.ux.locks=0;HTMLElement.prototype.requestFullscreen=()=>new Promise<void>(r=>{w.finishRestore=r;});Object.defineProperty(screen.orientation,'lock',{configurable:true,value:async()=>{w.ux.locks++;}});});
 await page.locator('#fullscreen').click();await expect(page.locator('#fullscreen')).toBeDisabled();await stop(page);await page.evaluate(()=>(window as any).finishRestore());await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);expect(await page.evaluate(()=>(window as any).ux.locks)).toBe(0);await expect(page.locator('#fullscreen')).toBeHidden();
});
test('touch-emulated Chrome automatically restores CSS and native speed without fullscreen permission',async({browser},info)=>{
 const ctx=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true}),page=await ctx.newPage();await page.addInitScript(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('mobile permission denied'));});await setup(page);
 await page.locator('#speed-toggle').tap();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await background(page,true);if(await page.evaluate(()=>!!document.fullscreenElement))await page.evaluate(()=>document.exitFullscreen());
 await page.setViewportSize({width:390,height:844});await background(page,false);await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 진입');await accessible(page);await page.locator('#fullscreen').tap();await expect(page.locator('#fullscreen')).toBeEnabled();await page.setViewportSize({width:844,height:390});await accessible(page);await page.locator('#speed-toggle').tap();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','false');await page.locator('#speed-toggle').tap();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');
 await page.locator('#confirm-key').tap();await page.locator('#cancel-key').tap();await expect(page.locator('#touch-controls .pressed')).toHaveCount(0);expect(await page.evaluate(()=>(window as any).ux.pulses)).toEqual([]);expect(await page.evaluate(()=>(window as any).ux.workers)).toBe(1);await page.screenshot({path:info.outputPath('touch-restored.png')});await stop(page);await ctx.close();
});
test('restoring a manually paused game does not resume the guest or unlock speed',async({page})=>{
 await setup(page);await page.locator('#fullscreen').click();await menu(page);await page.locator('#pause').click();await expect(page.locator('#run-state')).toHaveText('일시 정지');await background(page,true);await page.evaluate(()=>document.exitFullscreen());await background(page,false);await page.locator('#fullscreen').click();await expect(page.locator('#run-state')).toHaveText('일시 정지');await expect(page.locator('#speed-toggle')).toBeDisabled();expect(await page.evaluate(()=>(window as any).ux.contexts.every((a:AudioContext)=>a.state==='suspended'))).toBe(true);await stop(page);
});
test('synthetic audio renders again after context suspension and manual screen restore',async({page},info)=>{
 await page.addInitScript(()=>{const w=window as any;w.outputSignal=0;const original=AudioContext.prototype.createGain;AudioContext.prototype.createGain=function(){const gain=original.call(this),tap=this.createScriptProcessor(1024,1,1);tap.onaudioprocess=e=>{for(const v of e.inputBuffer.getChannelData(0))if(Math.abs(v)>.01)w.outputSignal++;};gain.connect(tap);tap.connect(this.destination);return gain;};});
 await setup(page,true);await page.locator('#fullscreen').click();const playTone=async()=>{const before=await page.evaluate(()=>(window as any).outputSignal);await page.locator('#canvas').focus();await page.keyboard.press('p',{delay:100});await expect.poll(()=>page.evaluate(()=>(window as any).outputSignal)).toBeGreaterThan(before+1000);};
 await playTone();await background(page,true);await page.evaluate(async()=>{for(const a of (window as any).ux.contexts)await a.suspend();await document.exitFullscreen();});await background(page,false);await page.locator('#fullscreen').click();await playTone();expect(await page.evaluate(()=>(window as any).ux.workers)).toBe(1);await writeFile(info.outputPath('audio-resume.json'),JSON.stringify(await page.evaluate(()=>({signalSamples:(window as any).outputSignal,context:(window as any).ux.contexts.map((a:AudioContext)=>a.state)})),null,2));await stop(page);
});
test('return reconciles actual fullscreen even when its change event was missed',async({page})=>{
 await setup(page);await page.locator('#fullscreen').click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement?.id)).toBe('play-area');await background(page,true);
 await page.evaluate(async()=>{document.addEventListener('fullscreenchange',e=>e.stopImmediatePropagation(),{once:true,capture:true});await document.exitFullscreen();});
 await expect(page.locator('#play-area')).toHaveClass(/immersive/);await background(page,false);await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 복원');await accessible(page);await stop(page);
});


test('CSS-only immersive returns with the enter action and no automatic fullscreen request',async({page},info)=>{
 await page.setViewportSize({width:832,height:384});await setup(page);
 await page.evaluate(()=>{const w=window as any;w.fullscreenRequests=0;HTMLElement.prototype.requestFullscreen=()=>{w.fullscreenRequests++;return Promise.reject(Error('gesture denied'));};});
 await page.locator('#fullscreen').click();await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 진입');
 await menu(page);await page.locator('#play-ui-open').click();await page.locator('#ui-button-layout').selectOption('vertical');await page.locator('#ui-haptics').check();await page.locator('#play-fit').selectOption('fill');await page.locator('#play-ui-close').click();
 await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');
 await background(page,true);await page.evaluate(()=>document.querySelector('#play-area')!.classList.remove('immersive'));await page.setViewportSize({width:384,height:832});await background(page,false);
 await expect(page.locator('#play-area')).toHaveClass(/immersive/);await expect(page.locator('#play-area')).not.toHaveClass(/menu-open/);await expect(page.locator('#play-area')).toHaveAttribute('data-fit','fill');await expect(page.locator('#play-area')).toHaveAttribute('data-button-layout','vertical');await expect(page.locator('#play-area')).toHaveAttribute('data-haptics','true');await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 진입');await accessible(page);
 await page.screenshot({path:info.outputPath('automatic-css-portrait.png')});expect(await page.evaluate(()=>(window as any).fullscreenRequests)).toBe(1);await page.setViewportSize({width:832,height:384});await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','true');await page.locator('#speed-toggle').click();await expect(page.locator('#speed-toggle')).toHaveAttribute('aria-pressed','false');
 await stop(page);await background(page,true);await background(page,false);await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toBeHidden();
});

test('intentional immersive close is respected across app return',async({page})=>{
 await setup(page);await page.locator('#fullscreen').click();await menu(page);await page.locator('#immersive-close').click();await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);await background(page,true);await background(page,false);await expect(page.locator('#play-area')).not.toHaveClass(/immersive/);await expect(page.locator('#fullscreen')).toHaveAccessibleName('전체화면 진입');await accessible(page);await stop(page);
});
