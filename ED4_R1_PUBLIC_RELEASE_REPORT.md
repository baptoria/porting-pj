# ED4 R1-HF1 정식판 승격 보고서

**공개판 빌드 ID** `ed4-external-save-r1-hf1-public-20261203175304433-8747911c`  
**생성 시각** 2026-12-04 02:53:04 KST · **대상** `public` · **버전** `external-save-r1-hf1`

R1-HF1 외부 세이브와 모바일 UX를 공개판 설정으로 빌드했다. 이전 공개판으로 등록한 프로필이 재등록이나 사이트 데이터 삭제 없이 새 공개판으로 업데이트되어 기존 세이브로 실행됐다. 게시 대상은 [docs/ed4](docs/ed4/)다. 원격 배포는 사용자에게 남아 있다.

## 반영 기능

| 사용자가 하는 일 | 공개판 동작 |
|---|---|
| 게임 등록 또는 기존 게임 연결 | 지원 환경에서 ‘게임 폴더 선택 · 저장 폴더 연결’로 등록하면 등록 루트 아래 WEB_SAVE와 프로필별 하위 폴더를 구성한다. 이미 등록된 프로필은 홈의 **저장 관리 → 자동 백업 폴더 관리**에서 연결한다. 파일 입력 등록과 외부 폴더 없이 내부 저장만 사용하는 경로도 유지한다. |
| 게임에서 저장 | 기존 DOSBox 스냅샷과 보호된 IndexedDB 저장을 먼저 확정한다. 외부 사본은 직렬로 갱신하고 다시 읽어 검증한다. 권한 상실·용량 부족·부분 반영 시 내부 저장을 유지한다. |
| PC나 다른 기기에서 DAT·CFG 이전 | 다음 게임 실행 전에 마지막 동기화 기준과 양쪽 내용을 비교한다. 파일별로 외부 사용·내부 사용·보류·실행 취소가 가능하다. 승인한 가져오기는 복구 지점을 만들고 즉시 적용한다. |
| 동명 DAT 충돌 해결 | 실제로 교체될 쪽의 DAT를 해당 프로필의 단일 BACKUP에 기록하고 검증한다. 원래 이름에 현지 시각 `YYYYMMDD_HHMMSS`를 붙이고 동일 초에는 일련번호로 구분한다. CFG와 일반 체크포인트는 충돌 사본을 만들지 않는다. 보류한 파일과 소비된 S99는 자동으로 덮어쓰거나 되살리지 않는다. |
| 저장 관리 및 복구 | 홈과 플레이 메뉴에서 현재 유효 파일, 개별 다운로드·선택 ZIP, PC 호환 SAVE ZIP 가져오기·내보내기, 내부 복구 지점 및 외부 충돌 백업의 복원·다운로드·삭제를 사용할 수 있다. 원작 SAVE를 보존하며, WEB_SAVE·BACKUP은 게임 등록과 실행 번들에서 제외한다. |
| 모바일 플레이 | 배속 왼쪽의 전체화면 버튼, 실제 상태에 맞춘 아이콘과 재진입, 앱 복귀 시 몰입 화면, 가로 방향 잠금 요청, ESC·Enter 배치·순서, 햅틱, K 엔진 배속·오디오 복구, 실행 중 업데이트 보류를 유지한다. |

공개판의 기존 게임 등록 화면은 폴더 중심으로 유지했다. 기존에 등록한 ZIP 기반 프로필도 같은 저장 관리 경로로 연결할 수 있다. SAVE ZIP의 가져오기·내보내기는 양쪽 빌드에서 지원한다. 엔진 진단·시험 실행은 기존 개발판 전용 정책을 유지한다.

[모바일 저장 관리](artifacts/r1-public-release/final-external-save/folder-registration-permis-331b8-lved-from-play-after-reload/manager-mobile.png) · [PC 저장 관리](artifacts/r1-public-release/final-external-save/folder-registration-permis-331b8-lved-from-play-after-reload/manager-desktop.png) · [충돌 선택](artifacts/r1-public-release/final-external-save/conflict-hf1-partial-archi-a1697-nd-retry-without-duplicates/choices.png) · [이전 저장 복구](artifacts/r1-public-release/final-external-save/conflict-hf1-flat-DAT-arch-11055-restore-download-and-delete/recovery.png)

## 업데이트와 기존 데이터

