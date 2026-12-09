import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiReplyPayload, shouldAutoReply } from '../../spider/geminiAssistant.js';

test('Gemini auto-reply is opt-in and mention-gated by default', () => {
  const previous = { ...process.env };
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_AUTO_REPLY = 'on';
  process.env.GEMINI_AUTO_REPLY_MODE = 'mentions';
  process.env.GEMINI_TRIGGER = '@spiderman';
  assert.equal(shouldAutoReply({ text: 'hello', from: '1@s.whatsapp.net', isGroup: false, isFromMe: false }), false);
  assert.equal(shouldAutoReply({ text: '@spiderman hello', from: '1@s.whatsapp.net', isGroup: false, isFromMe: false }), true);
  assert.equal(shouldAutoReply({ text: '@spiderman hello', from: '1@s.whatsapp.net', isGroup: false, isFromMe: true }), false);
  for (const key of Object.keys(process.env)) {
    if (!(key in previous)) delete process.env[key];
  }
  Object.assign(process.env, previous);
});

test('Gemini response payload exposes WhatsApp quick replies', () => {
  const payload = geminiReplyPayload('Hello');
  assert.match(payload.text, /Hello/);
  assert.equal(payload.templateButtons.length, 2);
  assert.equal(payload.templateButtons[0].quickReplyButton.id, '.gemini ');
});
