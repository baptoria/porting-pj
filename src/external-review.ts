import type { Files, Profile, Save } from "./model";
import { folderJob } from "./external-folder";
import { recordMirrorTime, savedMirror, type MirrorRow } from "./external-sync";
import {
  inspect,
  holds,
  resolveChoices,
  type Choice,
} from "./conflict-resolution";

function choose(
  rows: MirrorRow[],
  apply: (choices: Map<string, Choice>) => Promise<void>,
  defer: () => Promise<void>,
) {
  const d = document.createElement("dialog");
  d.id = "external-review";
  d.className = "save-transfer";
  d.setAttribute("aria-labelledby", "external-review-title");
  d.innerHTML =
    '<header><h2 id="external-review-title">외부 저장 변경 발견</h2></header><div class="save-transfer-body"><p>교체할 DAT는 먼저 프로필의 BACKUP 폴더에 보관합니다. CFG는 별도 파일 백업 없이 적용합니다.</p><details open><summary>파일별 선택</summary><div class="save-file-list"></div></details><p role="status"></p></div><footer><div class="save-transfer-actions"><button value="cancel">실행 취소</button><button value="internal">결정 보류 · 내부로 실행</button><button value="local">내부 파일로 통일</button><button value="import" class="primary">선택 적용 후 실행</button></div></footer>';
  const controls = new Map<string, HTMLSelectElement>();
  const status = d.querySelector<HTMLElement>("[role=status]")!;
  const submit = d.querySelector<HTMLButtonElement>("[value=import]")!,
    local = d.querySelector<HTMLButtonElement>("[value=local]")!;
  const update = () => {
    submit.disabled = ![...controls.values()].some((s) => s.value !== "hold");
    local.disabled = !rows.some(
      (r) => r.local && controls.get(r.key)?.value !== "hold",
    );
  };
  for (const row of rows) {
    const line = document.createElement("label"),
      s = document.createElement("select");
    line.className = "save-file";
    const caption = document.createElement("span");
    caption.textContent = row.name + " · " + row.reason;
    line.append(caption, s);
    s.setAttribute("aria-label", row.name);
    if (row.external) s.add(new Option("외부 세이브 사용", "external"));
    if (row.local) s.add(new Option("내부 세이브 사용", "local"));
    s.add(new Option("결정 보류", "hold"));
    s.value =
      row.deleted || row.reason === "결정 보류" || !row.external
        ? "hold"
        : "external";
    controls.set(row.key, s);
    s.onchange = update;
    d.querySelector(".save-file-list")!.append(line);
  }
  update();
  document.body.append(d);
  return new Promise<boolean>((resolve) => {
    let busy = false;
    d.oncancel = (e) => {
      if (busy) e.preventDefault();
    };
    d.onclose = () => {
      d.remove();
      resolve(d.returnValue === "play");
    };
    for (const button of d.querySelectorAll("button"))
      button.onclick = async () => {
        if (busy) return;
        if (button.value === "cancel") {
          d.close("cancel");
          return;
        }
        busy = true;
        for (const el of d.querySelectorAll<
          HTMLButtonElement | HTMLSelectElement
        >("button,select"))
          el.disabled = true;
        try {
          if (button.value === "internal") await defer();
          else {
            const choices = new Map<string, Choice>();
            for (const row of rows) {
              const choice = controls.get(row.key)!.value as Choice;
              choices.set(
                row.key,
                button === local && choice !== "hold"
                  ? row.local
                    ? "local"
                    : "hold"
                  : choice,
              );
            }
            status.textContent = "파일을 확인하고 있습니다…";
            await apply(choices);
          }
          d.close("play");
        } catch (error) {
          status.textContent =
            String(error) +
            " · 선택을 다시 적용하거나 결정을 보류할 수 있습니다.";
        } finally {
          busy = false;
          for (const el of d.querySelectorAll<
            HTMLButtonElement | HTMLSelectElement
          >("button,select"))
            el.disabled = false;
          update();
        }
      };
    d.showModal();
  });
}
export function reviewBeforePlay(
  p: Profile,
  source: Files,
  previous: Save | undefined,
  names: Record<string, string>,
  notify: (message: string) => void,
) {
  return folderJob(async () => {
    const start = performance.now(),
      ctx = { p, source, names };
    let scan: Awaited<ReturnType<typeof inspect>>;
    try {
      scan = await inspect(ctx, previous);
      recordMirrorTime("ed4-r1-before-play", start);
    } catch (error) {
      notify("외부 백업 보류 · " + String(error));
      return true;
    }
    const rows = scan.rows.filter((r) => r.action === "review");
    if (!rows.length) return true;
    notify("외부 저장 변경 발견");
    return choose(
      rows,
      (choices) => resolveChoices(ctx, rows, choices, notify),
      async () => {
        try {
          scan.state = await savedMirror(p.id);
          await holds(
            scan,
            rows.map((r) => r.key),
          );
        } catch (error) {
          notify("보류 기록 저장 실패 · " + String(error));
        }
      },
    );
  });
}
