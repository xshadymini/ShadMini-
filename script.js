/* ============================================================
   ShadMini AI — script.js
   Vanilla JS only. Uses marked.js + Lucide icons (CDN).
============================================================ */

// ----- Models list (must match api/ai.js) -----
const MODELS = [
  { id: "gpt-4o",                          label: "GPT-4o" },
  { id: "gpt-4o-mini",                     label: "GPT-4o mini" },
  { id: "o1-preview",                      label: "o1-preview" },
  { id: "o1-mini",                         label: "o1-mini" },
  { id: "Meta-Llama-3.1-405B-Instruct",    label: "Llama 3.1 405B" },
  { id: "Meta-Llama-3.1-70B-Instruct",     label: "Llama 3.1 70B" },
  { id: "Meta-Llama-3.1-8B-Instruct",      label: "Llama 3.1 8B" },
  { id: "Mistral-large",                   label: "Mistral Large" },
  { id: "Mistral-large-2407",              label: "Mistral Large 2407" },
  { id: "Mistral-Nemo",                    label: "Mistral Nemo" },
  { id: "Mistral-small",                   label: "Mistral Small" },
  { id: "Cohere-command-r-plus",           label: "Cohere Command R+" },
  { id: "Cohere-command-r",                label: "Cohere Command R" },
  { id: "AI21-Jamba-1.5-Large",            label: "AI21 Jamba 1.5 Large" },
  { id: "AI21-Jamba-1.5-Mini",             label: "AI21 Jamba 1.5 Mini" },
  { id: "Phi-3.5-MoE-instruct",            label: "Phi 3.5 MoE" },
  { id: "Phi-3.5-mini-instruct",           label: "Phi 3.5 mini" },
  { id: "Phi-3-medium-128k-instruct",      label: "Phi 3 medium 128k" },
  { id: "Phi-3-medium-4k-instruct",        label: "Phi 3 medium 4k" }
];

// ----- State -----
const STORAGE_KEY = "shadmini_chats_v1";
const THEME_KEY   = "shadmini_theme";
const MODEL_KEY   = "shadmini_model";

let state = {
  chats: [],          // [{ id, title, messages: [{role, content}], createdAt }]
  activeId: null,
  isTyping: false,
  stopRequested: false,
  controller: null
};

// ----- DOM refs -----
const $ = (sel) => document.querySelector(sel);
const els = {};

document.addEventListener("DOMContentLoaded", init);

function init() {
  els.app          = $("#app");
  els.sidebar      = $("#sidebar");
  els.overlay      = $("#overlay");
  els.hamburger    = $("#hamburgerBtn");
  els.newChatBtn   = $("#newChatBtn");
  els.chatsList    = $("#chatsList");
  els.themeToggle  = $("#themeToggle");
  els.themeIcon    = $("#themeIcon");
  els.themeLabel   = $("#themeLabel");
  els.modelSelect  = $("#modelSelect");
  els.messages     = $("#messages");
  els.userInput    = $("#userInput");
  els.sendBtn      = $("#sendBtn");
  els.stopBtn      = $("#stopBtn");

  loadTheme();
  populateModels();
  loadChats();

  if (state.chats.length === 0) {
    createNewChat(false);
  } else {
    state.activeId = state.chats[0].id;
  }
  renderChatsList();
  renderMessages();

  bindEvents();

  if (window.lucide) lucide.createIcons();
}

// ===== Theme =====
function loadTheme() {
  const saved = localStorage.getItem(THEME_KEY) || "light";
  applyTheme(saved);
}
function applyTheme(mode) {
  document.body.classList.toggle("dark", mode === "dark");
  els.themeIcon.textContent  = mode === "dark" ? "☀️" : "🌙";
  els.themeLabel.textContent = mode === "dark" ? "الوضع الفاتح" : "الوضع الداكن";
  localStorage.setItem(THEME_KEY, mode);
}

// ===== Models =====
function populateModels() {
  const saved = localStorage.getItem(MODEL_KEY) || MODELS[0].id;
  els.modelSelect.innerHTML = "";
  MODELS.forEach(m => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label;
    if (m.id === saved) opt.selected = true;
    els.modelSelect.appendChild(opt);
  });
}

// ===== Chats persistence =====
function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      state.chats    = data.chats    || [];
      state.activeId = data.activeId || null;
    }
  } catch (e) {
    console.warn("Failed to load chats:", e);
    state.chats = [];
  }
}
function saveChats() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    chats: state.chats,
    activeId: state.activeId
  }));
}