승격 전 `docs/ed4/` 158개 파일을 보존하고 동일한 localhost 출처와 `/porting-pj/ed4/` 경로에서 실제 이전 공개판 `ed4-mobile-ux-release-public-20261203124316664-29ddd58f`에서 위 공개판으로 전환했다. 합성 DOS 게임 등록·저장·정상 종료 후의 레코드를 새 프런트엔드 최초 실행 전에 대조했다.

- 원본 아카이브 1개, 프로필 1개, 내부 세이브 1개, 복구 지점 2개의 레코드와 바이너리가 일치했다. 선택 프로필 ID와 실행 파일 `GAME.BAT`, 기존 화면 설정 JSON도 같았다. 신규 설정 필드가 없던 경우 가로 배치와 햅틱 꺼짐이 적용됐다.
- 업데이트한 기존 프로필과 신규 프로필에서 전체화면 버튼이 각각 한 개였다. 390×844 CSS px 화면에서 버튼은 44×44px, 배속과의 간격은 8px였다. 클릭 후 브라우저의 실제 전체화면 요소를 확인했다.
- 실행 중 새 SW가 대기하는 동안 구판에서 저장 명령을 처리했고 정상 종료 후 전환됐다. Chrome 프로세스를 닫고 같은 시험 프로필로 오프라인 재시작한 뒤에도 최신판과 저장을 다시 사용할 수 있었다.

[기존·신규 프로필 비교 기록](artifacts/r1-public-release/final-update/developer-profile-upgrade--b630b-g-ed4-profile-from-mobileUx/comparison.json) · [실제 업데이트 및 자동 업데이트 시험](artifacts/r1-public-release/final-update.log)

## 공개판·개발판 격리

| 저장 대상 | 공개판 | 개발판 |
|---|---|---|
| 게임·프로필·세이브·복구 IndexedDB | `ed4-mobile-v1` | `ed4-mobile-dev-v1` |
| 음악 IndexedDB / OPFS 하위 폴더 | `ed4-music-v1` / `ed4-music` | `ed4-music-dev-v1` / `ed4-dev-music` |
| localStorage | 기존 키 그대로. 예: `ed4-play-ui-v1` | `ed4-dev:` 접두사 |
| 쓰기 Web Lock | `ed4-mobile-writer` | `ed4-mobile-dev-writer` |
| 외부 연결·동기화·충돌 백업 관리 IndexedDB | `ed4-mobile-external-save-v1` | 기존 `ed4-mobile-dev-external-save-v1` |
| WEB_SAVE 아래 프로필 폴더 / 소유 표시 | `이름__public-ID` / `public/ID` | `이름__dev-ID` / `developer/ID` |
| SW 및 셸 캐시 | `/porting-pj/ed4/` 범위와 해당 경로를 인코딩한 캐시 접두사 | `/porting-pj/ed4-dev/` 범위와 해당 경로를 인코딩한 캐시 접두사 |

공유할 수 있는 부분은 사용자 지정 상위 폴더와 그 아래의 WEB_SAVE 루트다. 두 빌드의 연결 핸들, 비교 해시, 미완료 작업, 충돌 백업 식별 기록은 각자의 외부 연결 DB에 저장된다. DAT 작업은 프로필 폴더의 소유 표시와 디렉터리 핸들을 검증한 뒤 수행한다.

**같은 이름·같은 ID 시험.** 하나의 출처에서 양쪽 실행기를 열고, 같은 합성 등록 정보와 프로필 ID를 두 카탈로그에 넣어 동일한 외부 상위 폴더를 연결했다. 한 빌드에서 외부 DAT `from PC`를 채택하자 그쪽에만 교체 전 `mine`이 BACKUP으로 남았다. 다른 빌드의 활성 DAT는 `mine`이었고 해당 복구 목록은 비어 있었다. 별도 시험에서는 양쪽 RAW·세이브·설정·Web Lock·SW 범위와 캐시 및 한쪽 업데이트 중 다른 쪽 게임 지속을 확인했다. [충돌·격리 시험](tests/external-save/conflict-hf1.spec.ts) · [같은 출처 격리 시험 결과](artifacts/r1-public-release/final-isolation.log)

## 빌드 무결성

공개판 환경에서 `npm run build`를 실행했다. 매니페스트에 기록된 **143개 파일 전체**의 길이와 SHA-256 및 SW 해시가 일치했다. HTML 진입 경로, 워커 빌드 ID와 대응 소스 ZIP의 빌드 ID를 검사했다. ZIP의 `src/`, `scripts/`, `tests/` 462개 파일도 작업 트리와 직접 대조했다. 개발판 `ed4-external-save-r1-hf1-dev-20261203165023190-9714c996`의 158개 파일 목록과 SHA-256은 승격 전과 동일했다.

