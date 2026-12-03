# ED4 모바일 조작 UX 사용자 피드백 반영 보고서

## 결과와 검증 범위

기존 K 엔진과 저장 시스템을 유지하면서 화면 복귀 처리, Enter/ESC 세로 배치, 선택형 버튼 진동을 추가했다. 기존 공개판에서 Fullscreen API 종료 후 CSS `immersive` 상태가 남는 것을 로컬 Chrome에서 재현했다. 수정 후 같은 시험과 동일 엔진 세션의 속도 ACK 시험이 통과했다.

Galaxy S25 Ultra의 Android 앱 전환과 실제 진동은 아직 직접 검증하지 않았다. PC Chrome의 실제 Fullscreen API 시험, 제어된 visibility/focus 이벤트, 모바일 viewport/touch 에뮬레이션을 실기 성공으로 표현하지 않는다. 상용 ED4를 실행하지 않고 공개 합성 DOS 프로그램으로 검증했다.

## 1. 전체화면·복귀 문제

### 확인한 코드 원인

- `installPlayUi()`의 기존 `fullscreenchange` 처리는 전체화면에 들어갈 때만 `immersive`를 추가했다. 브라우저가 전체화면을 해제할 때 CSS 상태와 메뉴 상태를 정리하지 않았다.
- 전체화면 클릭은 `main.ts`의 API 제어와 `play-ui.ts`의 CSS 진입 리스너가 나누어 처리했다.
- 화면 UI의 실행 상태 관찰자가 배속 버튼 `aria-pressed`를 직접 `false`로 바꾸고 있었다. 실제 엔진 확인 결과와 별개인 표시 경로였다.
- 복귀 시 사용자 제스처로 전체화면/방향/소리를 다시 요청하는 전용 버튼이 없었다.
- 화면 내 도구와 메뉴/가상 키보드의 레이어 우선순위가 별개였다. 화면 크기가 바뀌어도 도구 버튼을 직접 누를 수 있도록 우선순위를 명시했다.

**재현:** 변경 전 공개 산출물에서 K 2× → 실제 브라우저 전체화면 → `document.exitFullscreen()`을 수행했을 때 실제 Fullscreen 요소는 없어졌지만 `class="play-area immersive"`가 남았다. `artifacts/mobile-ux/before.log`에 실패와 화면을 보존했다. 이 결과는 stale CSS 상태를 입증하며, S25의 배속 터치 불능 원인 전부를 단독으로 확정한 것은 아니다.

### 수정

`src/mobile.ts`의 `installPlayPresentation()`이 화면 복원과 전체화면 종료를 관리한다.

- 실제 `document.fullscreenElement`, CSS 몰입 상태, ScreenOrientation, 문서 visibility, 복원 요청 상태를 구분한다. 진단 snapshot에는 실제 AudioContext 상태도 기존 엔진 진단에서 읽어 포함한다.
- 브라우저가 전체화면을 해제하면 CSS 몰입·열린 메뉴 상태를 정리하고, 실행 중이면 ‘화면 복원’을 표시한다.
- 앱 복귀/포커스 복귀에서는 실제 Fullscreen 상태를 다시 조회하고 화면 배치와 배속 표시를 동기화한다. `fullscreenchange` 이벤트가 누락된 경우에도 이를 수행한다. 자동 전체화면 요청, 자동 엔진 재시작, 자동 속도 변경은 하지 않는다.
- ‘화면 복원’ 한 번으로 CSS 몰입 화면, Fullscreen 요청, 가로 방향 잠금 요청, 기존 오디오 활성화를 요청한다. 사용자가 일시 정지한 게임은 임의 재개하지 않는다.
- Fullscreen/방향 잠금 거부 시 CSS 몰입으로 플레이를 계속할 수 있다. 세로 화면에서는 직접 기기를 돌리도록 안내한다. 오디오가 아직 `running`으로 확인되지 않으면 복원 완료로 가정하지 않는다.
- 복원 요청 중 중복 요청을 막고 세대 번호로 종료 후 늦은 요청을 무효화한다. 게임 종료 후 방향 잠금을 다시 걸지 않는 시험을 추가했다.
- 일반 화면/몰입 화면의 같은 배속 버튼을 사용한다. `renderSpeed()`가 엔진의 실제 확인 응답, 복구 상태와 잠금 사유를 계속 표시한다. 화면 계층의 독자적인 배속 표시 초기화를 제거했다.
- 배경 전환·회전·전체화면 변경에서 입력을 해제한다. 화면 복귀 때 가상 키보드와 메뉴가 남아 조작을 가리지 않게 정리한다.

