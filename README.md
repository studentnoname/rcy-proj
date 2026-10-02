# RCY 친바조 미션

Vue 3 + TypeScript + Vite로 만든 RCY 친바조 활동 기록 웹사이트입니다. **로그인 없는 사진 제출과 관리자 아이디·비밀번호 로그인**을 지원합니다. Firebase 로컬 에뮬레이터에서 공유 데이터·비공개 사진·서버 승인을 검증하며, 정적 호스팅 학습을 위한 Mock 모드도 유지합니다.

실제 두 사용자 흐름의 시연은 [로컬 시연 안내](docs/LOCAL_DEMO.md)를 따르세요. 이 PC에서는 `http://127.0.0.1:5173/`을 사용합니다. [보안 적용 결과](docs/SECURITY_IMPLEMENTATION.md)에 적용 내용과 잔여 항목을 기록합니다.

최대 동시접속 200명을 기준으로 준비합니다. 현재 운영 주소는 **https://rcy-proj.web.app** 입니다. Firebase Hosting Spark + Supabase Free로 연결했으며, 무료 운영 빌드는 `dist-free/`, Pages 체험용 Mock 빌드는 `dist/`입니다.

운영 조는 친바 1~~12조입니다. 2026-09-23에 기존 1~~6조의 기록을 보존하면서 7~12조를 추가했습니다.

최신 [보안 검토·파일 정리 결과](docs/SECURITY_CLEANUP.md)에는 적용한 보호와 남은 의존성 경고를 기록합니다. Firebase 학습용 경로와 복구 백업은 유지합니다.

[인증 사진 보호 적용 결과](docs/PHOTO_SECURITY_IMPLEMENTATION.md)에 관리자 전용 열람, 임시 사진 만료, 2단계 인증과 검증 결과를 기록했습니다. 서버 사진 보관 기간은 미확정이며 자동 삭제는 비활성입니다. [원래 계획](docs/PHOTO_SECURITY_PLAN.md)도 확인할 수 있습니다.

배포와 행사 전 확인 항목은 [운영 확인 태스크](docs/OPERATION_VERIFICATION_TASKS.md)를 사용합니다. 관리자 2단계 인증, 백업·복원, 실기기 제출, 점수·일일 제한, 사진 비공개와 장애 중단 기준을 한 목록에서 확인할 수 있습니다.

2026-09-17 무료 백엔드와 외부 사이트 배포를 완료했습니다. 결제 계정은 연결하지 않았습니다. 관리자 접속과 검증 결과, 사용량 한도, 다시 배포하는 방법은 [무료 배포 안내](docs/FREE_DEPLOYMENT.md)를 따르세요. 기존 Firebase 구현과 로컬 백업도 보존합니다.

로딩 용량 개선과 200개 동시 조회·사진 20건 동시 제출 측정은 [최적화 결과](docs/OPTIMIZATION.md)에 기록했습니다. 로컬 수치는 실제 클라우드 성능 보장이 아니며 외부 게시 전 스테이징 검수가 필요합니다.

## 실행

Node.js 22 환경에서 개발·검증합니다. `.node-version`에 기록된 22.23.3을 CI와 Firebase Functions 로컬 통합 검사에서도 사용합니다.

```powershell
npm.cmd ci
npm.cmd run dev
```

표시된 로컬 주소를 브라우저에서 엽니다. Windows PowerShell에서 `npm.ps1` 실행 정책 오류가 있으면 문서처럼 `npm.cmd`를 사용하세요. macOS/Linux에서는 `npm`을 사용합니다.

## 화면

| 주소                             | 기능                                                           |
| -------------------------------- | -------------------------------------------------------------- |
| `/#/`                            | 조별 점수·순위·완료 수·대기 수·활동 횟수, 검색·정렬, 최근 활동 |
| `/#/teams/team01`                | 조 상세, 상태·분류 필터, 미션 검색, 반복 기록, 인증 이력       |
| `/#/submit/escape?teamId=team01` | 조·미션·예상 점수, 접이식 미션 안내, 사진·설명 입력            |
| `/#/admin`                       | 대기 인증 6건씩 보기, 한 건씩 펼쳐 심사, 조 필터, 승인·반려    |
| `/#/admin/login`                 | 관리자 아이디·비밀번호 로그인                                  |

