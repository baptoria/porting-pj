import {
  folderDatabase,
  folderJob,
  linkFor,
  resolveFolder,
  type Folder,
} from "./external-folder";
import {
  PC_SAVE_EXTENSION,
  PC_SAVE_LIMITS,
  PC_SAVE_SHORT_NAME,
} from "./pc-save-paths";
import type { PcExportPlan } from "./pc-save-export";

type Hash = string | null;
type Baseline = { hash: string; managed: boolean };
type Intent = {
  key: string;
  name: string;
  before: Hash;
  after: Hash;
  managed: boolean;
  placeholder?: string;
};
export interface MirrorState {
  base: Record<string, Baseline>;
  pending: Intent[];
  held?:string[];
  generation: number;
  targets?: Intent[];
  conflicts?: { key: string; local: Hash; external: Hash }[];
  stage?: "running" | "review" | "complete";
  completedAt?: number;
}
export interface ExternalFile {
  name: string;
  hash: string;
  handle: FileSystemFileHandle;
}
export interface MirrorRow {
  key: string;
  name: string;
  bytes?: Uint8Array;
  local: Hash;
  external?: ExternalFile;
  deleted: boolean;
  action: "same" | "write" | "remove" | "review" | "keep";
  reason: string;
}
const fresh = (): MirrorState => ({ base: {}, pending: [], generation: 0 });
export async function savedMirror(id: string): Promise<MirrorState> {
  return (await (await folderDatabase()).get("mirrors", id)) ?? fresh();
}
export const saveMirrorState = async (id: string, state: MirrorState) => {
  await (await folderDatabase()).put("mirrors", state, id);
};
const missing = (error: unknown) =>
  (error as DOMException)?.name === "NotFoundError";
