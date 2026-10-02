# Mock 시연 배포 준비

공유 데이터와 관리자 인증이 있는 실제 서비스 배포는 [Firebase 외부 배포 안내](FIREBASE_DEPLOYMENT.md)를 따릅니다. 아래는 Pages용 Mock 절차입니다.

## 계획과 배포 범위

1. CI와 Pages에 같은 검증 절차를 적용합니다. 형식·단위·타입·빌드·배포 파일·브라우저 검사 중 하나라도 실패하면 배포하지 않습니다.
2. 저장소 하위 경로에서 모든 화면의 직접 접속·새로고침과 자산 로딩을 확인합니다. 테스트 서버는 없는 파일에 실제 404를 반환합니다.
3. 검증된 `dist`의 압축 파일, 파일별 SHA-256 목록, Git 상태를 남깁니다.
4. 원격 저장소 연결 후 기본 브랜치에서 수동 Pages 워크플로를 실행합니다.

Pages 결과물은 **Mock 시연용**입니다. 공개 주소는 여러 기기에서 열 수 있지만, 인증·점수·사진은 현재 탭에서만 유지됩니다. 새로고침하면 초기 예시로 돌아옵니다. 관리자는 공개된 시연 계정으로 로그인합니다. 실제 두 사용자 흐름과 서버 권한은 별도의 [Firebase 로컬 시연](LOCAL_DEMO.md)에서 검증합니다. Firebase 프로젝트는 아직 연결하거나 배포하지 않았습니다.

## 로컬 준비 명령

프로젝트 루트에서 Node.js `.node-version`에 기록된 버전과 npm을 사용합니다. Windows PowerShell에서는 `npm.cmd`를 사용합니다. 압축에는 기본 `tar` 명령을 사용합니다.

```powershell
npm.cmd ci
npm.cmd ci --prefix functions
npm.cmd run release:prepare
```

`release:prepare`는 다음 순서로 실행합니다.

```text
형식 검사 → 단위 테스트 → 타입 검사·빌드
→ dist 파일·참조 검사 → 브라우저 테스트 → 압축·해시 생성
```

출력은 `artifacts/releases/<생성 시각>/`에 보관하며, 새 실행은 기존 압축을 덮어쓰지 않습니다.

| 파일                     | 용도                                                                      |
| ------------------------ | ------------------------------------------------------------------------- |
| `rcy-chinba-demo.tar.gz` | `index.html`, JS/CSS, 글꼴, 아이콘, 라이선스를 포함한 배포 파일           |
| `SHA256SUMS.txt`         | 압축 파일의 SHA-256                                                       |
| `release-manifest.json`  | 파일별 크기·해시, 생성 시각, Node 버전, lockfile 해시, Git 커밋·작업 상태 |

압축 파일에는 `dist`의 내용만 들어갑니다. 소스 저장소 전체나 `artifacts` 폴더를 웹사이트로 게시하지 않습니다. `commit: null`은 최초 커밋 전, `workingTreeChanges: true`는 미커밋 변경을 포함한 로컬 결과물이라는 뜻입니다. 실제 Pages 실행에서는 체크아웃한 커밋을 다시 검사하고 빌드합니다.

로컬에서 파일을 확인할 때는 압축을 풀거나 아래 미리보기를 이용합니다.

```powershell
npm.cmd run preview
# 저장소 하위 경로와 404 응답까지 확인하는 테스트용 서버
node scripts/static/serve-dist.mjs --port 4174 --base /rcy-demo/
```