정적 호스팅에서 직접 링크와 새로고침이 동작하도록 Vue Router의 hash 방식을 사용합니다. 논리적인 페이지 경로는 AGENTS.md의 `/`, `/teams/:teamId`, `/submit/:missionId`, `/admin`을 따릅니다.

## Mock 범위

- 12개 조와 새 미션 24개를 제공합니다. 점수 미정 2개는 인증이 잠겨 있습니다. 미션 원본은 `src/data/missions.json`입니다.
- 데이터는 메모리에만 저장됩니다. 화면 이동 중에는 유지되지만 **새로고침하거나 새 탭을 열면 초기 예시로 돌아갑니다.**
- 사진도 현재 탭에서만 확인할 수 있습니다. 다른 기기와 공유되지 않습니다.
- 관리자 화면은 시연 계정으로 로그인합니다. Mock은 브라우저 내 연습용이며, 서버 권한 검증은 Firebase 로컬 모드에서 확인합니다.
- 사진은 필수이고 설명은 선택입니다. 사진은 JPG/PNG/WEBP/정지 GIF, 최대 10MB·2,400만 화소입니다. 설명은 1,000자까지 입력합니다.
- 헌혈 관련 미션은 선택 참여입니다. 음주는 필수 조건이 아닙니다.

## 도메인 규칙

점수와 수행 기록의 원본은 `Submission`입니다. `Team.totalScore`나 별도 진행 상태를 저장하지 않습니다.

- 총점: 승인된 인증의 `awardedPoint` 합계
- 최초 승인: 미션의 `basePoint` (현재 1~10점, 미정은 제출 불가)
- 반복 승인: `repeatPoint` (현재 1점, 사용자의 +3점 적용 대상 확인 대기)
- 1회성 미션은 조별 1회, 활동형 하루 3건, RCY 연계형·외부활동형 각각 하루 1건 (한국 시간 제출일, 대기 포함)
- 제출/반려: 점수 지급 없음
- 완료 미션 수: 승인받은 서로 다른 미션 수
- 활동 횟수: 반복을 포함한 승인 건수
- 승인 대기 수: pending 인증 건수
- 대표 상태: approved → pending → available 우선순위
- 클리어 후 반복 대기는 클리어·승인 대기 필터에 모두 표시
- 동점은 공동 순위 (1, 1, 3)
- 반려 후에는 새 인증을 제출하며 과거 기록은 유지
- 같은 요청의 재전송은 중복 생성하지 않고, 서로 다른 활동의 대기 인증은 여러 건 허용
- pending만 심사할 수 있으며, 예상 점수는 승인 순서에 따라 달라질 수 있음

## 코드 구조

실행 도구는 `scripts/local/`, `scripts/firebase/`, `scripts/free/`, `scripts/static/`으로 구분하고 공통 경로는 `scripts/shared/paths.mjs`에서 관리합니다. npm 명령, 설정 파일과 데이터 연결은 [파일 구성 안내](docs/PROJECT_STRUCTURE.md)에서 확인할 수 있습니다.

```text
src/
  components/       공통 UI 및 team, mission, submission 컴포넌트
  pages/            4개 주요 페이지, 관리자 로그인, 잘못된 주소 처리
  domain/           Team, Mission, Submission 타입
  repositories/     인터페이스, Mock/Firebase 구현, 구현 선택 지점
  services/         순수 점수·진행 상태 계산, 이미지 입력 검증
  composables/      Repository를 사용하는 공통 반응형 상태
  data/             새 미션 목록과 기록 없는 Mock 초기 상태
  router/           정적 호스팅용 hash 라우팅
```