function createNewChat(persist = true) {
  const id = "c_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
  const chat = {
    id,
    title: "محادثة جديدة",
    messages: [],
    createdAt: Date.now()
  };
  state.chats.unshift(chat);
  state.activeId = id;
  if (persist) {
    saveChats();
    renderChatsList();
    renderMessages();
  }
}
function getActiveChat() {
  return state.chats.find(c => c.id === state.activeId);
}
function switchChat(id) {
  state.activeId = id;
  saveChats();
  renderChatsList();
  renderMessages();
  closeSidebarOnMobile();
}
function deleteChat(id) {
  if (!confirm("هل تريد حذف هذه المحادثة؟")) return;
  state.chats = state.chats.filter(c => c.id !== id);
  if (state.activeId === id) {
    state.activeId = state.chats[0]?.id || null;
    if (!state.activeId) createNewChat(false);
  }
  saveChats();
  renderChatsList();
  renderMessages();
}
function renameChat(id, newTitle) {
  const chat = state.chats.find(c => c.id === id);
  if (!chat) return;
  chat.title = (newTitle || "").trim() || chat.title;
  saveChats();
  renderChatsList();
}

// ===== Render: chats list =====
function renderChatsList() {
  els.chatsList.innerHTML = "";
  state.chats.forEach(chat => {
    const item = document.createElement("div");
    item.className = "chat-item" + (chat.id === state.activeId ? " active" : "");
    item.dataset.id = chat.id;

    const titleEl = document.createElement("span");
    titleEl.className = "title-text";
    titleEl.textContent = chat.title;

    const delBtn = document.createElement("button");
    delBtn.className = "chat-delete";
    delBtn.innerHTML = '<i data-lucide="trash-2"></i>';
    delBtn.title = "حذف";

    item.appendChild(titleEl);
    item.appendChild(delBtn);
    els.chatsList.appendChild(item);

    item.addEventListener("click", (e) => {
      if (e.target.closest(".chat-delete")) return;
      if (e.target.classList.contains("title-edit")) return;
      switchChat(chat.id);
    });
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteChat(chat.id);
    });
    titleEl.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      const input = document.createElement("input");
      input.type = "text";
      input.value = chat.title;
      input.className = "title-edit";
      titleEl.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        renameChat(chat.id, input.value);
      };
      input.addEventListener("blur", commit);
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter")  { ev.preventDefault(); input.blur(); }
        if (ev.key === "Escape") { renderChatsList(); }
      });
    });
  });

  if (window.lucide) lucide.createIcons();
}

// ===== Render: messages =====
function renderMessages() {
  els.messages.innerHTML = "";
  const chat = getActiveChat();
  if (!chat || chat.messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `
      <h2>أهلاً بك في ShadMini AI</h2>
      <p>اختر نموذجاً وابدأ المحادثة...</p>
    `;
    els.messages.appendChild(empty);
    return;
  }
  chat.messages.forEach((m, idx) => {
    appendBubble(m.role, m.content, { animate: false, isLastAi: m.role === "assistant" && idx === chat.messages.length - 1 });
  });
  scrollToBottom();
}

function appendBubble(role, content, opts = {}) {
  const wrap = document.createElement("div");
  wrap.className = "bubble " + (role === "user" ? "user" : "ai");
  if (role === "assistant") {
    wrap.innerHTML = renderMarkdown(content);
  } else {
    wrap.textContent = content;
  }
  els.messages.appendChild(wrap);

  if (role === "assistant") {
    const actions = buildAiActions();
    els.messages.appendChild(actions);
  }

  if (window.lucide) lucide.createIcons();
  scrollToBottom();
  return wrap;
}

function buildAiActions() {
  const actions = document.createElement("div");
  actions.className = "msg-actions";
  actions.innerHTML = `
    <button class="msg-action-btn" data-action="copy">
      <i data-lucide="copy"></i><span>نسخ</span>
    </button>
    <button class="msg-action-btn" data-action="regen">
      <i data-lucide="refresh-cw"></i><span>إعادة</span>
    </button>
  `;
  actions.querySelector('[data-action="copy"]').addEventListener("click", () => {
    const prevBubble = actions.previousElementSibling;
    if (prevBubble) {
      const text = prevBubble.innerText;
      navigator.clipboard.writeText(text).then(() => {
        flashButton(actions.querySelector('[data-action="copy"]'), "تم النسخ");
      });
    }
  });
  actions.querySelector('[data-action="regen"]').addEventListener("click", () => {
    regenerateLast();
  });
  return actions;
}
function flashButton(btn, text) {
  const span = btn.querySelector("span");
  const old = span.textContent;
  span.textContent = text;
  setTimeout(() => { span.textContent = old; }, 1200);
}

function renderMarkdown(text) {
  if (window.marked) {
    try {
      return window.marked.parse(text, { breaks: true, gfm: true });
    } catch { /* ignore */ }
  }
  return escapeHtml(text).replace(/\n/g, "<br>");
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}
function scrollToBottom() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

