const $ = selector => document.querySelector(selector);
const DB = 'ed4-external-save-lab-r0';
const delayMs = 15000;
const pageId = crypto.randomUUID?.() ?? String(Date.now());
const names = {
  pick:'외부 폴더 선택', permissions:'읽기·쓰기 권한 확인', grant:'쓰기 권한 요청',
  create:'합성 DAT 생성', overwrite:'동일 DAT 덮어쓰기', verify:'바이트·SHA-256 검증',
  remove:'합성 DAT 삭제', store:'핸들 IDB 보관', restore:'IDB 핸들 복원',
  schedule:'자동 갱신 예약', auto:'무조작 자동 갱신', forget:'연결 해제'
};
let db, directory, owned, stored = false, busy = false, writer = false, pending;
let records = [];
const mode = () => matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser';
const context = () => ({
  displayMode:mode(), online:navigator.onLine, visibility:document.visibilityState,
  locationLabel:$('#location').value, scenario:$('#scenario').value, memo:$('#memo').value
});

function refresh() {
  $('#env').textContent = [mode() === 'standalone' ? '설치형 창' : '브라우저 탭',
    navigator.onLine ? '온라인 신호' : '오프라인 신호', '폴더 API ' + (typeof showDirectoryPicker === 'function' ? '있음' : '없음')].join(' · ');
  $('#state').textContent = [directory?.name ?? '선택한 폴더 없음', owned ? owned.handle.name + ' · 버전 ' + owned.version : '시험 파일 없음',
    stored ? '핸들 보관됨' : '핸들 미보관'].join(' / ');
  for (const button of document.querySelectorAll('[data-op]')) {
    button.disabled = !writer || busy || (!!pending);
  }
}
function renderRecords() {
  const list = $('#log');
  list.replaceChildren();
  for (const row of records.slice(-80).reverse()) {
    const li = document.createElement('li'), title = document.createElement('strong'), detail = document.createElement('small');
    title.className = row.result;
    title.textContent = row.result + ' · ' + (names[row.step] ?? row.step);
    detail.textContent = new Date(row.at).toLocaleTimeString() + ' · ' + row.message;
    li.append(title, detail);
    if (Object.keys(row.details).length) {
      const more = document.createElement('details'), summary = document.createElement('summary'), data = document.createElement('pre');
      summary.textContent = '측정값'; data.textContent = JSON.stringify(row.details, null, 2); more.append(summary, data); li.append(more);
    }
    list.append(li);
  }
}
function openDB() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open(DB,1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('settings');
      request.result.createObjectStore('events',{autoIncrement:true});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('시험 DB가 다른 페이지에 의해 잠겼습니다.'));
  });
}
// Return only after the transaction commits. A successful request alone is insufficient.
function access(store, mode, action) {
  if (!db) throw Error('시험 IndexedDB를 사용할 수 없습니다.');
  return new Promise((resolve,reject) => {
    const tx = db.transaction(store,mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? request.error ?? Error('시험 DB 트랜잭션 중단'));
  });
}
const read = key => access('settings','readonly',s => s.get(key));
const put = (key,value) => access('settings','readwrite',s => s.put(value,key));
async function record(step,result,message,details = {}) {
  const row = {pageId,at:new Date().toISOString(),step,result,message,details,...context()};
  records.push(row);
  renderRecords();
  $('#notice').textContent = (names[step] ?? step) + ' · ' + result + ' · ' + message;
  if (db && writer) {
    try { await access('events','readwrite',s => s.add(row)); }
    catch (error) { $('#notice').textContent += ' · 기록은 현재 탭에만 있음 (' + error.name + ')'; }
  }
}
function requireFolder() {
  if (!directory) throw Error('먼저 폴더를 선택하거나 보관한 핸들을 복원하세요.');
  return directory;
}
function requireFile() {
  requireFolder();
  if (!owned) throw Error('이 연결에서 직접 생성한 합성 파일이 없습니다.');
  return owned;
}
async function rememberFile() {
  if (!stored) return;
  try { await put('connection',{directory,owned}); }
  catch (error) {
    stored = false;
    await record('store','FAIL','파일 작업 후 핸들 정보 갱신 실패 · ' + error.name + ' · 재접속하기 전에 핸들 보관을 다시 시도하세요.');
  }
}
async function permissions() {
  const handle = requireFolder();
  return { read:await handle.queryPermission({mode:'read'}), readwrite:await handle.queryPermission({mode:'readwrite'}) };
}
async function inspectPermission() {
  const values = await permissions();
  const states = Object.values(values);
  const result = states.includes('denied') ? 'FAIL' : states.every(state => state === 'granted') ? 'PASS' : 'WAIT';
  await record('permissions',result,'읽기 ' + values.read + ' · 읽기/쓰기 ' + values.readwrite,values);
}
async function requireWrite() {
  const state = await requireFolder().queryPermission({mode:'readwrite'});
  if (state !== 'granted') throw new DOMException('현재 쓰기 권한 ' + state + ' · 쓰기 권한 요청 버튼을 사용하세요.','NotAllowedError');
}
async function lookup(name) {
  try { return await directory.getFileHandle(name); }
  catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}
