/* 모아 어드민 — 📣 코코·주디 호출 (2026-12-08 v=114)
   💬 팀 채팅과 📝 메모장 양쪽 상단에 같은 호출 바를 그린다.

   - 누르면 복지모아 서버(/api/admin/pickle-ping, admin_pickle_pings 표)에 대상별 신호를 남긴다.
     코코와 주디는 서로 다른 피클이라 **각자 자기 신호만** 보고, 처리한 뒤 자기 신호만 끈다
     (POST /api/admin/pickle-ping/ack). 한쪽이 확인해도 다른 쪽 ‘대기’ 배지는 그대로 남는다.
   - 배지는 서버가 돌려준 상태를 그대로 보여 준다: ‘호출 중 · N분 전 · 팀 채팅’ / ‘확인됨’ / ‘신호 없음’.
   - 20초마다 조용히 다시 읽어, 코코·주디가 각자 확인하면 새로고침 없이 ‘확인됨’으로 바뀐다.
     (탭이 보이지 않거나 호출 중일 때는 건너뛴다.)
   - 자료는 로그인 토큰(또는 관리자 키)이 있어야 읽고 쓸 수 있다. app.js 가 넘겨준 요청 함수(request)를 쓴다. */
(function () {
  "use strict";

  const PATH = "/api/admin/pickle-ping";
  const POLL_MS = 20000;
  const STALE_MS = 10000;
  const TARGETS = [
    { id: "coco", label: "코코", emoji: "🥥" },
    { id: "judy", label: "주디", emoji: "🐰" }
  ];

  let request = null;
  let bound = false;
  let destroyed = false;

  const state = {
    loaded: false,
    loading: false,
    busy: false,
    error: "",
    pings: {},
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
  function fmtClock(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "";
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtAgo(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return "";
    const diff = Date.now() - d.getTime();
    if (diff < 60 * 1000) return "방금 전";
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}분 전`;
    if (d.toDateString() === new Date().toDateString()) return `오늘 ${fmtClock(iso)}`;
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${fmtClock(iso)}`;
  }
  function toast(message, isError) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("error", Boolean(isError));
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, isError ? 5600 : 2600);
  }
  function panels() {
    return Array.from(document.querySelectorAll("[data-pp-bar]"));
  }
  function targetOf(id) {
    return TARGETS.find((target) => target.id === String(id)) || null;
  }
  function pingOf(id) {
    const ping = state.pings[String(id)];
    if (ping) return ping;
    const known = targetOf(id) || { id: String(id), label: String(id), emoji: "📣" };
    return { target: known.id, label: known.label, emoji: known.emoji, pending: false, note: "", requestedAt: null, ackedAt: null, sourceLabel: "", ackedBy: "" };
  }

  /* ───────── 서버 ───────── */
  function api(method, path, body) {
    if (!request) return Promise.resolve({ ok: false, error: "로그인하면 호출 신호를 불러옵니다." });
    return request(path, {
      method,
      json: body !== undefined,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  }

  async function load(options) {
    const opts = options || {};
    if (!request || state.loading || destroyed) return;
    state.loading = true;
    const res = await api("GET", PATH);
    state.loading = false;
    if (destroyed) return;
    if (!res.ok) {
      if (!opts.silent) {
        state.error = res.error || "호출 신호를 불러오지 못했습니다.";
        render();
      }
      return;
    }
    state.error = "";
    const data = res.data || {};
    const pings = data.pings && typeof data.pings === "object" ? data.pings : {};
    state.pings = {};
    TARGETS.forEach((target) => {
      state.pings[target.id] = pings[target.id] && typeof pings[target.id] === "object"
        ? pings[target.id]
        : pingOf(target.id);
    });
    state.loaded = true;
    state.lastSync = data.serverTime || new Date().toISOString();
    render();
  }

  async function callTargets(targets, source) {
    if (!request || state.busy) return;
    const picked = (targets || []).filter((id) => targetOf(id));
    if (!picked.length) return;
    state.busy = true;
    setButtonsDisabled(true);
    const res = await api("POST", PATH, { targets: picked, source: source || "both", by: "부장님" });
    state.busy = false;
    setButtonsDisabled(false);
    if (destroyed) return;
    if (!res.ok) { toast(res.error || "호출 신호를 보내지 못했습니다.", true); return; }
    const labels = picked.map((id) => pingOf(id).label).join("·");
    toast(`📣 ${labels} 호출 신호를 보냈습니다. 각자 확인하면 ‘확인됨’으로 바뀝니다.`);
    await load({ silent: true });
  }

  async function ackTarget(id) {
    const ping = pingOf(id);
    if (!request || state.busy) return;
    const label = ping.label;
    const how = ping.ackedBy && ping.ackedBy !== id ? `${ping.ackedBy}님이 ` : "";
    if (!window.confirm(`${label} 호출 신호를 끌까요?\n${how}확인한 것으로 처리되고, 다른 쪽 신호는 그대로 남습니다.`)) return;
    state.busy = true;
    setButtonsDisabled(true);
    const res = await api("POST", `${PATH}/ack`, { target: id, by: "부장님" });
    state.busy = false;
    setButtonsDisabled(false);
    if (destroyed) return;
    if (!res.ok) { toast(res.error || "호출 신호를 끄지 못했습니다.", true); return; }
    toast(res.data && res.data.message ? res.data.message : `${label} 신호를 확인 처리했습니다.`);
    await load({ silent: true });
  }

  function setButtonsDisabled(disabled) {
    document.querySelectorAll("[data-pp-call], [data-pp-ack]").forEach((el) => { el.disabled = disabled; });
  }

  /* ───────── 그리기 ───────── */
  function badgeHtml(ping) {
    const emoji = esc(ping.emoji || "📣");
    const label = esc(ping.label || ping.target);
    if (ping.pending) {
      const ago = fmtAgo(ping.requestedAt);
      const source = ping.sourceLabel ? ` · ${esc(ping.sourceLabel)}` : "";
      const note = ping.note ? ` · ${esc(ping.note)}` : "";
      const title = `${label} 호출 대기${ping.requestedAt ? ` · ${esc(fmtClock(ping.requestedAt))} 호출` : ""}${ping.note ? ` · ${esc(ping.note)}` : ""}`;
      return `<span class="pp-badge is-pending" title="${title}">`
        + `<span class="pp-dot">${emoji}</span><b>${label} 호출 중</b>`
        + `<span class="pp-sub">${esc(ago)}${source}${note}</span>`
        + `<button type="button" class="pp-ack" data-pp-ack="${esc(ping.target)}" title="이 신호를 확인한 것으로 처리하고 끕니다(다른 대상 신호는 그대로)">확인</button>`
        + `</span>`;
    }
    if (ping.ackedAt) {
      const who = ping.ackedBy && ping.ackedBy !== ping.target ? `${esc(ping.ackedBy)} · ` : "";
      return `<span class="pp-badge is-done" title="${esc(ping.label)} 확인 시각 ${esc(fmtClock(ping.ackedAt))}">`
        + `<span class="pp-dot">${emoji}</span>${label} 확인됨`
        + `<span class="pp-sub">${who}${esc(fmtAgo(ping.ackedAt))}</span>`
        + `</span>`;
    }
    return `<span class="pp-badge is-idle"><span class="pp-dot">${emoji}</span>${label} 신호 없음</span>`;
  }

  function barHtml(container) {
    const source = container.dataset.ppSource || "both";
    const where = source === "memo" ? "메모장" : source === "team-chat" ? "팀 채팅" : "팀 채팅·메모장";
    const badges = TARGETS.map((target) => badgeHtml(pingOf(target.id))).join("");
    const status = state.loaded
      ? badges
      : `<span class="pp-badge is-idle">불러오는 중…</span>`;
    return `<div class="pp-head">
        <span class="pp-title">📣 코코·주디 호출</span>
        <span class="pp-where">${esc(where)}에서 부르기</span>
      </div>
      <div class="pp-actions">
        <button type="button" class="btn btn-sm btn-primary pp-call" data-pp-call="all" title="코코와 주디에게 각각 호출 신호를 보냅니다">📣 코코·주디 호출</button>
        <button type="button" class="btn btn-xs btn-ghost" data-pp-call="coco" title="코코에게만 호출 신호를 보냅니다">🥥 코코만</button>
        <button type="button" class="btn btn-xs btn-ghost" data-pp-call="judy" title="주디에게만 호출 신호를 보냅니다">🐰 주디만</button>
      </div>
      <div class="pp-status" aria-live="polite">${status}</div>
      ${state.error ? `<p class="pp-error">${esc(state.error)}</p>` : ""}`;
  }

  function render() {
    panels().forEach((container) => {
      container.innerHTML = barHtml(container);
    });
  }

  /* ───────── 입력 바인딩 ───────── */
  function onDocumentClick(event) {
    const callBtn = event.target.closest ? event.target.closest("[data-pp-call]") : null;
    if (callBtn) {
      const bar = callBtn.closest("[data-pp-bar]");
      const source = (bar && bar.dataset.ppSource) || "both";
      const which = callBtn.dataset.ppCall;
      callTargets(which === "all" ? TARGETS.map((target) => target.id) : [which], source);
      return;
    }
    const ackBtn = event.target.closest ? event.target.closest("[data-pp-ack]") : null;
    if (ackBtn) { ackTarget(ackBtn.dataset.ppAck); }
  }

  function bind() {
    if (bound) return;
    bound = true;
    document.addEventListener("click", onDocumentClick);
  }

  function startPolling() {
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(function tick() {
      if (destroyed) return;
      const visible = panels().some((container) => {
        const panel = container.closest("[data-panel]");
        return !panel || !panel.hidden;
      });
      if (request && state.loaded && visible && document.visibilityState === "visible" && !state.busy) {
        load({ silent: true });
      }
      state.pollTimer = setTimeout(tick, POLL_MS);
    }, POLL_MS);
  }

  window.MOA_PICKLE_PING = {
    init(options) {
      request = options && options.request ? options.request : null;
      bind();
      render();
      startPolling();
    },
    /* 탭을 열 때 — 처음이거나 10초 넘게 지났으면 서버에서 다시 읽는다. */
    async enter() {
      if (!request) return;
      const stale = !state.loaded || (Date.now() - Date.parse(state.lastSync || 0)) > STALE_MS;
      if (stale) await load({});
      else render();
    },
    /* 로그아웃·세션 만료 — 화면과 메모리에 있는 신호를 지운다. */
    clear() {
      state.loaded = false;
      state.loading = false;
      state.busy = false;
      state.error = "";
      state.pings = {};
      state.lastSync = "";
      render();
    },
    isLoaded() { return state.loaded; },
    _debug: { state, load, callTargets, ackTarget }
  };
})();
