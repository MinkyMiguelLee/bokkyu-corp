// Mock GM — 키 없이 화면·주사위·전투·세이브 전 흐름을 확인하는 스크립트형 GM
// 실제 어댑터와 같은 인터페이스: nextTurn({ state, action, roll }) → 검증 전 raw 턴 객체

const noDelta = () => ({ hp: 0, san: 0, fatigue: 0, food: 0, ammo: 0, parts: 0, meds: 0, flags_add: [] });
const turn = (narration, scene_id, enemy_id, mood, choices, delta = {}, extra = {}) => ({
  narration, scene_id, enemy_id, mood,
  check_request: extra.check_request ?? null,
  state_delta: { ...noDelta(), ...delta },
  choices,
  quest_update: extra.quest_update ?? null,
  game_over: extra.game_over ?? false,
});
const c = (label, stat = null, dc = null) => ({ label, stat, dc });

// 판정 결과 반영: 성공/실패에 따라 델타와 서술 꼬리를 바꾼다
function applyRoll(t, roll) {
  if (!roll) return t;
  if (roll.natural === 20) {
    t.narration += ' 완벽한 판단이었다. 예상보다 큰 이득을 챙겼다.';
    t.state_delta.parts += 1;
  } else if (roll.natural === 1) {
    t.narration += ' 발이 미끄러지며 소음이 울렸다. 상황이 나빠진다.';
    t.state_delta.hp -= 2; t.state_delta.san -= 1;
  } else if (!roll.success) {
    t.narration += ' 뜻대로 되지 않았다. 대가를 치른다.';
    t.state_delta.fatigue += 1;
  } else {
    t.narration += ' 침착하게 해냈다.';
  }
  return t;
}

const SCRIPT = [
  () => turn(
    '경보 사이렌이 끊긴 지 사흘째. 무너진 고가도로 아래, 먼지 낀 거리 한복판에 뒤집힌 군용 트럭이 보인다. 멀리서 낮게 울리는 진동이 발바닥을 타고 올라온다. 해가 지기 전에 대피소로 돌아가야 한다.',
    'ruined_street', null, 'tense',
    [c('트럭 적재함을 뒤진다', 'int', 11), c('골목으로 조용히 이동한다', 'dex', 11), c('옥상에 올라 주변을 살핀다', 'dex', 8)],
    {}, { quest_update: '해 지기 전에 대피소로 귀환하라' }),
  () => turn(
    '적재함 안에서 방수 상자를 찾았다. 자물쇠가 녹슬어 있지만 부품을 몇 개 건질 수 있어 보인다. 그때, 골목 끝 그림자 속에서 작은 눈 수십 개가 동시에 켜진다.',
    'ruined_street', 'swarm', 'danger',
    [c('상자를 들고 전력 질주한다', 'dex', 14), c('소형 괴수 무리를 향해 경고 사격한다', 'dex', 11), c('차량 밑으로 몸을 숨긴다', 'dex', 11)],
    { parts: 2 }),
  () => turn(
    '무리가 흩어진 틈에 지하철 입구로 뛰어들었다. 계단 아래는 물이 차오른 어둠뿐이고, 벽면 비상등이 붉게 깜빡인다. 발목까지 차오른 물에서 기름 냄새가 난다.',
    'subway', null, 'tense',
    [c('비상등 회로를 복구한다', 'int', 11), c('물길을 따라 깊이 들어간다', 'wil', 11), c('매점 잔해를 뒤져 식량을 찾는다', 'int', 8)],
    { fatigue: 1 }),
  () => turn(
    '매점 선반 뒤에서 통조림 몇 개를 건졌다. 그 순간 천장이 낮게 울리고, 먼지가 비처럼 쏟아진다. 지상에서 무언가 거대한 것이 지나가고 있다.',
    'subway', 'titan', 'danger',
    [c('숨을 죽이고 진동이 지나가길 기다린다', 'wil', 14), c('반대편 출구로 달린다', 'dex', 14), c('무너진 자판기 뒤에 숨는다', 'dex', 11)],
    { food: 2, san: -1 }),
  () => turn(
    '진동이 멀어졌다. 출구 계단을 오르자 노을빛 폐허가 펼쳐진다. 대피소 옥상의 경보등이 호박색으로 점멸하며 위치를 알린다. 마지막 구간, 중형 괴수 한 마리가 거리 한복판을 어슬렁거린다.',
    'rooftop', 'stalker', 'danger',
    [c('옥상 간판을 타고 건너간다', 'dex', 14), c('소음을 내서 괴수를 유인한다', 'int', 11), c('약점을 노려 사격한다', 'dex', 17)],
    {}),
  () => turn(
    '대피소 문이 열리고 익숙한 냄새가 밀려온다. 오늘도 살아 돌아왔다. 경보등 아래에서 내일 나갈 경로를 지도에 표시한다. 거대 괴수의 이동 패턴이 조금씩 읽히기 시작한다.',
    'shelter', null, 'relief',
    [c('식량을 나눠 먹고 쉰다'), c('부품으로 장비를 정비한다', 'int', 11), c('지도에 괴수 경로를 기록한다', 'int', 8)],
    { hp: 2, san: 2, fatigue: -2 }, { quest_update: '거대 괴수의 이동 패턴을 기록하라' }),
];

export function createMockGm() {
  let step = 0;
  return {
    label: 'Mock GM',
    async nextTurn({ roll } = {}) {
      const make = SCRIPT[Math.min(step, SCRIPT.length - 1)];
      step += 1;
      const t = make();
      if (step > SCRIPT.length) {
        t.narration = 'Mock GM 시나리오는 여기까지입니다. 실제 AI GM 모드에서는 이야기가 계속 이어집니다. 처음부터 다시 시작하거나 자유 입력으로 흐름을 확인해 보세요.';
        t.choices = [c('대피소에서 하루를 정리한다'), c('다시 거리로 나간다', 'dex', 11), c('장비를 점검한다', 'int', 8)];
      }
      return applyRoll(t, roll);
    },
    reset() { step = 0; },
  };
}