function payload(token,version) {
  return new TextEncoder().encode('ED4-R0 SYNTHETIC DAT\n' + token + '\n' + version + '\n' + 'R0'.repeat(64));
}
async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,b => b.toString(16).padStart(2,'0')).join('');
}
async function verifyFile(file,version) {
  const expected = payload(file.token,version);
  const diskFile = await file.handle.getFile();
  if (diskFile.size !== expected.length) throw Error('파일 크기 불일치. 기대 ' + expected.length + ' B / 실제 ' + diskFile.size + ' B');
  const bytes = new Uint8Array(await diskFile.arrayBuffer());
  const actualSHA256 = await digest(bytes), expectedSHA256 = await digest(expected);
  const bytesMatch = bytes.every((v,i) => v === expected[i]);
  const details = {name:file.handle.name,version,bytes:bytes.length,bytesMatch,expectedSHA256,actualSHA256};
  if (!bytesMatch || actualSHA256 !== expectedSHA256) throw Object.assign(Error('내용이 예상 합성 데이터와 다릅니다. 파일을 보존했습니다.'),{details});
  return details;
}
async function currentFile() {
  const file = requireFile();
  if (file.handle.name !== 'ED4-R0-' + file.id + '.DAT') throw Error('실험 파일 소유 정보 불일치');
  const entry = await lookup(file.handle.name);
  if (!entry || !await entry.isSameEntry(file.handle)) throw Error('원래 생성한 파일을 이 폴더에서 확인할 수 없습니다.');
  const details = await verifyFile(file,file.version);
  return {file,details};
}
async function writeBytes(handle,bytes) {
  const stream = await handle.createWritable();
  try { await stream.write(bytes); await stream.close(); }
  catch (error) { try { await stream.abort(); } catch {} throw error; }
}
async function updateFile() {
  await requireWrite();
  const {file} = await currentFile();
  const version = file.version + 1;
  await writeBytes(file.handle,payload(file.token,version));
  const details = await verifyFile(file,version);
  file.version = version;
  await rememberFile();
  return details;
}
async function restoreConnection(automatic) {
  const saved = await read('connection');
  if (!saved) {
    await record('restore','WAIT','보관한 핸들이 없습니다.',{automatic});
    return;
  }
  directory = saved.directory; owned = saved.owned; stored = true;
  await record('restore','PASS','IDB에서 폴더 핸들을 읽었습니다. 권한을 별도로 확인합니다.',{automatic,folder:directory.name});
  try { await inspectPermission(); } catch (error) { await failed('permissions',error); }
}
async function failed(step,error,details = {}) {
  await record(step,'FAIL',error.name + ' · ' + error.message,{...error.details,...details});
}
async function perform(op) {
  if (busy || !writer) return;
  busy = true; refresh();
  try { await actions[op](); }
  catch (error) { await failed(op,error); }
  finally { busy = false; refresh(); }
}

