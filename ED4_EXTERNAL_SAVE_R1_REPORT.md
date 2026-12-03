# ED4 외부 SAVE 연동 R1 개발판 보고서

2026-12-04 KST · 개발판 빌드 `ed4-external-save-r1-dev-20261203154814524-9bfdb39d` · [개발판 매니페스트](docs/ed4-dev/build-manifest.json)

**R1-A부터 R1-D까지 개발판에 구현했다.** 게임 내부 저장이 확정되면 단일 프로필 폴더에 자동 백업한다. 다른 기기의 세이브는 **게임을 종료한 뒤** 이 폴더에 넣는다. 다음 실행에서 선택한 파일을 내부에 먼저 적용한 뒤 게임을 시작한다. 자동화에는 합성 파일과 격리된 Chrome 프로필을 사용했다. 상용 ED4와 Galaxy의 R1 실기는 사용자 확인 대상이다.

## 등록과 권한

- 신규 사용자는 ‘게임 폴더 선택 · 저장 폴더 연결’로 등록한다. 기존 탐색기가 중첩 설치와 두기 구조를 판별하며, 외부 사본은 사용자가 선택한 루트의 `WEB_SAVE/<표시이름>__dev-<프로필 ID>/`에 둔다. 원래 `SAVE`와 게임 리소스는 읽기 대상으로 유지한다.
- 기존 사용자와 ZIP 사용자는 **저장 관리 → 자동 백업 폴더 관리**에서 상위 폴더를 연결할 수 있다. 연결하면 현재 유효한 내부 파일로 첫 백업을 시도한다. 동명 폴더의 소유 표시가 다르면 중단한다. 재연결 때 비교 기준이 없으면 기존 외부 파일을 보수적으로 대조한다. 연결 해제는 실제 파일을 보존한다.
- 프로필 이름 변경에는 기존 ID와 디렉터리 핸들을 사용한다. 개발판 전용 IDB에 연결과 비교 기록을 두고 소유 표시는 게임 파일과 분리한다. `WEB_SAVE`는 게임 폴더·ZIP 등록과 DOS 실행 번들에서 제외한다.
- 정상 실행 클릭의 첫 비동기 대기 전에 핸들에 쓰기 권한을 요청한다. 권한 거절·폴더 이동·외부 검사 오류가 발생해도 내부 저장으로 실행할 수 있다. 플레이 중 백업은 권한을 조회만 한다. 권한이 돌아오면 외부 파일을 다시 읽고 비교한다.
- 사용자 R0 실기에서는 Windows Chrome의 지속 권한과 Galaxy Chrome의 모든 탭 종료 후 재승인 동작을 확인했다. R1 자동화는 피커와 권한 응답을 통제하고 실제 OPFS 핸들로 바이트를 검증했다. [R0 실험](experiments/ed4-save-r0/R0_VERIFICATION.md) · [기존 구조 감사](ED4_SAVE_ARCHITECTURE_AUDIT.md)

## 내부 저장과 외부 백업

```text
게임 SAVE → 기존 DOSBox 스냅샷 → 기존 변경분·삭제 기록 대조
         → commitProtectedSave 성공 → 내부 저장 확정
                                    └→ 개발판 폴더 작업 대기열
                                       → 유효 파일과 외부 SHA-256 대조
                                       → IDB에 이번 세대 대상·기대 해시 기록
                                       → 파일별 쓰기 또는 관리 파일 삭제
                                       → 닫기·재읽기·검증 결과 기록

실행 클릭 → 권한 요청 → 내·외부 및 마지막 기준 비교
         → 외부 변경이 있으면 파일별 확인
         → 승인 파일 재검사 → 기존 가져오기 보호 트랜잭션
         → 복구 지점과 병합 결과 확정 → 현재 내부 저장 재조회 → DOS 시작
```

기존 주기·숨김·정상 종료 트리거를 사용한다. 승인된 PC 가져오기와 복구 적용, 실행기 백업 복원 뒤에도 외부 백업을 예약한다. 이미 내부 저장이 확정된 경우 외부 오류만으로 종료를 막지 않는다. 종료 화면에는 외부 확인 중·완료·보류 상태가 이어서 표시된다. 탭을 즉시 닫으면 다음 접근에서 파일과 저널을 재대조한다.