// ===== Sending =====
async function sendMessage() {
  const text = els.userInput.value.trim();
  if (!text || state.isTyping) return;

  const chat = getActiveChat();
  if (!chat) return;

  // Title from first user message
  if (chat.messages.length === 0) {
    chat.title = text.slice(0, 36) + (text.length > 36 ? "…" : "");
  }

  chat.messages.push({ role: "user", content: text });
  els.userInput.value = "";
  autoResize();
  saveChats();
  renderChatsList();

  // Remove empty-state if present
  const empty = els.messages.querySelector(".empty-state");
  if (empty) empty.remove();

  appendBubble("user", text);

  // Typing indicator
  const typing = document.createElement("div");
  typing.className = "typing";
  typing.innerHTML = "<span></span><span></span><span></span>";
  els.messages.appendChild(typing);
  scrollToBottom();

  state.isTyping = true;
  toggleSendStop(true);

  try {
    const model = els.modelSelect.value;
    localStorage.setItem(MODEL_KEY, model);

    state.controller = new AbortController();
    const res = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: chat.messages.map(m => ({ role: m.role, content: m.content })),
        model
      }),
      signal: state.controller.signal
    });

    typing.remove();

    if (!res.ok) {
      const err = await safeJson(res);
      throw new Error(err.error || ("HTTP " + res.status));
    }
    const data = await res.json();
    const reply = (data.result || "").trim();

    await typeOutReply(reply);

    chat.messages.push({ role: "assistant", content: reply });
    saveChats();
    renderChatsList();
  } catch (err) {
    if (typing.parentNode) typing.remove();
    const msg = (err && err.name === "AbortError")
      ? "تم إيقاف الطلب."
      : ("⚠️ خطأ: " + (err.message || "فشل الاتصال"));
    appendBubble("assistant", msg);
    chat.messages.push({ role: "assistant", content: msg });
    saveChats();
  } finally {
    state.isTyping = false;
    state.stopRequested = false;
    state.controller = null;
    toggleSendStop(false);
  }
}

function safeJson(res) {
  return res.json().catch(() => ({}));
}

// Typing effect: 18ms per word
async function typeOutReply(fullText) {
  const bubble = document.createElement("div");
  bubble.className = "bubble ai";
  els.messages.appendChild(bubble);
  scrollToBottom();

  const tokens = fullText.split(/(\s+)/); // keep whitespace
  let acc = "";
  for (let i = 0; i < tokens.length; i++) {
    if (state.stopRequested) {
      acc = fullText.slice(0, acc.length); // keep what we have
      break;
    }
    acc += tokens[i];
    bubble.innerHTML = renderMarkdown(acc);
    scrollToBottom();
    if (tokens[i].trim()) {
      await sleep(18);
    }
  }
  // Final render with full markdown
  bubble.innerHTML = renderMarkdown(state.stopRequested ? acc : fullText);

  // Append actions
  const actions = buildAiActions();
  els.messages.appendChild(actions);
  if (window.lucide) lucide.createIcons();
  scrollToBottom();
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function toggleSendStop(typing) {
  els.stopBtn.hidden = !typing;
  els.sendBtn.disabled = typing;
}
function stopTyping() {
  state.stopRequested = true;
  if (state.controller) {
    try { state.controller.abort(); } catch {}
  }
}

function regenerateLast() {
  const chat = getActiveChat();
  if (!chat || chat.messages.length === 0) return;
  // Remove last assistant
  if (chat.messages[chat.messages.length - 1].role === "assistant") {
    chat.messages.pop();
  }
  // Last user message becomes the prompt to resend
  const lastUser = [...chat.messages].reverse().find(m => m.role === "user");
  if (!lastUser) return;
  // Remove that last user too (it will be re-added)
  const idx = chat.messages.lastIndexOf(lastUser);
  chat.messages.splice(idx, 1);
  saveChats();
  renderMessages();
  els.userInput.value = lastUser.content;
  sendMessage();
}

// ===== Composer =====
function autoResize() {
  els.userInput.style.height = "auto";
  els.userInput.style.height = Math.min(els.userInput.scrollHeight, 200) + "px";
}

// ===== Mobile sidebar =====
function openSidebar()  { els.sidebar.classList.add("open");    els.overlay.classList.add("active"); }
function closeSidebarOnMobile() {
  if (window.matchMedia("(max-width: 768px)").matches) {
    els.sidebar.classList.remove("open");
    els.overlay.classList.remove("active");
  }
}

// ===== Events =====
function bindEvents() {
  els.newChatBtn.addEventListener("click", () => {
    createNewChat(true);
    closeSidebarOnMobile();
  });

  els.themeToggle.addEventListener("click", () => {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    applyTheme(next);
  });

  els.modelSelect.addEventListener("change", () => {
    localStorage.setItem(MODEL_KEY, els.modelSelect.value);
  });

  els.sendBtn.addEventListener("click", sendMessage);
  els.stopBtn.addEventListener("click", stopTyping);

  els.userInput.addEventListener("input", autoResize);
  els.userInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  els.hamburger.addEventListener("click", openSidebar);
  els.overlay.addEventListener("click", closeSidebarOnMobile);
}
