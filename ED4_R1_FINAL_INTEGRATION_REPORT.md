# ED4 R1-HF1 최종 통합 점검

2026-12-04 KST · 개발판 `ed4-external-save-r1-hf1-dev-20261203165023190-9714c996`

**정식판 승격 검토 가능.** 최신 개발판에서 동일한 엔진·화면 크기로 기존 프로필과 신규 프로필을 실행했을 때, 양쪽 모두 배속 왼쪽에 전체화면 버튼 한 개가 표시됐다. 기존 프로필은 재등록 없이 업데이트 직후부터 사용할 수 있었다. Galaxy에서 관측한 **같은 최신판의 프로필별 표시 차이는 재현하지 못했고 원인은 미확정**이다. 이번 점검은 기존 개발판을 그대로 사용했다.

## 전체화면 버튼이 달라지는 조건

| 실제 개발판으로 재현한 조건 | 관측 결과 |
|---|---|
| 독립 버튼 도입 전 `9-8r-hf1-dev-20261111050204267-5d594a7c` | 게임 실행 중 상단 `#game-tools #fullscreen` 0개. 이 빌드는 별도 플레이 도구 모음에 문자 버튼을 둔다. 기존 수동 업데이트 화면에서 R1-HF1을 한 번 적용하자 같은 프로필의 배속 왼쪽에 버튼 1개가 생겼다. |
| 모바일 UX 개발판 `ed4-mobile-ux-release-dev-20261203124236923-aac06b5b` | 업데이트 전부터 상단 버튼 1개. 유휴 상태에서 R1-HF1 자동 업데이트 후에도 같은 위치에 1개였다. |
| R1-HF1 기존 프로필과 같은 브라우저에서 추가 등록한 신규 프로필 | 390×844 CSS px, 동일한 합성 DOS 프로그램과 실행 경로에서 버튼은 각각 44×44 CSS px. 배속 버튼과 상단 높이가 같고 가로 간격은 8px였다. 시험 코드로 스크롤하기 전에 중앙 터치 지점이 버튼에 닿았다. |
| R1-HF1에서 외부 세이브 가져오기 승인 후 실행 | 연결된 프로필에서도 상단 버튼 1개로 실제 전체화면 진입·해제가 가능했다. 가져온 DAT·CFG 및 직전 복구 지점 내용도 확인했다. |

**프로필과 화면 설정.** `Profile.settings`는 DOS 실행 설정이다. 시험한 기존·신규 프로필의 값은 cycles 12000, memory 16, sound sb16, 빈 prelude였고 실행 파일은 모두 `GAME.BAT`였다. 화면·조작 설정은 개발판의 기기별 localStorage 키 `ed4-dev:ed4-play-ui-v1`을 공유한다. 버튼 표시 여부를 저장하는 프로필 필드는 없다. 이전 형식으로 크기 86, X 83, Y 71, 순서 교환, 불투명도 42를 보관한 뒤 업데이트했다. 저장된 JSON은 그대로였고, 누락된 배치와 햅틱은 가로·꺼짐으로 표시됐다. [프로필 자료형](src/model.ts) · [저장소 이름](src/app-storage.ts) · [기본값과 화면 구성](src/play-ui.ts)

**초기화와 표시 조건.** 문서를 열 때 `installPlayUi`가 게임 화면에 메뉴·전체화면·배속 버튼을 한 번 생성하고 `installPlayPresentation`이 전체화면 클릭을 연결한다. `startGame`과 종료 경로는 실행 상태와 표시를 갱신한다. 일반 실행 화면과 CSS 몰입 화면 모두 도구 모음을 표시한다. 일반 화면에서 숨기는 버튼은 플레이 메뉴다. 전체화면 버튼은 실제 `document.fullscreenElement`에 따라 아이콘과 진입·해제 동작을 바꾼다. 실제 전체화면이 풀린 뒤에도 몰입 의도가 유지되면 버튼은 ‘전체화면 복원’이 된다. 터치 환경은 실행 클릭 자체로 실제 전체화면에 들어갈 수 있어 첫 표시가 ‘전체화면 해제’일 수도 있다. [실행 수명주기](src/main.ts) · [전체화면·방향 처리](src/mobile.ts) · [표시·터치 영역](src/style.css) · [실행기 레이아웃](src/launcher-layout.ts)

