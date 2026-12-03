import {it,expect} from 'vitest';
import {createButtonHaptics} from '../src/haptics';
it('haptic touch pulses are short, optional, rate limited and never keyboard/mouse feedback',()=>{
 let enabled=false,time=0;const pulses:number[]=[];const pulse=createButtonHaptics(()=>enabled,()=>({vibrate:n=>{pulses.push(n as number);return true;}}),()=>time);
 pulse('touch');enabled=true;pulse('mouse');pulse('');expect(pulses).toEqual([]);
 pulse('touch');pulse('touch');time=20;pulse('pen');time=70;pulse('pen');expect(pulses).toEqual([12,12]);enabled=false;time=200;pulse('touch');expect(pulses).toHaveLength(2);
});
it('unsupported, rejected and throwing vibration APIs are harmless',()=>{
 for(const host of [()=>({} as Navigator),()=>({vibrate:()=>false}),()=>({vibrate:()=>{throw Error('not supported');}}),()=>{throw Error('blocked');}])expect(()=>createButtonHaptics(()=>true,host)('touch')).not.toThrow();
});
