#!/usr/bin/env python3
"""Ajoute le fetch egress-resilient (fallback curl) en tête de vite.config.js."""
import sys, pathlib

p = pathlib.Path("/home/z/my-project/vite.config.js")
src = p.read_text(encoding="utf-8")

if "egressResilientFetch" in src:
    print("SKIP vite.config.js fetch fallback (déjà patché)")
    sys.exit(0)

ANCHOR = "import { VOICE_MODELS, isKnownVoiceTier, resolveVoiceModel } from './src/voice/voiceCost.js';"
if src.count(ANCHOR) != 1:
    print("FAIL ancre vite.config.js introuvable")
    sys.exit(1)

BLOCK = ANCHOR + """

// ---------------------------------------------------------------------------
// Egress-resilient fetch (server-side only).
//
// Some sandboxed/containerized networks block undici's TLS fingerprint or
// IPv6-preferred connect path for specific hosts while still allowing curl
// (whitelisted via an egress proxy). When `fetch` fails at the NETWORK level
// (it never throws for 4xx/5xx responses), retry the request through curl and
// wrap the result in a real Response. Hosts unreachable both ways (e.g.
// firewalled domains) keep failing with the original error.
// ---------------------------------------------------------------------------
import { execFile as _curlExecFile } from 'node:child_process';

const NATIVE_FETCH = globalThis.fetch.bind(globalThis);

function curlFetch(url, init = {}) {
  const method = String(init.method || 'GET').toUpperCase();
  const headers = init.headers || {};
  const headerArgs = [];
  for (const [key, value] of Object.entries(headers)) {
    if (value == null) continue;
    headerArgs.push('-H', `${key}: ${String(value)}`);
  }
  const timeoutSec = 45;
  const args = [
    '-sS',
    '--location-trusted',
    `--max-time`, String(timeoutSec),
    '-X', method,
    ...headerArgs,
    '-i',                       // include response headers in the output stream
    '--',
    url,
  ];
  const hasBody = method !== 'GET' && method !== 'HEAD' && init.body != null;
  if (hasBody) {
    args.splice(args.indexOf('--'), 0, '--data-binary', '@-');
  }
  const bodyBuffer = hasBody
    ? (Buffer.isBuffer(init.body) ? init.body : Buffer.from(String(init.body)))
    : null;

  return new Promise((resolve, reject) => {
    const child = _curlExecFile('curl', args, {
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'buffer',
      killSignal: 'SIGKILL',
    }, (err, stdout) => {
      if (err) {
        reject(new Error(`curl fallback failed: ${err.message}`));
        return;
      }
      const CRLFCRLF = Buffer.from('\\r\\n\\r\\n');
      const LFLF = Buffer.from('\\n\\n');
      let headerEnd = stdout.indexOf(CRLFCRLF);
      let sepLen = 4;
      const lfEnd = stdout.indexOf(LFLF);
      if (headerEnd === -1 || (lfEnd !== -1 && lfEnd < headerEnd)) {
        headerEnd = lfEnd;
        sepLen = 2;
      }
      if (headerEnd === -1) {
        resolve(new Response(stdout, { status: 200 }));
        return;
      }
      const headerText = stdout.subarray(0, headerEnd).toString('latin1');
      const body = stdout.subarray(headerEnd + sepLen);
      const statusLine = headerText.split(/\\r?\\n/)[0] || '';
      const statusMatch = statusLine.match(/\\b(\\d{3})\\b/);
      const status = statusMatch ? Number(statusMatch[1]) : 200;
      const responseHeaders = new Headers();
      for (const line of headerText.split(/\\r?\\n/).slice(1)) {
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        const name = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        try {
          responseHeaders.append(name, value);
        } catch { /* skip invalid header */ }
      }
      resolve(new Response(body, { status, headers: responseHeaders }));
    });
    if (bodyBuffer != null) {
      child.stdin.end(bodyBuffer);
    }
  });
}

globalThis.fetch = async function egressResilientFetch(input, init = {}) {
  try {
    return await NATIVE_FETCH(input, init);
  } catch (err) {
    if (init?.signal?.aborted) throw err;
    let url = '';
    try {
      url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url || String(input);
    } catch { /* ignore */ }
    if (!/^https?:\\/\\//i.test(url)) throw err;
    try {
      return await curlFetch(url, init);
    } catch {
      throw err; // surface the ORIGINAL network error (both paths failed)
    }
  }
};"""

src = src.replace(ANCHOR, BLOCK, 1)
p.write_text(src, encoding="utf-8")
print("OK    vite.config.js fetch fallback ajouté")
