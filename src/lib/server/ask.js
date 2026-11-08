// =============================================================================
// Spartan Go — grounded Q&A
//
// The client POSTs a question plus a FACT SHEET it built locally from the bell
// schedule and the school's calendar feed. The model may only answer from that
// sheet. It is never asked to recall anything about the school, so it cannot
// invent a bell time, a day off, or an event.
//
//   POST { question: string, facts: string }
//   ->   { answer: string, provider, error }
//
// If the model chain is unavailable the client tries Chrome's on-device model,
// then its own local answers, so the feature degrades instead of breaking.
//
// The system prompt, prompt builder and answer check live in #lib/ai/prompt.js,
// because the on-device model in the browser must follow the same rules.
// =============================================================================

export { SYSTEM, buildPrompt, validAnswer, cleanAnswer } from '#lib/ai/prompt.js';
