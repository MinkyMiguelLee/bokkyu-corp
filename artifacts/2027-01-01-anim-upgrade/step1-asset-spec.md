# Step 1 자산 스펙 — 캐릭터 애니메이션 스프라이트 · CI 아이콘 (2027-01-01)

윤자 과장이 생성해 `main`에 올린 자산만 정리한 문서. `index.html` / `sw.js` / `manifest.webmanifest`는 말순 주임이 이어서 연결한다.

## 1. 픽셀 스프라이트 (`assets/pixel/`)

모든 시트: 하드 알파(0/255), 마젠타 잔여 0px, 프레임은 가로 1열, `cols = width / cell_w` 정수.
**세로 기준**: 시트 높이 `cell_h = stand_h + 2` 로 캐릭터 3인 전 애니메이션 동일.
가장 아래 불투명 픽셀 행 = `cell_h - 3` (아래 2행은 투명 여백) → 기존 `drawStanding` 공식 `dy = round(y - fh + 2)` 그대로 쓰면 발끝이 `y-1`에 닿는다.
**가로 기준**: 프레임 중심 = 발(하단 10% 밴드) 중심 → `draw at x - fw/2` 로 기존과 동일하게 중앙 정렬. `cell_w`는 시트마다 다르다(제스처로 팔이 뻗는 talk 시트는 더 넓음). **반드시 `fw = sheet.width / cols`로 계산할 것.**

| 캐릭터 | 시트 파일 | W×H | cell_w×cell_h | cols | 프레임 순서 |
|---|---|---|---|---|---|
| 복규 대표 (ceo) | `bokkyu-idle.png` | 256×98 | 64×98 | 4 | ①중립 ②흡기(어깨·가슴 상승) ③눈깜빡+내쉬기 ④중립 |
| | `bokkyu-talk.png` | 280×98 | 70×98 | 4 | ①오른손 들고 설명 ②손 앞으로+고개 끄덕 ③양손 벌림 ④손 내리며 마무리 |
| | `bokkyu-walk.png` (교체) | 384×98 | 64×98 | 6 | contact R → down → passing → contact L → down → passing |
| | `bokkyu-coffee-walk.png` | 384×98 | 64×98 | 6 | 컵 든 채 좌우 발 교대(contact R → down → passing → contact L → down → passing), 머그+김 유지 |
| 윤자 과장 (yunja) | `yoonja-idle.png` | 256×58 | 64×58 | 4 | ①중립 ②부풀기(흡기) ③눈 감는 깜빡 ④중립 |
| | `yoonja-talk.png` | 264×58 | 66×58 | 4 | ①앞으로 기울며 한쪽 팔 들기 ②통통 튀며 눈웃음 ③다른 쪽 기울며 손 흔들기 ④가라앉기 |
| | `yoonja-walk.png` (교체) | 396×58 | 66×58 | 6 | contact R → down → passing → contact L → down → passing (몸통 정면 유지) |
| | `yoonja-coffee-walk.png` | 384×58 | 64×58 | 6 | 머그 든 채 뒤뚱걷기, 발 교대 6프레임 |
| 말순 주임 (muse) | `malsun-idle.png` | 264×84 | 66×84 | 4 | ①중립 ②어깨·가슴 부풀기 ③붉은 눈 번쩍+가라앉기 ④중립 |
| | `malsun-talk.png` | 296×84 | 74×84 | 4 | ①발톱 든 손 제스처 ②머리 기울며 앞으로 ③양손 벌림 ④휴식 자세 |
| | `malsun-walk.png` (교체) | 396×84 | 66×84 | 6 | contact R → down → passing → contact L → down → passing (묵직한 행보) |
| | `malsun-coffee-walk.png` | 396×84 | 66×84 | 6 | 머그 든 채 묵직하게 걷기 6프레임 |

- 유지(변경 없음): `room.png`, `{bokkyu,yoonja,malsun}-sit.png`, `{bokkyu,yoonja,malsun}-coffee.png` (sip용).
- `*-walk.png` 3장은 4프레임 → 6프레임으로 교체됨. 기존 코드의 `/4` 하드코딩은 `/cols`로 바꿔야 한다.
- `*-idle.png` / `*-talk.png` / `*-coffee-walk.png`는 신규 파일.

### 프레임 수 요약 (cols)
- bokkyu: idle 4, talk 4, walk 6, coffee-walk 6
- yoonja: idle 4, talk 4, walk 6, coffee-walk 6
- malsun: idle 4, talk 4, walk 6, coffee-walk 6

### 참고 연출 메모 (코드 연결 시)
- idle: 120~240ms 간격 루프. 3번 프레임이 눈깜빡이라 가끔 1~2프레임만 건너뛰어도 자연스러움. 대화 중 리스너도 idle로 두면 살아 있어 보임.
- talk: 4프레임 루프(약 180~220ms). 두 캐릭터가 대화할 때 위상(offset)을 서로 다르게 주면 동기화 안 됨.
- walk / coffee-walk: 6프레임, 보폭 2사이클(좌·우) → 9~11fps가 자연스러움. 걷기 시작/도착에 속도 이징, contact 프레임에 1px 상하 보브.
- 스프라이트 발높이는 시트 높이 `98 / 58 / 84` 로 통일되어 있어 drawMug 같은 절차적 오버레이 없이 `coffee-walk` 한 장으로 처리 가능.

## 2. CI 아이콘 (`assets/icons/`, 원본 `work/bokkyu-ci/ci-3-retro-crest.png`, Option 3)

배경은 잡음을 정리해 정확히 `#0b0f14`로 평탄화. 크롭 중심 (512, 505.5) 기준.

| 파일 | 크기 | 용도 / 크롭 |
|---|---|---|
| `ci-512.png` | 512×512 | PWA any/maskable 겸용. 원본 920px 정사각 크롭 → 내용 최대 반경 354.6px < 안전원 368px(0.4×920), 내용 폭 ≈ 61% (마스커블 안전 여백 확보) |
| `ci-192.png` | 192×192 | PWA 아이콘 (동일 크롭) |
| `apple-touch-icon.png` | 180×180 | iOS 홈 화면 (동일 크롭, 기존 파일 덮어씀) |
| `favicon-64.png` | 64×64 | 탭 아이콘. 660px 타이트 크롭(내용 ≈ 85%) |
| `favicon-32.png` | 32×32 | 파비콘. 660px 타이트 크롭 |
| `ci-header.png` | 128×128 | 상단 헤더 배지용. 660px 타이트 크롭, `image-rendering:pixelated` 권장 |

- 기존 `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`는 건드리지 않음(매니페스트 교체는 말순 주임 몫).

## 3. 컨택트 시트
- `artifacts/2027-01-01-anim-upgrade/step1-spritesheet-preview.png` (1512×3434, 3× 확대, 3인 × 4종 전 프레임)
