/**
 * Free AI agent bridge (server-side) — replaces the OpenAI-dependent endpoints
 * with the platform-provided z-ai LLM when no OPENAI_API_KEY is configured.
 * Zero user-facing cost, no key management. Lazy-loads the SDK so Vite startup
 * stays untouched when the feature is unused.
 */
let _zaiPromise = null;

async function getZai() {
  if (!_zaiPromise) {
    _zaiPromise = import('z-ai-web-dev-sdk')
      .then((mod) => mod.default.create())
      .catch((err) => {
        _zaiPromise = null; // allow retry on transient failure
        throw err;
      });
  }
  return _zaiPromise;
}

/**
 * Single-shot chat completion through the free SDK.
 * @param {{system: string, input: string, json?: boolean}} options
 * @returns {Promise<string>} trimmed model text
 */
export async function freeChat({ system, input, json = false }) {
  const zai = await getZai();
  const systemPrompt = json
    ? `${system}\nRespond with STRICT minified JSON only — no prose, no markdown fences, no commentary.`
    : system;
  const completion = await zai.chat.completions.create({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: input },
    ],
  });
  let text = String(completion?.choices?.[0]?.message?.content || '').trim();
  if (json) {
    // Strip accidental markdown fences the model may add despite instructions.
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
  return text;
}
