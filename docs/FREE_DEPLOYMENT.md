# 무료 외부 운영

2026-09-17 연결 및 배포 완료. 사이트: **https://rcy-proj.web.app**

## 연결 구성

| 역할           | 실제 연결                                                         |
| -------------- | ----------------------------------------------------------------- |
| Vue 화면·HTTPS | Firebase Hosting Spark, `rcy-proj`                                |
| 조·미션·제출   | Supabase Free Postgres, `rcy proj` (`ycvjhfmoqmxutjnwazgu`, 도쿄) |
| 비공개 사진    | Supabase Storage `rcy-proofs`                                     |
| 관리자 계정    | Supabase Auth + 서버의 `rcy.admins` 권한                          |
| 사진 제출      | Supabase Edge Function `rcy-submit`                               |
| 승인·점수      | DB 함수 `rcy_review`, 조 단위 잠금과 트랜잭션                     |

관리 API로 Supabase `plan: free`, Firebase `billingEnabled: false`를 확인했다. 결제 계정 연결이나 요금제 변경은 하지 않았다. 다른 Supabase 프로젝트는 수정하지 않았다. 연결 전에 대상 프로젝트의 테이블·버킷·사용자가 모두 없는 것을 확인했다.

일반 사용자는 로그인 없이 조·미션을 선택하고 사진을 제출한다. 관리자는 `/#/admin`에서 아이디·비밀번호로 로그인한다. 관리자 아이디는 `admin`이며, 생성한 비밀번호는 **이 PC의 `artifacts/free-deployment/admin.local.json`**에만 저장했다. 파일을 공개 저장소나 웹사이트에 올리지 않는다. 공개 회원가입과 익명 Auth 계정 생성은 차단했다.

2026-09-18 미션을 새 5개 분야 24개로 교체했다. 22개는 인증 가능하며 롤링페이퍼·전북대 밖으로 놀러가기는 점수 확정 전까지 잠근다. 방탈출·동물원 최초 10점, 지정된 1회성 제한, 활동형 하루 3건과 RCY·외부활동 각각 하루 1건을 적용한다. 한국 시간 제출일 기준으로 승인 대기도 자리를 차지하며 반려하면 반환한다. 반복은 현재 +1점이며 사용자의 +3점이 반복인지 PC방 가산점인지 확인 후 변경한다. PC방 내전 보너스는 아직 활성화하지 않았다. 교체 당시 제출·사진은 이미 0건이었다. 기존 후보 미션만 교체하고 관리자·감사·업로드·제한 기록은 보존했다.

## 보안과 용량 처리

- Submission이 점수 원본이다. 첫 승인만 기본 점수, 반복은 1점이며 대기·반려에는 점수가 없다. 클라이언트는 점수와 승인 상태를 지정할 수 없다.
- 원본 테이블의 클라이언트 접근을 차단하고 공개 응답에서 사진 경로·활동 설명·관리자 정보를 제외한다.
- 사진은 관리자 권한과 현재 Auth 세션을 확인한 뒤 내려받는다. 로그아웃·권한 해제·계정 정지 후 새 사진 요청과 심사를 거절한다. 공개 사진 URL은 발행하지 않는다.
- 사진은 브라우저에서 최대 1280px·180KiB JPEG로 압축한다. 서버는 실제 JPEG를 완전히 디코딩하고 다시 인코딩해 EXIF·위치·댓글 메타데이터를 제거한다. 저장 상한은 사진당 320KiB다.
- 같은 요청은 중복 저장하지 않는다. 처리 중 요청 잠금과 만료 시간을 두며, 응답 유실 후에도 저장된 사진을 오류 정리 과정에서 삭제하지 않는다.
- 서버는 IP 신호 기반 분당 240회, IP당 하루 600건/100MiB, 조당 하루 200건/50MiB로 제한한다. 같은 장소의 공용 Wi-Fi 이용을 고려한 값이다.
- 2026-09-19 보안 보강: IP와 별개로 전체 시도를 분당 600회·한국 시간 하루 6,000회로 제한한다. 본문 수신은 15초에 종료하며 DB가 결과를 확인하지 못하면 이전 요청 ID를 유지한다. [보안 검토 및 정리 결과](SECURITY_CLEANUP.md)
- 전체 업로드 예약은 **4,000건 또는 750MiB**에서 중단한다. 실패 후 사진 삭제가 확인되면 예약량을 반환한다. 결과가 불확실하면 예약을 보존하고 같은 요청으로 확인한다. 만료 요청은 `reconcile:free`로 점검한다.
- 화면 조회는 DB 변경분과 삭제 ID만 동기화한다. 관리자 목록은 서버에서 6건씩 조회하고 사진은 펼친 인증만 불러온다. 브라우저를 새로고침해도 결과 미확인 제출의 원본 사진·요청 ID를 IndexedDB에서 복구한다.
- 배포 파일에 서버 키·시연 비밀번호가 없는지 검사한다. CSP는 연결한 Supabase 주소만 허용한다.

## 검증 결과

2026-09-18 새 목록 및 서버 개선 검증은 [최신 검증 기록](VALIDATION.md)을 따른다. 200개 변경 없는 조회는 모두 성공(p95 1,219ms), 새 1회성 10점과 비활성 미션 차단을 확인했다. 아래 수치는 초기 2026-09-17 배포 이력이다.