기존 개발판 Web Lock이 한 탭에 기록 권한을 부여한다. 해당 탭에서는 연결·해제, 실행 전 검토, 파일 작업을 한 대기열에서 직렬화한다. 업데이트의 유휴 판정에는 진행 중인 외부 작업을 포함한다. 세대는 IDB의 논리적 작업 번호다. 디스크에는 프로필별 폴더 하나를 사용한다.

## 파일별 비교 정책

| 관측 | 동작 |
|---|---|
| 내부·외부 내용이 같음 | 쓰기를 생략한다. 최초 연결 때 이미 있던 동일 파일은 자동 삭제 대상으로 인수하지 않는다. |
| 내부만 변경됨 또는 외부 사본이 없음 | 내부 파일의 원래 이름과 바이트로 백업한다. 외부 파일 부재가 내부 삭제로 이어지지 않는다. |
| 외부 추가·교체, 최초 연결 불일치, 양쪽 변경 | 해당 파일의 자동 쓰기·삭제를 보류한다. 실행 전 내부 저장 사용, 선택 파일 가져오기, 실행 취소 중 선택할 수 있다. 내부로 실행해도 미승인 외부 파일을 보존한다. |
| 내부에 삭제 기록이 있고 외부가 마지막 관리 해시와 같음 | 삭제 직전 재해시한 뒤 해당 파일만 삭제하고 부재를 확인한다. |
| 소비된 S99가 외부에서 다시 나타남 | 자동 반입하지 않는다. 실행 전 상세 선택에서 기본 해제하고 명시적으로 선택한 경우만 복구 지점을 만든 뒤 반입한다. |
| 일부 쓰기 후 권한·용량·검증 오류 | 검증 완료한 파일과 남은 대상·해시를 구분한다. 재시도 시 디스크를 다시 읽고 이미 목표 해시에 도달한 작업을 인정한다. 확인되지 않은 중간 파일이나 외부 편집은 충돌로 남긴다. |

외부 검사 범위는 기존 PC 이전 규칙을 따르는 실행 파일 옆 `SAVE/`의 DOS 8.3 DAT·CFG·SAV다. 원본·패치에서만 존재하는 파일도 유효하면 포함한다. 보호 한도는 파일당 8 MiB, 전체 32 MiB, 512개다. 캐릭터, 실제 슬롯 번호, 장소, 게임 내 시간을 바이너리에서 추론하지 않는다. 다운로드에는 확인 가능한 원래 이름을 사용하고, 구버전 자료에 원래 철자 기록이 없으면 보관된 DOS 표기를 사용한다.

**알려진 동시 수정 한계.** 쓰기 전에 현재 경로의 해시를 확인하고, 배타적 쓰기 핸들을 요청한 뒤 같은 파일과 해시인지 다시 확인한다. 닫은 뒤 경로에서 다시 읽어 SHA-256도 확인한다. Chrome OPFS에서는 배타적 핸들을 잡은 채 읽기가 가능했고 두 번째 배타적 writer는 거부됐다. 삭제는 마지막 해시 확인 직후 이름으로 수행한다. 독립적인 OS 프로그램이 그 사이 같은 이름의 파일을 교체하는 경우까지 보장하지 않는다. 특히 배타적 쓰기 핸들로 삭제까지 잠글 수 없다. 사용자가 승인한 운영 전제는 외부 교체를 게임 종료 후에 하는 것이다. [재현 시험](tests/external-save/concurrent-file.spec.ts) · [배타적 핸들 시험](tests/external-save/management.spec.ts)

## 저장 관리 화면

홈과 플레이 메뉴의 **저장 관리**에서 프로필, 마지막 내부 저장 확정 시각, 현재 외부 상태와 마지막 완료 시각을 확인한다. 현재 저장 파일에서는 파일명·크기·분류를 보고 한 파일을 직접 받거나 선택 파일을 `ED4_PC_SAVE.zip`으로 받을 수 있다. 가져오기는 기존 파일·폴더·ZIP 병합 경로를 사용한다. 복구 지점 생성은 필수이며 외부 ZIP 다운로드는 선택이다. 실행기 전체 백업, 복원, 저장 경로, 이어하기 후보, 저장 공간과 진단은 고급 설정에서 접근한다. 플레이 중에는 내부 변경을 일으키는 가져오기·복구 적용을 제한한다.