K 네이티브/Worker/AudioWorklet, 1×↔2× 알고리즘 및 HF1 복구/치명 오류 기준은 변경하지 않았다.

## 2. Enter/ESC 배치

조작 설정에 ‘Enter / ESC 배치’를 추가했다.

- 기본은 기존 가로 배치다.
- 세로 배치에서는 위/아래로 놓는다. 순서 교환은 가로에서 좌우, 세로에서 상하로 작동한다. 안내 문구도 바뀐다.
- `controlLayout()`이 묶음 너비와 높이를 각각 계산한다. `flexDirection`을 배치 방향과 순서 교환에서 함께 결정하여 기존 인라인 속성과 레거시 CSS의 모호함을 제거했다.
- 크기·위치·불투명도·순서·화면 비율 기존 값은 보존한다. 같은 `PLAY_UI_KEY`에 `buttonLayout`만 선택적으로 추가하며, 이전 값에 필드가 없으면 가로로 해석한다.
- 공개/개발 localStorage 이름 분리 방식을 재사용한다. 프로필·세이브·IndexedDB를 변경하지 않는다.

## 3. 버튼 진동

조작 설정의 ‘버튼 진동’은 **기본 꺼짐**이다. 켜면 터치/펜으로 게임 가상 키를 누를 때 `navigator.vibrate(12)`를 요청한다.

- 방향키 4개, Enter, ESC와 기존 가상 키보드의 `data-key` 버튼에 적용한다.
- 같은 pointer의 중복 down은 재진동하지 않는다. 길게 누르기, pointermove와 방향 드래그는 추가 진동을 만들지 않는다.
- 연속 터치에서도 최소 60ms 요청 간격을 두며, 물리 키보드/마우스에는 진동을 요청하지 않는다.
- API 미지원, `false` 반환, 예외를 모두 입력과 분리한다. 브라우저나 기기 정책으로 진동하지 않아도 키 입력은 계속 전달한다.
- 실제 진동 세기/체감과 지원 여부는 Galaxy에서 확인해야 한다. 반환값만으로 하드웨어 진동 성공을 주장하지 않는다.

## 4. 보존 및 변경 범위

| 파일 | 변경 내용 |
|---|---|
| `src/mobile.ts` | 화면 상태 동기화, 복원/종료 요청, 복귀 이벤트 처리 |
| `src/play-ui.ts` | 복원 버튼, 세로 배치/진동 설정, 크기 계산, 화면 컨트롤러 연결 |
| `src/controls.ts` | 수락된 가상 키 pointerdown에만 선택형 진동 연결, 중복 down 방지 |
| `src/haptics.ts` | 입력과 분리된 12ms/60ms 제한 진동 유틸리티 |
| `src/main.ts` | 중복 Fullscreen 핸들러 제거, 기존 오디오 활성화/배속 표시 콜백 연결 |
| `src/style.css` | 도구 레이어/터치 영역, 버튼 묶음 축소 방지 |
| `tests/play-ui.test.ts`, `tests/haptics.test.ts` | 호환 설정/배치 경계/진동 단위 검사 |
| `tests/mobile-ux/presentation.spec.ts`, `playwright.mobile-ux.config.ts` | 복귀·배치·터치·동일 세션 ACK 브라우저 시험 |
| `scripts/build-id.mjs`, `src/build-info.json` | `mobile-ux-1` 빌드 식별 |
| `docs/ed4/`, `docs/ed4-dev/` | 로컬 공개/개발 빌드와 대응 소스 |

