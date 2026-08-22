// =============================================================================
// Spartan Go — grounded Q&A (Netlify Function)
//
// The client POSTs a question plus a FACT SHEET it built locally from the bell
// schedule and the school's calendar feed. The model may only answer from that
// sheet. It is never asked to recall anything about the school, so it cannot
// invent a bell time, a day off, or an event.
//
//   POST { question: string, facts: string }
//   ->   { answer: string, provider, error }
//
// If the model chain is unavailable the client falls back to its own local
// answers for the common questions, so the feature degrades instead of breaking.
// =============================================================================

const { chat } = require("./_llm.js");

const SYSTEM =
  "You answer a high-school student's questions about their own class schedule.\n" +
  "RULES:\n" +
  "- Use ONLY the FACTS provided. They are complete and authoritative.\n" +
  "- If the facts do not contain the answer, say so plainly in one sentence and " +
  "suggest what the student could check instead. Never guess a time or a date.\n" +
  "- Answer in 1-3 sentences. Lead with the direct answer, then the detail.\n" +
  "- Use the exact times and dates as written in the facts.\n" +
  "- Plain sentences. No greetings, no sign-offs, no emoji, no markdown, no bullet lists.";

function buildPrompt(question, facts) {
  return (
    "FACTS (authoritative, complete):\n" +
    facts +
    "\n\nQUESTION: " +
    question +
    "\n\nAnswer using only the facts above."
  );
}

// Presence-only diagnostic: reports WHICH key names the running function can
// see. It never returns, logs, or hints at a value — only a boolean per name.
function envDiag() {
  const NAMES = ["GOOGLE_API_KEY","GEMINI_API_KEY","ZHIPU_API_KEY","GLM_API_KEY",
                 "LLM_API_KEY","XIAOMI_API_KEY","MOONSHOT_API_KEY","DASHSCOPE_API_KEY"];
  const seen = {};
  for (const n of NAMES) seen[n] = Boolean(process.env[n] && process.env[n].trim());
  return { seen, anyKey: Object.values(seen).some(Boolean),
           context: process.env.CONTEXT || null, deployId: process.env.DEPLOY_ID || null };
}

exports.handler = async function (event) {
  const q0 = (event && event.queryStringParameters) || {};
  if (q0.diag === "1") {
    return { statusCode: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      body: JSON.stringify(envDiag()) };
  }

  let q = "", facts = "";
  try {
    const b = event && event.body ? JSON.parse(event.body) : (event && event.queryStringParameters) || {};
    q = String(b.question || "").slice(0, 400).trim();
    facts = String(b.facts || "").slice(0, 20000);
  } catch (e) { /* fall through to the empty-question guard */ }

  if (!q) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ answer: null, error: "no question" }),
    };
  }

  let answer = null, provider = null, error = null;
  try {
    // Reject empty, runaway, or TRUNCATED replies so a half-finished sentence
    // ("...the holiday is on 0") falls through to the next provider instead of
    // being shown to the student.
    const ok = (t) => {
      const clean = t.replace(/^["'`\s]+|["'`\s]+$/g, "");
      const words = clean.split(/\s+/).filter(Boolean).length;
      if (words < 3 || words > 120) return false;
      if (!/[.!?]$/.test(clean)) return false;            // must end a sentence
      if (/\b(is on|are|at|from|until|by|the)\s*\d*$/i.test(clean.replace(/[.!?]+$/, ""))) return false;
      return true;
    };
    const res = await chat(buildPrompt(q, facts), { system: SYSTEM, maxTokens: 700, validate: ok });
    if (res) {
      answer = res.text.replace(/^["'`\s]+|["'`\s]+$/g, "").replace(/\s*\n+\s*/g, " ");
      provider = res.provider;
    } else {
      error = "no provider available";
    }
  } catch (e) { error = String(e.message || e); }

  return {
    statusCode: answer ? 200 : 503,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify({ answer, provider, error }),
  };
};

module.exports.buildPrompt = buildPrompt;
