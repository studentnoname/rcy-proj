# AGENTS.md — RCY 친바조 미션 웹 프로젝트

## 현재 운영 기준 (2026-09-18 사용자 요청 반영)

아래 초기 설계와 충돌하는 경우 이 절 및 `src/data/missions.json`을 우선한다.

- 운영은 Vue + Firebase Hosting Spark + Supabase Free다. Firebase Functions 구현은 기존 로컬 학습 경로로 보존한다.
- 2026-09-23 요청으로 조는 친바 1~12조다. 기존 1~6조의 기록을 보존하고 7~12조를 추가한다.
- 미션은 새 5개 분야 24개다. 최초 점수에 10점을 허용하고 조별 1회성 및 일일 제한을 서버에서 검증한다.
- 활동형은 조별 하루 3건, RCY 연계형과 외부활동형은 각각 조별 하루 1건이다. 한국 시간 제출일 기준이며 승인 대기도 자리를 차지하고 반려 시 반환한다.
- 롤링페이퍼와 전북대 밖으로 놀러가기는 점수 미정으로 제출을 잠근다.
- 사용자의 “+3점” 답변은 반복 점수와 PC방 가산점 중 적용 대상 확인이 남았다. 현재 반복 +1점을 유지하며 PC방 내전 가산점은 비활성이다. 임의로 확정하지 않는다.
- 기존 후보 목록 및 예시 활동은 사용하지 않는다. Mock 시작 기록도 비어 있다.
- 점수 원본은 승인된 Submission이며 관리자만 심사하고 DB가 점수를 계산한다.

## 1. 프로젝트 목적

이 프로젝트는 RCY 친바조 활동을 기록하고, 조별 미션 진행 상황과 누적 점수를 공개하며,
관리자가 제출된 인증을 승인/반려할 수 있도록 하는 웹 서비스다.

단순한 미션 목록 페이지가 아니라 다음 흐름을 갖는 서비스를 목표로 한다.

1. 사용자가 전체 조의 현황을 본다.
2. 특정 조를 선택한다.
3. 해당 조가 완료한 미션, 승인 대기 중인 미션, 도전 가능한 미션을 본다.
4. 조원이 미션 인증을 제출한다.
5. 관리자가 인증을 확인해 승인 또는 반려한다.
6. 승인 시 해당 조의 미션 기록과 점수가 갱신된다.

---

## 2. 기술 방향

### 최종 기술 스택
- Vue 3
- TypeScript
- Vite
- Firebase
  - Firestore: 공유 데이터
  - Storage: 인증 이미지/파일
  - Authentication: 관리자 인증
- Git / GitHub
- GitHub Pages 또는 별도 정적 호스팅은 프론트 배포 학습 단계에서 사용

### 현재 구현 원칙
프로젝트를 HTML 버전으로 따로 만들었다가 Vue로 다시 만들지 않는다.

처음부터 Vue + TypeScript 프로젝트 구조를 유지한다.

단, 백엔드 기능을 아직 연결하지 않은 단계에서는 Mock Repository를 사용한다.

즉 UI는 최종 구조로 만들고 데이터 공급 방식만 교체한다.

현재:
Vue UI → Mock Repository

이후:
Vue UI → Firebase Repository

UI 컴포넌트가 Firebase 구현 세부사항에 직접 의존하지 않도록 한다.

---

## 3. 수업과의 연결

이 프로젝트는 수업에서 배우는 다음 내용을 실제 개발 과정에 적용한다.

- Client / Server 요청과 응답 개념
- 정적 웹페이지와 JavaScript 상호작용
- localhost 개발 환경
- Git
  - status
  - diff
  - add
  - commit
  - log
- Git branch
- merge
- GitHub
  - push
  - pull
  - Issue
  - Pull Request
- GitHub Pages 배포

Firebase는 현재 제공된 수업 자료에서 직접 다루는 기술로 간주하지 않는다.
Firebase는 실제 RCY 서비스 운영을 위한 확장 기술이다.

---

# 4. 핵심 도메인

프로젝트의 핵심 데이터는 세 종류만 우선 사용한다.

## Team

