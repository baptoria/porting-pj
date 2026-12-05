# ED4 저장 핫픽스 정식판 승격 보고서

**공개판 빌드 ID** `ed4-immediate-save-hotfix-public-20261205063842971-080a893c`  
**빌드 시각** 2026-12-05 15:38:42 KST · **대상** `public` · **게시 경로** `/porting-pj/ed4/`

일반 세이브 유실 방지, 게임 자체 정상 종료 및 외부 백업 완료 처리, 쓰기 완료 감지 기반 즉시 저장을 공개판 설정으로 정식 빌드했다. 기존 R1-HF1 공개판에서 게임을 재등록하거나 사이트 데이터를 지우는 과정 없이 갱신했다. 업데이트 전 세이브를 DOS에서 읽고, 다음 세이브를 이전에 연결한 Windows 폴더에서 확인했다. 결과물은 로컬 미커밋 상태다. [공개판 매니페스트](docs/ed4/build-manifest.json)

## 반영된 저장 동작

| 작업 | 공개판 동작 |
|---|---|
| 일반 슬롯 저장·이름 변경·교체 | DOS의 실제 파일 목록과 SAVE 바이트를 대조한다. 수정 시간이 유지된 이름 변경도 반영하고, 삭제 기록이 남은 경로에 일반 파일이 재생성되면 새 바이트를 사용한다. 일반 텐트 세이브와 소비성 S99의 기존 삭제·복구 정책을 구분한다. |
| 게임 안에서 저장 | 쓰기 핸들이 닫힌 뒤 해당 경로들의 변경을 모아 기존 보호 트랜잭션으로 IndexedDB에 확정한다. 같은 내용의 반복 저장은 생략하며, 확정 중 도착한 다음 변경을 이어서 처리한다. 내부 확정 후 별도로 외부 파일을 쓰고 재읽어 검증한다. |
| 게임 자체 정상 종료·실행기의 ‘저장 후 종료’ | 등록한 최상위 DOS 프로그램 또는 BAT의 반환을 세션별로 감지한다. 최종 내부 저장을 먼저 확정하고 외부 검증 상태를 표시한다. 외부 실패·시간 초과 시 재시도 또는 내부 저장으로 종료를 선택할 수 있다. |
| 보조 저장·복구 | 기존 30초 체크포인트와 문서 숨김 저장을 유지한다. 열린 세이브의 부분 바이트는 확정하지 않는다. R1-HF1의 기존 복구 지점, 실행 전 외부 변경 확인, 충돌 선택 및 단일 BACKUP 폴더의 DAT 보호를 유지한다. |

승격 중 게임 런타임에는 추가 변경을 하지 않았다. 빌드 식별자와 공개판에서 시험을 실행하기 위한 설정·시험 코드만 조정했다. 승인된 개발판의 소스 ZIP과 공개판 소스 ZIP에서 빌드 메타데이터를 제외한 런타임 소스 및 저장 워커 **117개**를 대조했다. 공개판 매니페스트 **145개**의 길이·SHA-256, 서비스 워커 해시, 소스 ZIP 무결성을 검증했다. 개발판 배포 디렉터리 **160개 파일**의 경로와 바이트도 승격 전후 동일하다. [무결성 기록](artifacts/immediate-save-public/integrity.json)

## 기존 공개판 업데이트와 데이터 보존

실제 직전 공개판 `ed4-external-save-r1-hf1-public-20261203175304433-8747911c`의 158개 파일을 빌드 전에 보관하고 원본과 대조했다. Windows Chrome의 격리된 프로필에서 동일한 localhost 출처와 실제 공개판 경로를 사용해 이전 서비스 워커에서 새 서비스 워커로 업데이트했다.

