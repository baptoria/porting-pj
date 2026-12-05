// Summarize durable bytes observed before launching DOS again. No browser or user data access.
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual as equal } from 'node:util';
const exitHotfix=process.argv.includes('--exit-hotfix');
const previousRoot='artifacts/tent-save-hotfix/';
const root=exitHotfix?'artifacts/save-exit-hotfix/':previousRoot;
const build=JSON.parse(await readFile('docs/ed4-dev/build-manifest.json','utf8')).build.id;
const windows=process.argv.includes('--windows');
const modes=['launcher','guest','tab','window','wait5','wait15','wait35','switch-tab','switch-app','reload','back','crash','internal','external'];
const results=[];
function assess(files, before, live){
  if(files===null)return '—';
  if(equal(files, before))return '이전';
  if(equal(files, live))return '최신';
  const unrecovered={...live};delete unrecovered['ED4_S004.DAT'];
  if(equal(files,unrecovered))return '이름 유실';
  return '부분';
}
for(const mode of modes){
  for(const version of [exitHotfix?'priorExit':'beforeTent','current'])for(const linked of [false,true]){
    const file=(version==='priorExit'?'current':version)+'-'+mode+'-'+(linked?'linked':'internal')+'.json';
    const dir=(version==='priorExit'?previousRoot:root)+(windows&&linked?'exit-native/':'exit-modes/');
    const r=JSON.parse(await readFile(dir+file,'utf8'));
    if(exitHotfix && version==='current' && r.build!==build)throw Error('Build mismatch: '+file);
    if(!r.verified)throw Error('Incomplete observation: '+file);
    const old=r.before.effective, live=r.live, actual=r.after.effective;
    const kept=(files)=>files['ED4_S000.DAT']===old['ED4_S000.DAT']&&files['ED4_S99_.DAT']===old['ED4_S99_.DAT']&&
      [old['ED4_S002.DAT'],live['ED4_S002.DAT']].includes(files['ED4_S002.DAT'])&&
      (files['ED4_S003.DAT']===old['ED4_S003.DAT']||files['ED4_S004.DAT']===old['ED4_S003.DAT']);
    const internal=assess(actual,old,live),external=assess(r.after.external,old,live);
    if(exitHotfix && version==='current' && ['launcher','guest'].includes(mode)){
      if(internal!=='최신'||linked&&external!=='최신')throw Error('Final save mismatch: '+file);
      if(mode==='guest'&&r.launcherAfterGuest!=='종료됨')throw Error('Guest return was not finalized: '+file);
    }
    const validRemoved=r.after.removed.length===(Object.hasOwn(actual,'ED4_S003.DAT')?0:1)&&r.after.removed.every(p=>p==='SAVE/ED4_S003.DAT');
    const points=r.before.recovery.every(p=>r.after.recovery.some(q=>equal(p,q)));
    const warnings=r.warnings.every(w=>w.includes('SAVE/ED4_S003.DAT → 확인되지 않은 저장 삭제'))&&r.warnings.length===r.after.removed.length;
    results.push({version,mode,linked,internal,external,prior:kept(actual),externalPrior:linked?kept(r.after.external):null,
      dos:equal(actual,r.dosAfter),points,beforePoints:r.before.recovery.length,afterPoints:r.after.recovery.length,
      validRemoved,warningsMatch:warnings,warnCount:r.warnings.length,
      stage:r.stage,background:r.background,nativeAppForeground:r.nativeAppForeground,elapsedMs:r.elapsedMs,windowCloseRequestedMs:r.windowCloseRequestedMs,
      launcherImmediate:r.atLauncherStop?assess(r.atLauncherStop.external,old,live):undefined,
      atGuestReturn:r.afterGuest?assess(r.afterGuest.effective,old,live):undefined,reviewDeferred:r.reviews?.length??0,
      beforeunload:r.beforeunload,changes:{new:actual['ED4_S001.DAT']===live['ED4_S001.DAT'],
        overwrite:actual['ED4_S002.DAT']===live['ED4_S002.DAT'],rename:actual['ED4_S004.DAT']===live['ED4_S004.DAT']}});
  }
}
await writeFile(root+(windows?'exit-native/':'exit-modes/')+'observed.json',JSON.stringify(results,null,2)+'\n');
for(const mode of modes)console.log(mode, results.filter(r=>r.mode===mode).map(r=>r.internal+(r.linked?'/'+r.external:'')).join(' | '));
for(const r of results)if(!r.dos||!r.points||!r.validRemoved||!r.warningsMatch||r.version==='current'&&(!r.prior||r.externalPrior===false))
  throw Error('Durability or warning mismatch: '+JSON.stringify(r));
