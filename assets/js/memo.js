/* 모아 어드민 — 📝 메모장 (2026-12-08 v=109 · 답변 칸 펼치기 2026-12-09 v=117 · 새 메모에 deviceId 2026-12-09 v=121)
   회사 PC(노션이 막혀 있음)에서 여조원 님이 붙여넣는 작업 지시·메모를 모아 어드민과 주디(AI)가
   같은 곳에서 주고받는다.

   - 자료는 공개 정적 파일이 아니라 복지모아 서버(/api/admin/memos, admin_memos 표)에만 있고,
     로그인 토큰(또는 관리자 키)이 있어야 읽고 쓸 수 있다. app.js 가 넘겨준 요청 함수를 쓴다.
   - 새 메모: 제목 + 큰 본문 입력칸 → [저장] 또는 Ctrl(⌘)+Enter.
   - 목록: 제목·상태 배지(대기 중/처리 완료)·작성/수정 시각·본문 미리보기. 누르면 전체 본문이 펼쳐지고
     그 자리에서 수정·상태 전환·삭제·복사, 그리고 「🤖 주디 메모/답변」을 남길 수 있다.
   - 45초마다 조용히 다시 읽어, 주디가 남긴 답변이 화면에 나타나게 한다(수정 중·답변 타이핑 중에는 건너뛴다).
   - 「🤖 주디 메모/답변」 칸과 본문은 내용 길이만큼 자동으로 펼쳐진다(v=117) —
     고정 높이 안에서 스크롤하지 않고 한눈에 다 읽힌다. */
