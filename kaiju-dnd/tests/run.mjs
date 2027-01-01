// Step 2c 단위 테스트 — node kaiju-dnd/tests/run.mjs
import assert from 'node:assert';
import { validateTurn, extractJson, validateSave } from '../js/schema.js';
import { SCENES, ENEMIES, ICONS, PORTRAIT, PRESETS } from '../js/config.js';
import { existsSync } from 'node:fs';
import { createMockGm } from '../js/mock-gm.js';
import { createGmAdapter, GmError } from '../js/gm-adapter.js';

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed++; console.log(`ok - ${name}`); });

const baseTurn = {
  narration: 'x'.repeat(150), scene_id: 'subway', enemy_id: 'swarm', mood: 'danger',
  check_request: null,
  state_delta: { hp: -99, san: 0, fatigue: 0, food: 0, ammo: 0, parts: 0, meds: 0, flags_add: ['a'] },
  choices: [{ label: '달린다', stat: 'dex', dc: 14 }],
  quest_update: null, game_over: false,
};

await ok('스키마: 델타 클램프 + 화이트리스트 통과', () => {
  const r = validateTurn(baseTurn, { scene_id: 'rooftop' });
  assert.equal(r.ok, true);
  assert.equal(r.turn.state_delta.hp, -6);
  assert.equal(r.turn.enemy_id, 'swarm');
});
await ok('스키마: 미등록 enemy_id는 null, scene_id는 현재 씬 폴백', () => {
  const r = validateTurn({ ...baseTurn, scene_id: 'moon', enemy_id: 'godzilla' }, { scene_id: 'rooftop' });
  assert.equal(r.turn.scene_id, 'rooftop');
  assert.equal(r.turn.enemy_id, null);
});
await ok('스키마: 긴 narration도 통과(상한 600자), 빈 narration 거부', () => {
  assert.equal(validateTurn({ ...baseTurn, narration: '가'.repeat(900) }).turn.narration.length, 600);
  assert.equal(validateTurn({ ...baseTurn, narration: ' ' }).ok, false);
  assert.equal(validateTurn({ ...baseTurn, choices: [] }).ok, false);
});
await ok('extractJson: 코드펜스·잡담 방어', () => {
  assert.deepEqual(extractJson('설명\n```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(extractJson('JSON 없음'), null);
});
await ok('Mock GM: 오프닝→괴수 조우→클리어까지 완주', async () => {
  const mock = createMockGm();
  const state = { turn: 0, hp: 13, san: 10, scene_id: 'ruined_street', enemy_id: null };
  const enemies = new Set(); let last = null;
  for (let i = 0; i < 20 && !last?.game_over; i++) {
    const raw = await mock.nextTurn({ state, roll: i === 1 ? { natural: 20, success: true } : null });
    const r = validateTurn(raw, {});
    assert.equal(r.ok, true, `turn ${i}: ${r.error}`);
    if (!r.turn.game_over) assert.equal(r.turn.choices.length, 3);
    if (r.turn.enemy_id) enemies.add(r.turn.enemy_id);
    state.turn += 1; state.scene_id = r.turn.scene_id; state.enemy_id = r.turn.enemy_id;
    last = r.turn;
  }
  assert.equal(last.outcome, 'clear');
  assert.deepEqual([...enemies].sort(), ['stalker', 'swarm', 'titan']);
  assert.equal(state.turn, 9);
});
await ok('Mock GM: 체력 바닥 + 판정 실패 → 게임오버 분기', async () => {
  const mock = createMockGm();
  const raw = await mock.nextTurn({
    state: { turn: 5, hp: 3, san: 8, scene_id: 'rooftop', enemy_id: 'titan' },
    roll: { natural: 4, success: false },
  });
  const r = validateTurn(raw, {});
  assert.equal(r.ok, true);
  assert.equal(r.turn.game_over, true);
  assert.equal(r.turn.outcome, 'game_over');
  assert.equal(r.turn.choices.length, 0);
});
await ok('스키마: outcome 화이트리스트 + game_over 연동', () => {
  assert.equal(validateTurn({ ...baseTurn, choices: [], outcome: 'clear' }).turn.outcome, 'clear');
  assert.equal(validateTurn({ ...baseTurn, choices: [], outcome: 'clear' }).turn.game_over, true);
  assert.equal(validateTurn({ ...baseTurn, outcome: 'win' }).turn.outcome, null);
  assert.equal(validateTurn({ ...baseTurn, game_over: true, choices: [] }).turn.outcome, 'game_over');
});

// 어댑터 폴백 테스트용 가짜 fetch/스토리지
const memStorage = () => { const m = new Map(); return {
  getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const state = { scene_id: 'ruined_street', enemy_id: null, turn: 0, hp: 13, san: 10,
  fatigue: 0, food: 2, ammo: 6, parts: 0, meds: 1, stats: {}, flags: [], quest: null };
const gmResponse = (status, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: k => headers[k.toLowerCase()] ?? null },
  json: async () => ({ choices: [{ message: { content: JSON.stringify(baseTurn) } }] }),
});

await ok('어댑터: Groq 429 → 다음 모델 폴백 + 쿨다운 기록', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    const model = JSON.parse(opts.body).model; calls.push(model);
    return model === 'openai/gpt-oss-120b'
      ? gmResponse(429, { 'retry-after': '600' }) : gmResponse(200, { 'x-ratelimit-remaining-requests': '73' });
  };
  const storage = memStorage();
  const adapter = createGmAdapter({ fetchFn, storage });
  const out = await adapter.nextTurn({ keys: { groq: 'k', gemini: '' }, state, history: [], action: '간다' });
  assert.deepEqual(calls, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  assert.equal(out.engine.model, 'openai/gpt-oss-20b');
  assert.equal(out.rate.remainingRequests, '73');
  assert.ok(storage.getItem('kaiju-dnd:cooldowns').includes('gpt-oss-120b'));
});
await ok('어댑터: Groq 전부 429 → Gemini 폴백', async () => {
  const fetchFn = async url => url.includes('groq') ? gmResponse(429) : gmResponse(200);
  const adapter = createGmAdapter({ fetchFn, storage: memStorage() });
  const out = await adapter.nextTurn({ keys: { groq: 'k', gemini: 'k' }, state, history: [], action: '간다' });
  assert.equal(out.engine.provider, 'gemini');
});
await ok('어댑터: 401은 폴백 없이 auth 에러', async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return gmResponse(401); };
  const adapter = createGmAdapter({ fetchFn, storage: memStorage() });
  await assert.rejects(
    adapter.nextTurn({ keys: { groq: 'bad', gemini: 'k' }, state, history: [], action: '간다' }),
    e => e instanceof GmError && e.kind === 'auth');
  assert.equal(calls, 1);
});
await ok('어댑터: 5xx 같은 모델 1회 재시도 후 성공', async () => {
  let n = 0;
  const fetchFn = async () => (++n === 1 ? gmResponse(503) : gmResponse(200));
  const adapter = createGmAdapter({ fetchFn, storage: memStorage() });
  const out = await adapter.nextTurn({ keys: { groq: 'k', gemini: '' }, state, history: [], action: '간다' });
  assert.equal(n, 2); assert.equal(out.engine.model, 'openai/gpt-oss-120b');
});
await ok('어댑터: 키 없으면 no_key 에러', async () => {
  const adapter = createGmAdapter({ fetchFn: async () => gmResponse(200), storage: memStorage() });
  await assert.rejects(
    adapter.nextTurn({ keys: { groq: '', gemini: '' }, state, history: [], action: '간다' }),
    e => e instanceof GmError && e.kind === 'no_key');
});

