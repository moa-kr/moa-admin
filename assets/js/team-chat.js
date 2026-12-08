/* 모아 어드민 — 💬 팀 채팅 (2026-12-08 v=112)
   부장님·코코·주디가 한 방에서 지시하고 답하는 화면. 나중에 다른 AI 에이전트(외부 API·웹훅)를
   더 붙일 수 있다.

   - 자료는 공개 정적 파일이 아니라 복지모아 서버(/api/admin/team-chat/*, admin_team_chat_* 표)에만 있고,
     로그인 토큰(또는 관리자 키)이 있어야 읽고 쓸 수 있다. app.js 가 넘겨준 요청 함수(request)를 쓴다.
   - 보내는 사람은 기본 ‘부장님’. 코코·주디로 바꿔 API 테스트도 할 수 있다.
   - 본문에 @코코 · @주디 · @전체 처럼 쓰면 멘션이 자동으로 붙는다(서버도 같은 규칙으로 다시 확인한다).
   - 외부 AI API 에이전트를 @이름 으로 부르면 서버가 그 API 를 불러 답을 말풍선으로 저장한다.
     키가 없으면 아무 것도 보내지 않고 ‘키를 넣으면 답한다’는 안내만 뜬다.
   - 10초 자동 새로고침을 끄고 ‘🔄 새로고침’으로만 받을 수도 있다(쓰는 중에는 건너뛴다). */
