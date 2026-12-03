# ED4 외부 SAVE R1-HF1 개발판 보고서

2026-12-04 KST · 개발판 빌드 `ed4-external-save-r1-hf1-dev-20261203165023190-9714c996` · [개발판 매니페스트](docs/ed4-dev/build-manifest.json)

PC에서 복사해 온 DAT와 내부 DAT의 이름이 같고 내용이 다르면, 게임 실행 전에 파일별로 사용할 쪽을 고를 수 있다. 교체될 쪽의 바이트를 검증해 보관한 뒤 선택을 적용한다. 평소 게임 저장은 기존 R1 체크포인트가 담당한다.

## 실행 전 충돌 해결

| 선택 | 보호되는 내용 | 적용 결과 |
|---|---|---|
| 외부 세이브 사용 | 동일 경로의 기존 내부 DAT. 원본 게임에만 있던 유효한 DAT도 포함한다. | 선택한 외부 파일을 다시 읽고, 기존 내부 복구 지점과 병합 결과를 한 보호 트랜잭션으로 확정한다. 이후 비교 기준을 갱신하고 실행한다. |
| 내부 세이브 사용 | 교체될 외부 DAT의 현재 바이트 | 파일 경로와 기대 해시를 재확인한다. R1 쓰기 경로에서 배타적 핸들을 요청하고 다시 검사한다. 닫기 후 재읽기에 성공하면 비교 기준을 갱신한다. |
| 결정 보류 | 양쪽을 그대로 유지 | 해당 경로의 보류 상태를 개발판 비교 기록에 남기고 내부 저장으로 실행한다. 다음 검토에서도 해당 파일은 보류가 기본 선택이다. |
| 실행 취소 | 아직 적용하지 않은 선택을 취소 | 게임을 시작하지 않는다. 이전 시도에서 완료됐다고 표시된 파일이나 이미 검증해 만든 백업은 유지한다. |

같은 내용은 확인창을 띄우지 않는다. 신규 슬롯 추가와 CFG 교체는 외부 충돌 백업을 만들지 않는다. S99가 내부에서 소비된 뒤 외부에 다시 나타나면 기존처럼 자동 반입하지 않는다. 백업에서 복원할 때는 명시적인 사용자 확인을 받는다.

## 백업 폴더와 파일명

해당 프로필에서 처음으로 DAT 교체가 필요할 때만 `BACKUP`을 만든다. 한 디렉터리에 원래 이름의 확장자 직전부터 현지 시각 `_YYYYMMDD_HHMMSS`를 붙인다. 같은 이름이나 대소문자만 다른 이름이 이미 있으면 `_1`, `_2` 순서로 빈 이름을 찾는다. 시간은 게임 내 저장 시각이 아니라 사용자 기기에서 충돌 사본을 만든 시각이다.

다음은 브라우저 시계를 같은 초로 고정한 자동 시험에서 실제로 읽어낸 결과다. 프로필 디렉터리명만 줄여 표시했다.

```text
WEB_SAVE/<시험 프로필>/
├── ED4_S001.DAT
└── BACKUP/
    ├── ED4_S001_20261204_012600.DAT      original
    ├── ED4_S001_20261204_012600_1.DAT    pc-two
    ├── ED4_S001_20261204_012600_2.DAT    pc-one
    └── ED4_S001_20261204_012600_3.DAT    other program
```

첫 파일은 외부 세이브를 채택하며 보관한 기존 내부 DAT다. 두 번째는 내부 세이브를 채택하며 보관한 외부 DAT다. 나머지 두 개는 첫 사본을 복원할 때 서로 달랐던 내부·외부 활성 DAT다. 오른쪽 값은 시험 바이트를 텍스트로 읽은 값이다. [파일명·바이트 확인 로그](artifacts/external-save-r1-hf1/release-external-save.log)

## 실패·부분 반영·재시도

