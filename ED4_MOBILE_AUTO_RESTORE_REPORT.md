# ED4 모바일 자동 화면 복귀 후속 보고서

2026-11-29. 기존 `ED4_MOBILE_UX_FEEDBACK_REPORT.md`의 미커밋 기능을 유지했다. 이전 보고서의 수동 화면 복귀 정책은 이 문서로 대체한다.

## 원인과 수정

이전 코드는 실제 Fullscreen 종료 시 CSS 몰입 클래스도 제거하고, 앱 복귀 때 항상 복원 버튼을 표시했다. 이제 CSS 몰입 의도(`immersiveWanted`)와 이전에 성공한 브라우저 전체화면(`fullscreenWanted`)을 분리한다.

- 앱을 떠나기 전 몰입 상태였다면 복귀 시 CSS 몰입을 자동 복원한다. 기존 화면 비율·조작부 크기·위치·가로/세로 배치·진동 설정으로 재배치한다.
- 메뉴/가상 키보드를 닫고 입력을 해제한다. Fullscreen 이벤트를 놓쳐도 실제 상태를 재확인한다.
- 실제 전체화면이 해제되어도 CSS 몰입은 유지한다. 앱 복귀에서 Fullscreen·방향 잠금·게임 재시작·속도 변경 요청을 자동 전송하지 않는다.
- 이전 실제 전체화면이 해제되고 API 사용이 가능한 일반 브라우저 창에서는 **전체화면 복원** 버튼을 제공한다. 사용자 터치로 기존 전체화면·가로 잠금·오디오 활성화 경로를 요청한다.
- CSS-only, 단순 세로 회전, 오디오 중단만으로는 복원 버튼을 표시하지 않는다. standalone/fullscreen 표시 모드에서도 생략한다.
- 권한 거절 상태에서도 CSS 화면에서 조작 가능하다. 재요청은 기존 플레이 메뉴의 전체화면 버튼으로 가능하다.
- 사용자가 직접 몰입 화면을 닫거나 게임을 종료하면 복원 의도를 해제한다. 이후 앱 복귀로 다시 열리지 않는다.

브라우저 주소 표시줄의 실제 가시성은 정확히 측정할 API가 없으므로 실제 Fullscreen 상태·이전 사용·API 지원·display-mode를 기준으로 한다. CSS 복원으로 OS 방향 잠금이나 브라우저 UI를 강제 제거하지 않는다.

## 배속·오디오

기존 `renderSpeed()`를 재사용한다. `engine.speedState().verified`는 native ACK와 Worklet `confirmedSpeed` 일치를 확인하는 기존 구현이다. 복귀 자체는 배속을 변경하거나 HF1 잠금을 해제하지 않는다. 수동 일시 정지도 유지한다.

AudioContext 중단은 플레이 메뉴에 별도로 안내한다. 자동 오디오 재개·강제 무음·게임 자동 재시작은 추가하지 않았다. 오디오 및 속도 복구 정책은 변경하지 않았다.

## 변경 파일

| 파일 | 이번 후속 변경 |
|---|---|
| `src/mobile.ts` | 자동 CSS 복귀, Fullscreen 복원 의도 분리, 조건부 버튼, 오디오 안내 |
| `src/play-ui.ts` | 버튼 이름·메뉴 상태 안내·진단 revision |
| `scripts/build-id.mjs` | 후속 빌드 ID |
| `tests/mobile-ux/presentation.spec.ts` | 자동 복귀·CSS-only·명시적 닫기·종료 회귀 |
| `src/build-info.json`, `docs/ed4/`, `docs/ed4-dev/` | 로컬 공개/개발 산출물 |

이전 main/controls/haptics/CSS 변경을 보존했다. 상세 diff와 로그는 `artifacts/mobile-auto-restore/`에 보관한다.

## 검증 범위

TypeScript 검사 통과. 조작 설정·햅틱 단위 테스트 17/17 통과. 공개 DOS 프로그램과 합성 오디오만 사용했다. visibility 이벤트로 앱 전환을 모의했고 PC Fullscreen API, AudioContext suspend/resume, Worker 및 native ACK는 실제 Chrome 경로를 사용했다.

초기 모바일 시험은 CSS-only에서 복원 버튼을 기대하는 이전 조건으로 실패했다. 모바일 에뮬레이션에서 터치 후 Fullscreen 진입도 허용되지 않아, 모바일은 명시적인 권한 거절과 자동 CSS 복귀를 검증하도록 변경했다. 실제 Fullscreen 해제/재진입은 832×384와 1440×900 PC Chrome 시험에 유지했다. 검증 삭제로 실패를 숨기지 않았으며 Android 실기 성공으로 해석하지 않는다.

## 보존

