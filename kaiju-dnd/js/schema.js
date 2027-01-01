// GM 응답 검증·정규화 — 검증 통과 전에는 세이브에 아무것도 쓰지 않는다(턴 단위 트랜잭션)
import { SCENES, ENEMIES, STATS, MOODS, DELTA_CLAMP, PRESETS } from './config.js';

const clampInt = (v, max) => {
  const n = Number.isFinite(v) ? Math.round(v) : 0;
  return Math.max(-max, Math.min(max, n));
};

function normChoice(c) {
  if (!c || typeof c.label !== 'string' || !c.label.trim()) return null;
  const stat = Object.hasOwn(STATS, c.stat) ? c.stat : null;
  const dc = stat && Number.isFinite(c.dc)
    ? Math.max(5, Math.min(20, Math.round(c.dc))) : null;
  return { label: c.label.trim().slice(0, 60), stat: dc ? stat : null, dc };
}

// raw: 파싱된 JSON. ctx: { scene_id } 현재 씬(폴백용)
// 반환: { ok:true, turn } | { ok:false, error }
export function validateTurn(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '응답이 객체가 아닙니다' };
  if (typeof raw.narration !== 'string' || !raw.narration.trim()) {
    return { ok: false, error: 'narration이 비어 있습니다' };
  }
  const choices = Array.isArray(raw.choices)
    ? raw.choices.map(normChoice).filter(Boolean).slice(0, 3) : [];
  const ending = raw.game_over === true || raw.outcome === 'clear' || raw.outcome === 'game_over';
  if (!ending && choices.length === 0) {
    return { ok: false, error: '선택지가 없습니다' };
  }
  const d = (raw.state_delta && typeof raw.state_delta === 'object') ? raw.state_delta : {};
  const delta = {};
  for (const [k, max] of Object.entries(DELTA_CLAMP)) delta[k] = clampInt(d[k], max);
  delta.flags_add = Array.isArray(d.flags_add)
    ? d.flags_add.filter(f => typeof f === 'string' && f.trim()).map(f => f.trim().slice(0, 40)).slice(0, 3)
    : [];

  let check = null;
  if (raw.check_request && Object.hasOwn(STATS, raw.check_request.stat)) {
    check = {
      stat: raw.check_request.stat,
      dc: Math.max(5, Math.min(20, Math.round(raw.check_request.dc) || 11)),
      reason: typeof raw.check_request.reason === 'string'
        ? raw.check_request.reason.slice(0, 80) : '',
    };
  }

  return {
    ok: true,
    turn: {
      // 길어도 UI가 깨지지 않게 상한만 둔다(프롬프트 목표는 120~200자)
      narration: raw.narration.trim().slice(0, 600),
      scene_id: Object.hasOwn(SCENES, raw.scene_id) ? raw.scene_id
        : (Object.hasOwn(SCENES, ctx.scene_id) ? ctx.scene_id : 'ruined_street'),
      enemy_id: Object.hasOwn(ENEMIES, raw.enemy_id) ? raw.enemy_id : null,
      mood: MOODS.includes(raw.mood) ? raw.mood : 'tense',
      check_request: check,
      state_delta: delta,
      choices,
      quest_update: typeof raw.quest_update === 'string' && raw.quest_update.trim()
        ? raw.quest_update.trim().slice(0, 120) : null,
      game_over: raw.game_over === true || raw.outcome === 'clear' || raw.outcome === 'game_over',
      outcome: (raw.outcome === 'clear' || raw.outcome === 'game_over') ? raw.outcome
        : (raw.game_over === true ? 'game_over' : null),
    },
  };
}

// 모델 출력 텍스트에서 JSON 추출 (코드펜스·앞뒤 잡담 방어)
export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

// 세이브 가져오기 검증 — 알려진 필드만 골라 클램프한다(API 키 등 외부 필드는 버려진다)
// raw: { app, version, state, history } 또는 state 객체 자체
// 반환: { ok:true, state, history } | { ok:false, error }
const clampRange = (v, lo, hi, fb) => Number.isFinite(v)
  ? Math.max(lo, Math.min(hi, Math.round(v))) : fb;
export function validateSave(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '세이브 JSON이 객체가 아닙니다' };
  const src = (raw.state && typeof raw.state === 'object') ? raw.state : raw;
  if (!Object.hasOwn(SCENES, src.scene_id) && !Number.isFinite(src.turn)) {
    return { ok: false, error: '괴수 D&D 세이브 형식이 아닙니다' };
  }
  const preset = Object.hasOwn(PRESETS, src.preset) ? src.preset : 'mechanic';
  const base = PRESETS[preset];
  const stats = {};
  for (const k of Object.keys(STATS)) stats[k] = clampRange(src.stats?.[k], -2, 5, base.stats[k]);
  const hpMax = clampRange(src.hpMax, 1, 30, base.hpMax);
  const sanMax = clampRange(src.sanMax, 1, 30, base.sanMax);
  const state = {
    preset,
    turn: clampRange(src.turn, 0, 9999, 0),
    scene_id: Object.hasOwn(SCENES, src.scene_id) ? src.scene_id : 'ruined_street',
    enemy_id: Object.hasOwn(ENEMIES, src.enemy_id) ? src.enemy_id : null,
    mood: MOODS.includes(src.mood) ? src.mood : 'tense',
    quest: typeof src.quest === 'string' && src.quest.trim() ? src.quest.trim().slice(0, 120) : null,
    stats,
    hp: clampRange(src.hp, 0, hpMax, hpMax), hpMax,
    san: clampRange(src.san, 0, sanMax, sanMax), sanMax,
    fatigue: clampRange(src.fatigue, 0, 6, 0),
    food: clampRange(src.food, 0, 99, 0), ammo: clampRange(src.ammo, 0, 99, 0),
    parts: clampRange(src.parts, 0, 99, 0), meds: clampRange(src.meds, 0, 99, 0),
    flags: Array.isArray(src.flags)
      ? src.flags.filter(f => typeof f === 'string' && f.trim()).map(f => f.trim().slice(0, 40)).slice(0, 50) : [],
    game_over: src.game_over === true || src.outcome === 'clear' || src.outcome === 'game_over',
    outcome: (src.outcome === 'clear' || src.outcome === 'game_over') ? src.outcome
      : (src.game_over === true ? 'game_over' : null),
  };
  const history = Array.isArray(raw.history)
    ? raw.history.filter(h => h && (h.role === 'user' || h.role === 'assistant')
        && typeof h.content === 'string')
        .map(h => ({ role: h.role, content: h.content.slice(0, 600) })).slice(-12)
    : [];
  return { ok: true, state, history };
}