1. 사용자가 본 내부·외부 해시와 실제 대상을 다시 대조한다. 한 번에 여러 파일을 선택하면 필요한 교체 전 DAT를 **모두 먼저** 기록한다. 각 사본을 닫고 다시 읽어 길이를 포함한 바이트 동일성과 SHA-256을 확인한다.
2. 이 준비 단계에서 권한·공간·무결성 오류가 발생하면 선택한 활성 파일을 교체하지 않는다. 화면에 백업 검증 완료, 실제 적용 완료, 보류 파일명을 각각 표시한다. 같은 화면에서 재시도하거나 내부 저장으로 실행할 수 있다.
3. 프로필·상대 경로·선택 방향·교체 전후 해시에 연결된 작업 기록을 개발판의 기존 연결 DB에 보관한다. 재시도 때 같은 백업 핸들과 바이트를 검증한 경우 그 사본을 재사용한다. 이번 시도에서 새로 만든 불완전한 파일은 동일성과 내용을 다시 확인해 정리한다. 이미 존재한 백업에 쓰지 않는다.
4. 내부 병합은 선택 파일들을 한 트랜잭션으로 처리한다. 외부의 여러 활성 파일은 파일별로 확정한다. 두 번째 파일 쓰기에서 실패했다면 첫 번째 파일의 완료를 표시하고, 재시도에서 이미 일치한 파일을 건너뛴다. 외부 활성 파일과 IndexedDB를 묶는 단일 트랜잭션은 없다.
5. `BACKUP/`은 외부 동기화·실행 전 반입·게임 리소스 등록·DOS 실행 번들에서 제외한다. 개발판의 PC SAVE 폴더·ZIP 가져오기도 이 하위 파일들을 건너뛴다. 검증된 백업의 자동 삭제나 보관 기한은 없다.

## 복구 화면

**저장 관리 → 이전 저장 복구**에서 ‘외부 충돌 백업’과 ‘내부 복구 지점’을 구분한다. 외부 목록은 날짜·시각·선택적 일련번호를 파싱하고 실제 달력 값과 DOS 파일명을 검사한다. 원래 대상 이름·날짜와 시간·크기를 표시한다. 다운로드는 백업 이름을 유지하며, 복원은 접미사를 제거한 원래 경로에 적용한다.

같은 브라우저에서 만든 사본에는 프로필별 상대 경로와 해시 기록이 있다. 다른 기기에서 파일만 복사한 경우에는 파일명에서 확인되는 DOS 이름을 현재 프로필 SAVE의 직접 하위 경로로 제시한다. 원래 중첩 경로까지 파일명만으로 복원할 수는 없다. 사용자는 적용 대상과 파일명을 확인한 뒤 복원하거나 개별 백업을 삭제할 수 있다. 게임 실행 중에는 실제 복원 버튼을 비활성화한다.

| 파일별 선택 · 모바일 너비 | 외부 백업 목록과 기존 내부 복구 지점 |
|---|---|
| ![충돌 파일별 선택](artifacts/external-save-r1-hf1/choices.png) | ![외부와 내부 복구 화면](artifacts/external-save-r1-hf1/recovery.png) |

## 변경 파일과 주요 함수

| 역할 | 파일 및 함수 |
|---|---|
| 이름·검증·관리 | [conflict-backups.ts](src/conflict-backups.ts)의 `backupStamp`, `parseBackup`, `protectDat`, `listBackups`, `readBackup`, `deleteBackup`, `finishReceipts` |
| 선택 적용·복원 | [conflict-resolution.ts](src/conflict-resolution.ts)의 `resolveChoices`, `restoreConflictBackup`, `holds`, `agreed`. 기존 [내부 병합과 복구점 생성](src/pc-save-import.ts), [직전 해시 확인·외부 쓰기](src/external-sync.ts)를 재사용한다. |
| 게임 실행·복구 진입 | [external-review.ts](src/external-review.ts)의 `reviewBeforePlay`, [conflict-recovery-ui.ts](src/conflict-recovery-ui.ts)의 `addConflictRecovery`, [main.ts](src/main.ts)의 `openRecovery`, [recovery-ui.ts](src/recovery-ui.ts)의 `showRecoveryPanel`, [화면 스타일](src/save-transfer.css) |
| 백업 하위 경로 제외 | [external-path.ts](src/external-path.ts), [external-folder.ts](src/external-folder.ts)의 `registrationFiles`, [external-sync.ts](src/external-sync.ts)의 `inventory`·`inspectMirror`·`runMirror`, [PC 이전 대상 읽기](src/pc-save-import.ts), [PC 이전 파일 목록](src/pc-save-export.ts) |
| 개발판 빌드·시험 | [빌드 ID](scripts/build-id.mjs), [파서·경로 단위 시험](tests/conflict-backups.test.ts), [HF1 브라우저 시험](tests/external-save/conflict-hf1.spec.ts), [기존 보류 파일 재선택 시험](tests/external-save/roundtrip.spec.ts) |

## 자동 검증 결과와 실패 이력