await ok('에셋: 16종 경로가 실제 파일과 일치', () => {
  const assets = [...Object.values(SCENES), ...Object.values(ENEMIES)].map(x => x.asset)
    .concat(Object.values(ICONS), [PORTRAIT]);
  assert.equal(assets.length, 16);
  for (const a of assets) assert.ok(existsSync(new URL(`../${a}`, import.meta.url)), a);
});
await ok('프리셋: 3종 스탯·자원 차별화', () => {
  assert.deepEqual(Object.keys(PRESETS), ['rescuer', 'mechanic', 'archivist']);
  assert.ok(PRESETS.rescuer.hpMax > PRESETS.archivist.hpMax);
  assert.ok(PRESETS.archivist.stats.int > PRESETS.rescuer.stats.int);
  assert.ok(PRESETS.mechanic.parts > PRESETS.rescuer.parts);
});
await ok('세이브 검증: 클램프 + 화이트리스트 + 키 필드 제거', () => {
  const r = validateSave({ app: 'kaiju-dnd', version: 1,
    state: { preset: 'rescuer', turn: 5, scene_id: 'moon', enemy_id: 'godzilla',
      hp: 999, hpMax: 16, san: -3, sanMax: 10, food: 500, stats: { str: 99 },
      flags: ['a', 1], 'groq-key': 'secret' },
    history: [{ role: 'user', content: '간다' }, { role: 'system', content: 'x' }] });
  assert.equal(r.ok, true);
  assert.equal(r.state.scene_id, 'ruined_street');
  assert.equal(r.state.enemy_id, null);
  assert.equal(r.state.hp, 16);
  assert.equal(r.state.san, 0);
  assert.equal(r.state.food, 99);
  assert.equal(r.state.stats.str, 5);
  assert.equal(JSON.stringify(r).includes('secret'), false);
  assert.equal(r.history.length, 1);
});
await ok('세이브 검증: 잘못된 형식 거부', () => {
  assert.equal(validateSave(null).ok, false);
  assert.equal(validateSave({ hello: 1 }).ok, false);
  assert.equal(validateSave('text').ok, false);
});

await ok('세이브 검증: outcome 보존', () => {
  const r = validateSave({ app: 'kaiju-dnd', version: 1,
    state: { preset: 'mechanic', turn: 9, scene_id: 'shelter', outcome: 'clear', game_over: true },
    history: [] });
  assert.equal(r.state.outcome, 'clear');
  assert.equal(r.state.game_over, true);
});

console.log(`\n${passed} tests passed`);
