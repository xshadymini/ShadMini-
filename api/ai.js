// api/ai.js — Vercel Serverless Function
// Uses GitHub Models Inference API: https://models.inference.ai.azure.com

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

const ENDPOINT = "https://models.inference.ai.azure.com/chat/completions";

module.exports = async function handler(req, res) {
  // CORS (same-origin by default; safe defaults if you ever proxy)
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed. Use POST." });
    return;
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    res.status(500).json({ error: "GITHUB_TOKEN غير مضبوط في متغيرات البيئة." });
    return;
  }

  // Parse body (Vercel parses JSON automatically when content-type is set,
  // but we handle both cases for robustness).
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const { messages, model } = body;

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "حقل messages مطلوب ويجب أن يكون مصفوفة غير فارغة." });
    return;
  }
  if (!model || typeof model !== "string") {
    res.status(400).json({ error: "حقل model مطلوب." });
    return;
  }
  if (!ALLOWED_MODELS.includes(model)) {
    res.status(400).json({ error: `النموذج "${model}" غير مدعوم.` });
    return;
  }

  // Sanitize messages
  const cleanMessages = messages
    .filter(m => m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant" || m.role === "system"))
    .map(m => ({ role: m.role, content: m.content }));

  // o1 models do not accept "system" role; filter for safety
  const isO1 = model.startsWith("o1-");
  const finalMessages = isO1 ? cleanMessages.filter(m => m.role !== "system") : cleanMessages;

  // Build payload — o1 models have constraints (no temperature, etc.)
  const payload = { model, messages: finalMessages };
  if (!isO1) {
    payload.temperature = 0.7;
    payload.top_p = 1;
    payload.max_tokens = 2048;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    const upstream = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeout);

    const data = await upstream.json().catch(() => null);

    if (!upstream.ok || !data) {
      const msg = (data && (data.error?.message || data.message)) || `Upstream error ${upstream.status}`;
      res.status(500).json({ error: msg });
      return;
    }

    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      res.status(500).json({ error: "لم يتم استلام محتوى من النموذج." });
      return;
    }

    res.status(200).json({ result: content });
  } catch (err) {
    const msg = err && err.name === "AbortError"
      ? "انتهت مهلة الطلب."
      : (err.message || "فشل الاتصال بالنموذج.");
    res.status(500).json({ error: msg });
  }
};