(function () {
  "use strict";

  const BASE = "/api/admin/team-chat";
  const POLL_MS = 10000;
  const STALE_MS = 15000;
  const MENTION_ALL = "all";
  const TYPE_LABEL = { user: "사람", pickle: "피클", external_api: "외부 AI", webhook: "웹훅" };

  let request = null;
  let destroyed = false;

  const root = () => document.getElementById("tc-root");
  const $ = (sel) => (root() ? root().querySelector(sel) : null);
  const $$ = (sel) => (root() ? Array.from(root().querySelectorAll(sel)) : []);

  const state = {
    loaded: false,
    loading: false,
    sending: false,
    error: "",
    agents: [],
    byId: {},
    messages: [],
    total: 0,
    sender: "boss",
    replyTo: null,
    auto: true,
    lastSync: "",
    pending: [],
    modal: null,
    pollTimer: 0
  };

  /* ───────── 유틸 ───────── */
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "";
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtShort(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "—";
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    if (diff >= 0 && diff < 60 * 1000) return "방금 전";
    if (diff >= 0 && diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}분 전`;
    if (d.toDateString() === now.toDateString()) return `오늘 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function dayKey(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "";
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function dayLabel(key) {
    if (!key) return "";
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const [y, m, d] = key.split("-");
    if (`${y}-${m}-${d}` === today) return "오늘";
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    const week = ["일", "월", "화", "수", "목", "금", "토"][date.getDay()] || "";
    return `${Number(m)}월 ${Number(d)}일 ${week}`;
  }
  function toast(message) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.remove("error");
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2600);
  }
  function toastError(message) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("error");
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 5600);
  }
  function setSync(text, tone) {
    const chip = $("#tc-sync");
    if (!chip) return;
    chip.textContent = text;
    chip.className = "tc-sync" + (tone ? ` is-${tone}` : "");
  }
  function showWarn(message) {
    const box = $("#tc-warn");
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }
  function agentOf(id) { return state.byId[String(id)] || null; }

  /* ───────── 서버 ───────── */
  function api(method, path, body) {
    if (!request) return Promise.resolve({ ok: false, error: "로그인하면 팀 채팅을 불러옵니다." });
    return request(path, {
      method,
      json: body !== undefined,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  }

  async function load(options) {
    const opts = options || {};
    if (!request || state.loading) return;
    state.loading = true;
    if (!opts.silent) setSync("불러오는 중…");
    const res = await api("GET", `${BASE}/messages?limit=200`);
    state.loading = false;
    if (destroyed) return;
    if (!res.ok) {
      if (!opts.silent) {
        state.error = res.error || "팀 채팅을 불러오지 못했습니다.";
        showWarn(state.error);
        setSync("불러오기 실패", "bad");
      }
      renderTimeline();
      return;
    }
    state.error = "";
    showWarn("");
    const data = res.data || {};
    state.agents = Array.isArray(data.agents) ? data.agents : [];
    state.byId = {};
    state.agents.forEach((agent) => { state.byId[agent.id] = agent; });
    state.messages = Array.isArray(data.messages) ? data.messages : [];
    state.total = Number(data.total) || state.messages.length;
    state.loaded = true;
    state.lastSync = data.serverTime || new Date().toISOString();
    // 보내는 사람이 사라졌으면 부장님으로 되돌린다.
    if (!state.byId[state.sender]) state.sender = (state.byId.boss ? "boss" : (state.agents[0] || {}).id) || "boss";
    setSync(`서버와 연결됨 · ${fmtShort(state.lastSync)}`, "ok");
    renderAll({ keepScroll: Boolean(opts.keepScroll) });
  }

  function detectMentions(content) {
    const text = String(content || "");
    const found = [];
    state.agents.forEach((agent) => {
      if (agent.type === "user") return;
      if (text.indexOf(`@${agent.name}`) !== -1 && found.indexOf(agent.id) === -1) found.push(agent.id);
    });
    if (text.indexOf("@전체") !== -1) found.push(MENTION_ALL);
    return found;
  }

  async function send() {
    const input = $("#tc-input");
    if (!input || state.sending) return;
    const content = input.value.replace(/\s+$/, "");
    if (!content.trim()) { input.focus(); toast("보낼 내용을 적어 주세요."); return; }
    const mentions = detectMentions(content);
    state.sending = true;
    const btn = $("#tc-send");
    if (btn) { btn.disabled = true; btn.textContent = "보내는 중…"; }
    const payload = { senderId: state.sender, content, mentions };
    if (state.replyTo) payload.replyTo = state.replyTo;
    const res = await api("POST", `${BASE}/messages`, payload);
    state.sending = false;
    if (btn) { btn.disabled = false; btn.textContent = "보내기"; }
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "메시지를 보내지 못했습니다."); return; }
    input.value = "";
    state.replyTo = null;
    renderReplyBar();
    await load({ silent: true });
    scrollBottom();
    // 외부 AI·웹훅 에이전트를 @이름 으로 불렀으면 서버에 호출을 맡긴다(키가 없으면 안내만).
    const targets = mentions.filter((id) => {
      if (id === MENTION_ALL) return false;
      const agent = agentOf(id);
      return agent && (agent.type === "external_api" || agent.type === "webhook");
    });
    targets.forEach((id) => invokeAgent(id, content));
    if (mentions.indexOf(MENTION_ALL) !== -1 && targets.length === 0) {
      toast("방에 올렸습니다. @전체 — 피클(코코·주디)은 피클 앱에서 이 방을 보고 답합니다.");
    }
  }

  async function invokeAgent(agentId, content) {
    const agent = agentOf(agentId);
    if (!agent) return;
    state.pending.push({ agentId, name: agent.name, emoji: agent.emoji });
    renderTimeline();
    scrollBottom();
    const history = state.messages.slice(-10).map((row) => ({ senderType: row.senderType, content: row.content }));
    const res = await api("POST", `${BASE}/invoke`, { agentId, content, history });
    state.pending = state.pending.filter((row) => row.agentId !== agentId);
    if (destroyed) return;
    if (!res.ok) {
      renderTimeline();
      toastError(res.error || `‘${agent.name}’ 호출에 실패했습니다.`);
      return;
    }
    const data = res.data || {};
    if (data.notice) {
      renderTimeline();
      toast(data.notice);
      if (!data.stored) return;
    }
    await load({ silent: true });
    scrollBottom();
  }

  async function deleteMessage(id) {
    const message = state.messages.find((row) => String(row.id) === String(id));
    const preview = message ? String(message.content || "").slice(0, 40) : "이 메시지";
    if (!window.confirm(`‘${preview}’ 메시지를 지울까요?\n지운 메시지는 되돌릴 수 없습니다.`)) return;
    const res = await api("DELETE", `${BASE}/messages/${encodeURIComponent(id)}`);
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "메시지를 지우지 못했습니다."); return; }
    state.messages = state.messages.filter((row) => String(row.id) !== String(id));
    state.total = Math.max(0, state.total - 1);
    toast("메시지를 지웠습니다.");
    renderTimeline();
  }

  async function clearRoom() {
    if (!window.confirm("이 방의 대화를 모두 지울까요?\n참여자(에이전트)는 그대로 남고, 대화만 사라집니다.")) return;
    const res = await api("DELETE", `${BASE}/messages?scope=all`);
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "방을 비우지 못했습니다."); return; }
    state.messages = [];
    state.total = 0;
    state.replyTo = null;
    toast("방을 비웠습니다.");
    renderAll({});
  }

  /* ───────── 에이전트 추가/수정 ───────── */
  function openModal(agent) {
    const box = $("#tc-modal");
    if (!box) return;
    state.modal = agent ? { mode: "edit", agent } : { mode: "create", agent: null };
    $("#tc-modal-title").textContent = agent ? `‘${agent.name}’ 수정` : "에이전트 추가";
    $("#tc-f-name").value = agent ? agent.name : "";
    $("#tc-f-emoji").value = agent ? agent.emoji : "";
    $("#tc-f-color").value = agent && /^#[0-9a-fA-F]{6}$/.test(agent.color) ? agent.color : "#2c5bf6";
    $("#tc-f-role").value = agent ? agent.role : "";
    const type = agent ? agent.type : "pickle";
    $("#tc-f-type").value = type === "user" ? "pickle" : type;
    $("#tc-f-provider").value = agent && agent.provider ? agent.provider : "";
    $("#tc-f-model").value = agent ? agent.model : "";
    $("#tc-f-endpoint").value = agent ? agent.endpoint : "";
    $("#tc-f-hook").value = agent && agent.type === "webhook" ? agent.endpoint : "";
    const keyField = $("#tc-f-key");
    keyField.value = "";
    keyField.placeholder = agent && agent.hasApiKey ? `저장된 키 ${agent.apiKeyMasked} · 바꾸려면 새 키 입력` : "sk-… (없으면 비워 두세요)";
    $("#tc-f-key-hint").textContent = agent && agent.hasApiKey
      ? "지금 저장된 키는 끝 4자리만 보입니다. 새 키를 넣으면 그 키로 바뀝니다."
      : "키는 서버에만 저장되고, 화면·응답에는 끝 4자리만 보입니다.";
    $("#tc-f-name").disabled = false;
    $("#tc-f-delete").hidden = !agent || type === "user";
    $("#tc-f-notice").textContent = agent && type === "user"
      ? "부장님(사람) 자리는 기본 참여자입니다. 옆 이름·역할은 고칠 수 있습니다."
      : "";
    syncModalFields();
    box.hidden = false;
    setTimeout(() => { const f = $("#tc-f-name"); if (f) f.focus(); }, 30);
  }

  function closeModal() {
    const box = $("#tc-modal");
    if (box) box.hidden = true;
    state.modal = null;
  }

  function syncModalFields() {
    const type = ($("#tc-f-type") || {}).value || "pickle";
    const external = $("#tc-f-external");
    const webhook = $("#tc-f-webhook");
    if (external) external.hidden = type !== "external_api";
    if (webhook) webhook.hidden = type !== "webhook";
    const endpointField = $("#tc-f-endpoint");
    if (endpointField && type === "webhook") endpointField.value = "";
  }

  async function saveAgent() {
    const name = String(($("#tc-f-name") || {}).value || "").trim();
    const role = String(($("#tc-f-role") || {}).value || "").trim();
    const emoji = String(($("#tc-f-emoji") || {}).value || "").trim();
    const color = String(($("#tc-f-color") || {}).value || "").trim();
    const type = String(($("#tc-f-type") || {}).value || "pickle");
    if (!name) { toastError("에이전트 이름을 적어 주세요."); const f = $("#tc-f-name"); if (f) f.focus(); return; }
    const body = { name, role, emoji, color, type };
    if (type === "external_api") {
      body.provider = String(($("#tc-f-provider") || {}).value || "");
      body.model = String(($("#tc-f-model") || {}).value || "").trim();
      body.endpoint = String(($("#tc-f-endpoint") || {}).value || "").trim();
      const key = String(($("#tc-f-key") || {}).value || "").trim();
      if (key) body.apiKey = key;
    } else if (type === "webhook") {
      body.endpoint = String(($("#tc-f-hook") || {}).value || "").trim();
    }
    const editing = state.modal && state.modal.mode === "edit" ? state.modal.agent : null;
    const btn = $("#tc-f-save");
    if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
    const res = editing
      ? await api("PATCH", `${BASE}/agents/${encodeURIComponent(editing.id)}`, body)
      : await api("POST", `${BASE}/agents`, body);
    if (btn) { btn.disabled = false; btn.textContent = "저장"; }
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "에이전트를 저장하지 못했습니다."); return; }
    closeModal();
    toast(editing ? "에이전트를 고쳤습니다." : `‘${name}’ 을 방에 더했습니다.`);
    await load({ silent: true });
  }

  async function deleteAgent() {
    const agent = state.modal && state.modal.agent;
    if (!agent) return;
    if (!window.confirm(`‘${agent.name}’ 을 방에서 지울까요?\n지난 대화는 그대로 남습니다.`)) return;
    const res = await api("DELETE", `${BASE}/agents/${encodeURIComponent(agent.id)}`);
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "에이전트를 지우지 못했습니다."); return; }
    closeModal();
    toast(`‘${agent.name}’ 을 지웠습니다. 지난 대화는 그대로 남습니다.`);
    await load({ silent: true });
  }

  /* ───────── 그리기 ───────── */
  function agentBadgesHtml() {
    return state.agents.map((agent) => {
      const typeLabel = TYPE_LABEL[agent.type] || "";
      const role = agent.role ? `<span class="tc-agent-role">${esc(agent.role)}</span>` : "";
      return `<button type="button" class="tc-agent${agent.type === "user" ? " is-user" : ""}" data-tc-agent="${esc(agent.id)}" title="${esc(agent.name)}${agent.role ? " · " + esc(agent.role) : ""}">`
        + `<span class="tc-dot" style="background:${esc(agent.color || "#e8eefc")}22">${esc(agent.emoji)}</span>`
        + `<span>${esc(agent.name)}</span>${role}`
        + (typeLabel ? `<span class="tc-type">${esc(typeLabel)}</span>` : "")
        + `</button>`;
    }).join("");
  }

  function mentionChipsHtml() {
    const chips = state.agents
      .filter((agent) => agent.type !== "user")
      .map((agent) => `<button type="button" class="tc-chip" data-tc-mention="${esc(agent.name)}">@${esc(agent.name)}</button>`);
    chips.push(`<button type="button" class="tc-chip is-all" data-tc-mention="전체">@전체</button>`);
    return chips.join("");
  }

  function senderOptionsHtml() {
    return state.agents.map((agent) => {
      const label = `${agent.emoji} ${agent.name}`;
      return `<option value="${esc(agent.id)}"${agent.id === state.sender ? " selected" : ""}>${esc(label)}</option>`;
    }).join("");
  }

  function highlightMentions(text) {
    let html = esc(text);
    const names = state.agents
      .filter((agent) => agent.type !== "user")
      .map((agent) => agent.name)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    names.push("전체");
    names.forEach((name) => {
      const token = `@${esc(name)}`;
      if (html.indexOf(token) === -1) return;
      html = html.split(token).join(`<span class="tc-at">${token}</span>`);
    });
    return html;
  }

  function replyPreview(row) {
    if (!row) return "";
    return String(row.content || "").replace(/\s+/g, " ").slice(0, 60);
  }

  function messageHtml(message, prev) {
    const agent = agentOf(message.senderId);
    const mine = message.senderType === "user" || message.senderId === "boss";
    const color = (agent && agent.color) || "#eef2fb";
    const reply = message.replyTo ? state.messages.find((row) => String(row.id) === String(message.replyTo)) : null;
    const via = message.meta && message.meta.via === "external_api"
      ? `<span class="tc-via">${esc(message.meta.provider || "API")}${message.meta.model ? " · " + esc(message.meta.model) : ""}</span>`
      : "";
    const quote = message.replyTo
      ? `<div class="tc-reply-quote">↪ ${reply ? esc(message.senderName) + "님이 답한 " + esc(replyPreview(reply)) : "지워진 메시지"}</div>`
      : "";
    return `<article class="tc-msg${mine ? " is-mine" : ""}" data-tc-msg="${esc(message.id)}">
      <div class="tc-avatar" style="background:${esc(color)}22" aria-hidden="true">${esc(message.senderEmoji || "💬")}</div>
      <div class="tc-wrap">
        <div class="tc-meta">
          <b class="tc-name">${esc(message.senderName)}</b>
          ${agent && agent.role ? `<span class="tc-role">${esc(agent.role)}</span>` : ""}
          <span class="tc-time" title="${esc(message.createdAt || "")}">${esc(fmtTime(message.createdAt))}</span>
          ${via}
        </div>
        <div class="tc-bubble">${highlightMentions(message.content)}</div>
        ${quote}
        <div class="tc-actions">
          <button type="button" data-tc-reply="${esc(message.id)}" title="이 메시지에 답글">↪ 답글</button>
          <button type="button" data-tc-del="${esc(message.id)}" title="이 메시지 지우기">🗑</button>
        </div>
      </div>
    </article>`;
  }

  function renderTimeline() {
    const list = $("#tc-timeline");
    if (!list) return;
    if (!state.loaded && !state.loading && !state.error) {
      list.innerHTML = `<p class="tc-empty">로그인하면 팀 채팅을 불러옵니다.<br>부장님·코코·주디가 한 방에서 지시하고 답합니다.</p>`;
      return;
    }
    if (!state.messages.length) {
      list.innerHTML = `<p class="tc-empty">아직 대화가 없습니다. 아래에서 <b>@코코</b> 처럼 부르며 첫 말을 걸어 보세요.<br>부장님이 지시하면 코코·주디가 이 방에 답을 남깁니다.</p>`;
      return;
    }
    let html = "";
    let lastDay = "";
    state.messages.forEach((message) => {
      const key = dayKey(message.createdAt);
      if (key && key !== lastDay) {
        html += `<div class="tc-day"><span>${esc(dayLabel(key))}</span></div>`;
        lastDay = key;
      }
      html += messageHtml(message);
    });
    state.pending.forEach((row) => {
      html += `<div class="tc-pending"><span>${esc(row.emoji || "💬")} ${esc(row.name)} 답하는 중</span><span class="tc-dots"><i></i><i></i><i></i></span></div>`;
    });
    list.innerHTML = html;
  }

  function renderReplyBar() {
    const bar = $("#tc-reply-bar");
    if (!bar) return;
    if (!state.replyTo) { bar.hidden = true; bar.innerHTML = ""; return; }
    const target = state.messages.find((row) => String(row.id) === String(state.replyTo));
    bar.innerHTML = `<span>↪ <b>${esc(target ? target.senderName : "메시지")}</b> 에 답글 · ${esc(replyPreview(target))}</span><button type="button" class="btn btn-xs btn-ghost" id="tc-reply-cancel">취소</button>`;
    bar.hidden = false;
  }

  function renderAll(options) {
    const opts = options || {};
    const bar = $("#tc-agents");
    if (bar) bar.innerHTML = agentBadgesHtml();
    const chips = $("#tc-mentions");
    if (chips) chips.innerHTML = mentionChipsHtml();
    const select = $("#tc-sender");
    if (select) {
      select.innerHTML = senderOptionsHtml();
      // 브라우저가 새로고침 뒤 select 값을 예전 값으로 되살릴 때가 있다 — 지금 보내는 사람(state.sender)으로 맞춘다.
      select.value = state.sender;
    }
    renderTimeline();
    scrollBottom(!opts.keepScroll);
  }

  function scrollBottom(force) {
    const list = $("#tc-timeline");
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 160;
    if (force === true || nearBottom) list.scrollTop = list.scrollHeight;
  }

  /* ───────── 입력 바인딩 ───────── */
  function insertMention(name) {
    const input = $("#tc-input");
    if (!input) return;
    const token = `@${name} `;
    const start = input.selectionStart === null || input.selectionStart === undefined ? input.value.length : input.selectionStart;
    const end = input.selectionEnd === null || input.selectionEnd === undefined ? input.value.length : input.selectionEnd;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    const caret = start + token.length;
    input.focus();
    try { input.setSelectionRange(caret, caret); } catch (err) { /* 무시 */ }
  }

  function bind() {
    const r = root();
    if (!r || r.__tcBound) return;
    r.__tcBound = true;

    r.addEventListener("click", (event) => {
      const agentBadge = event.target.closest("[data-tc-agent]");
      if (agentBadge) {
        const agent = agentOf(agentBadge.dataset.tcAgent);
        if (!agent) return;
        if (agent.type === "user") { toast("부장님 자리는 기본 참여자입니다. 고칠 수는 있지만 지울 수는 없습니다."); openModal(agent); return; }
        openModal(agent);
        return;
      }
      const chip = event.target.closest("[data-tc-mention]");
      if (chip) { insertMention(chip.dataset.tcMention); return; }
      const replyBtn = event.target.closest("[data-tc-reply]");
      if (replyBtn) {
        state.replyTo = Number(replyBtn.dataset.tcReply) || null;
        renderReplyBar();
        const input = $("#tc-input");
        if (input) input.focus();
        return;
      }
      const cancelReply = event.target.closest("#tc-reply-cancel");
      if (cancelReply) { state.replyTo = null; renderReplyBar(); return; }
      const delBtn = event.target.closest("[data-tc-del]");
      if (delBtn) { deleteMessage(delBtn.dataset.tcDel); return; }
      if (event.target.closest("#tc-send")) { send(); return; }
      if (event.target.closest("#tc-refresh")) {
        setSync("새로 읽는 중…");
        load({ keepScroll: true });
        return;
      }
      if (event.target.closest("#tc-agent-add")) { openModal(null); return; }
      if (event.target.closest("#tc-clear-room")) { clearRoom(); return; }
      if (event.target.closest("#tc-modal-close") || event.target.closest("#tc-f-cancel")) { closeModal(); return; }
      if (event.target.closest("#tc-f-save")) { saveAgent(); return; }
      if (event.target.closest("#tc-f-delete")) { deleteAgent(); return; }
    });

    r.addEventListener("change", (event) => {
      const el = event.target;
      if (el.id === "tc-auto") {
        state.auto = Boolean(el.checked);
        toast(state.auto ? "10초마다 새로고침합니다." : "자동 새로고침을 껐습니다 — 🔄 로 직접 받으세요.");
        return;
      }
      if (el.id === "tc-sender") { state.sender = el.value || "boss"; return; }
      if (el.id === "tc-f-type") { syncModalFields(); return; }
    });

    r.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.modal) { closeModal(); return; }
      if (event.target && event.target.id === "tc-input") {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          send();
        }
      }
      if (event.target && event.target.id === "tc-f-name" && event.key === "Enter") {
        event.preventDefault();
        saveAgent();
      }
    });
  }

  function startPolling() {
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(function tick() {
      if (destroyed) return;
      const panel = document.querySelector('[data-panel="team-chat"]');
      const input = $("#tc-input");
      const typing = input && String(input.value || "").trim().length > 0;
      if (request && state.auto && panel && !panel.hidden && document.visibilityState === "visible" && !typing && !state.sending && !state.modal) {
        load({ silent: true, keepScroll: true });
      }
      state.pollTimer = setTimeout(tick, POLL_MS);
    }, POLL_MS);
  }

  window.MOA_TEAM_CHAT = {
    init(options) {
      request = options && options.request ? options.request : null;
      bind();
      state.auto = true;
      renderAll({});
      setSync("로그인하면 불러옵니다");
      startPolling();
    },
    /* 탭을 열 때 — 처음이거나 15초 넘게 지났으면 서버에서 다시 읽는다. */
    async enter() {
      if (!request) return;
      const stale = !state.loaded || (Date.now() - Date.parse(state.lastSync || 0)) > STALE_MS;
      if (stale) await load({ keepScroll: state.loaded });
      else renderAll({ keepScroll: true });
    },
    /* 로그아웃·세션 만료 — 화면과 메모리에 있는 대화를 지운다. */
    clear() {
      state.loaded = false;
      state.loading = false;
      state.sending = false;
      state.agents = [];
      state.byId = {};
      state.messages = [];
      state.total = 0;
      state.pending = [];
      state.replyTo = null;
      state.lastSync = "";
      state.error = "";
      closeModal();
      const input = $("#tc-input");
      if (input) input.value = "";
      renderReplyBar();
      showWarn("");
      renderAll({});
      setSync("로그인하면 불러옵니다");
    },
    isLoaded() { return state.loaded; },
    /* 위쪽 ‘채팅 보내기’ 버튼 — 입력칸의 말을 방에 보낸다. */
    sendNow() {
      const input = $("#tc-input");
      if (input && String(input.value || "").trim()) { send(); return true; }
      toast("보낼 내용을 적어 주세요.");
      return false;
    },
    _debug: { state, load, send, openModal, saveAgent }
  };
})();