| 산출물 | SHA-256 |
|---|---|
| 공개판 build-manifest.json | `3e0c9d2b7179535afc085e6419f9d1432356ae232a2b889cbeb4afa26ae8cb97` |
| 공개판 sw.js | `51a91765dd25fbb175df943a2df80e699f6d96371b8ecf88d21c8f5c6ef26b59` |

[공개판 매니페스트](docs/ed4/build-manifest.json) · [최종 빌드 로그](artifacts/r1-public-release/build-final.log) · [독립 해시 검증 결과](artifacts/r1-public-release/release-proof.json)

## 자동화 시험

공개판 및 양쪽 빌드 간 브라우저 회귀 72건과 기존 개발판 비교 19건을 실행했다. Windows Chrome의 격리된 브라우저 프로필, 합성 DOS 프로그램과 DAT·CFG·RAW를 사용했다. 외부 폴더 자동화는 실제 브라우저 파일 핸들과 OPFS 시험 폴더를 사용하고, 선택 및 권한 응답은 시험 코드로 제어했다.

| 시험 | 결과 | 주요 관측 |
|---|---|---|
| 전체 단위 시험 | 548 PASS, 4 SKIP | 48개 시험 파일. 실제 게임 ISO·두기 폴더·PC 세이브 경로를 요구하는 선택 시험 4건 제외. [로그](artifacts/r1-public-release/unit.log) |
| 공개판 R1·HF1 외부 저장 | 19 PASS | 연결·권한 재요청·거부, 내부 실패 격리, 초기·증분 백업, 실행 전 반입, DAT 양방향 충돌·복원, CFG 제외, 부분 실패·재시도, 삭제된 S99, 같은 ID 격리. [로그](artifacts/r1-public-release/final-external-save.log) |
| 공개판 PC 세이브 이전 | 12 PASS | 개별 DAT, SAVE 폴더·ZIP, 원래 파일명·바이트, 병합·교체 미리보기, 복구 지점 실패 후 재시도, 화면 크기별 조작. [로그](artifacts/r1-public-release/final-pc-save.log) |
| 공개판 모바일 UX | 13 PASS | 전체화면 진입·해제·복귀, 방향 잠금 거부, 세로 배치, 햅틱 호출, 터치 입력, 합성 오디오 재개. [로그](artifacts/r1-public-release/final-mobile-ux.log) |
| 공개판 배속·오디오 안정화 | 11 PASS | 실제 워커 1×/2× 응답, 일시적 오류 후 재활성화, 늦은 응답 격리 및 치명 오류 시 제한. [로그](artifacts/r1-public-release/final-speed-recovery.log) |
| 공개판 업데이트 | 16 PASS | 실제 직전 공개판 전환 3건, 자동 업데이트 회귀 13건. 다중 탭, 저장 실패, 혼합 배포·통신 중단, 오프라인 재시작 포함. [로그](artifacts/r1-public-release/final-update.log) |
| 공개판·개발판 동일 출처 통합 | 1 PASS | 양쪽 게임·음악·저장·권한 범위와 캐시 보존. [로그](artifacts/r1-public-release/final-isolation.log) |
| 기존 개발판 R1·HF1 비교 | 19 PASS | 같은 회귀 시나리오를 기존 개발판에서도 실행. [로그](artifacts/r1-public-release/final-dev-external-save.log) |

예비 격리 시험 한 건은 이전 UI 경로에서 숨겨진 저장 공간 관리 버튼을 직접 클릭해 실패했다. 실제 메뉴 경로인 **저장 관리 → 고급 설정 → 저장 공간 관리**를 거쳐 같은 저장소 검사를 수행하도록 시험을 수정했다. [예비 실패 로그](artifacts/r1-public-release/isolation.log)

## 남은 제한 및 실기 상태

- 사용자 Galaxy Chrome에서 R1-HF1 개발판의 등록·실행·외부 폴더 연결·외부 세이브 인식 및 적용을 확인했다. **동명 DAT 충돌 백업은 자동화 PASS, Galaxy 실기 미확인** 상태로 승격했다. 이 공개판 빌드 자체의 Galaxy 실행, 물리 방향 잠금·진동·오디오 청음도 남아 있다.
- 기존 Galaxy 프로필에서 전체화면 버튼이 일시적으로 보이지 않았던 원인은 미확정이다. 이번 승격에서 버튼 구현이나 프로필 설정 형식은 바꾸지 않았다.
- Galaxy에서 사이트 탭을 모두 닫은 뒤 쓰기 권한 재승인이 필요할 수 있다. 외부 파일 교체는 게임 정상 종료 후 진행한다. 외부 프로그램이 최종 해시 확인 직후 같은 파일을 바꾸는 짧은 경쟁 조건은 남는다.
- 실사용자 브라우저 데이터·원작 파일은 사용하지 않았다. 결과는 로컬 공개판 산출물 기준이다.