저장·복구·PC 세이브 입출력·자동 업데이트 소스와 엔진/오디오/속도 소스가 HEAD와 동일함을 검사했다. 양쪽 산출물에서 vendor/Worker/AudioWorklet 관련 각 127개 파일의 길이·SHA-256이 변경 전과 같았다. 자료: `artifacts/mobile-ux/preservation.json`.

게임/ISO/RAW/세이브를 수정하거나 사용자 브라우저 저장소를 초기화하지 않았다. 앱 복귀 시 기존 숨김 체크포인트 처리는 그대로 유지했다. 그 외 저장 로직을 추가하지 않았다.

## 5. 테스트

- 변경 전 단위: 537 통과, 기존 로컬 자료 지정형 4개 건너뜀 (총 541).
- 최종 단위: **545/545 통과**. 기존 로컬 자료는 읽기 전용 검증에만 사용했다.
- 새 UX 브라우저: **10/10 통과**.
  - 실제 Fullscreen 해제 후 CSS 동기화와 2× 유지.
  - 832×384 및 PC 1440×900에서 제어된 숨김/복귀, 세로 전환, AudioContext suspend/resume, Fullscreen 재진입.
  - 2×→1×→2×의 네이티브 ACK 확인, 단일 Worker/세션 유지, 방향/Enter down-up 일치.
  - Fullscreen/방향 잠금 거부 시 fallback과 배속 버튼 hit-test.
  - 기존 위치 설정, 세로 순서 교환, 화면 경계, 진동 opt-in/예외/미지원, 멀티터치/해제, 재접속 보존.
  - 복원 대기 중 종료 후 늦은 요청이 방향 잠금을 재적용하지 않음.
  - 844×390 Chrome touch/isMobile 에뮬레이션에서 복귀 후 실제 tap과 속도 전환.

추가 UX 검사에서 수동 일시 정지 유지, 실제 합성 오디오 렌더링 재개, 누락된 Fullscreen 이벤트 이후 실제 상태 재조회를 검증했다. 최종 UX 10개는 최종 공개 빌드에서 모두 통과했다.

| 회귀 | 결과 | 로그 |
|---|---|---|
| K/HF1 배속 복구·재시도·치명 오류 보호 | 11/11 | `artifacts/mobile-ux/speed-recovery.log` |
| 9-7/K 오디오·일반 저장·복구·2× 체크포인트 | 8/8 | `artifacts/mobile-ux/save-audio.log` |
| PC 세이브 가져오기·내보내기/원자적 복구/ZIP | 12/12 | `artifacts/mobile-ux/pc-save.log` |
| 자동 업데이트·실행/저장 중 보류·오프라인 | 13/13 | `artifacts/mobile-ux/auto-update.log` |
| 공개/개발 데이터·설정·캐시 격리 | 1/1 | `artifacts/mobile-ux/dev-split.log` |
| 신규 모바일 UX | 10/10 | `artifacts/mobile-ux/browser-final.log` |

브라우저 회귀 합계 **55/55**, 단위 **545/545** 통과. TypeScript, 공개/개발 production 빌드와 자산/SW/대응 소스 무결성 검사도 통과했다. 최초 의도적 구버전 재현 실패 1개는 회귀 통과 수에 포함하지 않았다.

재현 설정: `playwright.mobile-ux.config.ts`, `playwright.speed-recovery.config.ts`의 `recovery.spec.ts`(공개 `ED4_TEST_PUBLIC=1`), `playwright.phase9-8o-followup.config.ts`, `playwright.pc-save.config.ts`, `playwright.auto-update.config.ts`, `playwright.dev-split.config.ts`. 상용 게임 실행 옵트인 시험은 실행하지 않았다. 단위 전체 검사의 기존 로컬 자료 항목은 읽기 전용 파일/ISO 검사다.