export async function digest(bytes: Uint8Array) {
  const buffer = await crypto.subtle.digest(
    "SHA-256",
    bytes as Uint8Array<ArrayBuffer>,
  );
  return Array.from(new Uint8Array(buffer), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
async function readFile(handle: FileSystemFileHandle) {
  const file = await handle.getFile();
  if (file.size > PC_SAVE_LIMITS.file)
    throw Error("외부 파일이 8 MiB를 초과합니다. " + handle.name);
  return new Uint8Array(await file.arrayBuffer());
}
async function inventory(root: Folder) {
  const files = new Map<string, ExternalFile>(),
    dirs = new Map<string, Folder>([["", root]]);
  let total = 0,
    entries = 0;
  async function walk(dir: Folder, prefix: string) {
    for await (const entry of dir.values()) {
      if(entry.kind==='directory'&&entry.name.toUpperCase()==='BACKUP')continue;
      const name = prefix + entry.name,
        key = name.toUpperCase();
      if (++entries > 4096 || name.length > 256)
        throw Error("외부 폴더 검사 범위를 초과했습니다.");
      if (!PC_SAVE_SHORT_NAME.test(entry.name.toUpperCase())) continue;
      if (entry.kind === "directory") {
        if (dirs.has(key)) throw Error("외부 폴더명 중복 " + name);
        dirs.set(key, entry as Folder);
        await walk(entry as Folder, name + "/");
      } else if (PC_SAVE_EXTENSION.test(name)) {
        if (files.has(key) || files.size >= PC_SAVE_LIMITS.count)
          throw Error("외부 파일 수 또는 DOS 이름 중복을 확인하세요.");
        const handle = entry as FileSystemFileHandle,
          bytes = await readFile(handle);
        if ((total += bytes.length) > PC_SAVE_LIMITS.total)
          throw Error("외부 SAVE가 32 MiB를 초과합니다.");
        files.set(key, { name, handle, hash: await digest(bytes) });
      }
    }
  }
  await walk(root, "");
  return { files, dirs };
}
export function decide(
  local: Hash,
  external: Hash,
  base: Baseline | undefined,
  deleted: boolean,
): Pick<MirrorRow, "action" | "reason"> {
  if (local === external) return { action: "same", reason: "내용 일치" };
  if (!external)
    return { action: local ? "write" : "keep", reason: "내부 파일 백업" };
  if (deleted && !local && base?.managed && base.hash === external)
    return { action: "remove", reason: "내부 삭제 확인" };
  if (local && base?.hash === external)
    return { action: "write", reason: "내부 변경" };
  return {
    action: "review",
    reason: deleted
      ? "이전에 삭제된 파일"
      : !base
        ? "외부 파일 발견"
        : base.hash !== local
          ? "내부·외부 변경"
          : "외부 변경",
  };
}
export function recordMirrorTime(name: string, start: number) {
  performance.clearMeasures(name);
  performance.measure(name, { start });
}
export async function inspectMirror(plan: PcExportPlan) {
  const started = performance.now();
  const id = plan.profileId,
    link = linkFor(id);
  if (!link) throw Error("자동 백업 연결 안 됨");
  const root = await resolveFolder(link),
    { files, dirs } = await inventory(root),
    state = await savedMirror(id);
  // Recover verified operations interrupted after close but before acknowledgement.
  for (const op of state.pending) {
    const observed = files.get(op.key)?.hash ?? null;
    if (op.placeholder && observed === op.placeholder)
      state.base[op.key] = { hash: op.placeholder, managed: true };
    if (observed !== op.after) continue;
    if (op.after) state.base[op.key] = { hash: op.after, managed: op.managed };
    else delete state.base[op.key];
  }
  if (
    plan.rows.some(
      (r) => PC_SAVE_EXTENSION.test(r.path) && r.size > PC_SAVE_LIMITS.file,
    )
  )
    throw Error("내부 파일이 백업 크기 제한을 초과합니다.");
  const allowed = plan.rows.filter((row) => row.allowed);
  if (
    allowed.length > PC_SAVE_LIMITS.count ||
    allowed.reduce((n, r) => n + r.size, 0) > PC_SAVE_LIMITS.total
  )
    throw Error("내부 SAVE 백업 범위를 초과했습니다.");
  const byKey = new Map(
    allowed.map((row) => [row.path.slice(plan.root.length), row]),
  );
  const deleted = new Set(
    plan.deleted.map((path) => path.slice(plan.root.length)),
  );
  const rows: MirrorRow[] = [];
  for (const key of new Set([
    ...byKey.keys(),
    ...files.keys(),
    ...Object.keys(state.base),
  ])) {
    if(key.split('/').includes('BACKUP'))continue;
    const row = byKey.get(key),
      bytes = row && plan.files[row.path],
      external = files.get(key);
    const local = bytes ? await digest(bytes) : null,
      name = external?.name ?? row?.output.slice(5) ?? key;
    const gone = deleted.has(key);
    rows.push({
      key,
      name,
      local,
      external,
      bytes,
      deleted: gone,
      ...(state.held?.includes(key)&&local!==(external?.hash??null)?{action:'review' as const,reason:'결정 보류'}:decide(local, external?.hash ?? null, state.base[key], gone)),
    });
  }
  recordMirrorTime("ed4-r1-scan", started);
  return { rows, dirs, state, id };
}
export async function parentDirectory(dirs: Map<string, Folder>, name: string) {
  const parts = name.split("/"),
    leaf = parts.pop()!;
  let parent = dirs.get("")!,
    key = "";
  for (const part of parts) {
    key += (key ? "/" : "") + part.toUpperCase();
    parent =
      dirs.get(key) ??
      ((await parent.getDirectoryHandle(part, { create: true })) as Folder);
    dirs.set(key, parent);
  }
  return { parent, leaf };
}
async function currentFile(dir: Folder, name: string) {
  try {
    const handle = await dir.getFileHandle(name);
    return { handle, hash: await digest(await readFile(handle)) };
  } catch (error) {
    if (missing(error)) return;
    throw error;
  }
}
const changed = () =>
  Error("외부 저장 변경 발견 · 게임 종료 후 파일을 확인하세요.");
export async function applyIntent(
  parent: Folder,
  leaf: string,
  op: Intent,
  bytes?: Uint8Array,
  markCreated?: () => Promise<void>,
) {
  const prior = await currentFile(parent, leaf);
  if ((prior?.hash ?? null) !== op.before) throw changed();
  if (!op.after) {
    if (!prior || !op.managed) throw changed();
    await parent.removeEntry(leaf);
    if (await currentFile(parent, leaf)) throw changed();
    return;
  }
  if (!bytes) throw Error("백업할 파일이 없습니다.");
  const handle =
    prior?.handle ?? (await parent.getFileHandle(leaf, { create: true }));
  if (!prior && markCreated) {
    const empty = await digest(new Uint8Array());
    if ((await digest(await readFile(handle))) !== empty) throw changed();
    op.placeholder = empty;
    await markCreated();
  }
  let out: FileSystemWritableFileStream;
  try {
    out = await handle.createWritable({
      mode: "exclusive",
    } as FileSystemCreateWritableOptions);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    out = await handle.createWritable();
  }
  try {
    const actual = await currentFile(parent, leaf);
    if (
      !actual ||
      !(await actual.handle.isSameEntry(handle)) ||
      actual.hash !== (op.before ?? (await digest(new Uint8Array())))
    )
      throw changed();
    await out.write(bytes as Uint8Array<ArrayBuffer>);
    await out.close();
  } catch (error) {
    await out.abort().catch(() => {});
    throw error;
  }
  if ((await currentFile(parent, leaf))?.hash !== op.after)
    throw Error("외부 백업 재읽기 검증 실패 " + leaf);
}
export interface MirrorResult { verified: boolean; message: string }
export async function runMirror(
  plan: PcExportPlan,
  notify: (message: string) => void,
) {
  const started = performance.now();
  const { id, rows, dirs, state } = await inspectMirror(plan);
  const changes = rows.filter(
    (r) => r.action === "write" || r.action === "remove",
  );
  const conflicts = rows.filter((r) => r.action === "review");
  const priorHeld=state.held?.length??0;
  state.held=state.held?.filter(key=>conflicts.some(row=>row.key===key));
  const baselineChanged = rows.some(
    (row) =>
      row.action === "same" &&
      row.local !== (state.base[row.key]?.hash ?? null),
  );
  const unchanged =
    !changes.length &&
    !conflicts.length &&
    !baselineChanged && priorHeld===(state.held?.length??0) &&
    state.stage === "complete" &&
    !state.pending.length;
  if (unchanged) {
    recordMirrorTime("ed4-r1-backup", started);
    return {verified:true, message:"백업 완료 · " + new Date(state.completedAt!).toLocaleString("ko-KR")};
  }
  for (const row of rows.filter((r) => r.action === "same")) {
    if (row.local)
      state.base[row.key] = {
        hash: row.local,
        managed: state.base[row.key]?.managed ?? false,
      };
    else delete state.base[row.key];
  }
  state.pending = changes.map((row) => ({
    key: row.key,
    name: row.name,
    before: row.external?.hash ?? null,
    after: row.local,
    managed: true,
  }));
  state.targets = state.pending.slice();
  state.conflicts = conflicts.map((row) => ({
    key: row.key,
    local: row.local,
    external: row.external?.hash ?? null,
  }));
  state.stage = "running";
  state.generation++;
  await saveMirrorState(id, state);
  let done = 0;
  if (changes.length) notify("백업 중 · " + changes.length + "개 · 완료 후 파일을 복사하세요");
  while (state.pending.length) {
    const op = state.pending[0],
      row = changes[done];
    try {
      const { parent, leaf } = await parentDirectory(dirs, op.name);
      await applyIntent(parent, leaf, op, row.bytes, () =>
        saveMirrorState(id, state),
      );
      if (op.after) state.base[op.key] = { hash: op.after, managed: true };
      else delete state.base[op.key];
      state.pending.shift();
      await saveMirrorState(id, state);
      done++;
    } catch (error) {
      throw Error(
        "백업 보류 · " +
          done +
          "/" +
          changes.length +
          "개 검증 완료 · " +
          String(error),
      );
    }
  }
  recordMirrorTime("ed4-r1-backup", started);
  if (conflicts.length) {
    state.stage = "review";
    await saveMirrorState(id, state);
    return {verified:false, message:"외부 저장 변경 발견 · " + conflicts.length + "개 백업 보류"};
  }
  state.completedAt = Date.now();
  state.stage = "complete";
  await saveMirrorState(id, state);
  return {verified:true, message:"백업 완료 · " + new Date(state.completedAt!).toLocaleString("ko-KR")};
}
// Build the plan inside the queue so asynchronous reads cannot reorder checkpoint generations.
export function queueMirror(
  id: string,
  plan: () => Promise<PcExportPlan>,
  notify: (message: string) => void,
) {
  const link = linkFor(id);
  const disconnected = {verified:false, message:"자동 백업 연결 안 됨"};
  if (!link) return Promise.resolve(disconnected);
  notify("외부 백업 확인 중");
  return folderJob(async () => {
    if (linkFor(id) !== link) return disconnected;
    const result = await runMirror(await plan(), notify);
    notify(result.message);
    return result;
  }).catch(error => {
    const message = "외부 백업 보류 · 내부 저장 유지 · " + (error instanceof Error ? error.message : String(error));
    notify(message);
    return {verified:false, message};
  });
}
export async function verifiedExternal(row: MirrorRow) {
  if (!row.external) throw changed();
  const bytes = await readFile(row.external.handle);
  if ((await digest(bytes)) !== row.external.hash) throw changed();
  return { path: "SAVE/" + row.name, bytes };
}