컴포넌트는 `useMissions()`로 데이터를 사용합니다. 저장소 연결은 `src/repositories/index.ts`에서 선택합니다. UI의 승인 요청에는 점수가 포함되지 않습니다. `functions/`의 Firebase 서버가 운영용 권한·이미지·요청 한도·동시 승인을 처리하고, `firestore.rules`와 `storage.rules`는 클라이언트 직접 접근을 거절합니다. Mock Repository는 브라우저 내 연습용입니다.

## 검증

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
```

`test:e2e`는 먼저 만들어진 `dist`를 4173 포트에서 실행하고, 4174 포트에서는 `/rcy-demo/` 하위 경로와 실제 404 응답을 검증합니다. Windows에서는 설치된 Microsoft Edge를 사용하고, Linux/macOS에서는 Playwright Chromium을 사용합니다.

```sh
# Chromium이 필요한 환경에서 최초 한 번 실행
npx playwright install chromium
```

`npm run check`로 코드 형식 검사 → 단위 테스트 → 타입 검사·빌드 → 배포 파일 검사 → 브라우저 검증을 순서대로 실행할 수 있습니다. 검증 대상과 결과는 [docs/VALIDATION.md](docs/VALIDATION.md)에 기록합니다.

## 배포 파일 준비

```powershell
npm.cmd run release:prepare
```

전체 검사를 통과하면 `artifacts/releases/<생성 시각>/`에 `rcy-chinba-demo.tar.gz`, `SHA256SUMS.txt`, `release-manifest.json`을 생성합니다. 압축에는 `dist`의 정적 파일만 포함됩니다. 이 명령으로 외부에 게시되지는 않습니다. 준비 계획, 최초 Git 연결, Pages 설정과 복구 절차는 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)를 따릅니다.

## Git / GitHub

비공개 GitHub 저장소 `studentnoname/rcy-proj`를 원격 작업 공간으로 사용합니다. 개발은 `feature/*`, `fix/*` 브랜치에서 진행하고 검사를 통과한 변경만 `main`에 반영합니다. 관리자 자격 증명, 환경 변수, 백업과 빌드 결과는 `.gitignore`로 제외합니다. 작업 항목은 [docs/WORK_ITEMS.md](docs/WORK_ITEMS.md), PR 작성 양식은 `.github/pull_request_template.md`에 준비했습니다.

GitHub Actions에는 자동 검사 워크플로와 수동 Pages 배포 워크플로를 포함했습니다. 실제 저장소에서 Pages 소스를 GitHub Actions로 설정한 후 기본 브랜치에서 `Deploy demo to GitHub Pages`를 수동 실행하면 전체 검사·패키징을 통과한 `dist`를 배포합니다. `base: './'`와 hash 라우팅으로 저장소 하위 경로를 지원합니다.

## 운영 전환

Firestore, 비공개 Storage, 관리자 Authentication, 보안 규칙과 서버 트랜잭션은 로컬 에뮬레이터에 연결했습니다. 실제 운영에는 Firebase 프로젝트 설정, 운영 관리자 계정, App Check, 서버 비밀값과 HTTPS 배포 검수가 필요합니다.

일반 사용자는 로그인 없이 조를 선택하고 사진을 제출하며, 사진·설명은 관리자만 확인합니다. 운영 전에는 조 편성, 미션별 점수·목표, 자료 보관·삭제 기준을 확정해야 합니다. 승인 취소, 별도 가산점 엔진, 미션 편집 화면, 알림은 현재 범위에 포함하지 않습니다.

## 글꼴·아이콘

Noto Sans KR는 Fontsource 패키지로 자체 제공하며 SIL Open Font License를 따릅니다. 아이콘은 Lucide의 ISC License를 따릅니다. 첫 화면의 기록장 일러스트는 프로젝트의 SVG/CSS로 구성했습니다. 참고한 개발 문서: [Vue](https://vuejs.org/guide/quick-start.html), [Vite](https://vite.dev/guide/).