(function () {
  "use strict";

  const PATH = "/api/admin/memos";
  const POLL_MS = 45000;
  const PREVIEW_MAX = 220;
  const STATUS_LABEL = { pending: "대기 중", done: "처리 완료" };

  let request = null;
  let destroyed = false;

  const root = () => document.getElementById("memo-root");
  const $ = (sel) => (root() ? root().querySelector(sel) : null);
  const $$ = (sel) => (root() ? Array.from(root().querySelectorAll(sel)) : []);

  const state = {
    loaded: false,
    loading: false,
    saving: false,
    error: "",
    memos: [],
    counts: { pending: 0, done: 0, total: 0 },
    filter: "all",
    expanded: {},
    editing: {},
    lastSync: "",
    pollTimer: 0
  };

  /* ───────── 유틸 ───────── */
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtDot(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "—";
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
    toast._t = setTimeout(() => { el.hidden = true; }, 5200);
  }
  function preview(content) {
    const text = String(content || "").replace(/\s+$/, "");
    if (!text) return "";
    return text.length > PREVIEW_MAX ? text.slice(0, PREVIEW_MAX) + "…" : text;
  }
  function sortedMemos() {
    return state.memos.slice().sort((a, b) => {
      const at = Date.parse(b.updatedAt || b.createdAt || 0) || 0;
      const bt = Date.parse(a.updatedAt || a.createdAt || 0) || 0;
      if (at !== bt) return at - bt;
      return (b.id || 0) - (a.id || 0);
    });
  }
  function visibleMemos() {
    const list = sortedMemos();
    return state.filter === "all" ? list : list.filter((memo) => memo.status === state.filter);
  }
  function findMemo(id) {
    return state.memos.find((memo) => String(memo.id) === String(id)) || null;
  }

  /* 이 기기의 이름(v=121) — 💬 팀 채팅과 같은 값(device-id.js)을 새 메모와 함께 보낸다.
     서버는 이 이름으로 ‘보낸 기기’를 가려내, 내가 쓴 메모의 알림이 내 폰에 또 울리지 않게 한다. */
  function deviceId() {
    if (window.MOA_DEVICE_ID && typeof window.MOA_DEVICE_ID.get === "function") return window.MOA_DEVICE_ID.get();
    try { return localStorage.getItem("moa-admin.tcDevice") || ""; } catch (err) { return ""; }
  }

  /* ───────── 답변 칸 자동 펼치기 (2026-12-09 v=117) ─────────
     내용만큼 높이를 잡아 내부 스크롤 없이 전부 보이게 한다. 화면이 숨어 있으면
     scrollHeight 가 0 이므로 그때는 건드리지 않고, 탭을 열 때(enter) 다시 맞춘다. */
  function fitTextarea(el) {
    if (!el) return;
    el.style.height = "auto";
    const height = el.scrollHeight;
    if (!height) return;
    el.style.height = `${height + 2}px`;
  }
  function fitReplies() {
    $$(".memo-reply-input, .memo-edit-content").forEach(fitTextarea);
  }
  function replyFocused() {
    const el = document.activeElement;
    return Boolean(el && el.hasAttribute && el.hasAttribute("data-memo-reply-input"));
  }
  function setSync(text, tone) {
    const chip = $("#memo-sync");
    if (!chip) return;
    chip.textContent = text;
    chip.className = "memo-sync" + (tone ? ` is-${tone}` : "");
  }
  function showWarn(message) {
    const box = $("#memo-warn");
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }

  /* ───────── 서버 ───────── */
  function api(method, path, body) {
    if (!request) return Promise.resolve({ ok: false, error: "로그인하면 메모를 불러옵니다." });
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
    const res = await api("GET", `${PATH}?status=all`);
    state.loading = false;
    if (destroyed) return;
    if (!res.ok) {
      state.error = res.error || "메모를 불러오지 못했습니다.";
      showWarn(state.error);
      setSync("불러오기 실패", "bad");
      renderList();
      return;
    }
    state.error = "";
    showWarn("");
    const data = res.data || {};
    state.memos = Array.isArray(data.memos) ? data.memos : [];
    state.counts = data.counts || { pending: 0, done: 0, total: 0 };
    state.loaded = true;
    state.lastSync = data.serverTime || new Date().toISOString();
    setSync(`서버와 연결됨 · ${fmtShort(state.lastSync)} 저장`, "ok");
    // 지워진 메모의 펼침·수정 상태는 함께 정리한다.
    Object.keys(state.expanded).forEach((id) => { if (!findMemo(id)) delete state.expanded[id]; });
    Object.keys(state.editing).forEach((id) => { if (!findMemo(id)) delete state.editing[id]; });
    renderList();
  }

  async function createMemo() {
    const titleEl = $("#memo-title");
    const contentEl = $("#memo-content");
    const statusEl = $("#memo-status");
    if (!titleEl || !contentEl) return false;
    const title = titleEl.value.trim();
    const content = contentEl.value.replace(/\s+$/, "");
    if (!title && !content.trim()) {
      toastError("제목이나 내용 중 하나는 적어 주세요.");
      contentEl.focus();
      return false;
    }
    if (state.saving) return false;
    state.saving = true;
    const btn = $("#memo-save");
    if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
    const payload = { title, content, status: statusEl ? statusEl.value : "pending" };
    const ownDevice = deviceId();
    if (ownDevice) payload.deviceId = ownDevice;
    const res = await api("POST", PATH, payload);
    state.saving = false;
    if (btn) { btn.disabled = false; btn.textContent = "저장"; }
    if (destroyed) return false;
    if (!res.ok) {
      toastError(res.error || "메모를 저장하지 못했습니다.");
      return false;
    }
    titleEl.value = "";
    contentEl.value = "";
    if (statusEl) statusEl.value = "pending";
    const memo = res.data && res.data.memo;
    if (memo) {
      state.expanded[String(memo.id)] = false;
      toast("메모를 저장했습니다. 주디가 확인하면 답변을 남깁니다.");
    }
    await load({ silent: true });
    return true;
  }

  async function patchMemo(id, patch, options) {
    const opts = options || {};
    const res = await api("PUT", `${PATH}/${encodeURIComponent(id)}`, patch);
    if (destroyed) return false;
    if (!res.ok) {
      toastError(res.error || "메모를 고치지 못했습니다.");
      return false;
    }
    const memo = res.data && res.data.memo;
    if (memo) {
      const index = state.memos.findIndex((row) => String(row.id) === String(memo.id));
      if (index >= 0) state.memos[index] = memo; else state.memos.unshift(memo);
      reCount();
    }
    if (opts.toast !== false) toast(opts.message || "저장했습니다.");
    renderList();
    return true;
  }

  async function deleteMemo(id) {
    const memo = findMemo(id);
    const label = memo ? `‘${memo.title || "(제목 없음)"}’` : "이 메모";
    if (!window.confirm(`${label} 메모를 완전히 지울까요?\n지운 메모는 되돌릴 수 없습니다.`)) return;
    const res = await api("DELETE", `${PATH}/${encodeURIComponent(id)}`);
    if (destroyed) return;
    if (!res.ok) {
      toastError(res.error || "메모를 삭제하지 못했습니다.");
      return;
    }
    state.memos = state.memos.filter((row) => String(row.id) !== String(id));
    delete state.expanded[String(id)];
    delete state.editing[String(id)];
    const done = Number(state.counts.total) - 1;
    state.counts.total = done > 0 ? done : 0;
    reCount();
    toast("메모를 삭제했습니다.");
    renderList();
  }

  function reCount() {
    const counts = { pending: 0, done: 0, total: state.memos.length };
    state.memos.forEach((memo) => { if (memo.status === "done") counts.done += 1; else counts.pending += 1; });
    state.counts = counts;
  }

  async function saveEdit(id) {
    const draft = state.editing[String(id)];
    if (!draft) return false;
    const memo = findMemo(id);
    if (!memo) return false;
    const patch = {};
    const title = String(draft.title || "").trim();
    const content = String(draft.content || "").replace(/\s+$/, "");
    if (!title && !content.trim()) {
      toastError("제목이나 내용 중 하나는 적어 주세요.");
      return false;
    }
    if (title !== memo.title) patch.title = title || (content.split("\n").find((line) => line.trim()) || "").slice(0, 60);
    if (content !== memo.content) patch.content = content;
    if (!Object.keys(patch).length) {
      delete state.editing[String(id)];
      renderList();
      toast("바뀐 내용이 없습니다.");
      return true;
    }
    const saved = await patchMemo(id, patch, { message: "메모를 고쳤습니다." });
    if (saved) { delete state.editing[String(id)]; renderList(); }
    return saved;
  }

  async function saveReply(id) {
    const field = $(`[data-memo-reply-input][data-id="${id}"]`);
    if (!field) return false;
    const memo = findMemo(id);
    const reply = field.value.replace(/\s+$/, "");
    if (memo && reply === memo.reply) { toast("바뀐 답변이 없습니다."); return true; }
    const saved = await patchMemo(id, { reply }, { message: "🤖 주디 메모/답변을 저장했습니다." });
    return saved;
  }

  async function toggleStatus(id) {
    const memo = findMemo(id);
    if (!memo) return;
    const next = memo.status === "done" ? "pending" : "done";
    await patchMemo(id, { status: next }, {
      message: next === "done" ? "처리 완료로 바꿨습니다." : "다시 ‘대기 중’으로 되돌렸습니다."
    });
  }

  async function copyMemo(id) {
    const memo = findMemo(id);
    if (!memo) return;
    try {
      await navigator.clipboard.writeText(memo.content || "");
      toast("본문을 복사했습니다.");
    } catch (err) {
      toastError("복사하지 못했습니다. 본문을 직접 선택해 주세요.");
    }
  }

  /* ───────── 그리기 ───────── */
  function chipsHtml() {
    const counts = state.counts || {};
    const chip = (key, label, count) =>
      `<button type="button" class="memo-chip${state.filter === key ? " is-active" : ""}" data-memo-filter="${key}">${label} <b>${Number(count) || 0}</b></button>`;
    return `${chip("all", "전체", counts.total)}${chip("pending", "대기 중", counts.pending)}${chip("done", "처리 완료", counts.done)}`;
  }

  function memoItemHtml(memo) {
    const id = String(memo.id);
    const open = Boolean(state.expanded[id]);
    const editing = state.editing[id];
    const badge = memo.status === "done" ? "done" : "pending";
    const edited = memo.updatedAt && memo.createdAt && memo.updatedAt !== memo.createdAt;
    const meta = `작성 ${fmtShort(memo.createdAt)}` + (edited ? ` · 수정 ${fmtShort(memo.updatedAt)}` : "");
    const head = `
      <div class="memo-item-head">
        <span class="memo-badge ${badge}">${esc(memo.statusLabel || STATUS_LABEL[badge])}</span>
        <button type="button" class="memo-item-title" data-memo-toggle data-id="${esc(id)}" title="눌러서 본문 전체 보기">${esc(memo.title || "(제목 없음)")}</button>
        <span class="memo-item-meta" title="${esc(fmtDot(memo.createdAt))} 작성 · ${esc(fmtDot(memo.updatedAt))} 수정">${esc(meta)}</span>
      </div>`;
    const previewHtml = !open && memo.content
      ? `<div class="memo-preview">${esc(preview(memo.content))}</div>`
      : "";
    const replyPreview = !open && memo.reply
      ? `<div class="memo-reply-preview"><span>🤖</span> ${esc(preview(memo.reply))}</div>`
      : "";
    const actions = `
      <div class="memo-item-actions">
        <button type="button" class="btn btn-xs btn-ghost" data-memo-toggle data-id="${esc(id)}">${open ? "▲ 접기" : "▼ 전체 보기"}</button>
        <button type="button" class="btn btn-xs ${memo.status === "done" ? "btn-ghost" : "btn-memo-done"}" data-memo-status data-id="${esc(id)}">${memo.status === "done" ? "↩ 대기 중으로" : "✅ 처리 완료"}</button>
        ${open ? `<button type="button" class="btn btn-xs btn-ghost" data-memo-edit data-id="${esc(id)}">✏️ 수정</button>` : ""}
        <button type="button" class="btn btn-xs btn-ghost" data-memo-copy data-id="${esc(id)}">📋 본문 복사</button>
        <button type="button" class="btn btn-xs btn-danger" data-memo-delete data-id="${esc(id)}">🗑 삭제</button>
      </div>`;
    if (!open) return `<article class="memo-item is-${badge}" data-memo-item="${esc(id)}">${head}${previewHtml}${replyPreview}${actions}</article>`;

    const body = editing
      ? `
        <div class="memo-edit">
          <label class="memo-edit-label">제목
            <input type="text" class="memo-edit-title" data-memo-edit-title data-id="${esc(id)}" maxlength="200" value="${esc(editing.title)}">
          </label>
          <label class="memo-edit-label">본문
            <textarea class="memo-edit-content" data-memo-edit-content data-id="${esc(id)}" rows="10">${esc(editing.content)}</textarea>
          </label>
          <div class="memo-edit-actions">
            <button type="button" class="btn btn-sm btn-primary" data-memo-save-edit data-id="${esc(id)}">저장</button>
            <button type="button" class="btn btn-sm btn-ghost" data-memo-cancel-edit data-id="${esc(id)}">취소</button>
            <span class="memo-hint">Ctrl + Enter 로 저장</span>
          </div>
        </div>`
      : `<pre class="memo-body">${esc(memo.content || "(본문 없음)")}</pre>`;

    const reply = `
      <div class="memo-reply">
        <div class="memo-reply-head">
          <strong>🤖 주디 메모/답변</strong>
          <span>주디가 처리한 결과를 남기는 칸입니다. 직접 고쳐 저장해도 됩니다.</span>
        </div>
        <textarea class="memo-reply-input" data-memo-reply-input data-id="${esc(id)}" rows="3" placeholder="예) 처리했습니다 — v=110 에 반영, 확인 부탁드립니다.">${esc(memo.reply)}</textarea>
        <div class="memo-reply-actions">
          <button type="button" class="btn btn-sm btn-ghost" data-memo-reply-save data-id="${esc(id)}">답변 저장</button>
          ${memo.doneAt ? `<span class="memo-done-at">처리 완료 ${esc(fmtDot(memo.doneAt))}</span>` : ""}
          ${memo.updatedBy ? `<span class="memo-by">최근 저장 ${esc(memo.updatedBy)}</span>` : ""}
        </div>
      </div>`;
    return `<article class="memo-item is-${badge} is-open" data-memo-item="${esc(id)}">${head}${body}${reply}${actions}</article>`;
  }

  function renderList() {
    const listEl = $("#memo-list");
    if (!listEl) return;
    const filters = $("#memo-filters");
    if (filters) filters.innerHTML = chipsHtml();
    const rows = visibleMemos();
    if (!rows.length) {
      let message;
      if (!state.loaded && !state.loading && !state.error) {
        message = "로그인하면 서버에 저장된 메모를 불러옵니다.";
      } else {
        message = state.filter === "pending"
          ? "대기 중인 메모가 없습니다."
          : state.filter === "done"
            ? "처리 완료된 메모가 없습니다."
            : "아직 메모가 없습니다. 위에 회사 PC에서 하실 일을 붙여넣고 <b>저장</b>해 두면, 주디가 확인하고 답변을 남깁니다.";
      }
      listEl.innerHTML = `<p class="memo-empty">${state.loading && !state.loaded ? "불러오는 중…" : message}</p>`;
      return;
    }
    listEl.innerHTML = rows.map(memoItemHtml).join("");
    fitReplies();
  }

  /* ───────── 입력 바인딩 ───────── */
  function bind() {
    const r = root();
    if (!r || r.__memoBound) return;
    r.__memoBound = true;

    const saveBtn = $("#memo-save");
    if (saveBtn) saveBtn.addEventListener("click", createMemo);
    const clearBtn = $("#memo-clear");
    if (clearBtn) clearBtn.addEventListener("click", () => {
      const title = $("#memo-title");
      const content = $("#memo-content");
      if (title) title.value = "";
      if (content) content.value = "";
      if (title) title.focus();
    });
    const refreshBtn = $("#memo-refresh");
    if (refreshBtn) refreshBtn.addEventListener("click", () => load({}));

    ["memo-title", "memo-content"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          createMemo();
        }
      });
    });

    r.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-memo-filter]");
      if (chip) {
        state.filter = chip.dataset.memoFilter || "all";
        renderList();
        return;
      }
      const toggle = event.target.closest("[data-memo-toggle]");
      if (toggle) {
        const id = String(toggle.dataset.id);
        state.expanded[id] = !state.expanded[id];
        renderList();
        return;
      }
      const edit = event.target.closest("[data-memo-edit]");
      if (edit) {
        const id = String(edit.dataset.id);
        const memo = findMemo(id);
        if (!memo) return;
        state.editing[id] = { title: memo.title, content: memo.content };
        state.expanded[id] = true;
        renderList();
        const field = $(`[data-memo-edit-content][data-id="${id}"]`);
        if (field) field.focus();
        return;
      }
      const cancel = event.target.closest("[data-memo-cancel-edit]");
      if (cancel) {
        delete state.editing[String(cancel.dataset.id)];
        renderList();
        return;
      }
      const saveEditBtn = event.target.closest("[data-memo-save-edit]");
      if (saveEditBtn) { saveEdit(String(saveEditBtn.dataset.id)); return; }
      const statusBtn = event.target.closest("[data-memo-status]");
      if (statusBtn) { toggleStatus(String(statusBtn.dataset.id)); return; }
      const del = event.target.closest("[data-memo-delete]");
      if (del) { deleteMemo(String(del.dataset.id)); return; }
      const copy = event.target.closest("[data-memo-copy]");
      if (copy) { copyMemo(String(copy.dataset.id)); return; }
      const replyBtn = event.target.closest("[data-memo-reply-save]");
      if (replyBtn) { saveReply(String(replyBtn.dataset.id)); return; }
    });

    r.addEventListener("input", (event) => {
      const el = event.target;
      if (!el || !el.classList) return;
      if (el.classList.contains("memo-reply-input") || el.classList.contains("memo-edit-content")) fitTextarea(el);
      const id = el && el.dataset ? String(el.dataset.id || "") : "";
      if (!id || !state.editing[id]) return;
      if (el.hasAttribute("data-memo-edit-title")) state.editing[id].title = el.value;
      if (el.hasAttribute("data-memo-edit-content")) state.editing[id].content = el.value;
    });

    r.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
      const el = event.target;
      if (!el || !el.dataset) return;
      if (el.hasAttribute("data-memo-edit-content") || el.hasAttribute("data-memo-edit-title")) {
        event.preventDefault();
        saveEdit(String(el.dataset.id));
      }
      if (el.hasAttribute("data-memo-reply-input")) {
        event.preventDefault();
        saveReply(String(el.dataset.id));
      }
    });

    /* 창 크기·폰 회전 — 펼쳐 둔 답변 칸 높이를 다시 맞춘다. */
    let fitTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(fitReplies, 150);
    });
  }

  function startPolling() {
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(function tick() {
      if (destroyed) return;
      const panel = document.querySelector('[data-panel="memo"]');
      // 고치거나 답변을 쓰는 중이면 새로 읽지 않는다 — 다시 그리면 아직 저장 안 한 글이 지워진다.
      const busy = Object.keys(state.editing).length > 0 || replyFocused();
      if (request && panel && !panel.hidden && document.visibilityState === "visible" && !busy && !state.saving) {
        load({ silent: true });
      }
      state.pollTimer = setTimeout(tick, POLL_MS);
    }, POLL_MS);
  }

  window.MOA_MEMO = {
    init(options) {
      request = options && options.request ? options.request : null;
      bind();
      renderList();
      setSync("로그인하면 불러옵니다");
      startPolling();
    },
    /* 탭을 열 때 — 아직 불러오지 않았거나 1분 넘게 지났으면 서버에서 다시 읽는다. */
    async enter() {
      if (!request) return;
      const stale = !state.loaded || (Date.now() - Date.parse(state.lastSync || 0)) > 60000;
      if (stale) await load({});
      else { renderList(); fitReplies(); }
    },
    /* 위쪽 ‘저장’ 버튼 — 펼쳐서 고치는 중이면 그 메모를, 아니면 작성 중인 새 메모를 저장한다. */
    saveNow() {
      const editingIds = Object.keys(state.editing);
      if (editingIds.length) { saveEdit(editingIds[0]); return true; }
      const title = $("#memo-title");
      const content = $("#memo-content");
      if ((title && title.value.trim()) || (content && content.value.trim())) { createMemo(); return true; }
      toast("저장할 메모가 없습니다. 위 칸에 내용을 적어 주세요.");
      return false;
    },
    /* 로그아웃·세션 만료 — 화면과 메모리에 있는 메모를 지운다. */
    clear() {
      state.loaded = false;
      state.memos = [];
      state.counts = { pending: 0, done: 0, total: 0 };
      state.expanded = {};
      state.editing = {};
      state.lastSync = "";
      state.error = "";
      const title = $("#memo-title");
      const content = $("#memo-content");
      if (title) title.value = "";
      if (content) content.value = "";
      showWarn("");
      renderList();
      setSync("로그인하면 불러옵니다");
    },
    isLoaded() { return state.loaded; },
    _debug: { state, load, createMemo, patchMemo }
  };
})();
