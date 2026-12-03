/** Optional feedback only: an unavailable/throwing browser API never owns input. */
export function createButtonHaptics(enabled:()=>boolean,host:()=>Pick<Navigator,'vibrate'>=()=>navigator,now=()=>performance.now()) {
 let last=-Infinity;
 return (pointerType:string)=>{
  if(pointerType!=='touch'&&pointerType!=='pen')return;
  try {
   const time=now();if(!enabled()||time-last<60)return;
   const target=host();if(typeof target.vibrate!=='function')return;
   last=time;target.vibrate(12);
  } catch { /* Haptics must not interrupt a keydown. */ }
 };
}
