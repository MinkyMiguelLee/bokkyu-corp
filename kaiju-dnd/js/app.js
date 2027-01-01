// Step 2c 앱 셸 — 주사위·토스트 폴리시 + 완주 시나리오 + 클리어/게임오버 엔딩
import { SCENES, ENEMIES, STATS, STORAGE_PREFIX, ICONS, PORTRAIT, PRESETS } from './config.js';
import { validateTurn, validateSave } from './schema.js';
import { createMockGm } from './mock-gm.js';
import { createGmAdapter, GmError } from './gm-adapter.js';

const $ = id => document.getElementById(id);
const ls = {
  get(k, fb = null) { try { const v = localStorage.getItem(STORAGE_PREFIX + k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
  set(k, v) { try { localStorage.setItem(STORAGE_PREFIX + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(STORAGE_PREFIX + k); } catch {} },
};

const freshState = (preset = 'mechanic') => {
  const base = PRESETS[preset] || PRESETS.mechanic;
  return {
    preset, turn: 0, scene_id: 'ruined_street', enemy_id: null, quest: null, mood: 'tense',
    stats: { ...base.stats },
    hp: base.hp, hpMax: base.hpMax, san: base.san, sanMax: base.sanMax, fatigue: 0,
    food: base.food, ammo: base.ammo, parts: base.parts, meds: base.meds,
    flags: [], game_over: false, outcome: null,
  };
};

const savedState = ls.get('save:v1');
let state = savedState || freshState();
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
  const item = (key, label, value, cls = '') =>
    `<span><img src="./${ICONS[key]}" alt="">${label} <b${cls}>${value}</b></span>`;
  $('hud-stats').innerHTML =
    item('hp', 'HP', `${state.hp}/${state.hpMax}`, low(state.hp)) +
    item('san', '이성', `${state.san}/${state.sanMax}`, low(state.san)) +
    item('fatigue', '피로', state.fatigue) +
    item('food', '식량', state.food) + item('ammo', '탄약', state.ammo) +
    item('parts', '부품', state.parts) + item('meds', '의약품', state.meds);
  $('portrait').src = `./${PORTRAIT}`;
  $('preset-label').textContent = PRESETS[state.preset]?.label || '생존자';
  $('scene').dataset.mood = state.mood || 'tense';
  const scene = SCENES[state.scene_id];
  $('scene-label').textContent = scene?.label || state.scene_id;
  if (scene) $('scene-img').src = `./${scene.asset}`;
  const enemy = ENEMIES[state.enemy_id];
  $('enemy-label').hidden = !enemy;
  $('enemy-img').hidden = !enemy;
  if (enemy) {
    $('enemy-label').textContent = `⚠ ${enemy.label}`;
    $('enemy-img').src = `./${enemy.asset}`;
    $('enemy-img').alt = enemy.label;
  }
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
  state.outcome = state.hp <= 0 || state.san <= 0 ? 'game_over'
    : (turn.outcome || (state.game_over ? 'game_over' : null));
  ls.set('save:v1', state); ls.set('history:v1', history.slice(-12));
}

async function rollDice(choice) {
  if (!choice?.stat) return null;
  const dice = $('dice'); dice.classList.add('rolling');
  await new Promise(r => setTimeout(r, 500));
  const natural = 1 + Math.floor(Math.random() * 20);
  const mod = state.stats[choice.stat] ?? 0;
  const total = natural + mod;
  dice.classList.remove('rolling');
  // 결과 표시 중에는 아이콘의 "20" 글자와 겹치지 않게 아이콘을 숨기고 숫자만 크게 보여준다
  dice.classList.add('has-result');
  dice.classList.toggle('crit-success', natural === 20);
  dice.classList.toggle('crit-fail', natural === 1);
  const num = $('dice-num'); num.hidden = false; num.textContent = natural;
  const roll = { stat: choice.stat, dc: choice.dc, natural, mod, total, success: total >= choice.dc };
  addLog(`🎲 ${STATS[choice.stat]} 판정: d20=${natural} ${mod >= 0 ? '+' : ''}${mod} = ${total} vs DC ${choice.dc} → ` +
    (natural === 20 ? '대성공!' : natural === 1 ? '대실패!' : roll.success ? '성공' : '실패'), 'roll');
  return roll;
}

function showEnding() {
  const clear = state.outcome === 'clear';
  const box = $('ending');
  box.hidden = false;
  box.dataset.outcome = clear ? 'clear' : 'game_over';
  $('ending-title').textContent = clear ? '생존 성공 — 귀환 완료' : '게임 오버';
  $('ending-text').textContent = clear
    ? '대피소로 살아 돌아와 괴수의 이동 패턴까지 기록했습니다. 오늘의 생존 기록이 완성됐습니다.'
    : '폐허에서 이야기가 멈췄습니다. 프리셋을 바꿔 다시 도전해 보세요.';
  $('ending-stats').textContent =
    `${PRESETS[state.preset]?.label || '생존자'} · 턴 ${state.turn} · HP ${state.hp}/${state.hpMax} · ` +
    `이성 ${state.san}/${state.sanMax} · 식량 ${state.food} · 탄약 ${state.ammo} · 부품 ${state.parts}`;
  $('free-input').disabled = true;
  document.querySelector('#input-row button[type="submit"]').disabled = true;
  box.scrollIntoView({ block: 'nearest' });
}
function hideEnding() {
  $('ending').hidden = true;
  $('free-input').disabled = false;
  document.querySelector('#input-row button[type="submit"]').disabled = false;
  const dice = $('dice');
  dice.classList.remove('has-result', 'crit-success', 'crit-fail');
  $('dice-num').hidden = true;
}
$('btn-restart').addEventListener('click', () => { hideEnding(); showPresetPicker(); });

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
      renderChoices([]);
      showEnding();
    } else {
      renderChoices(turn.choices);
    }
  } catch (e) {
    typing.remove();
    // 검증·호출 실패 시 상태 무변경 (세이브 오염 방지) + 재시도 안내
    addLog(e instanceof GmError ? e.message : `오류: ${e.message}`, 'error');
    if (e instanceof GmError && e.kind === 'auth') $('settings').showModal();
    renderChoices(choice ? [choice] : []);
  } finally {
    busy = false;
    // 렌더 시점(busy=true)에 비활성화된 선택지를 다시 활성화한다
    document.querySelectorAll('#choices button').forEach(b => { b.disabled = state.game_over; });
  }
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
  $('settings').close(); showPresetPicker();
});