| 모바일 너비 390px | PC 너비 1440px |
|---|---|
| ![모바일 저장 관리](artifacts/external-save-r1/completion/manager-mobile.png) | ![PC 저장 관리](artifacts/external-save-r1/completion/manager-desktop.png) |

## 변경 파일과 주요 함수

| 범위 | 파일과 진입점 |
|---|---|
| R1-A 등록·격리 | [external-folder.ts](src/external-folder.ts)의 `connectFolder`, `resolveFolder`, `requestWrite`, `folderJob`. [external-controls.ts](src/external-controls.ts), [simple-import-ui.ts](src/simple-import-ui.ts), [folder-registration.ts](src/folder-registration.ts)가 등록과 재연결을 처리한다. |
| 게임 데이터에서 백업 트리 제외 | [external-path.ts](src/external-path.ts), [archive.ts](src/archive.ts), [zip-index.ts](src/zip-index.ts), [source-import.ts](src/source-import.ts), [source-worker.ts](src/source-worker.ts), [zip-worker.ts](src/zip-worker.ts) |
| R1-B 백업 | [external-sync.ts](src/external-sync.ts)의 `inspectMirror`, `decide`, `applyIntent`, `runMirror`, `queueMirror`. [main.ts](src/main.ts)의 `checkpoint`, `backupCommitted`, 종료·가져오기·복구 후크 |
| R1-C 실행 전 가져오기 | [external-review.ts](src/external-review.ts)의 `reviewBeforePlay`와 `startGame`. 기존 [가져오기 구현](src/pc-save-import.ts)의 `planPcSaveImport`, `applyPcSaveImport`와 [보호 트랜잭션](src/storage.ts)을 재사용한다. |
| R1-D 관리 UI | [save-manager.ts](src/save-manager.ts)의 `installSaveManager`, [save-filenames.ts](src/save-filenames.ts)의 `rememberImportedNames`, `exportNames`. 기존 [내보내기 계획과 ZIP](src/pc-save-export.ts), [복구 화면](src/recovery-ui.ts)을 재사용한다. |
| 빌드·시험 | [개발판 빌드 식별자](scripts/build-id.mjs), [단위 시험](tests/external-sync.test.ts), [브라우저 시험 설정](playwright.external-save.config.ts), [브라우저 시험](tests/external-save) |

## 검증 결과와 실패 이력

| 검증 | 결과 |
|---|---|
| 개발판 빌드 | TypeScript, 패키징, 셸 파일 143개 검증 통과. [빌드 로그](artifacts/external-save-r1/completion/release.log) |
| 단위 회귀 | 47개 테스트 파일에서 545건 통과, 4건 건너뜀. 외부 해시 불일치, 부분 실패·재시도, 배타적 핸들 획득 도중 변경을 포함한다. [로그](artifacts/external-save-r1/completion/unit.log) |
| 최종 개발판 Chrome | R1 브라우저 시험 11건과 수동 가져오기·복구의 자동화 1건 통과. 내부 트랜잭션 실패 시 외부 미반영, 취소·내부 우선·즉시 병합, 복구 지점 바이트, S99 소비·재반입, 두 번째 탭 쓰기 차단, 단일·복수 다운로드, 가져온 파일의 대소문자와 실제 복구 후 백업을 확인했다. [R1 로그](artifacts/external-save-r1/completion/release-tests.log) · [가져오기·복구 로그](artifacts/external-save-r1/completion/manual.log) |
| 기존 브라우저 회귀 | 합성 자동 업데이트 13건, 개발판 배속 복구 11건, 기존 모바일 조작 13건, 기존 PC 이전 12건 통과. [업데이트](artifacts/external-save-r1/completion/update.log) · [배속](artifacts/external-save-r1/completion/speed.log) · [모바일 UX](artifacts/external-save-r1/completion/mobile.log) · [PC 이전](artifacts/external-save-r1/completion/pc-transfer.log) |
| 실패 이력 | R1-A 당시 동시 작성 보존 실패는 알고리즘 변경 및 운영 전제에 반영했다. 이번 첫 관리 UI 시험 2건은 데스크톱 일반 화면에서 숨겨진 몰입 메뉴를 누르려다 시간 초과했다. 화면에 이미 보이는 저장 관리 버튼을 사용하도록 시험을 고친 뒤 통과했다. S99 시험 단독 실행 1회는 다른 회귀 시험과 localhost 포트가 겹쳐 시작하지 못했고, 최종 묶음에서 통과했다. [초기 UI 로그](artifacts/external-save-r1/completion/browser-all.log) · [이전 R1-A 보고서](artifacts/external-save-r1/completion/R1-A-report.md) |

