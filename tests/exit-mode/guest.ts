// CC0 synthetic 16-bit DOS program. B commits a baseline, M performs three
// different file operations, V enumerates and reads the live SAVE directory.
export const original:Record<string,string> = {'ED4_S003.DAT':'rename-bytes','ED4_S99_.DAT':'recovery-seed'};
export const baseline = {...original,'ED4_S000.DAT':'previous-keep','ED4_S002.DAT':'previous-overwrite'};
export const latest:Record<string,string> = {'ED4_S000.DAT':'previous-keep','ED4_S001.DAT':'slot-added',
  'ED4_S002.DAT':'slot-overwritten','ED4_S004.DAT':'rename-bytes','ED4_S99_.DAT':'recovery-seed'};

export function guest(){
  const b:number[]=[], labels=new Map<string,number>(), fix:{at:number,key:string,relative:boolean}[]=[];
  const data=new Map<string,string>();
  const emit=(...n:number[])=>{b.push(...n);};
  const label=(n:string)=>{labels.set(n,b.length);};
  const ref=(key:string,relative=false)=>{fix.push({at:b.length,key,relative});emit(0,0);};
  const dx=(key:string)=>{emit(0xba);ref(key);};
  const jump=(key:string)=>{emit(0xe9);ref(key,true);};
  const dos=(ah:number)=>emit(0xb4,ah,0xcd,0x21);
  const print=(text:string)=>{const name='s'+data.size;data.set(name,text+'$');dx(name);dos(9);};
  const file=(s:string)=>{const name='f'+data.size;data.set(name,s+'\0');return name;};
  const write=(name:string,content:string)=>{
    dx(file(name));emit(0x31,0xc9);dos(0x3c);emit(0x89,0xc3);
    dx(file(content));emit(0xb9,content.length,0);dos(0x40);dos(0x3e);
  };
  // Keep DS and ES on the COM segment, change cwd only inside the guest.
  dx(file('SAVE'));dos(0x3b);
  print('ED4 TEST READY\r\n');
  label('loop');emit(0x30,0xe4,0xcd,0x16,0x0c,0x20);
  for(const [k,name] of [['b','base'],['m','mutate'],['v','view'],['q','quit'],['x','first'],['y','second'],['h','hold'],['c','close'],['d','consume'],['r','recreate'],['t','replace']]){
    emit(0x3c,k.charCodeAt(0),0x75,3);jump(name);
  }
  jump('loop');
  label('base');write('ED4_S000.DAT','previous-keep');write('ED4_S002.DAT','previous-overwrite');jump('view');
  label('mutate');write('ED4_S001.DAT','slot-added');write('ED4_S002.DAT','slot-overwritten');
  dx(file('ED4_S003.DAT'));emit(0xbf);ref(file('ED4_S004.DAT'));dos(0x56);jump('view');
  label('first');write('SLOT.DAT','first-complete');jump('view');
  label('second');write('SLOT.DAT','second-complete');jump('view');
  label('hold');dx(file('SLOT.DAT'));emit(0x31,0xc9);dos(0x3c);emit(0x89,0xc3);
  dx(file('PART'));emit(0xb9,4,0);dos(0x40);print('OPEN-WRITE\r\n');jump('loop');
  label('close');dx(file('-COMPLETE'));emit(0xb9,9,0);dos(0x40);dos(0x3e);jump('view');
  label('consume');dx(file('ED4_S99_.DAT'));dos(0x41);write('SLOT.DAT','with-consumption');jump('view');
  label('recreate');write('ED4_S99_.DAT','fresh-intermediate');jump('view');
  label('replace');write('SWAP.TMP','renamed-replacement');dx(file('SLOT.DAT'));dos(0x41);
  dx(file('SWAP.TMP'));emit(0xbf);ref(file('SLOT.DAT'));dos(0x56);jump('view');
  label('quit');dx(file('..'));dos(0x3b);emit(0xb8,0,0x4c,0xcd,0x21);
  label('view');print('VIEW-BEGIN\r\n');dx('dta');dos(0x1a);
  dx(file('*.*'));emit(0x31,0xc9);dos(0x4e);
  label('entry');emit(0x73,3);jump('end');
  // Build a single stdout record "DOS|NAME=value|" for each enumerated file.
  emit(0xbe);ref('dtaName');emit(0xbf);ref('lineName');
  label('char');emit(0xac,0x84,0xc0,0x74,3,0xaa,0xeb,0xf8);
  emit(0xb0,0x3d,0xaa,0x89,0xfd);dx('dtaName');emit(0xb8,0,0x3d,0xcd,0x21,0x89,0xc3,0x89,0xea,0xb9,64,0);
  dos(0x3f);emit(0x01,0xc7);dos(0x3e);emit(0xb0,0x7c,0xaa,0xb0,13,0xaa,0xb0,10,0xaa,0xb0,36,0xaa);
  dx('line');dos(9);dos(0x4f);jump('entry');
  label('end');print('VIEW-END\r\n');jump('loop');
  for(const [name,s] of data){label(name);emit(...Buffer.from(s,'ascii'));}
  label('dta');emit(...Array(30).fill(0));label('dtaName');emit(...Array(14).fill(0));
  label('line');emit(...Buffer.from('DOS|'));label('lineName');emit(...Array(96).fill(0));
  for(const {at,key,relative} of fix){const v=labels.get(key)!+(relative?-at-2:256);b[at]=v&255;b[at+1]=(v>>8)&255;}
  return Uint8Array.from(b);
}