```ts
export interface Team {
  id: string
  name: string
}
```

예시:

```ts
{
  id: "team01",
  name: "친바 1조"
}
```

---

## Mission

```ts
export interface Mission {
  id: string
  title: string
  description: string
  basePoint: 1 | 2 | 3 | 4 | 5
  repeatPoint: 1
  category: MissionCategory
}
```

모든 미션의 최초 점수는 1~5점이다.

동일 미션 반복 수행은 최초 점수와 관계없이 항상 1점이다.

---

## Submission

Submission이 점수와 미션 수행의 원본 데이터다.

```ts
export type SubmissionStatus =
  | "pending"
  | "approved"
  | "rejected"

export interface Submission {
  id: string
  teamId: string
  missionId: string

  status: SubmissionStatus

  proofUrl?: string
  note?: string

  submittedAt: string
  reviewedAt?: string

  awardedPoint?: number
}
```

---

# 5. 중요한 데이터 설계 원칙

## team.totalScore를 원본 데이터로 저장하지 않는다

초기 구현에서는 Team에 totalScore를 직접 저장하지 않는다.

총점은 승인된 Submission의 awardedPoint 합계로 계산한다.

```ts
totalScore =
  approvedSubmissions
    .filter(submission => submission.teamId === teamId)
    .reduce((sum, submission) => sum + submission.awardedPoint, 0)
```

이유:

- 승인 취소 시 점수 불일치 방지
- 중복 상태 제거
- 점수의 근거를 Submission 하나로 통일

성능 문제가 실제로 생긴 이후에만 캐시/집계 필드를 고려한다.

---

## missionProgress 컬렉션은 MVP에서 만들지 않는다

다음 값은 Submission에서 계산한다.

- 최초 수행 여부
- 반복 횟수
- 완료 여부
- 획득 점수
- 승인 대기 여부

예:

```ts
const approved = submissions.filter(
  s =>
    s.teamId === teamId &&
    s.missionId === missionId &&
    s.status === "approved"
)

const completionCount = approved.length

const isCleared = completionCount > 0
```

---

# 6. 점수 규칙

## 최초 승인

해당 조가 해당 미션을 처음 승인받는 경우:

```ts
awardedPoint = mission.basePoint
```

## 반복 승인

같은 조가 같은 미션을 이미 한 번 이상 승인받은 경우:

```ts
awardedPoint = 1
```

## 예시

스포츠 활동 기본점수가 3점일 경우:

- 첫 번째 승인: +3
- 두 번째 승인: +1
- 세 번째 승인: +1

총 획득 점수: 5점

---

# 7. 점수 계산 권한

프론트엔드가 승인 점수를 임의로 지정하지 않는다.

잘못된 예:

```json
{
  "submissionId": "123",
  "awardedPoint": 5
}
```

관리자는 승인 여부만 요청한다.

개념적으로는 다음과 같다.

```json
{
  "submissionId": "123",
  "action": "approve"
}
```

신뢰 가능한 로직에서 다음을 계산한다.

1. mission 조회
2. 동일 teamId + missionId의 기존 approved Submission 개수 확인
3. 최초면 basePoint
4. 반복이면 1점
5. Submission.status = approved
6. Submission.awardedPoint 저장

Firebase 단계에서는 이 로직을 클라이언트만 신뢰해 처리하지 않는다.
Cloud Functions, 서버 로직, 보안 규칙 등 신뢰 가능한 처리 방식을 사용하도록 설계한다.

현재 Mock 단계에서는 동일 규칙을 Repository 안에서 흉내 낸다.

---

# 8. 미션 목록

현재 후보 미션을 아래와 같이 관리한다.

점수는 운영 과정에서 수정 가능하므로 데이터로 관리하고 UI에 하드코딩하지 않는다.

## 활동형
- 스포츠 활동
- 노래방
- 보드게임
- 방탈출
- 영화 보기
- PC방 가기
- 맛집 가기
- 회식하기
- 동방에서 저녁 먹기

## 교류형
- 조원 취미 함께 즐기기
- 조원 서로 얼굴 그려주기
- 롤링페이퍼