- 로컬 PostgreSQL: 접근 권한, 점수 규칙, 중복 요청, 사진 접근, 한도, 관리자 권한 해제 검증 통과.
- 사진 검사: 점수·상태 변조, 과대 요청, 손상 JPEG, 비정상 해상도 거절과 메타데이터 제거 검증 통과.
- 실제 서버: 비로그인 사진 제출, 동일 요청 재전송, 비공개 사진, 동시 승인 4+1점, 반려 0점, 이중 심사 차단, 로그아웃한 세션 차단 통과.
- 실제 서버 현황 조회 200개 동시 요청 모두 성공. 변경 없는 응답 기준 p95 **791ms**, 최대 **820ms**. 장시간 200명 사용 또는 200개 사진 동시 업로드의 보장 수치가 아니다.
- 실제 HTTPS 브라우저: 모바일 비로그인 제출 → 별도 PC 관리자 승인 → 반복 +1 → 반려 0 → 로그아웃 통과. 360·390·768·1440px의 네 페이지에 가로 잘림 없음. 페이지 JavaScript 오류 0건.
- 운영 프론트 초기 JavaScript gzip **99,429 bytes**. 화면과 글꼴은 자체 호스팅한다.
- 검증 보고서와 스크린샷은 `artifacts/free-deployment/`에 기록했다. 검증용 제출·사진은 생성한 ID만 확인해 정리했다.

## 다시 배포하기

`.env.supabase.local`에는 공개 URL과 anon 키만 둔다. 예시는 `.env.supabase.example`을 참고한다. CLI 계정 토큰·서버 키·관리자 비밀번호는 `VITE_*` 변수에 넣지 않는다.

```powershell
npm.cmd run test:supabase
npm.cmd test
npm.cmd run check:edge
npm.cmd run test:free-build
npm.cmd run test:free-browser
npm.cmd run build:free
npm.cmd run deploy:free
```

`deploy:free`는 소스·빌드 해시, 운영 마이그레이션 SQL 해시, Edge 프로토콜과 두 서비스의 무료 상태를 확인하고 `firebase.free.json`으로 **Hosting만** 배포한다. 서버 변경은 새 마이그레이션으로 적용한다. 기존 초기 스키마를 대조한 후 표준 `supabase_migrations.schema_migrations` 이력을 연결했다.

```powershell
npm.cmd run backup:free
npm.cmd run restore:verify -- <출력된-백업파일>
npm.cmd run migrate:free
npm.cmd run migrate:free -- --apply --backup <출력된-백업파일>
npm.cmd run reconcile:free
```

백업은 RCY DB·관리자 Auth 데이터·사진·마이그레이션을 AES-GCM으로 암호화한다. 키는 이 Windows 계정의 자격 증명 저장소에 있다. `restore:verify`는 별도 로컬 PostgreSQL에 행과 점수를 복원하고 사진 해시를 검사한다. 실제 Supabase Auth 로그인 복원은 별도 검증이 필요하다. 자동 백업·외부 복사·키 이관은 설정하지 않았으므로 PC 소실에 대한 복구 수단은 아직 아니다.

`reset:catalog -- --apply --backup <백업파일>`은 제출·업로드·사진이 없는 행사에서만 미션 목록을 교체한다. 다른 운영 테이블과 사진을 삭제하지 않는다. 사용 중인 행사 초기화 도구로 사용하지 않는다.

Edge Function만 수정한 경우:

```powershell
npx.cmd supabase functions deploy rcy-submit --project-ref ycvjhfmoqmxutjnwazgu --use-api
```

`scripts/free/check-live.mjs`는 활동이 없는 서버에서 최초 검증할 때 사용한다. 운영 중인 데이터에 자동 부하 테스트를 실행하지 않는다.

## 운영 시 남는 한계와 개선 순서

공식 요금표 확인일: 2026-09-17.

- Firebase Hosting Spark: 저장 10GB, 전송 360MB/일. [Firebase 요금표](https://firebase.google.com/pricing)
- Supabase Free: DB 500MB, 파일 1GB, 일반 전송 5GB와 캐시 전송 5GB, Edge Functions 50만 회. 1주 비활성 후 일시 중지될 수 있다. [요금표](https://supabase.com/pricing), [사용량 기준](https://supabase.com/docs/guides/platform/billing-on-supabase)

무료 한도 초과 시 서비스 제한이 생길 수 있다. 현재 구현은 사용량 무제한이나 행사 중 무중단을 보장하지 않는다. 200명이라는 인원만으로 전송량을 결정할 수 없다. 변경분 동기화로 반복 조회 비용을 줄였지만 최초 조회는 전체 공개 기록을 받는다.

1. 행사 전 휴면 여부, 관리자 로그인, 사진 제출, 전송량·저장량을 확인하고 실제 행사 시간에 맞춘 부하 검증을 수행한다. 사용량은 Supabase 조직의 다른 프로젝트 사용과 합산될 수 있다.
2. 사진 보관 기간과 자동 백업·외부 복사·실제 Auth 복원 절차를 확정한다. `reconcile:free -- --apply`는 만료된 업로드 예약을 확인해 정리하며, 출처 불명 고아 사진은 목록만 보고하고 자동 삭제하지 않는다.
3. 익명 제출에는 조원 신원 확인이 없다. 다른 조 선택이나 자동화 제출은 관리자 심사와 요청 제한으로 대응한다. CAPTCHA는 아직 연결하지 않았으며, 악용이 관찰되면 무료 CAPTCHA를 추가한다. IP 헤더 기반 제한만을 보안 경계로 사용하지 않는다.

이전 Firebase App Check·Functions·Storage 설명은 기존 Firebase/로컬 경로에 해당한다. 현재 Supabase 서비스에 App Check가 적용됐다고 간주하지 않는다.
