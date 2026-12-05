// CC0. INT 21h create/write/close; V reopens each slot, compares every byte
// against the generated pattern with REPE CMPSB, then checks for exact EOF.
export function loadGuest(count:number) {
 const sizes=Array.from({length:count},(_,i)=>i===count-1?379176:i%2?2880:3800);
 const paths=sizes.map((_,i)=>'S'+String(i).padStart(3,'0')+'.DAT');
 const b:number[]=[],labels=new Map<string,number>(),refs:{at:number,key:string,relative:boolean}[]=[];
 const emit=(...n:number[])=>{b.push(...n);};
 const word=(v:number)=>emit(v&255,(v>>8)&255);
 const label=(s:string)=>labels.set(s,b.length);
 const ref=(key:string,relative=false)=>{refs.push({at:b.length,key,relative});word(0);};
 const jump=(name:string)=>{emit(0xe9);ref(name,true);};
 const dx=(s:string)=>{emit(0xba);ref(s);};
 const dos=(v:number)=>emit(0xb4,v,0xcd,0x21);
 const print=(s:string)=>{dx(s);dos(9);};
 const failOn=(inverse:number)=>{emit(inverse,3);jump('fail');};
 dx('save');dos(0x3b); print('ready');label('loop');emit(0x30,0xe4,0xcd,0x16,0x0c,0x20);
 for(const c of ['x','y','v','z']){emit(0x3c,c.charCodeAt(0),0x75,3);jump(c);}
 jump('loop');
 for(const c of ['x','y','v','z']){
   label(c);emit(0xc6,0x06);ref('buffer');emit(c==='y'||c==='z'?67:35);
   jump(c==='v'||c==='z'?'verify':'write');
 }
 for(const read of [false,true]){
   label(read?'verify':'write');
   for(const [i,size] of sizes.entries()){
     dx(paths[i]);emit(0x31,0xc9,0xb8,0,read?0x3d:0x3c,0xcd,0x21);failOn(0x73);emit(0x89,0xc3);
     for(let left=size;left>0;left-=8192){
       const n=Math.min(8192,left);dx(read?'scratch':'buffer');emit(0xb9);word(n);dos(read?0x3f:0x40);
       failOn(0x73);emit(0x39,0xc8);failOn(0x74);
       if(read){emit(0xbe);ref('buffer');emit(0xbf);ref('scratch');emit(0xf3,0xa6);failOn(0x74);}
     }
     if(read){dx('scratch');emit(0xb9,1,0);dos(0x3f);emit(0x85,0xc0);failOn(0x74);}
     dos(0x3e);failOn(0x73);
   }
   print(read?'pass':'written');jump('loop');
 }
 label('fail');print('failure');jump('loop');
 for(const [name,text] of [...paths.map(s=>[s,s+'\0']),['save','SAVE\0'],['ready','ED4 TEST READY\r\n$'],['pass','BYTE-PASS\r\n$'],['written','ALL-CLOSED\r\n$'],['failure','BYTE-FAIL\r\n$']]){
   label(name);emit(...Buffer.from(text));
 }
 label('buffer');for(let i=0;i<8192;i++)emit((i*71+(i>>3))&255);
 label('scratch');emit(...new Uint8Array(8192));
 for(const {at,key,relative} of refs){const v=labels.get(key)!+(relative?-at-2:256);b[at]=v&255;b[at+1]=(v>>8)&255;}
 return {com:Uint8Array.from(b),paths,sizes};
}