## RCY 연계형
- 회장님과 사진 찍기
- 지나가는 RCY 임원과 사진 찍기
- RCY 전북지사 앞에서 사진 찍기
- RCY 글자 찾아 사진 찍기
- RCY 건배사 하기
- RCY와 연관된 음식점 방문

## 봉사형
- 봉사활동 같이 하기
- 헌혈 관련 미션
- 헌혈의 집 앞에서 사진 찍기

헌혈은 참여 가능 여부가 개인별로 다를 수 있으므로 강제 미션으로 설계하지 않는다.

## 외부활동형
- 덕진공원 나들이
- 전주동물원 가기
- 전북대 근처를 벗어나 놀러가기

## 기록형
- 릴스 촬영
- 릴스 좋아요 목표 달성
- 동방에서 단체사진 찍기
- 첫 단체사진과 같은 구도로 마지막 단체사진 촬영

## 연합/가산 요소
- 다른 조와 PC방 내전
- 연합회식
- 다른 조와 공동 활동

---

# 9. 화면 구조

페이지는 MVP 기준 4개를 우선 구현한다.

---

## `/`

전체 조 현황 페이지.

### 반드시 보여줄 정보
- 프로젝트 제목
- 조별 누적 점수
- 순위
- 완료 미션 수
- 승인 대기 수

### 예시

```text
RCY 친바조 미션

1위  친바 3조   34점
2위  친바 1조   31점
3위  친바 4조   27점

[ 친바 1조 ]
31점
완료 8
승인 대기 2

[조 현황 보기]
```

조 카드를 누르면 `/teams/:teamId`로 이동한다.

---

## `/teams/:teamId`

서비스의 핵심 화면.

### 상단

```text
친바 1조

31점

완료 8
승인 대기 2
도전 가능 17
```

### 미션 상태

세 상태를 명확하게 구분한다.

#### APPROVED

```text
✓ 노래방

최초 클리어 +2
반복 1회 +1

총 +3점
```

#### PENDING

```text
⏳ 릴스 촬영

승인 대기
```

#### AVAILABLE

```text
○ 방탈출

4점

[인증하기]
```

### 필터

- 전체
- 클리어
- 승인 대기
- 도전 가능

---

## `/submit/:missionId`

미션 인증 화면.

### 표시
- 현재 조
- 미션 이름
- 기본 점수
- 반복 시 +1점 안내
- 인증 이미지
- 간단한 설명

### 버튼
- 인증 요청

제출 즉시 점수를 주지 않는다.

상태는:

```text
available
→ pending
→ approved / rejected
```

---

## `/admin`

관리자 페이지.

### 주요 기능

승인 대기 Submission을 카드 형태로 표시한다.

```text
친바 1조

스포츠 활동

최초 수행 예상
승인 시 +3점

[인증 사진]

[반려] [승인]
```

관리자는 점수를 직접 입력하지 않는다.

관리자가 하는 것은:

- 승인
- 반려

두 가지뿐이다.

실제 점수는 Repository/Backend 규칙이 계산한다.

---

# 10. 프론트엔드 구조

권장 구조:

```text
src/
├─ components/
│  ├─ team/
│  │  ├─ TeamCard.vue
│  │  └─ TeamScore.vue
│  │
│  ├─ mission/
│  │  ├─ MissionCard.vue
│  │  ├─ MissionStatusBadge.vue
│  │  └─ MissionFilter.vue
│  │
│  └─ submission/
│     ├─ SubmissionCard.vue
│     └─ SubmissionForm.vue
│
├─ pages/
│  ├─ HomePage.vue
│  ├─ TeamDetailPage.vue
│  ├─ MissionSubmitPage.vue
│  └─ AdminPage.vue
│
├─ domain/
│  ├─ team.ts
│  ├─ mission.ts
│  └─ submission.ts
│
├─ repositories/
│  ├─ MissionRepository.ts
│  ├─ MockMissionRepository.ts
│  └─ FirebaseMissionRepository.ts
│
├─ services/
│  └─ scoringService.ts
│
├─ data/
│  └─ mockData.ts
│
├─ router/
│  └─ index.ts
│
└─ App.vue
```

