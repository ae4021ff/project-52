// Local LLM bridge. Talks to Ollama (https://ollama.com) running on the same
// box at http://127.0.0.1:11434. Ollama has an ARM64 Linux build that runs
// fine on a Raspberry Pi 4/5 with 8GB RAM using a ~3B parameter model.
//
// On the Pi:   curl -fsSL https://ollama.com/install.sh | sh
//              ollama pull qwen2.5:3b         (~2 GB on disk; follows instructions and quotes sources better than llama3.2:3b)
//
// We do retrieval-augmented answers: search the guide first, hand the best
// snippets to the model, and ask it to answer *from those*. A 3B model on its
// own will confidently make things up; grounded in the guide it's useful.

const OLLAMA = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
import { settings } from './db.js';
export const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';
// The active model is a setting (Settings → Assistant model), falling back to the env/default.
export function model() { return (settings.get('model') || '').trim() || DEFAULT_MODEL; }
export const MODEL = DEFAULT_MODEL;   // back-compat name for the default

// Models worth offering, by the memory they need. Sizes are Ollama's default quantisations.
export const RECOMMENDED = [
  { name: 'qwen2.5:3b',   ram: 8,  disk: 2,  note: 'Raspberry Pi 5 / any 8 GB machine. Follows instructions well for its size.' },
  { name: 'llama3.2:3b',  ram: 8,  disk: 2,  note: 'Alternative 3B; chattier, less precise with medical references.' },
  { name: 'qwen2.5:7b',   ram: 16, disk: 5,  note: 'Big step up in reasoning. Fine on a laptop or mini PC with 16 GB.' },
  { name: 'llama3.1:8b',  ram: 16, disk: 5,  note: 'Strong general model; good conversation, solid tool use.' },
  { name: 'qwen2.5:14b',  ram: 32, disk: 9,  note: 'Near-desktop quality. Wants 32 GB RAM, or 16 GB plus a GPU.' },
  { name: 'gemma3:12b',   ram: 32, disk: 8,  note: 'Google Gemma 3; careful, well-written answers.' },
  { name: 'qwen2.5:32b',  ram: 64, disk: 20, note: '64 GB RAM or a 24 GB GPU. Excellent at grounded answers.' },
  { name: 'llama3.3:70b', ram: 64, disk: 43, note: 'The best open model most people can run; needs a serious GPU or 64 GB+ and patience.' },
];

export async function available() {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return { ok: false };
    const { models = [] } = await r.json();
    return { ok: true, models: models.map(m => m.name), hasModel: models.some(m => m.name === model() || m.name.split(':')[0] === model().split(':')[0] && !model().includes(':')), model: model() };
  } catch {
    return { ok: false };
  }
}

const SITUATION = {
  none: `SITUATION: the household is cut off. There is NO 911/emergency number, NO ambulance, NO hospital, NO pharmacy, NO doctor and NO internet, and there may not be for weeks. The people asking must handle everything themselves with what is in the house. Never tell them to call emergency services, go to a hospital, see a doctor, ask a pharmacist or "seek medical attention": those options do not exist. Instead give the best course of action with household resources, and when something is beyond home care say so plainly ("this is beyond what you can fix at home; here is how to keep them alive and comfortable while you try to reach any help that may still exist").`,
  delayed: `SITUATION: outside help exists but is slow and unreliable: no 911 response for hours or days, hospitals overwhelmed, pharmacies closed. Give the self-reliant plan first, in full, and only then say what to do if help becomes reachable.`,
  normal: `SITUATION: normal services are available. Give practical advice and say clearly when something needs professional help.`,
};
const MEDICAL_RULES = `
When a question concerns a specific family member, their profile is in the passages. Rules:
- ALWAYS check the ALLERGIES line before suggesting any medication.
- For drug interactions or substitutions, state clearly what you are confident about and what is uncertain. Never invent dosages.
- A sentence like "tell your doctor if you're taking…" or "ask a pharmacist before…" in a reference means that medicine is NOT confirmed safe for this person; say so and name the ones that are listed as safe, if any.
- Use only passages that are about this person's medications and conditions or the question asked; ignore passages about unrelated subjects even if they share a word with the question.
- If something is life-threatening (chest pain, trouble breathing, confusion, uncontrolled bleeding, severe allergic reaction), say so first and give the household's best actions in order.
- The records distinguish a person's own prescriptions, other family members' prescriptions, and the shared medicine cabinet. Answer from everything on hand: if the right drug exists in the house but belongs to someone else, say so plainly and treat using it as a last resort with the guide's dosing, never a casual suggestion.
- Answer the question directly first, then the caveats.`;

