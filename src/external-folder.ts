import { APP_STORAGE } from './app-storage';
import { openDB } from 'idb';
import type { Profile } from './model';

export type Folder = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemHandle>;
  queryPermission(options: {mode:'readwrite'|'read'}): Promise<PermissionState>;
  requestPermission(options: {mode:'readwrite'}): Promise<PermissionState>;
};
type PickerWindow = Window & {showDirectoryPicker?: (options:{mode:'read';id:string})=>Promise<Folder>};
export const folderPicker = () => (window as PickerWindow).showDirectoryPicker;
export {isMirrorPath} from './external-path';
export type PickedFile = {file:File; webkitRelativePath:string};
export async function registrationFiles(root:Folder,signal:AbortSignal) {
  const files:PickedFile[]=[];
  async function walk(dir:Folder,path:string,depth:number) {
    if(depth>64) throw Error('게임 폴더의 깊이 제한을 넘었습니다.');
    for await(const entry of dir.values()){
      signal.throwIfAborted();
      if(entry.name.toUpperCase()==='WEB_SAVE'||(entry.kind==='directory'&&entry.name.toUpperCase()==='BACKUP')) continue;
      const relative=path+'/'+entry.name;
      if(entry.kind==='directory') await walk(entry as Folder,relative,depth+1);
      else {
        if(files.length>=12000) throw Error('게임 폴더 파일 개수 제한을 넘었습니다.');
        files.push({file:await (entry as FileSystemFileHandle).getFile(),webkitRelativePath:relative});
      }
    }
  }
  if(!['WEB_SAVE','BACKUP'].includes(root.name.toUpperCase()))await walk(root,root.name,0);
  return files;
}

export interface FolderLink {
  id:string; parent:Folder; leaf:string; directory?:Folder;
}
const links = new Map<string,FolderLink>();
export const folderDatabase = (() => {
  const open = () => openDB(APP_STORAGE.externalDatabase,2,{
    upgrade(db,old){if(old<1)db.createObjectStore('links',{keyPath:'id'});if(old<2)db.createObjectStore('mirrors');}
  });
  let connection:ReturnType<typeof open>|undefined;
  return () => connection ??= open().catch(error=>{connection=undefined;throw error;});
})();
export const linkFor=(id:string)=>links.get(id);
export async function loadLinks(){
  const all:FolderLink[]=await (await folderDatabase()).getAll('links');
  for(const link of all) links.set(link.id,link);
}
export function requestWrite(parent:Folder) {
  // Call before awaiting storage or fullscreen. A granted handle resolves without a prompt.
  try{return parent.requestPermission({mode:'readwrite'}).catch(()=>'denied' as const);}
  catch{return Promise.resolve('denied' as const);}
}
const marker='.ed4-folder.json';
async function child(parent:Folder,name:string) {
  try { return await parent.getDirectoryHandle(name) as Folder; }
  catch(error){if((error as DOMException).name==='NotFoundError')return undefined;throw error;}
}
async function readOwner(dir:Folder) {
  const f=await (await dir.getFileHandle(marker)).getFile();
  if(f.size>2048) throw Error('저장 폴더 소유 정보가 잘못되었습니다.');
  return JSON.parse(await f.text());
}
async function managed(parent:Folder,name:string,owner:string) {
  const existing=await child(parent,name);
  if(existing){
    try{const meta=await readOwner(existing);if(meta.format==='ed4-web-save-v1'&&meta.owner===owner)return existing;}catch{}
    throw Error('기존 '+name+' 폴더의 소유 정보를 확인할 수 없습니다. 다른 상위 폴더를 선택하세요.');
  }
  const dir=await parent.getDirectoryHandle(name,{create:true}) as Folder;
  for await(const ignored of dir.values()) throw Error('폴더 생성 중 외부 변경을 발견했습니다.');
  const file=await dir.getFileHandle(marker,{create:true});
  const out=await file.createWritable();
  await out.write(JSON.stringify({format:'ed4-web-save-v1',owner}));await out.close();
  if((await readOwner(dir)).owner!==owner)throw Error('소유 정보 기록을 확인하지 못했습니다.');
  return dir;
}
export async function resolveFolder(link:FolderLink) {
  if(await link.parent.queryPermission({mode:'readwrite'})!=='granted')throw Error('저장 폴더 권한 필요');
  const web=link.directory?await child(link.parent,'WEB_SAVE'):await managed(link.parent,'WEB_SAVE','ed4');
  if(!web)throw Error('저장 폴더가 이동되었습니다. 다시 연결하세요.');
  const rootOwner=await readOwner(web);
  if(rootOwner.format!=='ed4-web-save-v1'||rootOwner.owner!=='ed4')throw Error('WEB_SAVE 소유 정보가 다릅니다.');
  const owner=APP_STORAGE.externalOwner+'/'+link.id;
  if(link.directory){
    const actual=await child(web,link.leaf);
    const identity=actual&&await readOwner(actual);
    if(!actual||!await actual.isSameEntry(link.directory)||identity.format!=='ed4-web-save-v1'||identity.owner!==owner)
      throw Error('저장 위치가 바뀌었습니다. 다시 연결하세요.');
    return actual;
  }
  // Reconnect by immutable profile id even if its display name has since changed.
  const suffix=APP_STORAGE.externalSuffix+link.id;
  const candidates:string[]=[];
  for await(const entry of web.values())if(entry.kind==='directory'&&entry.name.endsWith(suffix))candidates.push(entry.name);
  if(candidates.length>1)throw Error('같은 프로필의 외부 폴더가 여러 개입니다.');
  if(candidates.length)link.leaf=candidates[0];
  const directory=await managed(web,link.leaf,owner);
  const updated={...link,directory};
  await (await folderDatabase()).put('links',updated);
  Object.assign(link,updated);
  return directory;
}
// The launcher holds its build-specific writer Web Lock for the lifetime of this tab.
let pending:Promise<unknown>=Promise.resolve();
let jobCount=0;
export const folderBusy=()=>jobCount>0;
export function folderJob<T>(work:()=>Promise<T>):Promise<T>{
  jobCount++;
  const next=pending.then(work).finally(()=>{if(--jobCount===0)window.dispatchEvent(new Event('ed4-update-idle'));});
  pending=next.catch(()=>{});
  return next;
}
export function connectFolder(p:Profile,parent:Folder){return folderJob(()=>attach(p,parent));}
async function attach(p:Profile,parent:Folder) {
  if(/^(SAVE|SAVES|WEB_SAVE|BACKUP)$/i.test(parent.name)||/__(?:dev|public)-[a-z0-9-]+$/i.test(parent.name))
    throw Error('게임의 상위 폴더 또는 별도 백업 상위 폴더를 선택하세요.');
  const old=links.get(p.id);
  if(old && !await old.parent.isSameEntry(parent)) throw Error('기존 연결을 해제한 뒤 새 위치를 선택하세요.');
  const label=(p.kind==='vanilla'?'원본':p.name).replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,36)||'모드';
  const link=old??{id:p.id,parent,leaf:label+APP_STORAGE.externalSuffix+p.id};
  await (await folderDatabase()).put('links',link);
  links.set(p.id,link);
  return resolveFolder(link);
}
export function disconnectFolder(id:string) {
  return folderJob(async()=>{
    const tx=(await folderDatabase()).transaction(['links','mirrors'],'readwrite');
    await tx.objectStore('links').delete(id);
    await tx.objectStore('mirrors').delete(id);
    await tx.done;
    links.delete(id);
  });
}
