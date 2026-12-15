/* 모아 어드민 — 📣 코코·주디·리나 호출 (2026-12-08 v=114 · 한 줄 배치 2026-12-09 v=117~118 · 새로고침 옆 2026-12-13 v=130 · 뮤즈→리나 개명 2026-12-15 v=134)
   💬 팀 채팅은 🔄 새로고침 옆에, 📝 메모장은 목록 위에 같은 호출 바를 그린다.

   - 누르면 복지모아 서버(/api/admin/pickle-ping, admin_pickle_pings 표)에 대상별 신호를 남긴다.
     코코·주디·리나는 서로 다른 AI라 **각자 자기 신호만** 보고, 처리한 뒤 자기 신호만 끈다
     (POST /api/admin/pickle-ping/ack). 한쪽이 확인해도 다른 쪽 ‘대기’ 배지는 그대로 남는다.
   - 배지는 서버가 돌려준 상태를 그대로 보여 준다. 좁은 화면에서도 한 줄에 들어가게
     ‘호출 중’ / ‘확인됨’ 과 이모지만 남기고, 지난 시간·부른 화면은 title 로 넘긴다(v=117).
     바에는 따로 제목을 두지 않는다 — 첫 버튼이 ‘📣 코코·주디 호출’ 이라 중복이었다(v=118).
   - 부르면 같은 순간 대화방에도 기록 한 줄을 남긴다 — POST /api/admin/team-chat/messages
     (senderId 'boss', meta.kind 'ping'). 팀 채팅은 이를 말풍선 대신 가운데 한 줄로 그린다(v=117).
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
    { id: "judy", label: "주디", emoji: "🐰" },
    { id: "muse", label: "리나", emoji: "🎨" }   /* id "muse" 는 서버 키(API 경로·기록)라 그대로 두고 화면 이름만 리나로 (v=134) */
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
    const known = targetOf(id);
    const ping = state.pings[String(id)];
    if (ping) {
      /* 화면에 보이는 이름은 코드(TARGETS)가 기준 — 서버가 예전 이름(label: "뮤즈")을 그대로 내려도
         배지·토스트·대화방 기록이 리나로 나오게 덮어쓴다(2026-12-15 v=134). 신호 상태는 서버 값 그대로. */
      return known ? Object.assign({}, ping, { label: known.label, emoji: known.emoji }) : ping;
    }
    const fallback = known || { id: String(id), label: String(id), emoji: "📣" };
    return { target: fallback.id, label: fallback.label, emoji: fallback.emoji, pending: false, note: "", requestedAt: null, ackedAt: null, sourceLabel: "", ackedBy: "" };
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

  /* 📣 호출 기록 — 부른 순간을 대화방 타임라인에도 한 줄 남긴다(v=117).
     호출 신호(pickle-ping)와는 별개 표(team_chat_messages)에 boss 이름으로 들어가고,
     meta.kind='ping' 이라 팀 채팅이 말풍선 대신 가운데 한 줄로 그린다. */
  async function recordCall(targets, source, labels) {
    if (!request) return;
    const meta = { kind: "ping", targets: targets.slice(0, 4), source: source || "both", by: "부장님" };
    const res = await request("/api/admin/team-chat/messages", {
      method: "POST",
      json: true,
      body: JSON.stringify({ senderId: "boss", content: `📣 ${labels} 호출함`, meta })
    });
    if (destroyed) return;
    if (!res || !res.ok) {
      toast("호출은 보냈지만 대화방 기록은 남기지 못했습니다.", true);
      return;
    }
    if (window.MOA_TEAM_CHAT && window.MOA_TEAM_CHAT.refresh) window.MOA_TEAM_CHAT.refresh();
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
    await recordCall(picked, source, labels);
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
    /* 위쪽 AI 칩(팀 채팅 생존 표시)도 같은 호출 버튼이라 함께 잠근다 — 부르는 중에 두 번 눌러 두 번 보내지 않게. */
    document.querySelectorAll("[data-pp-call], [data-pp-ack], [data-tc-wake]").forEach((el) => { el.disabled = disabled; });
  }

  /* ───────── 그리기 ───────── */
  /* 배지 — 좁은 화면에서도 한 줄에 들어가도록 이름 없이 이모지 + 상태만(2026-12-09 v=117).
     지난 시간·부른 화면·호출 시각은 title 로 남긴다. 신호가 없으면 아무 것도 그리지 않는다. */
  function badgeHtml(ping) {
    const emoji = esc(ping.emoji || "📣");
    const label = esc(ping.label || ping.target);
    if (ping.pending) {
      const ago = fmtAgo(ping.requestedAt);
      const source = ping.sourceLabel ? ` · ${esc(ping.sourceLabel)}` : "";
      const note = ping.note ? ` · ${esc(ping.note)}` : "";
      const title = `${label} 호출 대기${ping.requestedAt ? ` · ${esc(fmtClock(ping.requestedAt))} 호출` : ""}${ping.note ? ` · ${esc(ping.note)}` : ""}`;
      return `<span class="pp-badge is-pending" title="${title}">`
        + `<span class="pp-dot">${emoji}</span><b>호출 중</b>`
        + `<span class="pp-sub">${esc(ago)}${source}${note}</span>`
        + `<button type="button" class="pp-ack" data-pp-ack="${esc(ping.target)}" title="${label} 신호를 확인한 것으로 처리하고 끕니다(다른 쪽 신호는 그대로)">확인</button>`
        + `</span>`;
    }
    if (ping.ackedAt) {
      const who = ping.ackedBy && ping.ackedBy !== ping.target ? `${esc(ping.ackedBy)} · ` : "";
      return `<span class="pp-badge is-done" title="${label} 확인 시각 ${esc(fmtClock(ping.ackedAt))}">`
        + `<span class="pp-dot">${emoji}</span>확인됨`
        + `<span class="pp-sub">${who}${esc(fmtAgo(ping.ackedAt))}</span>`
        + `</span>`;
    }
    return "";
  }

  function barHtml(container) {
    const source = container.dataset.ppSource || "both";
    const where = source === "memo" ? "메모장" : source === "team-chat" ? "팀 채팅" : "팀 채팅·메모장";
    const badges = TARGETS.map((target) => badgeHtml(pingOf(target.id))).join("");
    const status = state.loaded ? badges : `<span class="pp-badge is-idle">불러오는 중…</span>`;
    /* 제목은 두지 않는다(v=118) — 첫 버튼이 이미 ‘📣 코코·주디 호출’ 이라 같은 말이 두 번 나왔다.
       부른 화면(팀 채팅/메모장)은 바 전체 title 로만 알려 준다. */
    if (container.getAttribute("data-pp-where") !== where) {
      container.setAttribute("data-pp-where", where);
      container.title = `${where}에서 코코·주디·리나 부르기`;
    }
    /* 개별 호출 버튼([🥥][🐰][🎨])은 바마다 고를 수 있다 (2026-12-15 v=137 · 부장님 #672).
       팀 채팅은 위쪽 AI 칩(상태 점)이 그 AI만 부르는 버튼을 겸해서, 아래 바에는 「📣 셋 다」만 남긴다
       (data-pp-individual="off"). 메모장은 위쪽에 그런 칩이 없어 예전처럼 넷 다 둔다. */
    const individual = container.dataset.ppIndividual !== "off"
      ? `<button type="button" class="btn btn-xs btn-ghost" data-pp-call="coco" title="코코에게만 호출 신호를 보냅니다">🥥<span class="pp-btn-long"> 코코만</span></button>
        <button type="button" class="btn btn-xs btn-ghost" data-pp-call="judy" title="주디에게만 호출 신호를 보냅니다">🐰<span class="pp-btn-long"> 주디만</span></button>
        <button type="button" class="btn btn-xs btn-ghost" data-pp-call="muse" title="리나에게만 호출 신호를 보냅니다">🎨<span class="pp-btn-long"> 리나만</span></button>`
      : "";
    return `<span class="pp-actions">
        <button type="button" class="btn btn-xs btn-primary pp-call" data-pp-call="all" title="코코·주디·리나에게 각각 호출 신호를 보냅니다"><span class="pp-btn-long">📣 코코·주디·리나 호출</span><span class="pp-btn-short">📣 셋 다</span></button>
        ${individual}
      </span>
      <span class="pp-status" aria-live="polite">${status}</span>
      ${state.error ? `<span class="pp-error">${esc(state.error)}</span>` : ""}`;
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
    /* 다른 화면(팀 채팅 생존 표시의 [📣 깨우기])에서 같은 신호를 보낼 때 — 2026-12-15 v=133. */
    call(targets, source) { return callTargets(targets, source || "team-chat"); },
    _debug: { state, load, callTargets, ackTarget }
  };
})();
