// 복규상회 1호 프로젝트 — 괴수 아포칼립스 1인용 AI D&D
// Step 2b: 모델 체인·화이트리스트·에셋·프리셋 상수 (단일 고정 지점)

export const STORAGE_PREFIX = 'kaiju-dnd:';

// 고정 체인 (로테이션 없음 — GM 문체·판정 일관성 유지, Issue #8 컨펌)
export const MODEL_CHAIN = [
  { provider: 'groq',   model: 'openai/gpt-oss-120b',  label: 'Groq 120B',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions', structured: true },
  { provider: 'groq',   model: 'openai/gpt-oss-20b',   label: 'Groq 20B',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions', structured: true },
  { provider: 'groq',   model: 'qwen/qwen3.8-27b',     label: 'Groq Qwen 27B',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions', structured: false },
  { provider: 'gemini', model: 'gemini-3.8-flash',     label: 'Gemini 3.8 Flash',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', structured: false },
];

// 씬·괴수 화이트리스트 — GM이 지어낸 ID는 폴백 처리 (scene: 현재 씬 유지, enemy: null)
export const SCENES = {
  ruined_street: { label: '폐허 거리', asset: 'assets/scene-ruined_street.webp' },
  subway:        { label: '지하철역',  asset: 'assets/scene-subway.webp' },
  rooftop:       { label: '옥상',      asset: 'assets/scene-rooftop.webp' },
  shelter:       { label: '대피소',    asset: 'assets/scene-shelter.webp' },
};
export const ENEMIES = {
  swarm:   { label: '소형 괴수 무리', asset: 'assets/enemy-swarm.png' },
  stalker: { label: '중형 괴수',      asset: 'assets/enemy-mid.png' },
  titan:   { label: '거대 괴수',      asset: 'assets/enemy-colossus.png' },
};

// Step 2b 에셋 연결 — 윤자 과장 1차 픽셀 에셋 16종 (bfad539)
export const PORTRAIT = 'assets/portrait-survivor.png';
export const ICONS = {
  hp: 'assets/icon-hp.png', san: 'assets/icon-san.png',
  fatigue: 'assets/icon-fatigue.png', food: 'assets/icon-food.png',
  ammo: 'assets/icon-ammo.png', parts: 'assets/icon-parts.png',
  meds: 'assets/icon-meds.png', dice: 'assets/icon-dice.png',
};

// 캐릭터 프리셋 3종 — 선택 시 스탯·자원 초기값이 달라진다
export const PRESETS = {
  rescuer: {
    label: '구조대원', desc: '무너진 건물에서 사람을 끌어내던 손. 튼튼하고 담력이 세다.',
    stats: { str: 2, dex: 1, int: 0, wil: 2 },
    hp: 16, hpMax: 16, san: 10, sanMax: 10, food: 3, ammo: 4, parts: 0, meds: 2,
  },
  mechanic: {
    label: '정비공', desc: '발전기와 차량을 살려내던 손. 부품과 탄약이 넉넉하다.',
    stats: { str: 1, dex: 2, int: 2, wil: 0 },
    hp: 13, hpMax: 13, san: 10, sanMax: 10, food: 2, ammo: 6, parts: 3, meds: 1,
  },
  archivist: {
    label: '기록자', desc: '괴수의 이동 패턴을 기록하던 눈. 지식과 이성이 강하다.',
    stats: { str: 0, dex: 1, int: 3, wil: 2 },
    hp: 11, hpMax: 11, san: 13, sanMax: 13, food: 2, ammo: 2, parts: 1, meds: 1,
  },
};

export const STATS = { str: '근력', dex: '민첩', int: '지식', wil: '담력' };
export const MOODS = ['calm', 'tense', 'danger', 'relief'];

// state_delta 클램프 상한 — 로컬 엔진이 수치를 소유한다
export const DELTA_CLAMP = { hp: 6, san: 6, fatigue: 3, food: 3, ammo: 6, parts: 3, meds: 2 };

// GM 응답 JSON 스키마 (모든 필드 required, 선택값은 null 허용 — Gemini 호환 부분집합)
export const GM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['narration', 'scene_id', 'enemy_id', 'mood', 'check_request',
             'state_delta', 'choices', 'quest_update', 'game_over', 'outcome'],
  properties: {
    narration: { type: 'string' },
    scene_id: { type: 'string', enum: Object.keys(SCENES) },
    enemy_id: { type: ['string', 'null'] },
    mood: { type: 'string', enum: MOODS },
    check_request: {
      type: ['object', 'null'], additionalProperties: false,
      required: ['stat', 'dc', 'reason'],
      properties: {
        stat: { type: 'string', enum: Object.keys(STATS) },
        dc: { type: 'integer' },
        reason: { type: 'string' },
      },
    },
    state_delta: {
      type: 'object', additionalProperties: false,
      required: ['hp', 'san', 'fatigue', 'food', 'ammo', 'parts', 'meds', 'flags_add'],
      properties: {
        hp: { type: 'integer' }, san: { type: 'integer' }, fatigue: { type: 'integer' },
        food: { type: 'integer' }, ammo: { type: 'integer' }, parts: { type: 'integer' },
        meds: { type: 'integer' },
        flags_add: { type: 'array', items: { type: 'string' } },
      },
    },
    choices: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['label', 'stat', 'dc'],
        properties: {
          label: { type: 'string' },
          stat: { type: ['string', 'null'] },
          dc: { type: ['integer', 'null'] },
        },
      },
    },
    quest_update: { type: ['string', 'null'] },
    game_over: { type: 'boolean' },
    outcome: { type: ['string', 'null'], enum: ['clear', 'game_over', null] },
  },
};

export const SYSTEM_PROMPT = [
  '너는 괴수 아포칼립스 세계관의 1인용 D&D 게임 마스터다. 폐허 도시에서 거대 괴수를 피해 생존하는 이야기를 이끈다.',
  '규칙:',
  '- 반드시 지정된 JSON 스키마로만 응답한다. JSON 외 텍스트를 쓰지 않는다.',
  '- narration은 한국어 120~200자로 쓴다. 장면 묘사와 상황 전개만 담고, 선택지를 narration에 나열하지 않는다.',
  '- choices는 정확히 3개. 각 선택지에 판정이 필요하면 stat(str/dex/int/wil)과 dc(8 쉬움, 11 보통, 14 어려움, 17 절망)를 넣고, 판정이 없으면 stat과 dc를 null로 둔다.',
  '- 주사위 결과는 플레이어 입력에 포함되어 온다. 성공/실패를 그 결과대로 서술한다. 자연 20은 대성공, 자연 1은 대실패다.',
  '- state_delta는 이번 턴의 변화만 적는다. hp/san 변화는 한 턴에 최대 6까지다.',
  '- scene_id는 ruined_street, subway, rooftop, shelter 중 하나. enemy_id는 swarm, stalker, titan 또는 null.',
  '- 괴수는 정면 처치보다 약점 공략·유인·도주가 정석이 되게 연출한다.',
  '- 자유 입력이 세계관과 무관하면 이야기 안에서 자연스럽게 되돌린다.',
  '- 이야기가 끝나면 game_over를 true로 하고 outcome에 clear(생존·탈출) 또는 game_over(죽음·붕괴)를 넣는다. 진행 중에는 outcome을 null로 둔다.',
].join('\n');
