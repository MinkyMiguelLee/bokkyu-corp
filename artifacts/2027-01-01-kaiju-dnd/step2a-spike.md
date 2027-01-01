# Issue #8 Step 2a — CORS 스파이크 결과 (2027-01-01)

오리진 `https://minkymiguellee.github.io` 기준 프리플라이트(OPTIONS,
`Access-Control-Request-Headers: authorization,content-type`) 실측:

| 대상 | 엔드포인트 | 결과 |
|---|---|---|
| Groq | `https://api.groq.com/openai/v1/chat/completions` | 204, `access-control-allow-origin: *`, allow-headers에 `authorization,content-type` 포함 |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | 200, `Access-Control-Allow-Origin: https://minkymiguellee.github.io`로 오리진 에코, allow-headers에 `authorization,content-type` 포함 |

- 결론: 양쪽 모두 브라우저 직접 호출(raw fetch, Authorization+Content-Type만) 가능.
  SDK가 붙이는 추가 헤더(`x-stainless-*` 등)는 쓰지 않으므로 프리플라이트에서 막히지 않는다.
- `Access-Control-Expose-Headers`(Groq `x-ratelimit-remaining-*`를 JS에서 읽을 수 있는지)는
  실키 응답에서만 확인 가능해, 게임 설정 화면의 "CORS 스파이크 실행" 버튼으로
  각자 본인 키를 넣어 확인하게 했다. 어댑터는 헤더가 읽히면 잔여 횟수를,
  안 읽히면 로컬 카운터 추정치를 표시한다.
- Gemini 모델명은 컨펌대로 `gemini-3.8-flash`를 `kaiju-dnd/js/config.js` 한곳에 고정했다.
  Gemini 쪽은 OpenAI 호환 레이어 부분집합을 고려해 `response_format: json_object` +
  프롬프트 스키마로 받고, Groq 120B/20B는 Structured Outputs(`json_schema, strict`)를 쓴다.