화면/오디오/배속 자동 시험은 공개 합성 프로그램 기준이다. 실제 영웅전설4의 앱 전환 장기 실기 시험이 아니다.

## 6. Galaxy S25 Ultra Chrome 최소 확인

1. 게임을 일반 실행하고 2×로 전환한 뒤 전체화면에 들어간다.
2. 다른 앱에 갔다가 Chrome으로 돌아온다. 세로가 되거나 전체화면이 해제되면 **화면 복원**을 한 번 누른다. 방향 잠금이 거부되면 기기를 직접 가로로 돌린다.
3. 게임을 종료하지 않고 배속 버튼의 2×→1×→2× 전환, 이동·Enter·ESC, 소리를 확인한다. 실제 안전장치가 잠근 경우에는 표시되는 이유를 확인한다.
4. 화면·조작 설정에서 세로 배치, 순서 교환, 원하는 크기/위치를 시험한다. 게임 종료·재접속 후 값이 유지되는지 확인한다.
5. 버튼 진동을 켜고 짧게 누르기/길게 누르기/방향 드래그/동시 터치를 확인한다. 진동이 없어도 입력이 정상인지 확인한다.
6. 설정 변경 전후 일반 저장·재실행을 평소 방식으로 확인한다. 사이트 데이터 삭제나 재등록은 필요하지 않다.

## 7. 남은 제약

- Android의 실제 앱 전환, Chrome 버전/제스처 정책, 시스템 회전 잠금 및 Safe Area 동작은 Galaxy 실기 확인 대상이다.
- 브라우저가 Fullscreen·방향·진동을 거절하는 경우 이를 강제로 우회하지 않는다.
- Chrome/OS가 탭 또는 Worker 자체를 강제 종료한 경우 이 UI 변경이 게임 메모리 상태를 복원하는 기능은 아니다. 자동 게임 재시작이나 임의 저장 복원은 구현하지 않았다.
- 네이티브/Worklet 장애나 HF1 안정화 잠금은 화면 복원으로 해제하지 않는다.

Git Add/Commit/Push, 병합 및 원격 배포는 하지 않았다. 모든 변경은 미커밋 상태로 유지한다.

## 8. 로컬 산출물 및 검토 링크

- 공개 `docs/ed4/`: `ed4-mobile-ux-public-20261129004619536-6568f3bc`
- 개발 `docs/ed4-dev/`: `ed4-mobile-ux-dev-20261129004544209-2965fcde`

원격 페이지를 갱신하지 않았다. 실제 공개·개발 URL에서 이 변경을 사용하려면 사용자가 로컬 변경과 산출물을 검토한 후 배포해야 한다.

- [세로 배치](D:/porting/ed4-mobile/artifacts/mobile-ux/browser-final/presentation-vertical-orde-432ce-ptics-multitouch-and-reload/vertical.png)
- [배치·진동 설정](D:/porting/ed4-mobile/artifacts/mobile-ux/browser-final/presentation-vertical-orde-432ce-ptics-multitouch-and-reload/control-settings.png)
- [832×384 복원 후 배속·메뉴](D:/porting/ed4-mobile/artifacts/mobile-ux/browser-final/presentation-background-po-43594--same-session-speed-ACK-832/restored-menu.png)
- [844×390 터치 에뮬레이션](D:/porting/ed4-mobile/artifacts/mobile-ux/browser-final/presentation-touch-emulate-40f55-native-speed-in-one-session/touch-restored.png)
- [PC 복원 후 메뉴](D:/porting/ed4-mobile/artifacts/mobile-ux/browser-final/presentation-background-po-70879-same-session-speed-ACK-1440/restored-menu.png)
- [상세 소스 diff](D:/porting/ed4-mobile/artifacts/mobile-ux/source.diff)
- [보존 검사](D:/porting/ed4-mobile/artifacts/mobile-ux/preservation.json)