- **저장 레코드·외부 연결**. 업데이트 전후 등록 아카이브·프로필·세이브·복구 지점, 외부 미러 기록과 프로필별 디렉터리 이름, 기존 DAT·BACKUP 파일을 대조했다. 브라우저 내부 시험 폴더에서 복원한 부모·자식 핸들의 동일성과 데이터 일치를 확인했다. [기존 연결·충돌 백업 시험](tests/auto-update/exit-public-folder.spec.ts)
- **실제 Windows 외부 폴더**. 이전 공개판에서 실제 임시 디렉터리 연결과 쓰기 권한을 승인하고 `SLOT.DAT`에 `first-complete`를 저장했다. 새 공개판에서 폴더를 다시 선택하지 않고 DOS로 이 바이트를 읽었다. `second-complete`로 덮어쓴 뒤 내부 완료 표시와 IndexedDB 바이트를 확인했고, 게임 자체 종료에서 외부 백업 완료를 확인했다. Windows에서 같은 프로필 디렉터리의 파일을 다시 읽어 바이트와 폴더 표식을 대조했다. 프로필 ID와 기존 복구 지점도 보존됐다. [실제 폴더 업데이트 시험](tests/auto-update/save-hotfix-public.spec.ts)
- **30초 보조 체크포인트**. 탭을 계속 표시한 상태에서 합성 DOS가 즉시 저장 대상 밖의 `SIDE.DAT`를 썼다. 즉시 내부 저장에 없던 파일이 기존 주기 체크포인트 후 올바른 바이트로 반영됐다. [공개판 업데이트·주기 저장 결과](artifacts/immediate-save-public/public-update-final.log)

## 공개판·개발판 격리

| 대상 | 공개판 | 개발판 |
|---|---|---|
| 게임·저장 IndexedDB | `ed4-mobile-v1` | `ed4-mobile-dev-v1` |
| 외부 핸들·미러 IndexedDB | `ed4-mobile-external-save-v1` | `ed4-mobile-dev-external-save-v1` |
| 외부 디렉터리 소유 구분 | `__public-<ID>` | `__dev-<ID>` |
| 음악 DB / OPFS 루트 | `ed4-music-v1` / `ed4-music` | `ed4-music-dev-v1` / `ed4-dev-music` |
| localStorage / 작성자 Web Lock | 기존 공개 키 / `ed4-mobile-writer` | `ed4-dev:` 접두사 / `ed4-mobile-dev-writer` |
| 서비스 워커·셸 캐시 범위 | `/porting-pj/ed4/` | `/porting-pj/ed4-dev/` |

같은 출처에서 양쪽 게임을 동시에 열어 등록·세이브·RAW 음악·설정·작성자 잠금·오프라인 캐시 격리를 확인했다. 한쪽 앱의 업데이트가 다른 쪽의 실행·저장에 미치는 경로, 같은 외부 상위 폴더를 사용할 때 다른 프로필·빌드의 충돌 백업 노출 여부도 시험했다. [격리 시험](artifacts/immediate-save-public/isolation.log) · [외부 저장 회귀](artifacts/immediate-save-public/external.log)

## 자동화 결과

| 시험 | 결과 | 확인한 항목 |
|---|---:|---|
| 단위 시험 | 549 통과, 기존 건너뜀 4 | 저장·복구·프로필·트랜잭션 등 |
| 공개판 업데이트·30초 보조 저장 | 16 통과 | 실제 직전 공개판 전환, 등록·연결 보존, 실행 중 갱신 보류, 손상·오프라인·다중 탭 |
| R1-HF1 및 일반 슬롯 | 30 통과 | 빈/기존 SAVE, 덮어쓰기·이름 변경·삭제 후 재생성, 권한, 외부 가져오기·내보내기, DAT 충돌 백업·복원·미확인 파일 보호 |
| 정상 종료·외부 검증 대기 | 9 통과 | 최상위 BAT/COM 반환, 중간 프로그램 반환 구분, 내부 실패, 외부 부분 실패·재시도·시간 초과 |
| 즉시 저장·실제 프로세스 강제 종료 | 4 통과 | 쓰는 중인 파일과 미확정 트랜잭션에서 직전 확정본 보존, 후속 세대·재시도, 실제 외부 쓰기 도중 최신 내부 바이트 보존 |
| 공개판 모바일 UX | 13 통과 | 독립 전체화면과 복귀, 가로·세로 버튼 배치, 배속과 합성 오디오, 햅틱 이벤트 |
| 같은 출처의 양쪽 빌드 | 1 통과 | 저장소와 업데이트·캐시 격리 |

