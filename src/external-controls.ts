import {savedMirror} from './external-sync';
import type {Profile} from './model';
import {folderPicker, connectFolder, disconnectFolder, linkFor, requestWrite} from './external-folder';

export function installFolderControls(current:()=>Profile, idle:()=>void, run:(action:()=>Promise<void>)=>Promise<void>,backup:(p:Profile)=>void){
  const group=document.createElement('section');
  group.id='external-folder-controls';
  group.innerHTML='<h3>자동 백업 폴더 관리</h3><p>게임을 종료한 뒤 외부 세이브를 교체하세요. 다음 실행 전에 변경 내용을 확인할 수 있습니다.</p><p id="external-state" role="status"></p><div class="card-actions"><button id="link-game-folder">기존 게임 폴더 연결</button><button id="link-backup-folder">외부 저장 위치 지정</button><button id="unlink-backup">연결 해제</button></div>';
  document.querySelector('#advanced-content')!.prepend(group);
  const state=group.querySelector<HTMLElement>('#external-state')!;
  const messages=new Map<string,string>();
  function display(p?:Profile){
    const link=p&&linkFor(p.id);
    const prefix=link?link.parent.name+' / '+(link.directory?'WEB_SAVE / '+link.leaf:'저장 위치 준비 중')+' · ':'';
    state.textContent=link?prefix+(messages.get(link.id)??'권한 확인 중'):'자동 백업 연결 안 됨';
    if(!link||messages.has(link.id))return;
    const setStatus=(value:string)=>{
      if(p&&linkFor(p.id)===link&&!messages.has(link.id)&&state.textContent===prefix+'권한 확인 중')state.textContent=prefix+value;
    };
    void Promise.all([link.parent.queryPermission({mode:'readwrite'}),savedMirror(link.id)]).then(([permission,state])=>{
      setStatus(permission!=='granted'?'저장 폴더 권한 필요':state.pending.length?'백업 일부 반영 · 재검증 대기':state.conflicts?.length?'외부 저장 변경 발견 · '+state.conflicts.length+'개 보류':state.stage==='running'?'마지막 백업 재검증 대기':state.completedAt?'마지막 백업 완료 · '+new Date(state.completedAt).toLocaleString('ko-KR'):link.directory?'연결됨':'폴더 확인 필요');
    },()=>setStatus('폴더 재연결 필요'));
  }
  function report(p:Profile,message:string){
    messages.set(p.id,message);
    try{if(current().id===p.id)display(p);}catch{}
  }
  for(const button of group.querySelectorAll<HTMLButtonElement>('#link-game-folder,#link-backup-folder')){
    button.disabled=!folderPicker();
    button.onclick=()=>void run(async()=>{
      idle();const p=current();
      const parent=await folderPicker()!({mode:'read',id:button.id});
      await requestWrite(parent);
      try{await connectFolder(p,parent);report(p,'연결됨');backup(p);}
      catch(error){report(p,String(error));throw error;}
    });
  }
  group.querySelector<HTMLButtonElement>('#unlink-backup')!.onclick=()=>void run(async()=>{
    idle();const p=current();await disconnectFolder(p.id);messages.delete(p.id);display(p);
  });
  return {report,display,group,message:(id:string)=>messages.get(id)};
}
