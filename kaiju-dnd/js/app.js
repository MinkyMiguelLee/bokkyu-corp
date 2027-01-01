// Step 2a 앱 셸 — Mock GM 전 흐름 + 실제 GM 어댑터 연결 (룰 엔진·세이브 고도화는 Step 2b)
import { SCENES, ENEMIES, STATS, STORAGE_PREFIX } from './config.js';
import { validateTurn } from './schema.js';
import { createMockGm } from './mock-gm.js';
import { createGmAdapter, GmError } from './gm-adapter.js';

const $ = id => document.getElementById(id);
const ls = {
  get(k, fb = null) { try { const v = localStorage.getItem(STORAGE_PREFIX + k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
  set(k, v) { try { localStorage.setItem(STORAGE_PREFIX + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(STORAGE_PREFIX + k); } catch {} },
};

const freshState = () => ({
  turn: 0, scene_id: 'ruined_street', enemy_id: null, quest: null,
  stats: { str: 1, dex: 2, int: 1, wil: 0 },
  hp: 13, hpMax: 13, san: 10, sanMax: 10, fatigue: 0,
  food: 2, ammo: 6, parts: 0, meds: 1, flags: [], game_over: false,
});

let state = ls.get('save:v1') || freshState();
let history = ls.get('history:v1', []);
const mock = createMockGm();
const adapter = createGmAdapter({ storage: localStorage });
let busy = false;

const keys = () => ({ groq: ls.get('groq-key', ''), gemini: ls.get('gemini-key', '') });
const mockMode = () => $('opt-mock').checked;

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}

function renderHud() {
  const low = v => (v <= 3 ? ' class="low"' : '');
  $('hud-stats').innerHTML =
    `<span>HP <b${low(state.hp)}>${state.hp}/${state.hpMax}</b></span>` +
    `<span>이성 <b${low(state.san)}>${state.san}/${state.sanMax}</b></span>` +
    `<span>피로 <b>${state.fatigue}</b></span>` +
    `<span>식량 <b>${state.food}</b></span><span>탄약 <b>${state.ammo}</b></span>` +
    `<span>부품 <b>${state.parts}</b></span><span>의약품 <b>${state.meds}</b></span>`;
  $('scene').dataset.mood = state.mood || 'tense';
  $('scene-label').textContent = SCENES[state.scene_id]?.label || state.scene_id;
  const enemy = ENEMIES[state.enemy_id];
  $('enemy-label').hidden = !enemy;
  if (enemy) $('enemy-label').textContent = `⚠ ${enemy.label}`;
  $('quest').hidden = !state.quest;
  if (state.quest) $('quest').textContent = `목표: ${state.quest}`;
}

function addLog(text, cls = '') {
  const div = document.createElement('div');
  div.className = `entry ${cls}`; div.textContent = text;
  $('log').appendChild(div);
  $('log').scrollTop = $('log').scrollHeight;
  return div;
}

function renderChoices(choices) {
  const box = $('choices'); box.innerHTML = '';
  for (const choice of choices) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.disabled = busy || state.game_over;
    btn.textContent = choice.label;
    if (choice.stat) {
      const s = document.createElement('span');
      s.className = 'check';
      s.textContent = `${STATS[choice.stat]} 판정 DC ${choice.dc}`;
      btn.appendChild(s);
    }
    btn.addEventListener('click', () => takeTurn(choice.label, choice));
    box.appendChild(btn);
  }
}

function applyTurn(turn) {
  const d = turn.state_delta;
  state.hp = Math.max(0, Math.min(state.hpMax, state.hp + d.hp));
  state.san = Math.max(0, Math.min(state.sanMax, state.san + d.san));
  state.fatigue = Math.max(0, Math.min(6, state.fatigue + d.fatigue));
  for (const k of ['food', 'ammo', 'parts', 'meds']) state[k] = Math.max(0, state[k] + d[k]);
  for (const f of d.flags_add) if (!state.flags.includes(f)) state.flags.push(f);
  state.scene_id = turn.scene_id; state.enemy_id = turn.enemy_id; state.mood = turn.mood;
  if (turn.quest_update) state.quest = turn.quest_update;
  state.turn += 1;
  state.game_over = turn.game_over || state.hp <= 0 || state.san <= 0;
  ls.set('save:v1', state); ls.set('history:v1', history.slice(-12));
}

async function rollDice(choice) {
  if (!choice?.stat) return null;
  const dice = $('dice'); dice.classList.add('rolling');
  await new Promise(r => setTimeout(r, 500));
  const natural = 1 + Math.floor(Math.random() * 20);
  const mod = state.stats[choice.stat] ?? 0;
  const total = natural + mod;
  dice.classList.remove('rolling'); dice.textContent = natural;
  const roll = { stat: choice.stat, dc: choice.dc, natural, mod, total, success: total >= choice.dc };
  addLog(`🎲 ${STATS[choice.stat]} 판정: d20=${natural} ${mod >= 0 ? '+' : ''}${mod} = ${total} vs DC ${choice.dc} → ` +
    (natural === 20 ? '대성공!' : natural === 1 ? '대실패!' : roll.success ? '성공' : '실패'), 'roll');
  return roll;
}

async function takeTurn(action, choice = null) {
  if (busy || state.game_over) return;
  busy = true; renderChoices([]);
  addLog(`> ${action}`, 'player');
  const roll = await rollDice(choice);
  const typing = addLog('GM이 이야기를 잇는 중…', 'system');
  try {
    let turn, engineLabel;
    if (mockMode()) {
      const raw = await mock.nextTurn({ state, action, roll });
      const checked = validateTurn(raw, { scene_id: state.scene_id });
      if (!checked.ok) throw new Error(`Mock GM 응답 검증 실패: ${checked.error}`);
      turn = checked.turn; engineLabel = 'Mock GM';
    } else {
      const out = await adapter.nextTurn({ keys: keys(), state, history, action, roll });
      turn = out.turn;
      const remain = out.rate.remainingRequests !== null
        ? `오늘 ${out.rate.remainingRequests}회 남음`
        : `로컬 카운터 ${out.localCount}회(추정)`;
      engineLabel = `${out.engine.label} · ${remain}`;
      if (out.attempts.length) toast(`엔진 전환: ${out.engine.label}`);
    }
    typing.remove();
    history.push({ role: 'user', content: action }, { role: 'assistant', content: turn.narration });
    applyTurn(turn);
    addLog(turn.narration);
    if (turn.quest_update) addLog(`목표 갱신: ${turn.quest_update}`, 'system');
    $('engine-chip').textContent = engineLabel;
    renderHud();
    if (state.game_over) {
      addLog('— 이야기가 끝났습니다. 설정에서 처음부터 다시 시작할 수 있습니다. —', 'system');
      renderChoices([]);
    } else {
      renderChoices(turn.choices);
    }
  } catch (e) {
    typing.remove();
    // 검증·호출 실패 시 상태 무변경 (세이브 오염 방지) + 재시도 안내
    addLog(e instanceof GmError ? e.message : `오류: ${e.message}`, 'error');
    if (e instanceof GmError && e.kind === 'auth') $('settings').showModal();
    renderChoices(choice ? [choice] : []);
  } finally { busy = false; }
}

// 설정
function syncSettings() {
  $('opt-mock').checked = ls.get('mock-mode', true);
  $('key-groq').value = keys().groq ? '••••••••' : '';
  $('key-gemini').value = keys().gemini ? '••••••••' : '';
  $('engine-chip').textContent = mockMode() ? 'Mock GM' : 'AI GM';
}
$('btn-settings').addEventListener('click', () => { syncSettings(); $('settings').showModal(); });
$('btn-close-settings').addEventListener('click', () => $('settings').close());
$('opt-mock').addEventListener('change', () => { ls.set('mock-mode', mockMode()); syncSettings(); });
$('btn-save-keys').addEventListener('click', () => {
  const g = $('key-groq').value.trim(), m = $('key-gemini').value.trim();
  if (g && !g.startsWith('•')) ls.set('groq-key', g);
  if (m && !m.startsWith('•')) ls.set('gemini-key', m);
  toast('키를 이 브라우저에만 저장했습니다'); syncSettings();
});
$('btn-delete-keys').addEventListener('click', () => {
  ls.del('groq-key'); ls.del('gemini-key'); toast('키를 삭제했습니다'); syncSettings();
});
$('btn-spike').addEventListener('click', async () => {
  const out = $('spike-out'); out.hidden = false; out.textContent = '스파이크 실행 중…';
  const results = await adapter.spike(keys());
  out.textContent = results.map(r => r.error
    ? `${r.provider} (${r.mode}): 실패 — ${r.error}`
    : `${r.provider} (${r.mode}): HTTP ${r.status}, ${r.ms}ms` +
      (r.rate ? `, 잔여 헤더 ${r.headersReadable ? `읽힘(요청 ${r.rate.remainingRequests ?? '-'} / 토큰 ${r.rate.remainingTokens ?? '-'})` : '노출 안 됨'}` : '')
  ).join('\n');
});
$('btn-reset').addEventListener('click', () => {
  state = freshState(); history = []; mock.reset();
  ls.set('save:v1', state); ls.set('history:v1', history);
  $('log').innerHTML = ''; $('settings').close(); start();
});
$('input-row').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('free-input').value.trim();
  if (!v) return;
  $('free-input').value = '';
  takeTurn(v);
});

function start() {
  syncSettings(); renderHud();
  if (state.turn === 0) {
    addLog('괴수 아포칼립스 — 1인용 AI D&D에 오신 것을 환영합니다. ' +
      (mockMode() ? '지금은 Mock GM 모드입니다. 키 없이 바로 시작할 수 있습니다.' : 'AI GM 모드입니다.'), 'system');
    takeTurn('이야기를 시작한다');
  } else {
    addLog(`이어서 진행합니다. (턴 ${state.turn})`, 'system');
    renderChoices([{ label: '주변을 살피며 계속 나아간다', stat: 'dex', dc: 11 }]);
  }
}
start();