| 범위 | 결과 |
|---|---|
| 개발판 빌드 | TypeScript 및 패키징 통과. 셸 매니페스트 143개 파일 검증 통과. [빌드 로그](artifacts/external-save-r1-hf1/release.log) |
| 단위 회귀 | 48개 시험 파일, **548건 통과 · 4건 건너뜀**. 현지 시각 생성, 윤년·시각·예약 DOS 이름·일련번호 파싱, 등록 시 BACKUP 순회 차단, 이전 자료와 저장 변경분에서 DOS 실행 ZIP을 만들 때 백업 경로 제외를 확인했다. [단위 시험](artifacts/external-save-r1-hf1/final-unit.log) |
| HF1 및 기존 R1 Chrome | **19건 통과**. 양방향 선택·혼합 선택·보류·취소, 동일 내용 재실행과 일반 저장, 신규 슬롯과 CFG, 같은 초 일련번호, 기존 동명 백업 보존, 바이트 다운로드, 복원·삭제, 프로필/공개판 격리를 확인했다. S99 재반입 기본 해제, 권한 재요청·거부, 다중 탭 및 기존 내부 복구 지점 시험도 통과했다. [브라우저 시험](artifacts/external-save-r1-hf1/release-external-save.log) |
| 부분 실패 | 두 번째 백업에 용량 오류를 주면 활성 파일 두 개 모두 그대로였고 첫 사본만 남았다. 보류 후 다시 선택하자 그 사본을 재사용했다. 별도 시험에서는 두 번째 활성 파일에 쓰기 거부를 주어 첫 파일만 적용됐음을 화면과 바이트로 확인한 뒤 나머지만 재시도했다. 제공자가 잘못된 바이트를 기록하도록 한 시험에서도 검증 단계가 반입을 차단했다. [재현 코드](tests/external-save/conflict-hf1.spec.ts) |
| R1 및 정식판 회귀 | 개발판 배속·오디오 복구 **11건**, 자동 업데이트 **13건**, 보존한 공개판의 모바일 조작·전체화면 **13건**, 기존 PC 가져오기·내보내기 **12건** 통과. 개발판에서도 BACKUP 포함 PC ZIP에서 활성 DAT만 반입하는 시험을 별도로 통과했다. [배속·오디오](artifacts/external-save-r1-hf1/release-speed-recovery.log) · [업데이트](artifacts/external-save-r1-hf1/release-auto-update.log) · [모바일 UX](artifacts/external-save-r1-hf1/mobile.log) · [PC 이전](artifacts/external-save-r1-hf1/pc.log) |

**시험 실패 이력.** 보류 상태를 다음 실행에서 기본값으로 유지하도록 한 뒤, 한 모바일 시험이 확인창 렌더링 전에 선택 목록을 읽었다. 선택하지 않은 버튼이 비활성 상태로 남아 시간 초과했다. 파일명으로 선택 컨트롤의 등장을 기다리도록 시험을 수정했다. 단독 재시험과 최종 전체 묶음 모두 통과했다. 사용자의 기존 파일은 실패 주입을 포함한 어느 시험에도 사용하지 않았다. [초기 결과](artifacts/external-save-r1-hf1/final-browser.log) · [단독 재시험](artifacts/external-save-r1-hf1/retry.log)

## 실기 확인과 보존 범위

- Galaxy 일반 Chrome의 실제 Documents·Download 하위 폴더에서 외부 DAT를 **게임 정상 종료 후** 동명 복사하고, 다음 실행에서 각 방향을 선택한다. 기기 현지 시각의 파일명과 실제 게임 안의 LOAD를 확인한다.
- 모든 탭 종료 후 권한 재승인, 저장 공간 부족, 앱 전환·강제 종료·재부팅 후 재시도를 실제 파일 제공자에서 확인한다. 파일 제공자가 생성·닫기·재읽기 사이에 중단되면 불완전한 파일이 디스크에 남을 수 있다.
- 기존 R1의 외부 프로그램 동시 쓰기 한계가 적용된다. 독립 OS 프로그램이 최종 검사 직후 같은 파일을 바꾸는 경우는 보장 범위 밖이다. SHA-256은 파일 내용 검증에 사용하며 원작 슬롯의 진행 정보나 플레이 시각을 해석하지 않는다.
- 기존 프로필·게임·내부 저장 DB 마이그레이션, 사이트 데이터 삭제, 게임 재등록은 필요 없다. 공개판 158개와 R0 자료 14개의 파일명·SHA-256이 작업 전과 일치했다. 로컬 합성 시험만 수행했고 실제 사용자 저장·상용 게임·이즈렌은 시험에 사용하지 않았다. [보존 대조](artifacts/external-save-r1-hf1/preservation.json)
