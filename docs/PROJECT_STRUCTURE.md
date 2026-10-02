# 파일 구성과 연결

## 역할별 위치

```text
src/                      Vue 화면, 도메인, Repository, 상태·계산 로직
supabase/                 무료 운영 SQL 마이그레이션, 사진 제출 Edge Function
functions/
  src/                    신뢰 가능한 승인·점수·사진·요청 제한 처리
  test/                   서버 단위·API·200명 부하 검증
scripts/
  local/                  에뮬레이터, 초기 자료, 개발 서버, 백업, 통합 검증
  firebase/               운영 설정 검사, 빌드, 배포 검사, 관리자 초기 설정
  free/                   Supabase 무료 연결·검증, Hosting 무료 빌드·배포
  static/                 Mock 정적 파일 검사, 시연 서버, 용량 측정, 압축
  shared/paths.mjs         실행 위치에 의존하지 않는 프로젝트 절대 경로
  test/                   배포 설정과 릴리스 보호 검사
tests/e2e/                브라우저 사용자 시나리오·반응형·접근성 검증
docs/                     시연·배포·검증·보안 안내
public/                   아이콘과 라이선스
.github/                  CI, Pages 배포, 보안 검사, PR 양식
```

Vite·TypeScript·Playwright·Firebase 설정과 보안 규칙은 루트에 둔다. 프론트 패키지는 루트 `package.json`, 서버 패키지는 `functions/package.json`에서 별도로 관리한다.

## 실행 명령과 연결

폴더가 바뀌어도 아래 npm 명령은 그대로 사용한다. 직접 파일을 실행할 때는 새 경로를 사용한다.

| 목적                      | 명령                                                   | 진입 파일                                                 |
| ------------------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| 로컬 데이터 서버          | `npm run emulators`                                    | `scripts/local/emulators.mjs`                             |
| 조·미션·관리자 준비       | `npm run seed:local`                                   | `scripts/local/seed-local.mjs`                            |
| 로컬 공유 화면            | `npm run dev:local`                                    | `scripts/local/dev-local.mjs`                             |
| 계정·자료·사진 백업       | `npm run backup:local`                                 | `scripts/local/backup-local.mjs`                          |
| 격리 서버 통합 검증       | `npm run test:integration`                             | `scripts/local/check-emulators.mjs`                       |
| 프론트 전체 검증          | `npm run check`                                        | 형식·단위·빌드·정적 파일·브라우저 검사                    |
| 배포 도구 검증            | `npm run test:tooling`                                 | `scripts/test/`                                           |
| 운영 설정 검사            | `npm run check:deploy`                                 | `scripts/firebase/check-deployment.mjs`                   |
| 운영 빌드 준비            | `npm run build:firebase`                               | `scripts/firebase/prepare-firebase.mjs`                   |
| 운영 빌드 컴파일 검증     | `npm run test:firebase-build`                          | `scripts/firebase/check-firebase-build.mjs`               |
| 운영 카탈로그·관리자 준비 | `npm run setup:firebase -- --project ID --admin-id ID` | `scripts/firebase/setup-firebase.mjs` (기본: 계획만 표시) |
| Mock 시연 압축 준비       | `npm run release:prepare`                              | 전체 검사 후 `scripts/static/package-release.mjs`         |

Windows PowerShell에서는 `npm.cmd`를 사용한다. Firebase predeploy와 Playwright의 정적 서버 경로도 새 폴더에 연결했다. CI는 위 npm 명령을 사용한다.

## 데이터 연결

화면 → `useMissions()` → Repository 인터페이스 → Mock 또는 Firebase 구현으로 이어진다. Vite가 `#repository`를 모드에 맞는 구현으로 연결한다. 로컬과 운영은 같은 Firebase Repository를 사용하며 연결 대상과 App Check 설정이 다르다.

- Mock: 현재 탭 메모리. 정적 빌드 `dist/`.
- 현재 무료 운영: Supabase Repository → Postgres·Storage·Auth·Edge Function. `.env.supabase.local`을 사용하며 `npm run build:free` → `npm run deploy:free`로 `dist-free/`를 `firebase.free.json`의 Hosting에만 배포한다. [무료 배포 안내](FREE_DEPLOYMENT.md)를 따른다.
- 로컬: `demo-rcy-local`의 Auth·Functions·Firestore·Storage 에뮬레이터. `scripts/local/environment.mjs`에서 CLI 실행 경로, Java, 캐시, 백업 위치를 공유한다.
- 운영: `.env.firebase.local`의 프로젝트 설정. 운영 빌드 `dist-firebase/`. 실제 프로젝트 설정과 클라우드 검증은 별도로 필요하다.

에뮬레이터 CLI는 `artifacts/emulator-runtime/`에서 실행하고 루트의 `firebase.json`을 절대 경로로 읽는다. 통합 검사는 빈 에뮬레이터로 실행하며 기존 백업을 가져오거나 덮어쓰지 않는다.

## 생성 자료와 비공개 파일

| 위치                               | 용도                                                      |
| ---------------------------------- | --------------------------------------------------------- |
| `artifacts/local-data/`            | 다음 로컬 실행에서 복원할 계정·Firestore·비공개 사진 백업 |
| `artifacts/emulator-runtime/`      | 에뮬레이터 로그·작업 파일·내보내기 임시 폴더              |
| `artifacts/legacy-emulator-files/` | 기존 루트의 임시 백업·로그를 내용 변경 없이 보관          |
| `artifacts/file-organization/`     | 이번 구조 변경 검증 로그와 보관 파일 검증 기록            |
| `artifacts/releases/`              | Mock 정적 파일 압축·해시·manifest                         |
| `artifacts/firebase-release.json`  | 운영 빌드 파일·소스·프로젝트 검증 manifest                |

`artifacts/`, 빌드 결과, 의존성 폴더와 실제 환경 설정은 Git에서 제외한다. 로컬 백업에는 계정과 비공개 사진이 있으므로 정적 배포 파일과 구분해 보관한다. 루트에 있던 임시 백업 7개와 로그 1개는 총 116개 파일의 SHA-256을 이동 전후 비교해 보존을 확인했다.

## 관련 안내

- 실행과 복구: [LOCAL_DEMO.md](LOCAL_DEMO.md)
- 외부 운영 배포: [FIREBASE_DEPLOYMENT.md](FIREBASE_DEPLOYMENT.md)
- Mock·GitHub Pages 학습 배포: [DEPLOYMENT.md](DEPLOYMENT.md)
- 전체 검증 결과: [VALIDATION.md](VALIDATION.md)
- 200명 부하 조건과 용량 개선: [OPTIMIZATION.md](OPTIMIZATION.md)
- 적용한 보안 처리: [SECURITY_IMPLEMENTATION.md](SECURITY_IMPLEMENTATION.md)
