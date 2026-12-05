import type {MirrorResult} from './external-sync';

// A deadline bounds the UI wait. The serialized filesystem job retains ownership
// until it settles, even if the user leaves or chooses to wait again.
export async function finishExitBackup(
  first: Promise<MirrorResult>,
  retry: () => Promise<MirrorResult>,
  report: (text: string) => void,
): Promise<string> {
  const dialog = document.createElement('dialog');
  dialog.id = 'exit-backup';
  dialog.setAttribute('aria-labelledby','exit-backup-title');
  dialog.innerHTML = '<h2 id="exit-backup-title">내부 저장 완료</h2><p role="status"></p>' +
    '<p>외부 백업 완료가 표시된 후 파일을 복사하세요.</p><footer hidden>' +
    '<button value="retry">다시 시도</button> <button value="leave">내부 저장으로 종료</button></footer>';
  const message = dialog.querySelector<HTMLElement>('[role=status]')!;
  const actions = dialog.querySelector('footer')!;
  dialog.oncancel = e => e.preventDefault();
  document.body.append(dialog);
  let job = first;
  try {
    dialog.showModal();
    for (;;) {
      actions.hidden = true;
      message.textContent = '외부 저장 파일을 기록하고 검증하고 있습니다.';
      report('내부 저장 완료 · 외부 백업 검증 중');
      let timer: number | undefined;
      const result = await Promise.race([
        job, new Promise<undefined>(resolve => {timer = window.setTimeout(resolve,12000);})
      ]).finally(()=>clearTimeout(timer));
      if (result?.verified) return '내부 저장 완료 · 외부 '+result.message;
      const reason = result?.message ?? '외부 백업 응답 대기 시간 초과 · 완료 미확인';
      message.textContent = reason;
      report('내부 저장 완료 · '+reason);
      actions.hidden = false;
      const choice = new Promise<'retry'|'leave'>(resolve=>{
        actions.onclick = e=>{
          const button = (e.target as HTMLElement).closest('button');
          if (!button) return;
          if (button.value==='retry' && result) job = retry();
          resolve(button.value==='retry'?'retry':'leave');
        };
      });
      // A slow job can still finish while the user is reading the timeout message.
      const decision = result ? await choice : await Promise.race([choice, job]);
      actions.onclick = null;
      if (typeof decision === 'object') {
        if (decision.verified) return '내부 저장 완료 · 외부 '+decision.message;
        continue;
      }
      if (decision==='leave') return '내부 저장 완료 · '+reason;

    }
  } finally { dialog.close(); dialog.remove(); }
}
