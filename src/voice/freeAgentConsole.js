/**
 * FREE AI COMMAND CONSOLE — keyless stand-in for the OpenAI Realtime voice
 * agent. A compact HUD-styled console that turns typed text (or browser Web
 * Speech dictation, free) into the same gevActions tool calls the realtime
 * voice agent executes, via the server's free LLM bridge (/api/ai/command).
 *
 * Everything here is cost-free: no OPENAI_API_KEY, no session tokens. When an
 * OpenAI key IS configured the regular mic path remains fully available and
 * this console keeps working alongside it.
 * @module voice/freeAgentConsole
 */

const CONSOLE_ID = 'gev-freeai-console';

const STYLE_CSS = `
#${CONSOLE_ID} { position: fixed; left: 14px; bottom: 44px; z-index: 60;
  font-family: 'JetBrains Mono', ui-monospace, monospace; color: #bfe9f5; }
#${CONSOLE_ID} .fv-pill { width: 92px; height: 30px; border-radius: 15px;
  background: rgba(4, 14, 20, 0.88); border: 1px solid rgba(53, 224, 255, 0.45);
  color: #7ee6ff; letter-spacing: 0.14em; font-size: 11px; cursor: pointer;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  backdrop-filter: blur(4px); }
#${CONSOLE_ID} .fv-pill:hover { border-color: #35e0ff; }
#${CONSOLE_ID} .fv-panel { display: none; width: 330px; max-width: calc(100vw - 28px);
  background: rgba(4, 14, 20, 0.92); border: 1px solid rgba(53, 224, 255, 0.45);
  border-radius: 8px; padding: 8px; backdrop-filter: blur(6px); }
#${CONSOLE_ID}.open .fv-panel { display: block; }
#${CONSOLE_ID}.open .fv-pill { display: none; }
#${CONSOLE_ID} .fv-row { display: flex; gap: 6px; }
#${CONSOLE_ID} input { flex: 1; background: rgba(0, 0, 0, 0.5); border: 1px solid rgba(53, 224, 255, 0.3);
  border-radius: 4px; color: #d9f6ff; font: inherit; font-size: 12px; padding: 7px 8px; outline: none; }
#${CONSOLE_ID} input:focus { border-color: #35e0ff; }
#${CONSOLE_ID} button { background: rgba(53, 224, 255, 0.12); border: 1px solid rgba(53, 224, 255, 0.45);
  border-radius: 4px; color: #7ee6ff; cursor: pointer; font: inherit; font-size: 11px; padding: 6px 10px; }
#${CONSOLE_ID} button:disabled { opacity: 0.45; cursor: default; }
#${CONSOLE_ID} .fv-mic.rec { background: rgba(255, 82, 82, 0.25); border-color: #ff5252; color: #ffb3b3; }
#${CONSOLE_ID} .fv-status { margin-top: 6px; font-size: 10.5px; line-height: 1.45;
  color: #8fc9d8; max-height: 72px; overflow: auto; white-space: pre-wrap; }
#${CONSOLE_ID} .fv-hint { margin-top: 5px; font-size: 9.5px; color: #5e8e9c; letter-spacing: 0.06em; }
`;

/** Compact actions-first system examples surfaced as placeholder hints. */
const HINTS = [
  'take me to Tokyo',
  'show the planes over Austin (open flights)',
  'switch to FLIR',
  'zoom out to a globe view',
];