## 성능 실측

Windows 데스크톱 Chrome 자동화에서 합성 파일로 각 조건을 한 번 측정했다. 아래 값은 해당 실행의 경과 시간이며 실기 지연의 상한이나 평균값이 아니다.

| 각 파일 64 KiB | 최초 외부 백업 | 실행 전 대조 | 불변 백업 재검사 | 내부 종료 체크포인트 |
|---|---:|---:|---:|---:|
| 1개, 64 KiB | 13.8 ms | 5.1 ms | 33.9 ms | 8.9 ms |
| 32개, 2 MiB | 144.6 ms | 25.7 ms | 69.8 ms | 11.1 ms |

2× 실행 중 별도 시험에서 12개 파일(768 KiB)을 다시 썼다. 내부 체크포인트는 5.3 ms, 외부 백업은 117.3 ms였다. 그동안 브라우저 애니메이션 콜백 14회, 관측된 최대 간격 36.4 ms였고 AudioContext는 running, 배속 표시는 2×를 유지했다. 이 수치는 화면에 실제 표시된 게임 FPS나 청취상 무중단을 인증하지 않는다. [실측 로그](artifacts/external-save-r1/completion/release-tests.log)

## 보존과 남은 실기 확인

게임 등록·프로필 ID, 내부 DB 버전, 기존 SAVE 및 복구점·tombstone은 기존 경로를 유지했다. 개발판 폴더 연결 DB에 비교·저널 저장소를 추가했다. R1은 공개판에 빌드하지 않았다. 공개판 158개, R0 페이지 6개, R0 실험 자료 8개의 파일명과 SHA-256이 작업 전 기준과 일치했다. 로컬 빌드와 합성 시험 중 사용자 브라우저 데이터·원작 게임은 사용하지 않았다. [보존 검증](artifacts/external-save-r1/completion/preservation.json)

Galaxy 일반 Chrome에서 다음을 확인한다.

1. 폐기 가능한 게임 사본 또는 합성 자료로 등록하고 실제 선택 루트 아래의 `WEB_SAVE`, 기존 사용자 재연결, 원작 SAVE 보존을 확인한다.
2. 사이트의 모든 탭을 닫고 다시 연다. 게임 실행 클릭에서 재승인하고, 거부한 경우에도 내부 저장으로 실행되는지 확인한다. Documents·선택 가능한 Download 하위 폴더에서 각각 시험한다.
3. 게임 저장·앱 전환·복귀·저장 후 종료 뒤 DAT와 CFG의 파일명·바이트를 확인한다. 종료 후 외부 사본을 교체하고 취소, 내부 저장, 선택 가져오기, 복구를 각각 확인한다.
4. 소비된 S99, 연결 해제, 폴더 이동·삭제, 재부팅·오프라인, 실제 파일 제공자의 부분 실패와 재시도를 확인한다. 실제 플레이에서 백업 중 프레임, 소리, 배속, 전체화면 복원을 확인한다.

기기별 권한 지속성, Android 파일 제공자의 배타적 쓰기와 I/O 지연, 실제 게임 내 LOAD 결과는 남은 실기 항목이다. 구현과 보고서는 미커밋 상태이며 원격 배포는 수행하지 않았다.