## 커밋 대상 파일 목록

아래 목록은 현재 HEAD 대비 승격에 필요한 미커밋 파일과 이전 단계에서 누적된 의존 파일이다. `M`은 수정, `A`는 신규, `D`는 이전 번들 삭제다. 해시 파일명이 있는 `docs/ed4/assets/`의 추가와 삭제도 같은 공개판 산출물에 속한다.

### 실행기 소스와 빌드 도구

```text
M scripts/build-id.mjs
M src/app-storage.ts
M src/archive.ts
M src/build-info.json
A src/conflict-backups.ts
A src/conflict-recovery-ui.ts
A src/conflict-resolution.ts
A src/external-controls.ts
A src/external-folder.ts
A src/external-path.ts
A src/external-review.ts
A src/external-sync.ts
M src/folder-registration.ts
M src/launcher-layout.ts
M src/main.ts
M src/mobile.ts
M src/pc-save-export.ts
M src/pc-save-import.ts
M src/play-ui.ts
M src/public-launcher.ts
M src/recovery-ui.ts
A src/save-filenames.ts
A src/save-manager.ts
M src/save-transfer.css
M src/simple-import-ui.ts
M src/source-import.ts
M src/source-worker.ts
M src/style.css
M src/zip-index.ts
M src/zip-worker.ts
```

### 회귀 시험과 로컬 시험 서버

```text
A playwright.external-save.config.ts
M scripts/serve-auto-update-test.mjs
M tests/app-storage.test.ts
A tests/auto-update/developer-profile.spec.ts
A tests/conflict-backups.test.ts
M tests/dev-split/isolation.spec.ts
A tests/external-save/checkpoint.spec.ts
A tests/external-save/concurrent-file.spec.ts
A tests/external-save/conflict-hf1.spec.ts
A tests/external-save/consumption.spec.ts
A tests/external-save/fixture.ts
A tests/external-save/folder.spec.ts
A tests/external-save/management.spec.ts
A tests/external-save/manual-import.spec.ts
A tests/external-save/roundtrip.spec.ts
A tests/external-sync.test.ts
M tests/mobile-ux/presentation.spec.ts
M tests/pc-save/export.spec.ts
M tests/pc-save/import.spec.ts
```

### 공개판 게시 파일

```text
D docs/ed4/assets/launcher-update-BNfU57UV.js
A docs/ed4/assets/launcher-update-yLcwicxB.js
A docs/ed4/assets/main-3A_BXrJQ.css
A docs/ed4/assets/main-4noMolkx.js
D docs/ed4/assets/main-CxSqYsFb.css
D docs/ed4/assets/main-O0znL5Iw.js
A docs/ed4/assets/runtime-worker-CVLyVz0m.js
D docs/ed4/assets/runtime-worker-qN4wlFPP.js
D docs/ed4/assets/source-worker-BRS-T0Qg.js
A docs/ed4/assets/source-worker-C0XNBWPV.js
A docs/ed4/assets/update-DaH17P3a.js
D docs/ed4/assets/update-VuZd0bHU.js
A docs/ed4/assets/zip-worker-B4euzVlv.js
D docs/ed4/assets/zip-worker-BR8_C7kl.js
M docs/ed4/build-manifest.json
M docs/ed4/index.html
M docs/ed4/sources/ed4-mobile-source.zip
M docs/ed4/sw.js
M docs/ed4/update.html
```

### 보고서

```text
A ED4_SAVE_ARCHITECTURE_AUDIT.md
A ED4_EXTERNAL_SAVE_R1_REPORT.md
A ED4_EXTERNAL_SAVE_R1_HF1_REPORT.md
A ED4_R1_FINAL_INTEGRATION_REPORT.md
A ED4_R1_PUBLIC_RELEASE_REPORT.md
```

로컬 증빙과 직전 공개판 사본은 `artifacts/r1-public-release/`에 있다. 기존 R0 실험 자료와 별도 개발판 산출물은 이번 공개판 커밋 목록에서 제외했다. 스테이징·커밋·원격 배포는 수행하지 않았다.