const actions = {
  async pick() {
    if (stored || owned) throw Error('기존 연결을 먼저 해제하세요. 시험 파일을 정리하려면 해제 전에 삭제하세요.');
    if (typeof window.showDirectoryPicker !== 'function') throw Error('showDirectoryPicker 미지원 또는 보안 컨텍스트가 아닙니다.');
    // Invoke directly in the tap. Do not await IDB or a lock before opening the picker.
    directory = await window.showDirectoryPicker({id:'ed4-save-r0',mode:'read'});
    await record('pick','PASS','선택한 폴더 핸들을 받았습니다.',{folder:directory.name});
  },
  permissions:inspectPermission,
  async grant() {
    const result = await requireFolder().requestPermission({mode:'readwrite'});
    await record('grant',result === 'granted' ? 'PASS' : 'FAIL','쓰기 권한 요청 결과 ' + result,{readwrite:result});
  },
  async store() {
    requireFolder();
    await put('connection',{directory,owned});
    stored = true;
    await record('store','PASS','폴더 핸들과 시험 파일 정보를 전용 DB에 커밋했습니다.');
  },
  async restore() { await restoreConnection(false); },
  async create() {
    await requireWrite();
    if (owned) throw Error('현재 시험 파일이 있습니다. 새 파일은 기존 시험 파일 정리 후 생성하세요.');
    const id = crypto.randomUUID(), token = crypto.randomUUID(), version = 1;
    const name = 'ED4-R0-' + id + '.DAT';
    if (await lookup(name)) throw Error('새 이름이 이미 존재해 생성을 중단했습니다.');
    const handle = await directory.getFileHandle(name,{create:true});
    if ((await handle.getFile()).size !== 0) throw Error('새 파일이 비어 있지 않아 중단했습니다.');
    await writeBytes(handle,payload(token,version));
    const file = {id,token,version,handle};
    const details = await verifyFile(file,version);
    owned = file; await rememberFile();
    await record('create','PASS','새 합성 파일을 닫은 뒤 다시 읽어 확인했습니다.',details);
  },
  async overwrite() { await record('overwrite','PASS','기존 합성 파일의 다음 버전을 쓰고 다시 읽었습니다.',await updateFile()); },
  async verify() { const {details} = await currentFile(); await record('verify','PASS','바이트와 SHA-256 모두 일치합니다.',details); },
  async remove() {
    await requireWrite();
    const {file} = await currentFile();
    await directory.removeEntry(file.handle.name);
    if (await lookup(file.handle.name)) throw Error('삭제 요청 후 파일이 여전히 존재합니다.');
    owned = undefined; await rememberFile();
    await record('remove','PASS','소유 파일 한 개를 삭제하고 부재를 확인했습니다.',{name:file.handle.name});
  },
  async schedule() {
    await requireWrite();
    await currentFile();
    const started = Date.now(), due = started + delayMs;
    await put('scheduled',{pageId,started,due,name:owned.handle.name,...context()});
    pending = {started,due};
    $('#timer').textContent = '갱신 예정 ' + new Date(due).toLocaleTimeString();
    setTimeout(async () => {
      const fired = Date.now(), timing = {due:new Date(due).toISOString(),elapsedMs:fired-started,
        lateMs:fired-due,userActivationAtFire:navigator.userActivation?.isActive,visibilityAtFire:document.visibilityState};
      busy = true; refresh();
      try {
        if (navigator.userActivation?.isActive) throw Error('발화 시 사용자 활성화가 남아 있어 무조작 검증을 중단했습니다.');
        await record('auto','PASS','추가 권한 요청 없이 자동으로 쓰고 다시 읽었습니다.',{...timing,...await updateFile()});
      } catch (error) { await failed('auto',error,timing); }
      finally {
        try { await put('scheduled',null); } catch (error) { await failed('예약 기록 정리',error); }
        pending = undefined; busy = false; $('#timer').textContent = ''; refresh();
      }
    }, Math.max(0,due-Date.now()));
    await record('schedule','WAIT','15초 후 한 번 실행합니다. 추가로 누르지 마세요.',{due:new Date(due).toISOString()});
  },
  async forget() {
    if (!confirm('폴더 연결을 해제할까요? 남은 외부 파일과 검증 기록은 보존됩니다.')) return;
    if (db) await put('connection',null);
    directory = undefined; owned = undefined; stored = false;
    await record('forget','PASS','로컬 연결 정보만 해제했습니다.');
  }
};
const report = () => JSON.stringify({
  experiment:'ED4 external SAVE R0',schemaVersion:1,exportedAt:new Date().toISOString(),
  origin:location.origin,userAgent:navigator.userAgent,current:context(),events:records
},null,2);
$('#copy').onclick = async () => {
  try { await navigator.clipboard.writeText(report()); $('#notice').textContent = 'JSON을 복사했습니다.'; }
  catch (error) { $('#notice').textContent = '복사 실패 · ' + error.name + ' · JSON 다운로드를 사용하세요.'; }
};
$('#export').onclick = () => {
  const url = URL.createObjectURL(new Blob([report()],{type:'application/json'}));
  const link = document.createElement('a'); link.href = url; link.download = 'ED4-R0-' + Date.now() + '.json';
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url),60000);
  $('#notice').textContent = '검증 기록 JSON 다운로드를 요청했습니다.';
};
for (const b of document.querySelectorAll('[data-op]')) b.onclick = () => perform(b.dataset.op);
for (const field of ['location','scenario','memo']) {
  $('#' + field).onchange = async () => {
    if (!writer) return;
    const data = context();
    try { await put('labels',data); await record('시험 조건','INFO','시험자가 표시한 조건입니다.'); }
    catch (error) { await failed('조건 보관',error); }
  };
}
async function offlineShell() {
  let timer;
  try {
    await navigator.serviceWorker.register('./sw.js',{scope:'./'});
    await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('앱 셸 설치 대기 시간 초과')),30000);
    })]);
    $('#offline').textContent = '오프라인 페이지 준비됨';
  } catch (error) { $('#offline').textContent = '오프라인 준비 실패 · ' + error.name + ' · ' + error.message; }
  finally { clearTimeout(timer); }
}
async function start() {
  refresh();
  if (!isSecureContext || !['http:','https:'].includes(location.protocol)) {
    await record('환경','FAIL','HTTPS 또는 localhost 서버로 여세요.'); return;
  }
  void offlineShell();
  if (!navigator.locks) { await record('실행 잠금','FAIL','Web Locks 미지원'); return; }
  await navigator.locks.request('ed4-external-save-lab-r0-writer',{ifAvailable:true},async lock => {
    if (!lock) { await record('실행 잠금','WAIT','다른 R0 창을 닫고 다시 여세요.'); return; }
    try {
      db = await openDB();
      records = await access('events','readonly',s => s.getAll());
      const labels = await read('labels');
      if (labels) { $('#location').value = labels.locationLabel; $('#scenario').value = labels.scenario; $('#memo').value = labels.memo; }
    } catch (error) { await failed('시험 DB 열기',error); }
    busy = true; writer = true; refresh();
    await record('페이지 열기','INFO','새 문서에서 실험을 시작했습니다.',{userAgent:navigator.userAgent,picker:typeof window.showDirectoryPicker === 'function'});
    if (db) {
      try {
        const missed = await read('scheduled');
        if (missed) {
          await record('auto','WAIT','이전 문서의 예약 완료를 확인할 수 없습니다. 재실행하지 않습니다.',{previous:missed});
          await put('scheduled',null);
        }
        await restoreConnection(true);
      } catch (error) { await failed('restore',error); }
    }
    busy = false; refresh();
    for (const event of ['online','offline','pageshow']) window.addEventListener(event,() => {
      refresh(); void record('환경 변화','INFO',event);
    });
    document.addEventListener('visibilitychange',() => { void record('가시성','INFO',document.visibilityState); });
    await new Promise(() => {}); // One active writer per origin, across tab/PWA.
  });
}
start().catch(error => { void failed('초기화',error); });