미리보기 주소는 `http://127.0.0.1:4173/`, 하위 경로 주소는 `http://127.0.0.1:4174/rcy-demo/`입니다. 서버를 끝낼 때는 해당 터미널에서 Ctrl+C를 누릅니다. `vite preview`는 로컬 확인용이며 실제 게시에는 정적 호스팅을 사용합니다. [Vite 배포 안내](https://vite.dev/guide/static-deploy.html)

## GitHub 연결 전 필요한 정보

현재 원격 저장소와 Git 작성자 설정, 최초 커밋이 없습니다. 실제 연결에는 다음 정보가 필요합니다.

- 사용할 GitHub 저장소 주소와 접근 권한
- 커밋에 사용할 사용자 이름·이메일

비밀번호나 토큰을 프로젝트 파일에 적을 필요는 없습니다. GitHub 인증은 사용자의 Git 인증 절차를 이용합니다.

**새 빈 원격 저장소를 사용하는 최초 연결 예시**입니다. GitHub에서 README·라이선스·gitignore를 자동 생성하지 않은 저장소를 준비합니다. 아래 `YOUR_*` 값은 실제 정보로 바꿉니다. 원격에 이미 커밋이 있다면 이 초기화 절차를 적용하지 않고 기존 이력에 기능 브랜치를 연결합니다.

```powershell
git config --local user.name "YOUR_NAME"
git config --local user.email "YOUR_EMAIL"
git remote add origin "https://github.com/YOUR_OWNER/YOUR_REPOSITORY.git"

# 현재 feature/mock-mvp에서 빈 기준 커밋을 생성합니다.
# --only --allow-empty는 이미 스테이징한 프로젝트 파일을 이 커밋에 넣지 않습니다.
git commit --only --allow-empty -m "chore: initialize repository"
git branch main

git status
git diff
git add .
git diff --cached --stat
git diff --cached --check
git commit -m "feat: add verified RCY mission demo"
git push origin main
git push -u origin feature/mock-mvp
```

GitHub의 기본 브랜치를 `main`으로 설정하고 `feature/mock-mvp → main` PR을 만듭니다. CI 결과와 변경 내용을 검토한 뒤 병합합니다. 이후 기능 개발도 별도 브랜치와 PR로 진행합니다. 이번 준비 작업에서는 위 설정·커밋·push를 실행하지 않았습니다.

## Pages 설정과 실행

1. 저장소의 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 설정합니다. [GitHub 게시 소스 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
2. **Settings → Environments → github-pages**의 배포 가능 브랜치가 기본 브랜치를 허용하는지 확인합니다. 이 프로젝트의 수동 워크플로도 기본 브랜치 외 실행을 거부합니다.
3. **Actions → Deploy demo to GitHub Pages → Run workflow**에서 기본 브랜치를 선택합니다.
4. `build` 작업에서 모든 검사와 압축 생성을 통과하면 `deploy`가 같은 빌드 결과를 게시합니다. 배포 권한은 `deploy` 작업에만 부여했습니다. [GitHub Pages 사용자 정의 워크플로 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
5. 성공한 `github-pages` 환경에 표시되는 HTTPS 주소를 엽니다. 실행 결과의 `verified-demo-release` 아티팩트에는 해당 커밋의 압축 파일과 해시가 30일간 보관됩니다.

워크플로가 기본 브랜치에 병합된 뒤에 수동 실행 버튼을 사용할 수 있습니다. 저장소 생성·PR 병합만으로 이 프로젝트의 Pages 배포가 자동 실행되지는 않습니다. [GitHub 수동 실행 안내](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

기본 예상 주소는 `https://YOUR_OWNER.github.io/YOUR_REPOSITORY/`입니다. 사용자 사이트 저장소(`YOUR_OWNER.github.io`)이면 저장소 경로가 생략됩니다. 실제 주소는 배포 출력에서 확인합니다. `base: './'`와 hash 라우팅을 유지하므로 저장소 이름을 코드에 넣지 않아도 됩니다. [Vite 상대 경로 설정](https://vite.dev/guide/build.html#relative-base)

## 게시 후 확인할 흐름

같은 브라우저 탭에서 다음 순서로 확인합니다.

1. 메인에서 친바 1조 선택 → 상태 필터·미션 더 보기 확인
2. 방탈출 사진 제출(설명은 선택) → 승인 대기, 총점 변화 없음
3. 관리자 로그인 후 해당 인증 펼치기 → 승인 → 기본 4점 반영
4. 방탈출을 다시 인증·승인 → 1점 추가
5. 새 인증을 반려 → 총점 변화 없음

휴대폰에서 HTTPS 주소를 직접 열어 사진 선택과 버튼 조작을 확인합니다. 새로고침으로 예시가 초기화되는지 확인하고, `/#/teams/team01`, `/#/submit/escape?teamId=team01`, `/#/admin` 링크도 각각 직접 엽니다. 실제 휴대폰·Safari 검증과 GitHub 원격 실행은 로컬 자동 검사와 별도로 남은 확인 항목입니다.

## 오류와 복구

| 증상                          | 확인·처리                                                                |
| ----------------------------- | ------------------------------------------------------------------------ |
| Pages 실행 버튼이 없음        | `.github/workflows/pages.yml`이 기본 브랜치에 병합됐는지 확인            |
| 기본 브랜치 검사 실패         | 검토한 변경을 기본 브랜치에 병합한 뒤 그 브랜치에서 실행                 |
| Pages 403 또는 환경 정책 오류 | Pages 소스가 Actions인지, `github-pages`가 기본 브랜치를 허용하는지 확인 |
| 첫 화면 404                   | 배포 작업 완료와 출력된 주소 확인. 배포 루트에 `index.html`이 있어야 함  |
| `/teams/team01` 직접 접속 404 | `/#/teams/team01`처럼 해시 경로 사용                                     |
| 배포 직후 화면 파일 로드 실패 | 새로고침으로 최신 파일을 받음. Mock 활동은 초기화됨                      |
| 검사 실패                     | 실패한 실행의 테스트 로그·아티팩트 확인 후 기능 브랜치에서 수정          |

잘못된 변경을 게시했다면 마지막 정상 커밋을 기준으로 변경을 되돌리는 PR을 만들고, 검사·병합 후 기본 브랜치에서 수동 배포합니다. 기본 브랜치 제한을 우회하거나 강제 push로 이력을 바꾸지 않습니다. 실패한 새 빌드로는 배포 작업이 시작되지 않습니다.

## 이번 준비의 완료 기준

- [x] 로컬 `release:prepare` 성공
- [x] 모든 화면의 하위 경로 접속·새로고침, 자산 응답, 없는 파일의 404 확인
- [x] 배포 압축의 파일 목록·진입 HTML과 해시 확인
- [x] CI·Pages 설정과 배포·복구 문서 확인

2026-09-15에 잠금 파일 기준 재설치 후 전체 명령이 종료 코드 0으로 완료됐습니다. 단위 테스트 16개와 브라우저 테스트 16개가 통과했습니다. 정적 파일은 142개, 합계 3.64 MiB입니다. 압축을 별도 폴더에 풀어 모든 파일의 크기·SHA-256이 manifest와 같음을 확인했고, 잘못된 절대 자산 경로·누락 참조·소스 파일 포함은 검사에서 거부되는 것도 확인했습니다.

로컬 결과물: `artifacts/releases/2026-09-15T06-41-35-891Z/rcy-chinba-demo.tar.gz` (3,629,021 bytes).

SHA-256: `b143503ae944dc75eeeeb4128465a0ac8b937e4140b18f0afb9ebb105a11d4cd`.

GitHub 원격 설정 및 실제 공개 배포는 저장소·작성자 정보가 준비된 뒤 진행할 작업입니다.

## 보안 개선 후 재검증 — 2026-09-16

`release:prepare`를 다시 실행해 프론트 단위 18개, 브라우저 17개, 146개 정적 파일 검사를 통과했습니다. 최신 Mock 패키지는 `artifacts/releases/2026-09-16T01-42-51-441Z/rcy-chinba-demo.tar.gz`이며 SHA-256은 `9f399ec2c7c908622cb5ee9ff94f51cf9de86dd049a109f4b4dc3a5aa006013f`입니다.

이 압축은 Pages용 Mock 화면입니다. 로컬 Firebase 서버·사진·계정·백업은 포함하지 않습니다. 서버 단위 4개와 에뮬레이터 API 검증도 별도로 통과했으며, 공유 데이터가 있는 시연은 [LOCAL_DEMO.md](LOCAL_DEMO.md)의 실행 절차를 따릅니다.
