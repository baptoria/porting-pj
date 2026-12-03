export async function enterLandscape(
  element: HTMLElement,
  notice: (message: string) => void,
  active:()=>boolean=()=>true,
) {
  try {
    if (!document.fullscreenElement) await element.requestFullscreen();
  } catch {
    if(active())notice('전체화면이 허용되지 않아 몰입 화면으로 표시합니다. 기기를 가로로 회전하세요.');
  }
  if(!active())return;
  try {
    const orientation = screen.orientation as ScreenOrientation & {lock?: (o: string) => Promise<void>};
    if (!orientation?.lock) throw Error();
    await orientation.lock('landscape');
  } catch {
    if(active())notice('방향 잠금을 사용할 수 없습니다. 기기를 가로로 회전하세요.');
  }
}

/** Presentation only. Never changes engine speed, pause state, saves, or sessions. */
export function installPlayPresentation(area:HTMLElement,hooks:{release:()=>void;layout:()=>void;resumeAudio?:()=>boolean|void;syncSpeed?:()=>void;audioState?:()=>string}) {
 const q=<T extends HTMLElement=HTMLElement>(s:string)=>area.querySelector<T>(s)!;
 const running=()=>document.body.classList.contains('running');
 let hadFullscreen=document.fullscreenElement===area,needsRestore=false,away=false,pending=false,epoch=0;
 let immersiveWanted=area.classList.contains('immersive'),fullscreenWanted=hadFullscreen;
 let lastNotice='';
 const closeMenu=()=>{area.classList.remove('menu-open');q('#player-menu').setAttribute('aria-expanded','false');};
 const unlock=()=>{try{screen.orientation?.unlock?.();}catch{/* Browser may not expose an orientation lock. */}};
 const refresh=()=>{
  // Only a lost, previously granted fullscreen needs a gesture; CSS-only play does not.
  const standalone=matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches;
  needsRestore=running()&&fullscreenWanted&&document.fullscreenElement!==area&&document.fullscreenEnabled!==false&&!standalone;
  area.dataset.browserFullscreen=String(document.fullscreenElement===area);
  area.dataset.orientation=screen.orientation?.type??(matchMedia('(orientation:portrait)').matches?'portrait':'landscape');
  q<HTMLButtonElement>('#screen-restore').hidden=!running()||(!needsRestore&&!pending);
  q<HTMLButtonElement>('#screen-restore').disabled=pending;
  q('#screen-restore').textContent=pending?'전체화면 복원 중':'전체화면 복원';
  q('#screen-restore').title='브라우저 전체화면과 가로 잠금을 요청합니다. 게임과 현재 배속은 유지됩니다.';
  hooks.layout();hooks.syncSpeed?.();
 };
 const enterCss=()=>{immersiveWanted=true;hooks.release();area.classList.add('immersive');};
 const audioNotice=()=>{
  const state=hooks.audioState?.();
  q('#presentation-status').textContent=state&&state!=='running'&&state!=='closed'?'소리가 일시 중단되어 있습니다. 플레이 메뉴의 소리 활성화 또는 일시 정지 상태를 확인하세요.':'';
 };
 async function restore(){
  if(pending||!running())return;
  const token=++epoch;pending=true;needsRestore=true;lastNotice='';closeMenu();enterCss();refresh();
  // Both requests begin in this user gesture. No programmatic resume on app focus.
  let requestedAudio=false,audioFailed=false;
  try{requestedAudio=hooks.resumeAudio?.()===true;}catch{audioFailed=true;lastNotice='소리를 활성화하지 못했습니다. 메뉴의 소리 활성화를 확인하세요.';}
  try{await enterLandscape(area,message=>{lastNotice=message;q('#rotate-notice').textContent=message;},()=>token===epoch&&running());}
  finally{
   if(token!==epoch){if(!running()&&document.fullscreenElement===area)void document.exitFullscreen().catch(()=>{});return;}
   const audioPending=audioFailed||(requestedAudio&&hooks.audioState?.()!=='running');
   if(audioPending)lastNotice='소리 재개가 아직 확인되지 않았습니다. 플레이 메뉴에서 소리를 활성화하세요.';
   pending=false;if(document.fullscreenElement===area)fullscreenWanted=true;audioNotice();refresh();
  }
 }
 function leave(){
  ++epoch;pending=false;needsRestore=false;hadFullscreen=false;immersiveWanted=false;fullscreenWanted=false;hooks.release();closeMenu();area.classList.remove('immersive');unlock();
  if(document.fullscreenElement===area)void document.exitFullscreen().catch(()=>{needsRestore=running();refresh();});
  refresh();
 }
 q('#screen-restore').onclick=()=>void restore();
 q('#fullscreen').onclick=()=>{if(document.fullscreenElement===area)leave();else void restore();};
 q('#immersive-close').onclick=leave;
 const syncFullscreen=()=>{
  const actual=document.fullscreenElement===area;
  if(actual&&running()){fullscreenWanted=true;enterCss();}
  else if(hadFullscreen){hooks.release();closeMenu();unlock();if(running()&&immersiveWanted)enterCss();}
  hadFullscreen=actual;refresh();
 };
 document.addEventListener('fullscreenchange',syncFullscreen);
 const back=()=>{
  if(document.hidden||!running())return;
  if(away){away=false;hooks.release();closeMenu();q('#virtual-keyboard').hidden=true;q('#keyboard-toggle').setAttribute('aria-expanded','false');if(immersiveWanted)enterCss();}
  syncFullscreen();audioNotice();
 };
 document.addEventListener('visibilitychange',()=>{
  hooks.release();if(document.hidden){away=running();if(away&&area.classList.contains('immersive'))immersiveWanted=true;closeMenu();q('#virtual-keyboard').hidden=true;q('#keyboard-toggle').setAttribute('aria-expanded','false');}else back();
 });
 window.addEventListener('blur',()=>{if(running()){away=true;if(area.classList.contains('immersive'))immersiveWanted=true;}hooks.release();});
 window.addEventListener('focus',back);
 window.addEventListener('pageshow',back);
 const rotate=()=>{hooks.release();refresh();};
 screen.orientation?.addEventListener('change',rotate);window.addEventListener('orientationchange',rotate);
 window.addEventListener('resize',()=>refresh());window.visualViewport?.addEventListener('resize',()=>refresh());
 refresh();
 return {
  started:()=>{if(matchMedia('(pointer:coarse)').matches)enterCss();refresh();},
  stopped:()=>{away=false;leave();q('#presentation-status').textContent='';},
  snapshot:()=>({browserFullscreen:document.fullscreenElement===area,cssImmersive:area.classList.contains('immersive'),immersiveWanted,fullscreenWanted,orientation:area.dataset.orientation,visibility:document.visibilityState,needsRestore,pending,audioState:hooks.audioState?.()??'unknown',notice:lastNotice}),
 };
}
