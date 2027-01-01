// Groq → Gemini 고정 체인 폴백 어댑터 (raw fetch만 사용 — SDK 헤더로 인한 CORS 문제 회피)
// 폴백 조건: 429 즉시 다음 모델 / 타임아웃 15초 / 5xx 같은 모델 1회 재시도 후 다음
// 401·403은 키 오류라 폴백하지 않고 설정 안내용 에러를 던진다.
import { MODEL_CHAIN, GM_SCHEMA, SYSTEM_PROMPT, STORAGE_PREFIX } from './config.js';
import { validateTurn, extractJson } from './schema.js';

export class GmError extends Error {
  constructor(kind, message, detail = {}) {
    super(message); this.kind = kind; Object.assign(this, detail);
  }
}

const TIMEOUT_MS = 15000;

function buildMessages({ state, history, action, roll }) {
  const summary = {
    scene_id: state.scene_id, enemy_id: state.enemy_id, turn: state.turn,
    hp: state.hp, san: state.san, fatigue: state.fatigue,
    food: state.food, ammo: state.ammo, parts: state.parts, meds: state.meds,
    stats: state.stats, flags: state.flags.slice(-12), quest: state.quest,
  };
  const recent = history.slice(-6).map(h => ({ role: h.role, content: h.content }));
  let user = action;
  if (roll) {
    user += `\n[판정: ${roll.stat} d20=${roll.natural} 보정 ${roll.mod >= 0 ? '+' : ''}${roll.mod} 합계 ${roll.total} vs DC ${roll.dc} → ${roll.natural === 20 ? '대성공' : roll.natural === 1 ? '대실패' : roll.success ? '성공' : '실패'}]`;
  }
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: `현재 상태 JSON: ${JSON.stringify(summary)}` },
    ...recent,
    { role: 'user', content: user },
  ];
}

export function createGmAdapter({ fetchFn = fetch, storage, now = () => Date.now() } = {}) {
  const store = {
    get(k, fallback) {
      try { const v = storage.getItem(STORAGE_PREFIX + k); return v ? JSON.parse(v) : fallback; }
      catch { return fallback; }
    },
    set(k, v) { try { storage.setItem(STORAGE_PREFIX + k, JSON.stringify(v)); } catch {} },
  };

  async function callModel(entry, apiKey, messages) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const body = {
        model: entry.model, messages, temperature: 0.8,
        max_completion_tokens: 700,
        response_format: entry.structured
          ? { type: 'json_schema', json_schema: { name: 'gm_turn', strict: true, schema: GM_SCHEMA } }
          : { type: 'json_object' },
      };
      const res = await fetchFn(entry.endpoint, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: ctrl.signal,
      });
      // 잔여 한도 헤더는 CORS 노출(Access-Control-Expose-Headers) 시에만 읽힌다 — 없으면 null
      const rate = {
        remainingRequests: res.headers.get('x-ratelimit-remaining-requests'),
        remainingTokens: res.headers.get('x-ratelimit-remaining-tokens'),
        retryAfter: res.headers.get('retry-after'),
      };
      return { res, rate };
    } finally { clearTimeout(timer); }
  }

  // keys: { groq, gemini } — 브라우저 localStorage에만 보관, 여기로는 값만 전달받는다
  async function nextTurn({ keys, state, history, action, roll }) {
    const messages = buildMessages({ state, history, action, roll });
    const cooldowns = store.get('cooldowns', {});
    const attempts = [];
    let lastError = null;

    for (const entry of MODEL_CHAIN) {
      const apiKey = keys[entry.provider];
      if (!apiKey) { attempts.push({ model: entry.model, skipped: '키 없음' }); continue; }
      if (cooldowns[entry.model] && cooldowns[entry.model] > now()) {
        attempts.push({ model: entry.model, skipped: '쿨다운' }); continue;
      }
      for (let retry = 0; retry < 2; retry++) {
        let res, rate;
        try {
          ({ res, rate } = await callModel(entry, apiKey, messages));
        } catch (e) {
          lastError = new GmError('network', `${entry.label} 호출 실패(타임아웃/네트워크)`, { model: entry.model });
          attempts.push({ model: entry.model, error: 'network' });
          break; // 다음 모델로
        }
        if (res.status === 401 || res.status === 403) {
          throw new GmError('auth', `${entry.label} 키가 거부됐습니다. 설정에서 키를 확인해 주세요.`,
            { provider: entry.provider, model: entry.model, attempts });
        }
        if (res.status === 429) {
          const waitSec = Number(rate.retryAfter) || 3600;
          cooldowns[entry.model] = now() + waitSec * 1000;
          store.set('cooldowns', cooldowns);
          attempts.push({ model: entry.model, error: '429', rate });
          lastError = new GmError('rate_limit', `${entry.label} 한도 소진`, { model: entry.model });
          break;
        }
        if (res.status >= 500) {
          attempts.push({ model: entry.model, error: String(res.status) });
          lastError = new GmError('server', `${entry.label} 서버 오류 ${res.status}`, { model: entry.model });
          if (retry === 0) continue; // 같은 모델 1회 재시도
          break;
        }
        if (!res.ok) {
          attempts.push({ model: entry.model, error: String(res.status) });
          lastError = new GmError('http', `${entry.label} 오류 ${res.status}`, { model: entry.model });
          break;
        }
        const data = await res.json().catch(() => null);
        const text = data?.choices?.[0]?.message?.content;
        const checked = validateTurn(extractJson(text), { scene_id: state.scene_id });
        if (!checked.ok) {
          attempts.push({ model: entry.model, error: `스키마 검증 실패: ${checked.error}` });
          lastError = new GmError('parse', `GM 응답 검증 실패(${checked.error})`, { model: entry.model });
          break; // 다음 모델로 1회 재시도 효과
        }
        const counters = store.get('counters', {});
        counters[entry.model] = (counters[entry.model] || 0) + 1;
        store.set('counters', counters);
        return {
          turn: checked.turn, engine: entry, rate,
          localCount: counters[entry.model], attempts,
        };
      }
    }
    if (lastError) { lastError.attempts = attempts; throw lastError; }
    throw new GmError('no_key', '사용 가능한 API 키가 없습니다. 설정에서 Groq 또는 Gemini 키를 입력하거나 Mock GM을 켜 주세요.', { attempts });
  }

  // CORS 스파이크: 키가 있으면 최소 호출로 실제 응답·노출 헤더를, 없으면 프리플라이트만 확인
  async function spike(keys) {
    const results = [];
    for (const entry of [MODEL_CHAIN[0], MODEL_CHAIN[MODEL_CHAIN.length - 1]]) {
      const apiKey = keys[entry.provider];
      const started = now();
      try {
        if (apiKey) {
          const { res, rate } = await callModel(entry, apiKey,
            [{ role: 'user', content: '{"ping":true} 라고만 답해라.' }]);
          results.push({ provider: entry.provider, model: entry.model, mode: '실호출',
            status: res.status, ms: now() - started, rate,
            headersReadable: rate.remainingRequests !== null || rate.remainingTokens !== null });
        } else {
          const res = await fetchFn(entry.endpoint, { method: 'OPTIONS' });
          results.push({ provider: entry.provider, model: entry.model, mode: '프리플라이트(키 없음)',
            status: res.status, ms: now() - started });
        }
      } catch (e) {
        results.push({ provider: entry.provider, model: entry.model,
          mode: apiKey ? '실호출' : '프리플라이트(키 없음)', error: String(e && e.message || e) });
      }
    }
    return results;
  }

  return { nextTurn, spike };
}
