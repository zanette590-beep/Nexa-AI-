// --- FIREBASE INITIALIZATION ---
const firebaseConfig = {
  apiKey: "AIzaSyB8HiVHB06Mg3gatXBRU4ccyf_wOEJhIfs",
  authDomain: "nexa-ai-users.firebaseapp.com",
  projectId: "nexa-ai-users",
  storageBucket: "nexa-ai-users.firebasestorage.app",
  messagingSenderId: "759430454615",
  appId: "1:759430454615:web:6ff42b7179514337453212"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const auth = firebase.auth();
const db = firebase.firestore();

const $ = (selector) => document.querySelector(selector);

const state = {
  chats: JSON.parse(localStorage.getItem("nexa_chats") || "[]"),
  activeId: null,
  busy: false
};

const messagesEl = $("#messages");
const input = $("#promptInput");
const welcome = $("#welcome");

function saveChats() {
  localStorage.setItem("nexa_chats", JSON.stringify(state.chats));
}

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function renderMarkdown(raw) {
  if (!raw) return "";
  const blocks = [];
  
  let safe = escapeHTML(raw).replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre><code>${code.trimEnd()}</code></pre>`);
    return `@@BLOCK${blocks.length - 1}@@`;
  });

  safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  safe = safe.replace(/`([^`\n]+)`/g, "<code>$1</code>");

  safe = safe.replace(/^###\s+(.*$)/gm, '<h3 style="margin: 14px 0 6px; font-size: 14.5px; font-weight: 600; color: var(--text);">$1</h3>');
  safe = safe.replace(/^##\s+(.*$)/gm, '<h2 style="margin: 16px 0 8px; font-size: 16px; font-weight: 600; color: var(--text);">$1</h2>');
  safe = safe.replace(/^#\s+(?!\d)(.*$)/gm, '<h1 style="margin: 18px 0 10px; font-size: 18px; font-weight: 700; color: var(--text);">$1</h1>');
  safe = safe.replace(/^\s*---\s*$/gm, '<hr style="border: none; border-top: 1px solid var(--line); margin: 12px 0;">');

  const lines = safe.split("\n");
  let inTable = false;
  let tableHTML = "";
  const processedLines = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (line.startsWith("|") && line.endsWith("|")) {
      if (line.includes("---")) continue;
      const cells = line.split("|").slice(1, -1).map(c => c.trim());
      if (!inTable) {
        tableHTML += '<div style="overflow-x:auto; margin: 12px 0;"><table style="width:100%; border-collapse:collapse; font-size:12.5px;"><thead><tr style="background:var(--panel2);">';
        cells.forEach(cell => { tableHTML += `<th style="border:1px solid var(--line); padding:7px 10px; text-align:left; font-weight:600;">${cell}</th>`; });
        tableHTML += '</tr></thead><tbody>';
        inTable = true;
      } else {
        tableHTML += '<tr style="border-bottom:1px solid var(--line);">';
        cells.forEach(cell => { tableHTML += `<td style="border:1px solid var(--line); padding:7px 10px;">${cell}</td>`; });
        tableHTML += '</tr>';
      }
    } else {
      if (inTable) {
        tableHTML += '</tbody></table></div>';
        processedLines.push(tableHTML);
        tableHTML = "";
        inTable = false;
      }
      processedLines.push(lines[i]);
    }
  }
  if (inTable) {
    tableHTML += '</tbody></table></div>';
    processedLines.push(tableHTML);
  }

  safe = processedLines.join("\n").replace(/@@BLOCK(\d+)@@/g, (_, index) => {
    return blocks[Number(index)] || "";
  });

  safe = safe.split(/\n{2,}/).map(part => {
    const trimmed = part.trim();
    if (trimmed.startsWith("<pre") || trimmed.startsWith("<div") || trimmed.startsWith("<h1") || trimmed.startsWith("<h2") || trimmed.startsWith("<h3") || trimmed.startsWith("<hr")) {
      return trimmed;
    }
    return `<p style="margin: 0 0 10px;">${part.replace(/\n/g, "<br>")}</p>`;
  }).join("");
  
  return safe;
}

function currentChat() {
  return state.chats.find(chat => chat.id === state.activeId);
}

function renderHistory() {
  const container = $("#chatHistory");
  if (!container) return;
  if (!state.chats.length) {
    container.innerHTML = '<p class="empty-history" style="padding-left: 8px;">Percakapan akan muncul di sini.</p>';
    return;
  }
  container.innerHTML = "";
  [...state.chats].reverse().forEach(chat => {
    const button = document.createElement("button");
    button.className = "history-item" + (chat.id === state.activeId ? " active" : "");
    button.textContent = chat.title;
    button.title = chat.title;
    button.addEventListener("click", () => openChat(chat.id));
    container.appendChild(button);
  });
}

function renderMessage(message) {
  if (!messagesEl) return;
  const article = document.createElement("article");
  article.className = `message ${message.role}`;
  const isUser = message.role === "user";
  
  const savedUser = JSON.parse(localStorage.getItem("nexa_logged_user"));
  const userInitial = savedUser ? savedUser.name.charAt(0).toUpperCase() : "G";
  const userLabel = savedUser ? savedUser.name : "Guest User";
  
  article.innerHTML = `
    <div class="message-avatar">${isUser ? userInitial : "N"}</div>
    <div class="message-content">
      <div class="message-role">${isUser ? escapeHTML(userLabel) : "Nexa"}</div>
      <div class="message-text">${renderMarkdown(message.content)}</div>
    </div>`;

  messagesEl.appendChild(article);
}

function openChat(id) {
  state.activeId = id;
  if (messagesEl) messagesEl.innerHTML = "";
  const chat = currentChat();
  if (chat) chat.messages.forEach(renderMessage);
  if (welcome) welcome.hidden = !!chat?.messages.length;
  renderHistory();
  closeSidebar();
  scrollToBottom();
}

function newChat() {
  state.activeId = null;
  if (messagesEl) messagesEl.innerHTML = "";
  if (welcome) welcome.hidden = false;
  if (input) input.value = "";
  if (input) input.focus();
  renderHistory();
  closeSidebar();
}

function scrollToBottom() {
  const conv = $("#conversation");
  if (conv) conv.scrollTop = conv.scrollHeight;
}

function showTyping() {
  if (!messagesEl) return;
  const node = document.createElement("article");
  node.className = "message assistant";
  node.id = "typingIndicator";
  node.innerHTML = `
    <div class="message-avatar">N</div>
    <div class="message-content">
      <div class="message-role">Nexa</div>
      <div class="typing-status" style="display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); font-style: italic;">
        <span>Nexa sedang mengetik</span>
        <div class="typing" style="margin: 0; padding: 0;"><i></i><i></i><i></i></div>
      </div>
    </div>`;
  messagesEl.appendChild(node);
  scrollToBottom();
}

function removeTyping() {
  $("#typingIndicator")?.remove();
}

function createChat(firstMessage) {
  const chat = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    title: firstMessage.trim().slice(0, 42) || "Percakapan baru",
    messages: [],
    updatedAt: Date.now()
  };
  state.chats.push(chat);
  state.activeId = chat.id;
  return chat;
}

async function askAI(chat) {
  const currentModelEl = document.getElementById("currentModelName");
  const selectedModelName = currentModelEl ? currentModelEl.textContent : "Nexa Pro";

  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ 
      messages: chat.messages,
      model: selectedModelName
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Server merespons ${response.status}`);
  }
  return data.reply;
}

async function sendMessage(text) {
  const value = text ? text.trim() : "";
  if (!value) return;
  if (state.busy) return;

  let chat = currentChat();
  if (!chat) chat = createChat(value);

  const newMessage = { role: "user", content: value };
  chat.messages.push(newMessage);
  chat.updatedAt = Date.now();
  if (welcome) welcome.hidden = true;
  renderMessage(newMessage);
  
  if (input) input.value = "";
  state.busy = true;
  
  const sendBtn = $("#sendBtn");
  if (sendBtn) sendBtn.disabled = true;
  
  showTyping();
  saveChats();
  renderHistory();

  try {
    const reply = await askAI(chat);
    chat.messages.push({ role: "assistant", content: reply });
    removeTyping();
    renderMessage(chat.messages[chat.messages.length - 1]);
  } catch (error) {
    removeTyping();
    chat.messages.push({ role: "assistant", content: "Nexa AI belum bisa memproses pesan. " + error.message });
    renderMessage(chat.messages[chat.messages.length - 1]);
  } finally {
    state.busy = false;
    if (sendBtn) sendBtn.disabled = false;
    saveChats();
    renderHistory();
    scrollToBottom();
  }
}

function closeSidebar() {
  $("#sidebar")?.classList.remove("open");
  $("#overlay")?.classList.remove("show");
}

const chatForm = $("#chatForm");
if (chatForm) {
  chatForm.addEventListener("submit", event => {
    event.preventDefault();
    if (input) sendMessage(input.value);
  });
}

$("#newChat")?.addEventListener("click", newChat);
$("#themeToggle")?.addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("nexa_theme", document.body.classList.contains("light") ? "light" : "dark");
});

// --- FITUR HAPUS SEMUA RIWAYAT CHAT (MODAL KUSTOM ESTETIK) ---
document.addEventListener("DOMContentLoaded", () => {
  const clearHistoryModal = document.getElementById("clearHistoryModal");
  const cancelClearBtn = document.getElementById("cancelClearBtn");
  const confirmClearBtn = document.getElementById("confirmClearBtn");

  document.getElementById("clearHistoryBtn")?.addEventListener("click", () => {
    if (clearHistoryModal) clearHistoryModal.classList.remove("hidden");
  });

  if (cancelClearBtn) {
    cancelClearBtn.addEventListener("click", () => {
      if (clearHistoryModal) clearHistoryModal.classList.add("hidden");
    });
  }

  if (confirmClearBtn) {
    confirmClearBtn.addEventListener("click", () => {
      state.chats = [];
      state.activeId = null;
      localStorage.removeItem("nexa_chats");
      location.reload();
    });
  }

  // Pengaturan Sidebar & Model Dropdown lainnya
  const sidebarEl = $("#sidebar");
  const customSidebarToggleBtn = $("#customSidebarToggleBtn");
  if (customSidebarToggleBtn && sidebarEl) {
    customSidebarToggleBtn.addEventListener("click", () => {
      sidebarEl.classList.toggle("collapsed");
    });
  }

  const modelSelectorBtn = $("#modelSelectorBtn");
  const modelDropdown = $("#modelDropdown");
  if (modelSelectorBtn && modelDropdown) {
    modelSelectorBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      modelDropdown.classList.toggle("hidden");
    });
    document.querySelectorAll(".model-option").forEach(option => {
      option.addEventListener("click", () => {
        const selectedModel = option.getAttribute("data-model");
        $("#currentModelName").textContent = selectedModel;
        modelDropdown.classList.add("hidden");
      });
    });
  }
});

window.addEventListener("load", () => {
  const splash = document.getElementById("splash-screen");
  if (splash) {
    setTimeout(() => {
      splash.classList.add("fade-out");
      setTimeout(() => splash.remove(), 850);
    }, 1500);
  }
});
