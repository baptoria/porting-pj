import { exportPcSave, type PcExportPlan } from "./pc-save-export";
import { DEVELOPER_TOOLS } from "./build-policy";
import { linkFor } from "./external-folder";
import { savedMirror } from "./external-sync";
import type { Profile, Save } from "./model";

export function installSaveManager(options: {
  profile: () => Profile | undefined;
  save: (id: string) => Promise<Save | undefined>;
  files: (p: Profile) => Promise<PcExportPlan>;
  folder: HTMLElement;
  download: (bytes: Uint8Array, name: string) => void;
  playing: () => boolean;
}) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.querySelector<T>("#" + id)!;
  const dialog = document.createElement("dialog");
  dialog.id = "save-manager";
  dialog.className = "save-transfer";
  dialog.setAttribute("aria-labelledby", "save-manager-title");
  dialog.innerHTML = `<header><h2 id="save-manager-title">저장 관리</h2><p id="manager-profile"></p></header>
  <div class="save-transfer-body"><p id="manager-internal"></p><p id="manager-external" role="status"></p><p id="manager-completed"></p>
  <details id="manager-files"><summary>현재 저장 파일</summary><p>기기 간 이전 시 함께 사용한 CFG도 선택하세요. 대상 폴더에 남은 오래된 파일은 따로 확인하세요.</p><div id="manager-list"></div><button id="manager-selection" disabled>선택 파일 ZIP 다운로드</button></details>
  <div id="manager-actions" class="card-actions"></div><p id="manager-playing" hidden>게임을 종료하면 저장 파일을 가져오거나 복구를 적용할 수 있습니다.</p>
  <details id="manager-folder"><summary>자동 백업 폴더 관리</summary></details>
  <details id="manager-advanced"><summary>고급 설정</summary><div class="card-actions"></div></details></div>
  <footer><button id="manager-close">닫기</button></footer>`;
  get("play-area").append(dialog);
  const folder = options.folder;
  folder.querySelector("h3")?.remove();
  get("manager-folder").append(folder);
  const actions = get("manager-actions"),
    advanced = get("manager-advanced").querySelector(".card-actions")!;
  function move(id: string, name: string, container: Element) {
    const button = get<HTMLButtonElement>(id);
    button.textContent = name;
    container.append(button);
    button.addEventListener("click", () => dialog.close(), { capture: true });
  }
  for (const [id, name] of [
    ["pc-save-import", "저장 파일 가져오기"],
    ["pc-save-export", "저장 파일 내보내기"],
    ["recovery-open", "이전 저장 복구"],
  ])
    move(id, name, actions);
  for (const [id, name] of [
    ["backup", "프로필 실행기 백업"],
    ["restore", "실행기 백업 복원"],
    ["storage-open", "저장 공간 관리"],
  ])
    move(id, name, advanced);
  for (const [id, name] of [
    ["edit-profile", "저장 경로 설정"],
    ["recovery-open", "이어하기 후보 설정"],
    ["export-live", "긴급 파일 내보내기"],
    ["export-diagnostics", "기술 진단 정보"],
  ]) {
    if (id === "export-diagnostics" && !DEVELOPER_TOOLS) continue;
    const button = document.createElement("button");
    button.textContent = name;
    advanced.append(button);
    const target = get<HTMLButtonElement>(id);
    const update = () => (button.disabled = target.disabled);
    new MutationObserver(update).observe(target, {
      attributes: true,
      attributeFilter: ["disabled"],
    });
    update();
    button.onclick = () => {
      dialog.close();
      target.click();
    };
  }
  const home = get<HTMLButtonElement>("settings-toggle"),
    menu = document.createElement("button");
  home.textContent = "저장 관리";
  home.removeAttribute("aria-expanded");
  home.setAttribute("aria-haspopup", "dialog");
  menu.textContent = "저장 관리";
  menu.id = "play-save-manager";
  get("play-menu-basic").append(menu);
  const brief = document.createElement("p");
  brief.className = "hint";
  brief.id = "home-mirror-state";
  home.after(brief);
  const files = get<HTMLDetailsElement>("manager-files"),
    list = get("manager-list"),
    selection = get<HTMLButtonElement>("manager-selection");
  let filesEpoch = 0,
    summaryEpoch = 0;
  async function loadFiles() {
    const stamp = ++filesEpoch,
      p = options.profile();
    list.replaceChildren();
    selection.disabled = true;
    if (!p || !files.open || !dialog.open) return;
    list.textContent = "저장 파일 확인 중…";
    try {
      const plan = await options.files(p);
      if (
        stamp !== filesEpoch ||
        !dialog.open ||
        p.id !== options.profile()?.id
      )
        return;
      list.replaceChildren();
      const paths = new Set<string>();
      for (const row of plan.rows.filter((row) => row.allowed)) {
        const line = document.createElement("div"),
          label = document.createElement("label"),
          box = document.createElement("input"),
          one = document.createElement("button");
        line.className = "save-file";
        box.type = "checkbox";
        one.textContent = "다운로드";
        one.setAttribute("aria-label", row.output.slice(5) + " 다운로드");
        box.onchange = () => {
          if (box.checked) paths.add(row.path);
          else paths.delete(row.path);
          selection.disabled = !paths.size;
        };
        label.append(
          box,
          document.createTextNode(
            row.output.slice(5) +
              " · " +
              row.size.toLocaleString() +
              " B · " +
              (row.known
                ? row.path.endsWith(".CFG")
                  ? "설정"
                  : "저장 파일"
                : "용도 미확인"),
          ),
        );
        one.onclick = () =>
          options.download(plan.files[row.path], row.output.split("/").pop()!);
        line.append(label, one);
        list.append(line);
      }
      if (!list.childElementCount)
        list.textContent = "현재 내려받을 저장 파일이 없습니다.";
      selection.onclick = () => {
        try {
          options.download(exportPcSave(plan, [...paths]), "ED4_PC_SAVE.zip");
        } catch (error) {
          get("manager-internal").textContent = String(error);
        }
      };
    } catch (error) {
      if (stamp === filesEpoch) list.textContent = String(error);
    }
  }
  files.ontoggle = () => void loadFiles();
  async function summary() {
    const stamp = ++summaryEpoch,
      p = options.profile(),
      linked = p && linkFor(p.id);
    const external = get("external-state").textContent ?? "";
    brief.textContent = linked
      ? external.split(" · ").slice(1).join(" · ")
      : "";
    if (!dialog.open) return;
    get("manager-profile").textContent = p
      ? p.name + " · " + p.executable
      : "등록된 게임 없음";
    get("manager-external").textContent = external
      .split(" · ")
      .slice(linked ? 1 : 0)
      .join(" · ");
    get("manager-playing").hidden = !options.playing();
    try {
      const [save, mirror] = await Promise.all([
        p ? options.save(p.id) : undefined,
        linked ? savedMirror(linked.id) : undefined,
      ]);
      if (stamp !== summaryEpoch) return;
      get("manager-internal").textContent = save
        ? "마지막 내부 저장 확정 · " +
          new Date(save.updatedAt).toLocaleString("ko-KR")
        : "아직 확정된 내부 저장이 없습니다.";
      get("manager-completed").textContent = mirror?.completedAt
        ? "마지막 외부 백업 완료 · " +
          new Date(mirror.completedAt).toLocaleString("ko-KR")
        : linked
          ? "외부 백업 완료 기록 없음"
          : "";
      if (mirror?.pending.length)
        get("manager-completed").textContent +=
          " · " + mirror.pending.length + "개 검증 대기";
    } catch (error) {
      if (stamp === summaryEpoch)
        get("manager-completed").textContent = String(error);
    }
  }
  new MutationObserver(() => void summary()).observe(get("external-state"), {
    childList: true,
    characterData: true,
    subtree: true,
  });
  home.onclick = menu.onclick = () => {
    window.dispatchEvent(new Event("ed4-release-input"));
    dialog.showModal();
    void summary();
    void loadFiles();
  };
  get("manager-close").onclick = () => dialog.close();
  dialog.onclose = () => {
    ++filesEpoch;
    files.open = false;
    list.replaceChildren();
    selection.onclick = null;
    window.dispatchEvent(new Event("ed4-release-input"));
    window.dispatchEvent(new Event("ed4-update-idle"));
  };
}