공개판 대상 브라우저 시험은 총 **73건**이다. 첫 업데이트 실행에서는 파일 이름 필터에 개발판 아카이브 전용 시험 2건도 포함되어 공개판 설정으로 실패했다. 공개판 대상 목록을 분리해 다시 실행했으며, 해당 2건도 개발판 경로에서 별도로 통과했다. [단위](artifacts/immediate-save-public/unit.log) · [즉시 저장](artifacts/immediate-save-public/immediate.log) · [정상 종료](artifacts/immediate-save-public/exit.log) · [모바일 UX](artifacts/immediate-save-public/mobile.log) · [개발판 아카이브 재시험](artifacts/immediate-save-public/archive-regression.log)

## 실기 미검증 및 운영 제한

- **상용 게임·Galaxy**. 이번 공개판 승격에서는 합성 DOS 프로그램과 Windows Chrome을 사용했다. 실제 상용 설치본의 텐트 저장 완료 표시와 최종 파일 닫기 순서, 배포판별 종료 BAT 반환, Galaxy Chrome의 저장 지연·앱 전환·강제 종료·쓰기 재승인, 실제 진동·스피커 출력은 미검증이다. 기존 Galaxy R1-HF1의 외부 세이브 인식·적용 확인과 이번 공개판 자동화 결과를 구분한다.
- **저장 직후 강제 종료**. ‘저장 완료’는 내부 확정을 뜻한다. 확정 전 프로세스가 종료되면 마지막 변경이 누락될 수 있다. 승인된 개발판의 140회 종료 시험에서 완료 표시 직후에는 28/28회 최신본을 읽었고, 파일 닫기 직후 강제 종료는 1/4회 최신본을 읽었다. 이 수치는 개발판 측정이다. 이미 이전 버전에서 사라진 바이트는 보존된 복구 지점·별도 사본의 유무에 따라 복구 가능성이 달라진다. [즉시 저장 검증 보고서](ED4_IMMEDIATE_SAVE_HOTFIX_REPORT.md)
- **외부 파일 접근**. 다른 기기에 복사할 때는 ‘외부 백업 완료’를 확인한다. 외부 다중 파일 쓰기는 부분 반영될 수 있고 권한 취소, 공간 부족, 이동된 폴더, Windows 파일 잠금·이름/확장자 정책으로 보류될 수 있다. Windows에서 중단 직후 동일 폴더 재사용 시 `NoModificationAllowedError`, 합성 `EMPTY.CFG` 생성 시 이름 거부 사례가 있었다. Galaxy에서는 마지막 탭을 닫은 뒤 저장 시 쓰기 권한 재승인이 필요할 수 있다.
- 외부 파일 교체는 게임 정상 종료 후 수행한다. 쓰기·삭제 직전 해시 확인과 충돌 백업이 있어도 독립 프로그램이 동시에 수정하는 짧은 구간은 남는다. 대량 외부 백업은 내부 저장보다 오래 걸리며 종료 대기 한도 이후 재시도 또는 내부 저장으로 종료를 선택할 수 있다. [종료 핫픽스 보고서](ED4_SAVE_EXIT_HOTFIX_REPORT.md)

## 커밋 대상 파일