**캐시와 배포본.** 구버전 문서가 계속 실행되는 동안에는 구버전의 버튼 배치가 보인다는 점을 재현했다. Galaxy에서 문제가 발생한 시점의 로드된 코드 ID·서비스 워커 ID·화면 캡처는 확보되지 않았다. 현재 서버 버전 일치나 재등록 뒤의 성공만으로 해당 기기에서 구버전 캐시가 원인이었다고 판정할 수 없다.

| 대조 범위 | 확인 결과 |
|---|---|
| GitHub Pages 개발판 ↔ 로컬 `docs/ed4-dev` | 매니페스트, SW, HTML, assets의 JS·CSS 7개까지 총 10개 응답의 SHA-256 일치. 검사 당시 매니페스트와 메인 JS 해시는 각각 `b7a54d0bc01b568301f348c8f603e145e761f5d9bf81bd99cdcd8f0a01b4cbbe`, `31022f60a7f7d624c32045ffcd447feb437c3bd9942b2db30aeae1ecdd5e3274`. [배포 매니페스트](https://baptoria.github.io/porting-pj/ed4-dev/build-manifest.json) |
| 로컬 개발판 전체 검증 | 매니페스트 143개 항목의 길이와 SHA-256 및 SW 해시 일치. 배포용 소스 ZIP의 `src/` 115개 중 114개가 작업 트리와 바이트 단위 일치. 나머지 `build-info.json`은 빌드별로 생성되며, ZIP의 개발판 값은 개발판 매니페스트와 일치했다. [검사 결과](artifacts/r1-final-integration/manifest-check.json) |
| 기존 공개판 | `docs/ed4` 파일 목록과 158개 전체 해시가 R1 작업 전 보존 목록과 일치했다. [비교 기준](artifacts/external-save-r1/before.json) |

## 기존 사용자 업데이트 시험

실제 이전 개발판 산출물 두 개를 같은 localhost 출처·같은 `/porting-pj/ed4-dev/` 범위에서 번갈아 제공했다. 각 시험에서 이전 UI로 폴더를 등록하고 합성 게임 안에서 수동 저장한 뒤 정상 종료했다. 업데이트 직전과 최신 코드 최초 실행 직전에 키·메타데이터·바이너리를 포함해 IndexedDB 레코드 전체를 비교했다.

| 항목 | 결과 |
|---|---|
| 게임 등록 및 내부 저장 | 두 경로 모두 PASS. 각각 archives 1개, profiles 1개, saves 1개, recovery 2개 일치. 선택 프로필 ID, 실행 파일, 조작 설정 원문 보존. `SAVE/MANUAL.DAT`의 실제 저장 바이트 확인. |
| 최초 실행·종료 후 재실행·탭 재접속 | PASS. 최신 프런트엔드 및 활성 SW의 ID 확인. 기존 프로필의 버튼 개수·배치·클릭 동작이 매번 같았다. 같은 기기에서 새로 등록한 다른 ID의 프로필과도 비교했다. |
| 앱 전환·복귀 | PASS(이벤트 모사). 업데이트한 프로필에서 포커스 이탈과 실제 전체화면 해제를 일으켰다. 복귀 후 CSS 몰입 유지, ‘복원’ 표시, 클릭 재진입 확인. |
| 실행 중 업데이트 | PASS. 실제 이전 개발판에서 새 SW가 대기 상태에 도달한 뒤에도 구 프런트엔드에서 합성 DOS 저장 명령을 수행했다. 저장 후 종료하자 최신판으로 전환됐고 저장 바이트가 남았다. |
| 브라우저 완전 종료·오프라인 재접속 | PASS. 합성 전용 Chrome 프로필로 프로세스를 닫고 같은 디렉터리에서 새 Chrome을 시작했다. 오프라인에서 최신판과 기존 데이터를 불러와 터치 모드로 게임을 실행하고 전체화면을 전환했다. |

[버튼 도입 전 프로필 비교값](artifacts/r1-final-integration/update-verified/developer-profile-upgrade--a5312-oper-profile-from-preButton/comparison.json) · [모바일 UX 프로필 비교값](artifacts/r1-final-integration/update-verified/developer-profile-upgrade--ff810-loper-profile-from-mobileUx/comparison.json) · [기존 프로필 화면](artifacts/r1-final-integration/update-verified/developer-profile-upgrade--a5312-oper-profile-from-preButton/existing-profile.png) · [신규 프로필 화면](artifacts/r1-final-integration/update-verified/developer-profile-upgrade--a5312-oper-profile-from-preButton/new-profile.png)

## 최신 개발판 모바일 UX 전수 점검

아래 PASS는 격리된 Windows Chrome이 실제 개발판 번들을 실행한 결과다. 터치·화면 크기·앱 전환 이벤트는 시험 조건으로 제어했다.

| 기능 | 소스 | 실제 개발 빌드 | UI 표시 | 동작 검증 |
|---|---|---|---|---|
| 독립 전체화면 | play-ui, mobile, style | PASS | PASS · 배속 왼쪽 한 개, 진입·해제 아이콘 | PASS · 각 클릭 후 실제 fullscreenElement 확인 |
| 화면 자동 복귀 | mobile | PASS | PASS · 복귀 후 CSS 몰입·조작부 | PASS · 숨김/복귀 후 입력 해제와 같은 실행 세션 유지 |
| 실제 전체화면 복귀 | mobile | PASS | PASS · 실제 해제 후 복원 표시 | PASS · 클릭 재진입, 이벤트 누락 후 상태 재조정 |
| 가로 화면·방향 잠금 | main, mobile, style | PASS | PASS · 가로/세로 전환, 거부 시 안내 | PASS · 가로 잠금 요청·해제 호출 및 거부 경로. Galaxy 물리 회전 미검증 |
| ESC·Enter | play-ui, controls | PASS | PASS · 가로 기본값, 세로 배치·순서 교환 | PASS · 위치·동시 입력·눌림 해제·설정 재접속 |
| 햅틱 | haptics, controls, play-ui | PASS | PASS · 설정 기본 꺼짐과 선택 유지 | PASS · 활성 터치 입력의 12ms 진동 API 호출, 중복 억제. 현 빌드 기기 진동 미검증 |
| 1×/2× 배속 | speed-control, main | PASS | PASS · 배속 버튼과 눌림 상태 | PASS · 실제 워커 응답, 앱 복귀 후 같은 세션에서 2× 유지·재전환 |
| 배속 안정화 | speed-health, speed-control, main | PASS | PASS · 안정화 중 상태와 재활성화 | PASS · 합성 오디오 오류 후 1× 복귀·재시도, 치명 오류에서 제한 유지 |
| 오디오 | emulator-audio, worklet-audio, mobile | PASS | PASS · 중단 상태 안내 | PASS · 실제 AudioContext 중단·클릭 재개, 합성 PCM 출력 재관측, 수동 일시 정지 유지. 스피커 청음 미검증 |
| 자동 업데이트 | launcher-update, SW, main | PASS | PASS · 현재 코드·활성 SW·대기 표시 | PASS · 실행 중 전환 보류, 정상 종료 후 안전한 적용, 오프라인 재시작 |

[모바일 UX 13건](artifacts/r1-final-integration/mobile.log) · [배속 안정화 11건](artifacts/r1-final-integration/speed.log) · [이전 개발판 업데이트 4건](artifacts/r1-final-integration/update-verified.log) · [복귀 후 가로 화면](artifacts/r1-final-integration/mobile/presentation-background-po-43594--same-session-speed-ACK-832/restored-menu.png)

## R1-HF1 세이브 보존

- **내부 저장·복구** — 내부 트랜잭션 실패 시 외부 미반영, 체크포인트 후 백업, 가져오기 직전 복구 지점, 소비한 S99의 무단 재반입 방지를 확인했다.
- **폴더 연결·동기화** — 프로필별 WEB_SAVE 생성과 재연결, 쓰기 권한 재요청·거부 후 내부 실행, 미소유 폴더 보호, 기존 사용자의 재등록 없는 연결 경로를 검증했다. 외부 파일은 격리된 OPFS 시험 폴더로 대체하고 권한 응답을 제어했다.
- **충돌 해결** — 양방향 DAT 교체 시 단일 BACKUP 폴더, 현지 날짜·시간 접미사와 동일 초 일련번호, CFG 제외, 보류·취소, 부분 실패와 재시도, 기존 백업의 복원·다운로드·삭제를 확인했다. 일반 체크포인트와 신규 슬롯의 불필요한 백업 생성, 프로필 간 혼입, 공개판에서 개발판 백업 노출도 검사했다. 독립 OS 프로그램이 마지막 재검사 직후 쓰는 기존 경쟁 조건은 남는다.
- **사용자 실기 근거** — Galaxy R1-HF1에서 신규 등록·실행·외부 폴더 연결·외부 파일 인식 및 적용은 사용자 PASS. 같은 이름 DAT 충돌 시 교체 전 바이트 백업은 자동화 PASS이며 이번 Galaxy 실기에서는 미확인이다.

[HF1·R1 브라우저 시험 19건](artifacts/r1-final-integration/external-verified.log) · [기존 HF1 정책과 실험 범위](ED4_EXTERNAL_SAVE_R1_HF1_REPORT.md)

## 변경 파일과 시험 이력

| 변경 파일 | 변경 목적 |
|---|---|
| [tests/mobile-ux/presentation.spec.ts](tests/mobile-ux/presentation.spec.ts) | 동일 UX 시험을 개발판 경로와 개발판 설정 키에서도 수행하도록 선택 인자를 추가했다. 기본 공개판 시험 경로는 유지한다. |
| [scripts/serve-auto-update-test.mjs](scripts/serve-auto-update-test.mjs) | 로컬 시험 서버가 요청받은 이전 개발판 디렉터리 전체를 원래 바이트 그대로 제공한다. |
| [tests/auto-update/developer-profile.spec.ts](tests/auto-update/developer-profile.spec.ts) | 실제 구버전 등록·저장, 업데이트, 기존·신규 프로필 비교, 실행 중 보류, Chrome 종료 후 오프라인 재실행 시험을 추가했다. |
| [tests/external-save/roundtrip.spec.ts](tests/external-save/roundtrip.spec.ts) | 외부 세이브 승인 후 게임에서 독립 버튼으로 전체화면 진입·해제하는 단계와 실제 브라우저 상태 검사를 추가했다. |
| 이 보고서 및 [시험 산출물](artifacts/r1-final-integration/) | 비교 JSON·화면 캡처·회귀 결과를 보관했다. |

단위 시험은 48개 파일에서 548건 통과, 4건 건너뜀이다. 4건은 로컬 원작 ISO·두기 폴더·실제 PC 세이브를 지정해야 하는 선택 시험이다. 브라우저 시험은 모바일 UX 13건, 배속 11건, 개발판 업데이트 4건, 외부 세이브 19건으로 총 47건이다. 터치 재시작 시험을 추가하며 첫 버튼 이름을 ‘진입’으로 고정한 검사가 한 차례 실패했다. 실제로는 실행 클릭에서 전체화면에 들어갔고 버튼은 올바르게 ‘해제’를 표시했다. 시험을 실제 브라우저 상태에 맞춘 뒤 재실행했다. 실행기 코드와 빌드는 수정하지 않았다. [단위 시험](artifacts/r1-final-integration/unit.log) · [실패 로그](artifacts/r1-final-integration/update.log) · [재검증 로그](artifacts/r1-final-integration/update-verified.log)

## 승격 판단 및 남은 Galaxy 확인

개발판을 승격 후보로 유지한다. 실제 Galaxy에서 기존 프로필의 버튼 차이가 다시 나타나는지와 동명 DAT 충돌 백업 결과를 사용자가 검토한 뒤 공개판 반영을 결정할 수 있다. 승격 작업 시 개발판 전용으로 연결된 저장 기능을 공개판 진입점에서도 별도로 검증해야 한다. 이번 점검에서 공개판 빌드·배포나 Git 변경 작업은 수행하지 않았다.

1. 남아 있는 기존 프로필로 게임을 실행한다. 현상이 다시 보이면 재등록하기 전에 **고급 도구 → 실행기 버전 · 업데이트**에서 현재 코드·서비스 워커·온라인 배포·대기 중 ID를 기록한다. 배속 버튼을 포함한 게임 화면, 화면 방향, 일반/몰입 여부, 앱 복귀 직후인지도 함께 남기면 구버전 잔류와 화면 배치 문제를 구분할 수 있다.
2. 같은 프로필에서 배속 왼쪽 버튼으로 진입·해제하고, 다른 앱에 다녀온 뒤 복원 버튼으로 재진입한다. 기기의 가로 잠금, 터치 진동, 실제 음악·효과음도 확인한다.
3. 시험 전용 프로필·DAT로 게임 정상 종료 후 같은 이름의 다른 DAT를 넣는다. 외부 선택과 내부 선택 각각에서 바뀌기 전 쪽이 BACKUP에 남는지, 재실행 시 같은 충돌이 반복되지 않는지 확인한다.
