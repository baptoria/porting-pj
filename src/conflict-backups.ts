import { canonicalPath } from "./archive";
import { folderDatabase, type Folder } from "./external-folder";
import { digest, applyIntent } from "./external-sync";
import { PC_SAVE_SHORT_NAME, PC_SAVE_LIMITS } from "./pc-save-paths";
import { equalBytes } from "./temp-save";

const pad = (n: number) => String(n).padStart(2, "0");
export function backupStamp(date: Date) {
  return (
    String(date.getFullYear()).padStart(4, "0") +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    "_" +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}
export function parseBackup(name: string) {
  const m =
    /^([^./\\]+)_(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)(?:_([1-9]\d*))?(\.dat)$/i.exec(
      name,
    );
  if (!m) return;
  const original = m[1] + m[9];
  if (!PC_SAVE_SHORT_NAME.test(original.toUpperCase())) return;
  try {
    canonicalPath(original);
  } catch {
    return;
  }
  const [year, month, day, hour, min, sec] = m.slice(2, 8).map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day ||
    hour > 23 ||
    min > 59 ||
    sec > 59
  )
    return;
  return {
    original,
    date: m[2] + "-" + m[3] + "-" + m[4] + " " + m[5] + ":" + m[6] + ":" + m[7],
  };
}
const notFound = (e: unknown) => (e as DOMException).name === "NotFoundError";
async function lookup(dir: Folder, name: string) {
  try {
    return await dir.getFileHandle(name);
  } catch (e) {
    if (notFound(e)) return;
    throw e;
  }
}
async function bytesOf(handle: FileSystemFileHandle) {
  const f = await handle.getFile();
  if (f.size > PC_SAVE_LIMITS.file)
    throw Error("백업 파일이 8 MiB를 초과합니다.");
  return new Uint8Array(await f.arrayBuffer());
}
interface RecordInfo {
  path: string;
  hash: string;
  ready: boolean;
  handle?: FileSystemFileHandle;
}
const fileKey = (id: string, name: string) => ["hf1-backup", id, name];
export interface BackupItem {
  name: string;
  path: string;
  date: string;
  size: number;
  handle: FileSystemFileHandle;
  hash?: string;
  modified: number;
}
async function backupDirectory(root: Folder, create = false) {
  let result: Folder | undefined;
  for await (const entry of root.values()) {
    if (entry.name.toUpperCase() !== "BACKUP") continue;
    if (result || entry.kind !== "directory")
      throw Error("BACKUP 이름이 중복되었거나 디렉터리가 아닙니다.");
    result = entry as Folder;
  }
  return (
    result ?? ((await root.getDirectoryHandle("BACKUP", { create })) as Folder)
  );
}
export async function listBackups(root: Folder, id: string) {
  let dir: Folder;
  try {
    dir = await backupDirectory(root);
  } catch (e) {
    if (notFound(e)) return [];
    throw e;
  }
  const db = await folderDatabase(),
    items: BackupItem[] = [];
  for await (const entry of dir.values()) {
    const info = parseBackup(entry.name);
    if (!info || entry.kind !== "file") continue;
    const handle = entry as FileSystemFileHandle,
      f = await handle.getFile();
    const record: RecordInfo | undefined = await db.get(
      "mirrors",
      fileKey(id, entry.name),
    );
    const same = record?.handle && (await handle.isSameEntry(record.handle));
    if (same && !record.ready) continue;
    const path = same ? record.path : info.original;
    if (
      !validTarget(path) ||
      path.split("/").pop()!.toUpperCase() !== info.original.toUpperCase()
    )
      continue;
    items.push({
      name: entry.name,
      path,
      date: info.date,
      size: f.size,
      modified: f.lastModified,
      handle,
      hash: same ? record.hash : undefined,
    });
  }
  return items.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.name.localeCompare(a.name, undefined, { numeric: true }),
  );
}
function validTarget(path: string) {
  try {
    return (
      canonicalPath(path) === path.toUpperCase() &&
      path
        .split("/")
        .every(
          (p) =>
            PC_SAVE_SHORT_NAME.test(p.toUpperCase()) &&
            p.toUpperCase() !== "BACKUP",
        ) &&
      /\.dat$/i.test(path)
    );
  } catch {
    return false;
  }
}
export async function readBackup(root: Folder, item: BackupItem) {
  if (!parseBackup(item.name) || !validTarget(item.path))
    throw Error("잘못된 백업 이름입니다.");
  const dir = await backupDirectory(root),
    h = await dir.getFileHandle(item.name);
  const f = await h.getFile();
  if (
    !(await item.handle.isSameEntry(h)) ||
    f.size !== item.size ||
    f.lastModified !== item.modified
  )
    throw Error("백업 파일이 변경됐습니다. 목록을 다시 여세요.");
  const bytes = await bytesOf(h),
    hash = await digest(bytes);
  if (item.hash && item.hash !== hash)
    throw Error("백업 파일 해시가 다릅니다.");
  return { bytes, hash, dir };
}
export async function deleteBackup(root: Folder, id: string, item: BackupItem) {
  const { dir, hash } = await readBackup(root, item);
  await applyIntent(dir, item.name, {
    key: item.name,
    name: item.name,
    before: hash,
    after: null,
    managed: true,
  });
  await (await folderDatabase()).delete("mirrors", fileKey(id, item.name));
}
export type Receipt = string[];
// Persist the candidate name before writing; a verified copy survives a failed merge or tab restart.
export async function protectDat(
  root: Folder,
  id: string,
  path: string,
  bytes: Uint8Array,
  winner: string,
  side: string,
): Promise<Receipt> {
  if (!validTarget(path))
    throw Error("백업 대상 DOS 경로가 올바르지 않습니다.");
  const hash = await digest(bytes),
    key = ["hf1-retry", id, path.toUpperCase(), side, hash, winner];
  const db = await folderDatabase(),
    dir = await backupDirectory(root, true);
  const existing: string | undefined = await db.get("mirrors", key);
  if (existing && parseBackup(existing)) {
    const h = await lookup(dir, existing);
    const record: RecordInfo | undefined = await db.get(
      "mirrors",
      fileKey(id, existing),
    );
    if (h && record?.handle && (await h.isSameEntry(record.handle))) {
      const data = await bytesOf(h);
      if (equalBytes(data, bytes) && (await digest(data)) === hash) {
        await db.put(
          "mirrors",
          { path, hash, ready: true, handle: h },
          fileKey(id, existing),
        );
        return key;
      }
    }
  }
  const leaf = path.split("/").pop()!,
    ext = leaf.slice(-4),
    prefix = leaf.slice(0, -4) + "_" + backupStamp(new Date());
  let number = 0,
    name = prefix + ext;
  // Include directories and case variants, even on a case-sensitive provider.
  const occupied = new Set<string>();
  for await (const e of dir.values()) occupied.add(e.name.toUpperCase());
  while (occupied.has(name.toUpperCase())) name = prefix + "_" + ++number + ext;
  const recordKey = fileKey(id, name);
  await db.put("mirrors", name, key);
  let created: FileSystemFileHandle | undefined;
  try {
    await applyIntent(
      dir,
      name,
      { key: name, name, before: null, after: hash, managed: true },
      bytes,
      async () => {
        created = await dir.getFileHandle(name);
        await db.put(
          "mirrors",
          { path, hash, ready: false, handle: created },
          recordKey,
        );
      },
    );
    const h = await dir.getFileHandle(name),
      data = await bytesOf(h);
    if (!equalBytes(data, bytes) || (await digest(data)) !== hash)
      throw Error("백업 바이트 검증 실패");
    await db.put("mirrors", { path, hash, ready: true, handle: h }, recordKey);
  } catch (error) {
    // Roll back only a new entry from this attempt whose bytes failed verification.
    if (created)
      try {
        const h = await lookup(dir, name);
        if (h && (await h.isSameEntry(created))) {
          const rejected = await bytesOf(h);
          if (!equalBytes(rejected, bytes)) {
            await applyIntent(dir, name, {
              key: name,
              name,
              before: await digest(rejected),
              after: null,
              managed: true,
            });
            await db.delete("mirrors", recordKey);
          }
        }
      } catch {
        /* The receipt remains available for a later retry. */
      }
    throw error;
  }
  return key;
}
export async function finishReceipts(keys: Receipt[]) {
  if (!keys.length) return;
  const tx = (await folderDatabase()).transaction("mirrors", "readwrite");
  for (const key of keys) await tx.store.delete(key);
  await tx.done;
}