// 세이브 내보내기/가져오기 — API 키는 포함하지 않는다
$('btn-export').addEventListener('click', () => {
  const payload = { app: 'kaiju-dnd', version: 1, exported_at: new Date().toISOString(), state, history };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kaiju-dnd-save-turn${state.turn}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('세이브를 내보냈습니다 (API 키 미포함)');
});
$('btn-import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const checked = validateSave(raw);
    if (!checked.ok) throw new Error(checked.error);
    state = checked.state; history = checked.history; mock.reset();
    ls.set('save:v1', state); ls.set('history:v1', history);
    $('log').innerHTML = ''; $('settings').close();
    renderHud();
    addLog(`세이브를 가져왔습니다. (${PRESETS[state.preset].label}, 턴 ${state.turn})`, 'system');
    if (state.game_over) { renderChoices([]); showEnding(); }
    else { hideEnding(); renderChoices([{ label: '주변을 살피며 계속 나아간다', stat: 'dex', dc: 11 }]); }
    toast('세이브를 가져왔습니다');
  } catch (err) {
    // 검증 실패 시 현재 상태 무변경
    toast(`가져오기 실패: ${err.message}`);
    addLog(`세이브 가져오기 실패: ${err.message}. 현재 게임은 그대로입니다.`, 'error');
  }
});

// 프리셋 선택
function showPresetPicker() {
  const list = $('preset-list'); list.innerHTML = '';
  for (const [id, preset] of Object.entries(PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'preset-card'; btn.dataset.preset = id;
    const stats = Object.entries(preset.stats)
      .map(([k, v]) => `${STATS[k]} ${v >= 0 ? '+' : ''}${v}`).join(' · ');
    btn.innerHTML = `<img src="./${PORTRAIT}" alt=""><span><b>${preset.label}</b>` +
      `<p>${preset.desc}</p>` +
      `<span class="preset-stats">${stats} · HP ${preset.hpMax} · 이성 ${preset.sanMax} · ` +
      `식량 ${preset.food} · 탄약 ${preset.ammo} · 부품 ${preset.parts} · 의약품 ${preset.meds}</span></span>`;
    btn.addEventListener('click', () => {
      state = freshState(id); history = []; mock.reset();
      ls.set('save:v1', state); ls.set('history:v1', history);
      $('log').innerHTML = ''; hideEnding(); $('preset-dialog').close();
      start();
    });
    list.appendChild(btn);
  }
  $('preset-dialog').showModal();
}
$('input-row').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('free-input').value.trim();
  if (!v) return;
  $('free-input').value = '';
  takeTurn(v);
});

function start() {
  syncSettings(); renderHud();
  if (!ls.get('save:v1')) { showPresetPicker(); return; }
  if (state.turn === 0) {
    addLog('괴수 아포칼립스 — 1인용 AI D&D에 오신 것을 환영합니다. ' +
      (mockMode() ? '지금은 Mock GM 모드입니다. 키 없이 바로 시작할 수 있습니다.' : 'AI GM 모드입니다.'), 'system');
    takeTurn('이야기를 시작한다');
  } else if (state.game_over) {
    addLog(`끝난 이야기입니다. (턴 ${state.turn})`, 'system');
    renderChoices([]); showEnding();
  } else {
    addLog(`이어서 진행합니다. (턴 ${state.turn})`, 'system');
    renderChoices([{ label: '주변을 살피며 계속 나아간다', stat: 'dex', dc: 11 }]);
  }
}
start();