엔진·Worklet·속도 정책·저장/복구·PC 세이브·업데이트·저장 네임스페이스 소스가 HEAD와 동일함을 확인했다(텍스트 줄바꿈 정규화). 공개·개발 각 113개 기존 vendor/Worker/AudioWorklet SHA-256도 동일하다. `preservation.json` 참조.

실제 게임·ISO·RAW·사용자 세이브/프로필은 변경하지 않았다. 테스트는 독립 브라우저 컨텍스트를 사용한다. 이전 전체 저장·업데이트 시험을 이번 실행 결과로 합산하지 않는다.

## Galaxy S25 Ultra Chrome 확인

1. 2× 게임에서 전체화면 진입 → 다른 앱 → Chrome 복귀. 버튼 없이 CSS 몰입 화면과 조작부가 유지되는지 확인한다.
2. 브라우저 UI가 남으면 선택적으로 전체화면 복원을 한 번 누른다. 그 전에도 1×/2×와 방향·Enter·ESC 조작은 가능해야 한다.
3. 소리가 중단되면 플레이 메뉴의 소리 활성화/일시 정지 상태를 확인한다. 안전장치가 속도를 잠근 경우 표시 이유를 따른다.
4. 세로/가로 회전, 진동·세로 배치 유지, 몰입 화면 직접 닫기, 게임 종료 후 몰입 화면 잔류 여부를 확인한다.

Android 실제 앱 전환·Fullscreen 권한·방향 잠금·PWA 정책은 실기 미검증이다. OS가 탭/Worker를 종료한 경우 게임 메모리를 복원하는 기능은 아니다. 사이트 데이터 삭제나 게임 재등록은 요구하지 않는다.

Git add/commit/push/원격 배포는 하지 않았다. 기존 변경과 이번 변경을 모두 미커밋 상태로 유지한다.

## 최종 결과 및 산출물

- 화면/입력 브라우저 시험: **12/12 통과 (29.1초)**. `browser-final.log`.
- 관련 단위 시험: **17/17 통과**. `unit.log`.
- 공개·개발 빌드 및 각각의 143개 필수 자산 무결성 검사 통과. 게임 파일 포함 검사와 100MiB 초과 검사 이상 없음.
- `docs/ed4/`: `ed4-mobile-auto-restore-public-20261129010129133-0fab0afe`
- `docs/ed4-dev/`: `ed4-mobile-auto-restore-dev-20261129010304078-760d0da3`

공개/개발 페이지의 원격 배포는 수행하지 않았다. 이전 UX 보고서는 그대로 보존했다.

실행 명령:

```powershell
npx tsc --noEmit
npx vitest run tests/play-ui.test.ts tests/haptics.test.ts
npm run build
npm run build:developer
npx playwright test --config playwright.mobile-ux.config.ts
$env:ED4_TEST_PUBLIC='1'
npx playwright test --config playwright.speed-recovery.config.ts recovery.spec.ts
```

검토 화면:

- [모바일 가로 자동 CSS 복원 및 2×](D:/porting/ed4-mobile/artifacts/mobile-auto-restore/browser-final/presentation-touch-emulate-49e5c-thout-fullscreen-permission/touch-restored.png)
- [세로 자동 복원·세로 버튼·화면 채우기 유지](D:/porting/ed4-mobile/artifacts/mobile-auto-restore/browser-final/presentation-CSS-only-imme-c9a6d-n-request-or-restore-button/automatic-css-portrait.png)
- [PC 가로 전체화면 재진입 후 메뉴·배속](D:/porting/ed4-mobile/artifacts/mobile-auto-restore/browser-final/presentation-background-po-43594--same-session-speed-ACK-832/restored-menu.png)

스크린샷에서 버튼 경계/배속 접근을 확인했다. 화면 채우기를 선택한 시험의 비율 늘림은 기존 설정 동작이다. 기본 원본 비율은 변경하지 않았다.

## 배속 안전 회귀 결과

전체 11개 실행에서 **10개 통과 / 1개 실패**였다. 실패는 `delayed recovery native ACK then pause`의 `ready-to-retry` 대기(16초)에서 출력 안정 조건을 충족하지 못한 사례다. 당시 버튼은 정상으로 가장하지 않고 안정화/제한 상태를 유지했다.

같은 코드와 조건으로 해당 1개를 단독 재실행하여 **통과(14.2초)**했다. 테스트/임계값/오디오 샘플/엔진 코드는 변경하지 않았다. 최초 실패를 숨기거나 전체가 한 번에 통과했다고 기록하지 않는다. 일시적인 출력/스케줄링 변동 가능성은 있으나 원인은 확정하지 못했다. Galaxy 장시간 오디오 안정성과는 별개이며 기존 안전장치를 그대로 유지한다.

로그: `speed-recovery.log`, `speed-recovery-recheck.log`. 이번 후속의 화면 시험은 12개 모두 최종 실행에서 통과했다.