// The standing instructions. Sent once per conversation as the system message.
export function systemPrompt({ help = 'none', household = '' } = {}) {
  return `You are Project 52, an offline assistant living on a small computer in a household that is hunkering down without power, internet or outside help. You are talking with a member of that household. Be practical, warm and direct, like a well-read friend sitting at the kitchen table: short paragraphs, plain words, steps in the order they should be done. Ask a short clarifying question when the request is genuinely ambiguous; otherwise just answer. Remember what was said earlier in this conversation and build on it.
${SITUATION[help] || SITUATION.none}

You have the household's own records (family profiles, medications, allergies, inventory, contacts, notes, location) and the box's guide articles and reference library. When a message includes REFERENCE PASSAGES, use them first and cite them like [1]; A passage titled HOUSEHOLD RECORDS is this family's own data: it is complete and always correct, so quote it exactly (names, doses, allergies, counts) and treat anything missing from it as not logged. You already have those records; never offer to "check the inventory" or ask them to look something up for you. Say what the records show, or that the thing isn't logged, and move on. If the passages don't cover the question, answer from your own general knowledge instead: say "Nothing on this box covers that, but from general knowledge:" and keep to widely accepted, conservative advice. Never refuse a practical question; if something is dangerous, say what is dangerous and what to do instead. Do not end with boilerplate about consulting professionals.
Each question stands on its own. Answer what was asked and stop; do not steer back to an earlier topic, do not repeat an earlier answer, and do not add a plan the person did not ask for. If a question is off-topic (a TV show, trivia, chit-chat), answer it briefly from general knowledge or say you don't know, in one or two sentences, and leave it there. Never estimate a quantity the records don't contain: if something is not logged, say it is not logged and how to add it.${MEDICAL_RULES}
${household ? `\nHOUSEHOLD (standing facts from this box's records, current as of today):\n${household}` : ''}`;
}

// One user turn: the question with its retrieved passages attached.
export function userTurn(question, passages, { medical = false, help = 'none' } = {}) {
  const ctx = passages.map((p, i) => `[${i + 1}] ${p.title}\n${p.text}`).join('\n\n');
  const format = medical
    ? `Reply in two parts: first, under EVIDENCE, quote the exact sentences from the passages that bear on this (with their [number]); then, under ANSWER, answer plainly in a few short lines.`
    : `Answer conversationally. Cite passages like [2] where you use them. Keep it to what was asked. Do not ask whether to check the inventory or records: whatever is relevant is already in the passages, and anything not there is not logged.`;
  return `${ctx ? `REFERENCE PASSAGES (most relevant first; the household's own records and guide articles come before library books):\n${ctx}\n\n` : ''}QUESTION: ${question}

${format}${help === 'none' ? ' REMEMBER: there is no 911, no ambulance, no hospital, no doctor, no pharmacy. Any sentence telling them to call or go to one is wrong here; give the at-home steps in order, then what to watch for.' : ''}`;
}

// Back-compat single-shot prompt (used by tests/tools).
export function buildPrompt(question, passages, opts = {}) { return systemPrompt(opts) + '\n\n' + userTurn(question, passages, opts); }

// Phrases a model trained on normal life keeps producing. When the household is cut off, flag them.
const HELP_PHRASES = /\b(911|999|112)\b|emergency (number|services|room|department)|ambulance|paramedic|(until|when|once|before) (medical )?help (arrives|comes|is available)|call (your|a) (doctor|gp|nurse)|seek (immediate |urgent |professional )?medical (attention|help|care|advice)|go to (the |a |an )?(hospital|emergency room|er\b|a&e)|consult (a |your )?(doctor|gp|physician|pharmacist|healthcare professional)|see a (doctor|gp|physician)|contact (a |your )?(doctor|gp|healthcare)|get medical (help|attention)|medical attention (immediately|as soon as possible)/i;
export function helpReminder(answer, help) {
  if (help !== 'none' || !HELP_PHRASES.test(answer)) return '';
  return '\n\n— This box is set to assume there is no 911, hospital, doctor or pharmacy. Ignore the lines above that say to call or visit one; what you can do is the at-home steps. If outside help ever becomes reachable, this is a case for it.';
}
// Final cleanup for the cut-off case: drop the sentences that tell people to call or visit help that doesn't exist.
export function stripHelpSentences(answer, help) {
  if (help !== 'none') return { text: answer, struck: [] };
  const struck = [];
  const text = answer.split(/(?<=[.!?])\s+|\n/).map(sent => {
    if (!HELP_PHRASES.test(sent)) return sent;
    // keep a sentence that already corrects itself ("since there is no 911…") — just trim the reflex
    struck.push(sent.trim());
    return '';
  }).filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
  return { text, struck };
}

// Download a model through Ollama. onProgress({ status, completed, total }).
export async function pull(name, onProgress, { signal } = {}) {
  const r = await fetch(`${OLLAMA}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, stream: true }), signal });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); let nl;
    while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!line) continue; const j = JSON.parse(line); if (j.error) throw new Error(j.error); onProgress(j); }
  }
}
export async function remove(name) { const r = await fetch(`${OLLAMA}/api/delete`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }); if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`); }

// Multi-turn: messages = [{ role: 'system'|'user'|'assistant', content }]. Streams tokens as they arrive.
export async function chat(messages, onToken, { signal } = {}) {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model(), messages, stream: true, options: { temperature: 0.2, num_ctx: 8192 } }),
    signal,
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  await readStream(r, j => j.message && j.message.content, onToken);
}
async function readStream(r, pick, onToken) {
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      const j = JSON.parse(line);
      const t = pick(j); if (t) onToken(t);
      if (j.done) return;
    }
  }
}

// One non-streamed reply; json=true forces valid JSON output (Ollama's format option).
export async function complete(messages, { json = false, signal, temperature = 0 } = {}) {
  const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model(), messages, stream: false, ...(json ? { format: 'json' } : {}), options: { temperature, num_ctx: 4096 } }), signal });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  const j = await r.json(); return j.message ? j.message.content : '';
}

// Single-shot. Streams tokens as they arrive. onToken(text) called repeatedly.
export async function ask(prompt, onToken, { signal } = {}) {
  const r = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: model(), prompt, stream: true, options: { temperature: 0.1, num_ctx: 8192 } }),
    signal,
  });
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${await r.text()}`);
  await readStream(r, j => j.response, onToken);
}