---

# 11. Repository 패턴

UI가 데이터 저장소를 직접 알지 않도록 한다.

예:

```ts
export interface MissionRepository {
  getTeams(): Promise<Team[]>

  getMissions(): Promise<Mission[]>

  getSubmissions(): Promise<Submission[]>

  createSubmission(
    input: CreateSubmissionInput
  ): Promise<Submission>

  approveSubmission(
    submissionId: string
  ): Promise<Submission>

  rejectSubmission(
    submissionId: string
  ): Promise<Submission>
}
```

현재:

```text
MissionRepository
        ↑
MockMissionRepository
```

나중:

```text
MissionRepository
        ↑
FirebaseMissionRepository
```

페이지 컴포넌트를 다시 작성하지 않고 Repository 구현만 교체할 수 있어야 한다.

---

# 12. 상태 계산

조 상세 페이지에서 미션 상태는 저장된 flag가 아니라 Submission을 기반으로 계산한다.

```ts
type MissionState =
  | "approved"
  | "pending"
  | "available"
```

규칙:

1. 승인된 Submission이 하나 이상 있다.
   → approved

2. 승인된 기록은 없고 pending Submission이 있다.
   → pending

3. 둘 다 없다.
   → available

승인된 미션도 반복 인증을 다시 제출할 수 있어야 한다.

따라서 approved 상태에서도 필요하다면:

```text
[다시 인증하기]
```

버튼을 제공한다.

---

# 13. 점수 계산 서비스

순수 함수로 작성한다.

```ts
function calculateTeamScore(
  teamId: string,
  submissions: Submission[]
): number
```

```ts
function calculateMissionEarnedPoint(
  teamId: string,
  missionId: string,
  submissions: Submission[]
): number
```

```ts
function calculateNextAwardPoint(
  mission: Mission,
  teamId: string,
  submissions: Submission[]
): number
```

컴포넌트 내부에서 점수 규칙을 직접 구현하지 않는다.

---

# 14. UI 원칙

## 모바일 우선
실제 활동 중 휴대폰으로 접근할 가능성이 높다.

최소 지원:
- 모바일
- 태블릿
- 데스크톱

## 직관성 우선

사용자가 즉시 구분할 수 있어야 한다.

- ✓ 클리어
- ⏳ 승인 대기
- ○ 도전 가능

점수는 카드 오른쪽 또는 제목 근처에 항상 표시한다.

예:

```text
노래방                        2점
```

## 순위만 지나치게 강조하지 않는다

서비스 목적은 경쟁뿐 아니라 친목 활동 기록이다.

따라서 메인 화면에서:

- 순위
- 점수
- 활동 횟수

를 함께 보여준다.

---

# 15. GitHub Issue 구조

기능별로 Issue를 만든다.

예:

```text
#1 프로젝트 초기 구조 설정
#2 조 목록 페이지 구현
#3 조 상세 페이지 구현
#4 미션 카드 구현
#5 미션 필터 구현
#6 인증 화면 구현
#7 관리자 승인 화면 구현
#8 모바일 UI 개선
#9 Mock Repository 구현
#10 Firebase Repository 연결
```

---

# 16. Git branch 규칙

main에서 직접 기능 개발하지 않는다.

예:

```text
feature/team-list
feature/team-detail
feature/mission-card
feature/submission-form
feature/admin-page

refactor/repository
fix/score-calculation
```

작업 예:

```bash
git switch main
git pull --ff-only

git switch -c feature/team-detail
```

개발 후:

```bash
git status
git diff

git add .
git commit -m "feat: add team detail page"

git push -u origin feature/team-detail
```

그 후 Pull Request를 생성한다.

---

# 17. Commit 원칙

하나의 commit은 하나의 변경 이유를 설명할 수 있어야 한다.

좋은 예:

```text
feat: add team list
feat: add mission status filter
feat: add admin approval page
refactor: extract score calculation
fix: handle repeated mission score
style: improve mobile mission cards
```

피할 것:

```text
update
수정
final
진짜최종
```

---

# 18. Pull Request 원칙

