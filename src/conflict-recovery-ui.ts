import {
  linkFor,
  resolveFolder,
  folderJob,
  requestWrite,
} from "./external-folder";
import {
  deleteBackup,
  listBackups,
  readBackup,
  type BackupItem,
} from "./conflict-backups";
import { restoreConflictBackup, type Context } from "./conflict-resolution";

export function addConflictRecovery(
  d: HTMLDialogElement,
  ctx: Context,
  opts: {
    playing: () => boolean;
    run: (fn: () => Promise<void>) => Promise<void>;
    download: (b: Uint8Array, name: string) => void;
    restored: () => Promise<void>;
  },
) {
  const section = document.createElement("section");
  section.id = "conflict-recovery";
  section.innerHTML =
    '<h3>외부 충돌 백업</h3><button type="button">BACKUP 목록 열기</button><p role="status"></p><div class="backup-list"></div>';
  const internal = document.createElement("h3");
  internal.textContent = "내부 복구 지점";
  d.querySelector("h2")!.after(section, internal);
  const load = section.querySelector("button")!,
    status = section.querySelector("[role=status]")!,
    list = section.querySelector(".backup-list")!;
  const id = ctx.p.id,
    link = linkFor(id);
  if (!link) {
    load.disabled = true;
    status.textContent = "자동 백업 폴더를 연결하면 확인할 수 있습니다.";
    return;
  }
  let working = false;
  const folder = async () => {
    if (linkFor(id) !== link) throw Error("프로필 연결이 바뀌었습니다.");
    return resolveFolder(link);
  };
  function paint(items: BackupItem[]) {
    list.replaceChildren();
    status.textContent = items.length
      ? "백업 " + items.length + "개"
      : "외부 충돌 백업이 없습니다.";
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "backup-entry";
      const title = document.createElement("strong"),
        meta = document.createElement("p"),
        actions = document.createElement("div");
      title.textContent = item.path;
      meta.textContent =
        item.date + " · " + item.size.toLocaleString() + " B · " + item.name;
      actions.className = "card-actions";
      row.append(title, meta, actions);
      list.append(row);
      for (const [action, label] of [
        ["download", "다운로드"],
        ["restore", "복원"],
        ["delete", "삭제"],
      ]) {
        const b = document.createElement("button");
        b.dataset.action = action;
        b.textContent = label;
        b.disabled = action === "restore" && opts.playing();
        actions.append(b);
        b.onclick = () =>
          void perform(async () => {
            if (action === "restore" && opts.playing())
              throw Error("게임 종료 후 복원할 수 있습니다.");
            const root = await folder();
            if (action === "download") {
              opts.download((await readBackup(root, item)).bytes, item.name);
              return;
            }
            const prompt =
              action === "restore"
                ? item.name +
                  "을 " +
                  item.path +
                  "에 복원할까요? 교체되는 내부·외부 DAT를 먼저 보관합니다."
                : item.name + " 백업 파일을 삭제할까요?";
            if (!confirm(prompt)) return;
            if (action === "restore") {
              await restoreConflictBackup(ctx, item);
              await opts.restored();
              d.close();
              return;
            }
            await deleteBackup(root, id, item);
            paint(await listBackups(root, id));
          });
      }
    }
  }
  async function perform(fn: () => Promise<void>) {
    if (working) return;
    working = true;
    section.setAttribute("aria-busy", "true");
    try {
      await opts.run(() => folderJob(fn));
    } catch (error) {
      status.textContent =
        "작업 보류 · " +
        String(error) +
        " · 목록을 다시 확인하거나 재시도하세요.";
    } finally {
      working = false;
      section.removeAttribute("aria-busy");
    }
  }
  load.onclick = () => {
    if (working) return;
    const permission = requestWrite(link.parent);
    void perform(async () => {
      if ((await permission) !== "granted") throw Error("저장 폴더 권한 필요");
      paint(await listBackups(await folder(), id));
    });
  };
}
