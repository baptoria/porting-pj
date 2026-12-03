import type { Files, Profile, Save } from "./model";
import { getSave } from "./storage";
import {
  applyPcSaveImport,
  planPcSaveImport,
  type PcSaveEntry,
} from "./pc-save-import";
import { planPcSaveExport } from "./pc-save-export";
import {
  applyIntent,
  inspectMirror,
  parentDirectory,
  saveMirrorState,
  verifiedExternal,
  type MirrorRow,
} from "./external-sync";
import {
  protectDat,
  finishReceipts,
  readBackup,
  type Receipt,
  type BackupItem,
} from "./conflict-backups";
import { rememberImportedNames } from "./save-filenames";

export type Choice = "external" | "local" | "hold";
export type Context = {
  p: Profile;
  source: Files;
  names: Record<string, string>;
};
type Inspection = Awaited<ReturnType<typeof inspectMirror>>;
export function inspect(ctx: Context, save: Save | undefined) {
  return inspectMirror(planPcSaveExport(ctx.p, ctx.source, save, ctx.names));
}
const root = (scan: Inspection) => scan.dirs.get("")!;
export async function holds(scan: Inspection, keys: string[]) {
  scan.state.held = [...new Set([...(scan.state.held ?? []), ...keys])];
  await saveMirrorState(scan.id, scan.state);
}
async function agreed(scan: Inspection, rows: { key: string; hash: string }[]) {
  const keys = new Set(rows.map((r) => r.key));
  for (const row of rows)
    scan.state.base[row.key] = { hash: row.hash, managed: true };
  scan.state.held = scan.state.held?.filter((k) => !keys.has(k));
  scan.state.pending = scan.state.pending.filter((op) => !keys.has(op.key));
  scan.state.conflicts = scan.state.conflicts?.filter(
    (op) => !keys.has(op.key),
  );
  scan.state.stage = "running";
  await saveMirrorState(scan.id, scan.state);
}
async function checkedExternal(scan: Inspection, row: MirrorRow) {
  if (!row.external) throw Error("외부 파일이 없습니다.");
  const parts = row.name.split("/"),
    leaf = parts.pop()!;
  let dir = root(scan);
  for (const part of parts)
    dir = (await dir.getDirectoryHandle(part)) as typeof dir;
  const current = await dir.getFileHandle(leaf);
  if (!(await current.isSameEntry(row.external.handle)))
    throw Error(row.name + " 파일이 교체됐습니다.");
  return verifiedExternal({
    ...row,
    external: { ...row.external, handle: current },
  });
}
async function write(
  scan: Inspection,
  key: string,
  name: string,
  before: string | null,
  after: string,
  bytes: Uint8Array,
) {
  const { parent, leaf } = await parentDirectory(scan.dirs, name);
  await applyIntent(
    parent,
    leaf,
    { key, name, before, after, managed: true },
    bytes,
  );
}
async function merge(
  ctx: Context,
  save: Save | undefined,
  entries: PcSaveEntry[],
) {
  const plan = planPcSaveImport(ctx.p, ctx.source, save, entries, "merge"),
    paths = plan.rows.map((r) => r.path);
  await applyPcSaveImport(plan, paths);
  await rememberImportedNames(plan, paths).catch((error) =>
    console.warn("파일명 표기 보관 실패", error),
  );
}
export async function resolveChoices(
  ctx: Context,
  shown: MirrorRow[],
  choices: Map<string, Choice>,
  progress: (text: string) => void,
) {
  const save = await getSave(ctx.p.id),
    scan = await inspect(ctx, save),
    tasks = [];
  const held: string[] = [],
    completed: string[] = [],
    protectedNames: string[] = [];
  for (const old of shown) {
    const direction = choices.get(old.key) ?? "hold";
    const row = scan.rows.find((r) => r.key === old.key);
    if (!row || row.action === "same") continue;
    if (direction === "hold") {
      held.push(row.key);
      continue;
    }
    if (
      row.local !== old.local ||
      row.external?.hash !== old.external?.hash ||
      (row.external &&
        old.external &&
        !(await row.external.handle.isSameEntry(old.external.handle)))
    )
      throw Error(
        row.name +
          " 파일이 확인 중 바뀌었습니다. 보류하거나 다시 열어 확인하세요.",
      );
    tasks.push({ row, direction, receipts: [] as Receipt[] });
  }
  if (held.length) await holds(scan, held);
  let active = "";
  try {
    for (const task of tasks) {
      const { row, direction } = task;
      active = row.name;
      if (!row.bytes || !row.external || !row.key.endsWith(".DAT")) continue;
      const losing =
        direction === "external"
          ? row.bytes
          : (await checkedExternal(scan, row)).bytes;
      task.receipts.push(
        await protectDat(
          root(scan),
          scan.id,
          row.name,
          losing,
          direction === "external" ? row.external.hash : row.local!,
          direction,
        ),
      );
      protectedNames.push(row.name);
    }
    const incoming = tasks.filter((t) => t.direction === "external"),
      entries: PcSaveEntry[] = [];
    for (const { row } of incoming) {
      active = row.name;
      entries.push(await checkedExternal(scan, row));
    }
    if (entries.length) {
      // The previous-value guard and the existing recovery point commit atomically for this selection.
      await merge(ctx, save, entries);
      completed.push(...incoming.map((t) => t.row.name));
      await agreed(
        scan,
        incoming.map((t) => ({ key: t.row.key, hash: t.row.external!.hash })),
      );
      await finishReceipts(incoming.flatMap((t) => t.receipts));
    }
    for (const { row, receipts } of tasks.filter(
      (t) => t.direction === "local",
    )) {
      active = row.name;
      if (!row.bytes || !row.local) throw Error("내부 파일이 없습니다.");
      await write(
        scan,
        row.key,
        row.name,
        row.external?.hash ?? null,
        row.local,
        row.bytes,
      );
      completed.push(row.name);
      await agreed(scan, [{ key: row.key, hash: row.local }]);
      await finishReceipts(receipts);
    }
  } catch (error) {
    const pending = tasks
      .map((t) => t.row.name)
      .filter((n) => !completed.includes(n));
    const message =
      "백업 검증 완료 " +
      (protectedNames.join(", ") || "없음") +
      " / 적용 완료 " +
      (completed.join(", ") || "없음") +
      " / 보류 " +
      (pending.join(", ") || "없음") +
      " · " +
      active +
      " · " +
      String(error);
    progress(message);
    throw Error(message);
  }
}
export async function restoreConflictBackup(ctx: Context, item: BackupItem) {
  const previous = await getSave(ctx.p.id),
    scan = await inspect(ctx, previous),
    folder = root(scan);
  const archive = await readBackup(folder, item),
    key = item.path.toUpperCase(),
    row = scan.rows.find((r) => r.key === key);
  const receipts: Receipt[] = [];
  const local = row?.local ?? null,
    outside = row?.external?.hash ?? null;
  if (local !== archive.hash && row?.bytes)
    receipts.push(
      await protectDat(
        folder,
        scan.id,
        item.path,
        row.bytes,
        archive.hash,
        "restore",
      ),
    );
  if (outside !== archive.hash && row?.external && outside !== local)
    receipts.push(
      await protectDat(
        folder,
        scan.id,
        item.path,
        (await checkedExternal(scan, row)).bytes,
        archive.hash,
        "restore",
      ),
    );
  if (row?.external) await checkedExternal(scan, row);
  if (local !== archive.hash)
    await merge(ctx, previous, [
      { path: "SAVE/" + item.path, bytes: archive.bytes },
    ]);
  if (outside !== archive.hash)
    try {
      await write(
        scan,
        key,
        row?.name ?? item.path,
        outside,
        archive.hash,
        archive.bytes,
      );
    } catch (error) {
      throw Error("내부 복원 완료 · 외부 파일 반영 보류 · " + String(error));
    }
  await agreed(scan, [{ key, hash: archive.hash }]);
  await finishReceipts(receipts);
}
