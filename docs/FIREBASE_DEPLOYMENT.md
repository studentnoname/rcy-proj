# 외부 배포 준비와 실행

> 2026-09-17 변경: Firebase Hosting Spark + Supabase Free 구성으로 https://rcy-proj.web.app 배포를 완료했다. 사용자는 결제 연결 없는 무료 운영을 선택했으므로 아래 Blaze 배포 절차는 진행하지 않는다. 현재 운영과 재배포는 [무료 배포 안내](FREE_DEPLOYMENT.md)를 따른다.

실제 서비스는 Firebase Hosting + Functions + Firestore + Storage + 관리자 Auth로 배포한다. 일반 사용자는 로그인 없이 사진을 제출한다. 운영 기준은 **최대 동시접속 200명**이며 실제 클라우드 용량 검수는 프로젝트 연결 후 진행한다. GitHub Pages는 기존 Mock 체험용이다.

로컬 부하 측정의 실행 환경과 수치는 [최적화 보고서](OPTIMIZATION.md)에 기록했다. 200명 조회와 사진 20건 동시 제출을 구분해 검수했다.

2026-09-16 현재 설정·빌드·초기화·배포 검사 도구를 준비했지만 Firebase 프로젝트가 없어 외부 게시는 하지 않았다. `rcy-build-verification`은 외부 연결 없는 빌드 검사용 식별자이며 게시가 차단된다.