export function initFreeAgentConsole({ runner, getToastTextEl = null } = {}) {
  if (typeof document === 'undefined' || !runner) return null;
  if (document.getElementById(CONSOLE_ID)) return document.getElementById(CONSOLE_ID);

  const style = document.createElement('style');
  style.textContent = STYLE_CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = CONSOLE_ID;
  root.innerHTML = `
    <button class="fv-pill" type="button" title="Free AI command console">⌘ AI CMD</button>
    <div class="fv-panel">
      <div class="fv-row">
        <button class="fv-mic" type="button" title="Dictate (browser speech recognition)">MIC</button>
        <input type="text" placeholder="e.g. take me to Tokyo…" spellcheck="false" autocomplete="off" />
        <button class="fv-send" type="button">RUN</button>
      </div>
      <div class="fv-status">free AI · no key required</div>
      <div class="fv-hint">Try: ${HINTS[Math.floor(Math.random() * HINTS.length)]}</div>
    </div>`;
  document.body.appendChild(root);

  const pill = root.querySelector('.fv-pill');
  const panel = root.querySelector('.fv-panel');
  const input = root.querySelector('input');
  const sendBtn = root.querySelector('.fv-send');
  const micBtn = root.querySelector('.fv-mic');
  const status = root.querySelector('.fv-status');

  pill.addEventListener('click', () => {
    root.classList.add('open');
    input.focus();
  });
  root.addEventListener('click', (event) => {
    if (event.target === root || event.target.classList?.contains('fv-panel')) {
      root.classList.remove('open');
    }
  });

  function setStatus(text, isError = false) {
    status.textContent = text;
    status.style.color = isError ? '#ff9d9d' : '#8fc9d8';
  }

  function toast(message) {
    const toastEl = document.getElementById('toast');
    if (toastEl) {
      toastEl.textContent = message;
      toastEl.classList?.add?.('show');
      setTimeout(() => toastEl.classList?.remove?.('show'), 3600);
    } else if (getToastTextEl) {
      getToastTextEl()(message);
    }
  }

  // ── Browser dictation (Web Speech API — free, local to the browser) ──
  let recognition = null;
  let listening = false;
  const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  if (!SpeechRecognitionClass) {
    micBtn.title = 'Dictation unavailable in this browser — type instead';
    micBtn.disabled = true;
  } else {
    recognition = new SpeechRecognitionClass();
    recognition.lang = navigator?.language || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
      if (transcript) {
        input.value = transcript;
        void submit(transcript, { spoken: true });
      }
    };
    recognition.onend = () => {
      listening = false;
      micBtn.classList.remove('rec');
    };
    recognition.onerror = (event) => {
      listening = false;
      micBtn.classList.remove('rec');
      setStatus(`dictation error: ${event.error || 'unknown'}`, true);
    };
    micBtn.addEventListener('click', () => {
      if (listening) {
        recognition.stop();
        return;
      }
      try {
        recognition.start();
        listening = true;
        micBtn.classList.add('rec');
        setStatus('listening…');
      } catch {
        setStatus('dictation could not start', true);
      }
    });
  }

  function speak(text) {
    try {
      if (window.speechSynthesis && text) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        window.speechSynthesis.speak(utterance);
      }
    } catch { /* TTS is best-effort */ }
  }

  // ── Plan + execute ──
  let busy = false;
  async function submit(text, { spoken = false } = {}) {
    const request = String(text || '').trim();
    if (!request || busy) return;
    busy = true;
    sendBtn.disabled = true;
    setStatus('planning…');
    try {
      const response = await fetch('/api/ai/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: request }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStatus(`planner unavailable: ${payload?.error || response.status}`, true);
        return;
      }
      const calls = Array.isArray(payload?.calls) ? payload.calls : [];
      if (!calls.length) {
        const say = payload?.say || 'nothing to do';
        setStatus(`AI: ${say}`);
        if (spoken) speak(say);
        return;
      }
      const outcomes = [];
      for (const call of calls) {
        try {
          const result = await runner(String(call.name), call.args || {});
          outcomes.push(`${call.name}: ${result?.ok === false ? (result?.error || 'failed') : 'ok'}`);
        } catch (error) {
          outcomes.push(`${call.name}: ${error?.message || 'failed'}`);
        }
      }
      const summary = payload?.say || outcomes.join(' · ');
      setStatus(`AI: ${summary}\n${outcomes.join('\n')}`);
      toast(`AI: ${summary}`);
      if (spoken) speak(summary);
    } catch (error) {
      setStatus(`command failed: ${error?.message || 'network'}`, true);
    } finally {
      busy = false;
      sendBtn.disabled = false;
    }
  }

  sendBtn.addEventListener('click', () => void submit(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.stopPropagation();
      void submit(input.value);
    }
  });

  return {
    root,
    destroy() {
      root.remove();
      style.remove();
    },
  };
}
