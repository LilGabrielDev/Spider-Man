const DEFAULT_MODEL = 'gemini-2.0-flash';
const MAX_PROMPT_LENGTH = 8000;
const MAX_RESPONSE_LENGTH = 3500;

function asBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function cleanText(value) {
  return String(value ?? '').replace(/\u0000/g, '').trim();
}

function getConfig() {
  return {
    apiKey: cleanText(process.env.GEMINI_API_KEY),
    model: cleanText(process.env.GEMINI_MODEL) || DEFAULT_MODEL,
    enabled: asBoolean(process.env.GEMINI_AUTO_REPLY, false),
    mode: cleanText(process.env.GEMINI_AUTO_REPLY_MODE).toLowerCase() || 'mentions',
    trigger: cleanText(process.env.GEMINI_TRIGGER) || '@spiderman',
    privateOnly: asBoolean(process.env.GEMINI_PRIVATE_ONLY, false),
  };
}

export function geminiAutoReplyEnabled() {
  const config = getConfig();
  return config.enabled && Boolean(config.apiKey);
}

export function shouldAutoReply({ text, from, isGroup, isFromMe }) {
  const config = getConfig();
  if (!config.enabled || !config.apiKey || isFromMe) return false;
  if (config.privateOnly && isGroup) return false;
  const body = cleanText(text);
  if (!body) return false;
  if (config.mode === 'all') return true;
  if (config.mode === 'private') return !isGroup;
  if (config.mode === 'mentions') {
    return body.toLowerCase().includes(config.trigger.toLowerCase());
  }
  return false;
}

function removeTrigger(text) {
  const trigger = getConfig().trigger;
  if (!trigger) return text;
  return text.replace(new RegExp(trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '').trim();
}

export async function askGemini(prompt, { context = '' } = {}) {
  const config = getConfig();
  if (!config.apiKey) throw new Error('GEMINI_API_KEY is not configured.');
  const question = cleanText(prompt).slice(0, MAX_PROMPT_LENGTH);
  if (!question) throw new Error('A question is required.');

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: 'You are Spider-Man, a concise and helpful WhatsApp assistant. Be clear, friendly, and safe. Do not claim to have performed actions you cannot perform.' }],
        },
        contents: [{
          role: 'user',
          parts: [{ text: context ? `${context}\n\nUser message: ${question}` : question }],
        }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 900 },
      }),
      signal: AbortSignal.timeout(45_000),
    },
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message || `Gemini request failed with HTTP ${response.status}`;
    throw new Error(detail);
  }
  const answer = cleanText(data?.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join(''));
  if (!answer) throw new Error('Gemini returned an empty response.');
  return answer.slice(0, MAX_RESPONSE_LENGTH);
}

export function geminiReplyPayload(answer) {
  return {
    text: `🤖 *Spider-Man Gemini*\n\n${answer}`,
    footer: 'Powered by Gemini • Tap a button to continue',
    templateButtons: [
      { index: 1, quickReplyButton: { displayText: 'Ask Gemini', id: '.gemini ' } },
      { index: 2, quickReplyButton: { displayText: 'Gemini Help', id: '.geminihelp' } },
    ],
  };
}

export async function handleGeminiIncoming({ sock, from, text, isGroup, isFromMe, quoted }) {
  if (!shouldAutoReply({ text, from, isGroup, isFromMe })) return false;
  const question = removeTrigger(cleanText(text));
  if (!question) return false;
  try {
    await sock.sendPresenceUpdate?.('composing', from);
    const answer = await askGemini(question);
    await sock.sendMessage(from, geminiReplyPayload(answer), quoted ? { quoted } : undefined);
  } catch (error) {
    console.warn('[GEMINI] Auto-reply failed:', error?.message || error);
    await sock.sendMessage(from, { text: '⚠️ Gemini is unavailable right now. Please check the bot configuration or try again later.' }, quoted ? { quoted } : undefined).catch(() => {});
  } finally {
    await sock.sendPresenceUpdate?.('paused', from).catch?.(() => {});
  }
  return true;
}