비용 관리에서는 예산 알림과 지원 서비스의 지출 상한을 구분해 설정한다. 알림만으로 서비스가 정지되지는 않는다. [Firebase 비용 관리](https://firebase.google.com/docs/projects/billing/avoid-surprise-bills)

## 1. 프로젝트 준비

1. Firebase 프로젝트와 웹 앱. 기본 `https://<PROJECT_ID>.web.app/` 주소로 시작할 수 있다.
2. Blaze 요금제와 예산 알림. Functions 배포와 현재 Storage 요건을 확인한다. 알림은 자동 지출 차단이 아니다. [Functions 요건](https://firebase.google.com/docs/functions/get-started), [Storage 요건](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
3. Firestore 기본 DB와 기본 Storage 버킷. 함수는 서울 `asia-northeast3`이므로 데이터도 가급적 같은 지역을 선택한다.
4. Auth 이메일/비밀번호 제공자 활성화와 게시 도메인 등록.
5. App Check 웹 앱 등록과 reCAPTCHA Enterprise 사이트 키. 게시 도메인을 허용하고 운영에서 디버그 토큰을 사용하지 않는다. [공식 설정](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
6. 운영 조·미션 점수 확정. 초기화 도구는 `src/data/mockData.ts`와 `src/data/missions.json`의 12개 조·24개 미션을 사용한다.

## 2. 설정과 빌드

`.env.firebase.example`을 `.env.firebase.local`로 복사해 웹 앱 설정과 사이트 키를 채운다. 관리자 비밀번호·서비스 계정 키·salt는 `VITE_*`에 넣지 않는다.

```powershell
Copy-Item .env.firebase.example .env.firebase.local
npm.cmd ci
npm.cmd ci --prefix functions
npm.cmd run check:deploy
npm.cmd run prepare:deploy
```

`check:deploy`는 누락·형식·프로젝트 일치를 검사한다. 실제 프로젝트·결제·IAM·App Check 상태를 원격 검증하는 명령은 아니다. 설정이 없는 현재는 실패하는 것이 정상이다.

`prepare:deploy`는 Mock 모바일/접근성/기능 검사, 서버 단위 검사, 배포 도구 검사 후 운영 빌드를 만든다. 포트가 비어 있다면 `npm.cmd run test:integration`으로 전체 에뮬레이터 검사를 실행한다. 실행 중인 로컬 서버의 200명 부하 검사는 `npm.cmd run test:capacity`다. 테스트 조·자료만 만들고 정리하지만 로컬 한도 예산은 소비하므로 실제 행사 중 실행하지 않는다.

| 결과물                            | 용도                                   |
| --------------------------------- | -------------------------------------- |
| `dist/`                           | Pages Mock 빌드                        |
| `dist-firebase/`                  | Hosting 운영 빌드                      |
| `artifacts/firebase-release.json` | 대상 프로젝트·빌드/소스 해시·용량 검사 |

운영 JS에 시연 비밀번호·로컬 프로젝트·에뮬레이터 함수 주소가 포함되면 실패한다. 초기 JS gzip 합계는 180 KiB 상한을 검사한다. Hosting/Functions 배포 직전에는 프로젝트와 파일 해시를 비교하므로 코드를 수정했다면 다시 준비해야 한다. 이는 실수 방지용이며 실제 클라우드 검수를 대체하지 않는다.

## 3. 관리자·카탈로그 초기화

CLI 로그인과 Admin SDK 인증은 별도다. 배포는 `npx firebase login`, 초기화는 `gcloud auth application-default login` 또는 안전한 서비스 계정 인증이 필요하다. 해당 프로젝트 관리 권한을 사용하고 키 파일은 저장소에 복사하지 않는다.

`PROJECT_ID`, `ADMIN_ID`를 실제 값으로 바꿔 먼저 원격 쓰기 없는 계획을 확인한다.

```powershell
npm.cmd run setup:firebase -- --project PROJECT_ID --admin-id ADMIN_ID
```

계획 확인 후 새 운영 비밀번호(12–128자)를 표시하지 않고 입력해 적용한다. 공개 시연 비밀번호는 거절한다.

```powershell
$adminSecret = Read-Host '운영 관리자 비밀번호' -AsSecureString
$env:RCY_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $adminSecret).Password
try {
  npm.cmd run setup:firebase -- --project PROJECT_ID --admin-id ADMIN_ID --apply
} finally {
  Remove-Item Env:RCY_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  $adminSecret.Dispose()
}
```

없는 조·미션만 생성하고 제출·점수·로컬 사진은 복사하지 않는다. 기존 관리자 비밀번호·역할은 바꾸지 않는다. 같은 아이디의 일반 계정은 자동 승격하지 않고 중단한다. 중간 실패 시 카탈로그가 남을 수 있으며 재실행 가능하다. 이메일 비밀번호 복구 화면은 없으므로 운영자가 Auth에서 계정을 관리한다.

## 4. 실제 게시

아래는 실제 외부 리소스를 바꾸는 단계이며 이번 작업에서 실행하지 않았다. `RATE_LIMIT_SALT`는 비밀번호 관리자 등에서 생성한 무작위 비밀값(32바이트 이상 권장)을 Secret Manager에 입력한다. 소스나 명령 인자에 적지 않는다.

```powershell
npx firebase login
npx firebase functions:secrets:set RATE_LIMIT_SALT --project PROJECT_ID
npx firebase deploy --only firestore,storage --project PROJECT_ID
# 콘솔에서 submissions 복합 색인이 READY인지 확인한 뒤
npx firebase deploy --only functions --project PROJECT_ID
npx firebase deploy --only hosting --project PROJECT_ID
```

Hosting/Functions는 배포 전에 `verify-firebase-release.mjs`를 실행한다. 초기 API·IAM·빌드 저장소 설정은 해당 프로젝트 관리자 권한으로 처리한다. 복합 색인 준비 상태는 실제 콘솔에서 확인해야 한다. [색인 관리](https://firebase.google.com/docs/firestore/query-data/indexing), [배포 훅](https://firebase.google.com/docs/cli)

해시가 붙은 `/assets/**`는 1년 캐시하고 HTML은 재검증한다. 비공개 사진은 Hosting에 포함하지 않는다. [캐시 설정](https://firebase.google.com/docs/hosting/manage-cache)

## 5. 공개 후 확인

```powershell
node scripts/firebase/check-live.mjs https://PROJECT_ID.web.app/
```

HTTPS 화면·JS·캐시·보안 헤더를 읽기만 한다. 실제 휴대폰과 별도 관리자 브라우저에서 사진 제출 → 대기 → 최초 승인 → 반복 +1 → 반려 시 점수 유지 → 로그아웃 후 접근 차단을 확인한다. iPhone/Safari와 App Check를 검수하고, 별도 스테이징 프로젝트에서 200명 조회·사진 집중 제출 부하를 재검증한다. 로컬 부하 수치는 클라우드 성능 보장이 아니다.

운영 전에 사진 보관 기간·삭제 요청 연락처·행사 종료 삭제 절차, Firestore/Storage 백업과 복구, 오류·예산 알림을 확정한다. `requestLimits.expiresAt` TTL 활성 상태를 확인한다. `budgets`·`uploadRequests`는 행사 종료 시 별도 정리한다. 개발용 CLI의 중간 경고 2건은 [보안 보고서](SECURITY_IMPLEMENTATION.md)에 따른다.

`publicState/submissions`는 변경 토큰이며 점수 원본이 아니다. API 밖에서 제출을 수정·삭제하거나 일부 복원했다면 이 문서의 `version`을 새 UUID로 갱신해야 열린 화면 캐시도 갱신된다. 서버 카탈로그 캐시는 최대 60초 뒤 갱신되며 이미 연 브라우저의 조·미션 정보는 새로고침한다.

문제가 생기면 Hosting 이전 정상 릴리스와 호환 서버를 함께 되돌린다. 이번 공개 API는 배열에서 버전 응답으로 바뀌었으므로 이전 프론트만 되돌리지 않는다. 데이터는 별도 백업으로 복원하고 변경 토큰을 새로 만든다. 보안 규칙을 공개해 문제를 우회하지 않는다.