아래 목록은 ED4 저장소 HEAD와 현재 작업 트리를 비교했다. 공개판과 세 핫픽스의 소스·재현 시험·보고서를 함께 보관하기 위한 목록이다. `A`는 새 파일, `M`은 수정, `D`는 기존 파일 삭제를 뜻한다. 해시가 바뀐 공개판 자산은 새 파일과 이전 파일 삭제를 한 변경으로 취급한다. 기존 미커밋 개발판 산출물 21개 경로는 별도로 보존되어 있다. 로컬 시험 자료와 이전 공개판 사본은 `artifacts/immediate-save-public/`에 있다.

### 공개판 배포 파일 17개

```text
A docs/ed4/assets/launcher-update-ByfURjVx.js
D docs/ed4/assets/launcher-update-yLcwicxB.js
D docs/ed4/assets/main-3A_BXrJQ.css
D docs/ed4/assets/main-4noMolkx.js
A docs/ed4/assets/main-BDI056pI.css
A docs/ed4/assets/main-BgEAMROc.js
D docs/ed4/assets/runtime-worker-CVLyVz0m.js
A docs/ed4/assets/runtime-worker-DRw2JLTn.js
A docs/ed4/assets/update-CISesTXx.js
D docs/ed4/assets/update-DaH17P3a.js
M docs/ed4/build-manifest.json
A docs/ed4/dos-save-observer.js
A docs/ed4/dos-worker-save.js
M docs/ed4/index.html
M docs/ed4/sources/ed4-mobile-source.zip
M docs/ed4/sw.js
M docs/ed4/update.html
```

### 저장·실행기 소스와 빌드 설정 17개

```text
A public/dos-save-observer.js
A public/dos-worker-save.js
M scripts/build-id.mjs
M scripts/package-source.mjs
M src/archive.ts
M src/build-info.json
M src/engine.ts
A src/exit-backup.ts
M src/external-sync.ts
M src/main.ts
M src/model.ts
M src/play-ui.ts
M src/runtime-builder.ts
M src/runtime-worker.ts
M src/save-state.ts
M src/storage.ts
M src/style.css
```

### 검증 코드와 설정 36개

```text
A playwright.exit-mode.config.ts
M playwright.external-save.config.ts
A playwright.immediate-save.config.ts
M scripts/serve-auto-update-test.mjs
M scripts/test-program.d.mts
M scripts/test-program.mjs
M tests/auto-update/developer-profile.spec.ts
A tests/auto-update/exit-public-folder.spec.ts
A tests/auto-update/save-hotfix-public.spec.ts
A tests/auto-update/tent-update.spec.ts
A tests/exit-mode/exit-backup.spec.ts
A tests/exit-mode/exit.spec.ts
A tests/exit-mode/focus-app.ps1
A tests/exit-mode/grant-trial-folder.ps1
A tests/exit-mode/guest.ts
A tests/exit-mode/native-folder.ts
A tests/exit-mode/summarize.mjs
M tests/external-save/checkpoint.spec.ts
M tests/external-save/conflict-hf1.spec.ts
M tests/external-save/fixture.ts
M tests/external-save/folder.spec.ts
M tests/external-save/roundtrip.spec.ts
A tests/external-save/tent-browser-crash.spec.ts
A tests/external-save/tent-slot.spec.ts
M tests/external-sync.test.ts
A tests/immediate-save/compatibility.spec.ts
A tests/immediate-save/integrity.spec.ts
A tests/immediate-save/load-guest.ts
A tests/immediate-save/matrix.spec.ts
A tests/immediate-save/performance.spec.ts
A tests/immediate-save/private-bytes.py
A tests/immediate-save/repeated.spec.ts
A tests/immediate-save/summarize.py
A tests/immediate-save/window.py
M tests/phase2.test.ts
A tests/tent-save-fixture.ts
```

### 보고서 4개

```text
A ED4_IMMEDIATE_SAVE_HOTFIX_REPORT.md
A ED4_SAVE_EXIT_HOTFIX_REPORT.md
A ED4_SAVE_HOTFIX_PUBLIC_RELEASE_REPORT.md
A ED4_TENT_SAVE_LOSS_HOTFIX_REPORT.md
```