PR은 기능 단위로 만든다.

PR 본문에 최소한 다음을 적는다.

```text
## 변경 내용
- 조 상세 화면 추가
- 미션 상태 표시 추가

## 확인 방법
1. /teams/team01 접속
2. 승인/대기/가능 상태 확인

## 관련 Issue
Closes #3
```

---

# 19. 현재 구현 단계

Codex는 한 번에 Firebase까지 전부 구현하지 않는다.

다음 순서로 진행한다.

## Phase 1 — 프로젝트 기반

1. Vue 3 + TypeScript + Vite 구조 확인
2. Vue Router 설정
3. domain type 정의
4. Mock data 작성
5. Repository interface 작성
6. MockMissionRepository 작성

## Phase 2 — 사용자 화면

7. 전체 조 페이지
8. 조 상세 페이지
9. 미션 상태 계산
10. 미션 필터
11. 반복 수행 표시

## Phase 3 — 제출/관리

12. 인증 제출 화면
13. Mock Submission 생성
14. 관리자 페이지
15. Mock 승인
16. Mock 반려
17. 승인 시 점수 규칙 적용

## Phase 4 — 품질

18. 모바일 UI
19. 빈 상태
20. 오류 상태
21. 로딩 상태
22. 접근성 기본 점검

## Phase 5 — Firebase 확장

Firebase는 Phase 1~4의 UI와 도메인 구조를 유지한 채 Repository를 교체한다.

- Firestore 연결
- Storage 연결
- 관리자 Auth
- 보안 규칙
- 신뢰 가능한 승인/점수 계산 로직

---

# 20. Codex 작업 원칙

Codex는 다음 규칙을 따른다.

1. 기존 코드를 먼저 읽고 현재 구조를 파악한다.
2. 요청되지 않은 대규모 리팩터링을 하지 않는다.
3. 도메인 규칙과 UI를 분리한다.
4. 점수 계산을 컴포넌트에 하드코딩하지 않는다.
5. mission 점수를 화면 문자열로 하드코딩하지 않는다.
6. 동일 미션 반복은 반드시 1점이다.
7. 제출 즉시 점수를 지급하지 않는다.
8. 관리자 승인 후에만 awardedPoint가 생긴다.
9. rejected Submission은 점수 계산에 포함하지 않는다.
10. pending Submission도 점수 계산에 포함하지 않는다.
11. 총점의 원본은 approved Submission이다.
12. Repository 경계를 유지한다.
13. Mock 데이터에서 Firebase로 교체할 수 있도록 구현한다.
14. 모바일 화면을 우선 고려한다.
15. 기능을 완성한 뒤 관련 코드만 변경했는지 diff를 점검한다.

---

# 21. 완료 기준

Phase 1~4 완료 시 다음 시나리오가 브라우저에서 동작해야 한다.

### 시나리오 A

```text
메인
→ 친바 1조 클릭
→ 친바 1조 상세
→ 완료/대기/가능 미션 확인
```

### 시나리오 B

```text
친바 1조
→ 방탈출
→ 인증하기
→ 제출
→ 승인 대기 상태
```

### 시나리오 C

```text
관리자
→ 방탈출 인증 확인
→ 승인
→ 친바 1조
→ 방탈출 클리어
→ 기본 점수 반영
```

### 시나리오 D

```text
친바 1조
→ 방탈출 다시 인증
→ 관리자 승인
→ +1점
```

### 시나리오 E

```text
관리자
→ 인증 반려
→ 총점 변화 없음
```

이 다섯 가지가 기본 MVP의 핵심 Acceptance Criteria다.

---

# 22. 최종 목표

이 프로젝트의 목표는 단순히 예쁜 미션 페이지를 만드는 것이 아니다.

다음 세 가지를 동시에 만족해야 한다.

1. RCY 친바조 운영에 실제 사용할 수 있을 것
2. 수업에서 배우는 Git/GitHub/배포 흐름을 실제 프로젝트에서 반복할 수 있을 것
3. Mock 데이터 단계에서 Firebase 운영 단계로 구조를 갈아엎지 않고 확장할 수 있을 것
