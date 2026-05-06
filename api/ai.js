/* ============================================================
   ShadMini AI — api/ai.js
   Netlify Serverless Function
   GitHub Models Inference API
   Endpoint (after redirect from netlify.toml): /api/ai
   Native: /.netlify/functions/ai
============================================================ */

"use strict";

// ----- Models allowed (must match script.js MODELS list) -----
const ALLOWED_MODELS = [
  "gpt-4o",
  "gpt-4o-mini",
  "o1-preview",
  "o1-mini",
  "Meta-Llama-3.1-405B-Instruct",
  "Meta-Llama-3.1-70B-Instruct",
  "Meta-Llama-3.1-8B-Instruct",
  "Mistral-large",
  "Mistral-large-2407",
  "Mistral-Nemo",
  "Mistral-small",
  "Cohere-command-r-plus",
  "Cohere-command-r",
  "AI21-Jamba-1.5-Large",
  "AI21-Jamba-1.5-Mini",
  "Phi-3.5-MoE-instruct",
  "Phi-3.5-mini-instruct",
  "Phi-3-medium-128k-instruct",
  "Phi-3-medium-4k-instruct"
];

// ----- GitHub Models Inference endpoint -----
const ENDPOINT = "https://models.inference.ai.azure.com/chat/completions";

// ----- Limits -----
const MAX_MESSAGES        = 40;        // protect from huge histories
const MAX_CHARS_PER_MSG   = 16000;     // ~ enough for long messages
const REQUEST_TIMEOUT_MS  = 25000;     // Netlify free tier hard limit ~ 26s
const DEFAULT_MAX_TOKENS  = 2048;
const DEFAULT_TEMPERATURE = 0.7;
const DEFAULT_TOP_P       = 1;

// ----- CORS / common headers -----
const CORS_HEADERS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control":                "no-store"
};

// ----- Helpers -----
function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    },
    body: JSON.stringify(payload)
  };
}

function preflight() {
  return { statusCode: 204, headers: CORS_HEADERS, body: "" };
}

function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const m of input) {
    if (!m || typeof m !== "object") continue;
    const role = m.role;
    const content = m.content;
    if (typeof content !== "string") continue;
    if (!["user", "assistant", "system"].includes(role)) continue;
    const trimmed = content.trim();
    if (!trimmed) continue;
    out.push({
      role,
      content: trimmed.slice(0, MAX_CHARS_PER_MSG)
    });
  }
  // Keep only the last MAX_MESSAGES to avoid oversized payloads
  return out.slice(-MAX_MESSAGES);
}

function buildPayload(model, messages) {
  const isO1 = model.startsWith("o1-");

  // o1 models: no system role, no temperature/top_p, use max_completion_tokens
  if (isO1) {
    const filtered = messages.filter(m => m.role !== "system");
    return {
      model,
      messages: filtered,
      max_completion_tokens: DEFAULT_MAX_TOKENS
    };
  }

  return {
    model,
    messages,
    temperature: DEFAULT_TEMPERATURE,
    top_p: DEFAULT_TOP_P,
    max_tokens: DEFAULT_MAX_TOKENS
  };
}

async function callUpstream(token, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type":  "application/json",
        "Accept":        "application/json",
        "Authorization": `Bearer `,
        "User-Agent":    "ShadMini-AI/1.0 (Netlify Function)"
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    let data = null;
    const text = await res.text();
    if (text) {
      try { data = JSON.parse(text); }
      catch { data = { raw: text }; }
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function extractUpstreamErrorMessage(status, data) {
  if (!data) return `Upstream error `;
  if (typeof data === "string") return data;
  if (data.error) {
    if (typeof data.error === "string") return `: `;
    if (data.error.message) return `: `;
  }
  if (data.message) return `: `;
  if (data.raw) return `: `;
  return `Upstream error `;
}

// ============================================================
// Netlify Function handler
// ============================================================
exports.handler = async (event) => {
  // 1) Preflight
  if (event.httpMethod === "OPTIONS") {
    return preflight();
  }

  // 2) Method check
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "الطريقة غير مسموحة. استخدم POST." });
  }

  // 3) Token check
  const token = process.env.GITHUB_TOKEN;
  if (!token || typeof token !== "string" || token.trim().length < 10) {
    return jsonResponse(500, {
      error: "GITHUB_TOKEN غير مضبوط في متغيرات البيئة على Netlify."
    });
  }

  // 4) Parse body
  let body;
  try {
    body = event.body ? JSON.parse(event.body) : {};
  } catch {
    return jsonResponse(400, { error: "صيغة JSON غير صالحة في جسم الطلب." });
  }

  const { messages, model } = body || {};

  // 5) Validate model
  if (!model || typeof model !== "string") {
    return jsonResponse(400, { error: "حقل model مطلوب ويجب أن يكون نصاً." });
  }
  if (!ALLOWED_MODELS.includes(model)) {
    return jsonResponse(400, {
      error: `النموذج "" غير مدعوم.`,
      allowed: ALLOWED_MODELS
    });
  }

  // 6) Validate & sanitize messages
  const cleanMessages = sanitizeMessages(messages);
  if (cleanMessages.length === 0) {
    return jsonResponse(400, {
      error: "حقل messages مطلوب ويجب أن يحتوي على رسالة واحدة على الأقل."
    });
  }

  // 7) Build payload
  const payload = buildPayload(model, cleanMessages);

  // 8) Call upstream
  let upstream;
  try {
    upstream = await callUpstream(token, payload);
  } catch (err) {
    if (err && err.name === "AbortError") {
      return jsonResponse(504, {
        error: "انتهت مهلة الطلب (تجاوز 25 ثانية). جرّب نموذجاً أصغر مثل gpt-4o-mini."
      });
    }
    return jsonResponse(502, {
      error: "فشل الاتصال بخدمة GitHub Models: " + (err && err.message ? err.message : "خطأ غير معروف")
    });
  }

  // 9) Handle upstream errors
  if (!upstream.ok) {
    const msg = extractUpstreamErrorMessage(upstream.status, upstream.data);

    if (upstream.status === 401 || upstream.status === 403) {
      return jsonResponse(500, { error: "التوكن غير صالح أو لا يملك صلاحية الوصول إلى GitHub Models. " + msg });
    }
    if (upstream.status === 404) {
      return jsonResponse(500, { error: `النموذج "" غير متاح حالياً على GitHub Models. ` + msg });
    }
    if (upstream.status === 429) {
      return jsonResponse(429, { error: "تجاوزت حد الاستخدام المجاني لـ GitHub Models. انتظر قليلاً أو جرّب نموذجاً أخف. " + msg });
    }
    return jsonResponse(500, { error: msg });
  }

  // 10) Extract content
  const data = upstream.data || {};
  const choice = Array.isArray(data.choices) ? data.choices[0] : null;
  const content = choice && choice.message && typeof choice.message.content === "string"
    ? choice.message.content
    : "";

  if (!content.trim()) {
    return jsonResponse(500, { error: "لم يتم استلام محتوى نصي من النموذج." });
  }

  // 11) Success
  return jsonResponse(200, {
    result: content,
    model,
    finish_reason: choice?.finish_reason || null,
    usage: data.usage || null
  });
};
