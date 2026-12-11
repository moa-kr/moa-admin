/* 모아 어드민 — 💬 팀 채팅 (2026-12-08 v=112 · 첨부 v=115 · UI 개선 v=117 · 🔔 알림 2026-12-09 v=120 · 카톡식 간격 v=121 · 최신글 자동 스크롤 v=123)
   부장님·코코·주디가 한 방에서 지시하고 답하는 화면. 나중에 다른 AI 에이전트(외부 API·웹훅)를
   더 붙일 수 있다.

   - 자료는 공개 정적 파일이 아니라 복지모아 서버(/api/admin/team-chat/*, admin_team_chat_* 표)에만 있고,
     로그인 토큰(또는 관리자 키)이 있어야 읽고 쓸 수 있다. app.js 가 넘겨준 요청 함수(request)를 쓴다.
   - 보내는 사람은 언제나 부장님(boss). 사람이 쓰는 화면이라 고르는 칸을 두지 않는다(v=117).
   - 참여자·에이전트 목록은 기본 접힘 — ‘👥 참여자 N’ 을 눌렀을 때만 펼쳐진다(v=117).
   - 📣 호출 기록(v=117) — pickle-ping 이 남긴 meta.kind==='ping' 메시지는 말풍선 대신
     타임라인 가운데의 한 줄 기록(‘📣 07:45 코코·주디 호출함’)으로 그린다.
   - 말풍선 위에는 역할 라벨을 두지 않는다(v=117). 내가 쓴 말(부장님)은 카톡처럼 이름 없이 시간만,
     코코·주디 말에는 이름과 시간을 보여 준다(v=119).
   - 카톡식 묶음(v=121) — 같은 사람이 4분 안에 이어 보낸 말은 붙여 그리고, 이름은 묶음의 첫 말,
     시각은 묶음의 마지막 말 옆에만 둔다(간격 14px → 묶음 안 4px).
   - 본문에 @코코 · @주디 · @전체 처럼 쓰면 멘션이 자동으로 붙는다(서버도 같은 규칙으로 다시 확인한다).
   - 외부 AI API 에이전트를 @이름 으로 부르면 서버가 그 API 를 불러 답을 말풍선으로 저장한다.
     키가 없으면 아무 것도 보내지 않고 ‘키를 넣으면 답한다’는 안내만 뜬다.
   - 📎 사진·동영상(v=115) — 고르거나 끌어다 놓거나(Ctrl+V) 붙이면 곧바로 서버에 올리고,
     보내기를 누를 때 메시지에 함께 붙는다. 사진은 누르면 라이트박스로 크게 보고 원본을 저장하고,
     동영상은 말풍선 안에서 그대로 재생한다(이미지 10MB·동영상 30MB·한 번에 5개).
   - 10초 자동 새로고침을 끄고 ‘🔄 새로고침’으로만 받을 수도 있다(쓰는 중에는 건너뛴다).
   - 🔔 알림(v=120) — 팀 채팅 제목 옆 「🔔 알림 켜기」를 누르면 이 기기(폰 PWA·브라우저)로
     새 글 Web Push 가 온다. 브라우저 권한 → pushManager.subscribe(서버가 준 VAPID 공개키) →
     POST /api/admin/team-chat/push-subscribe 로 구독을 서버에 둔다.
     · 이 기기가 만든 이름(deviceId)을 함께 보내, 내가 보낸 글의 알림은 이 기기로 돌아오지 않는다.
     · 알림을 누르면 어드민이 https://moa-kr.github.io/moa-admin/#team-chat 으로 열린다(sw.js).
     · 한 번 더 누르면(확인 후) 이 기기 알림을 끄고, 켜진 동안에는 「테스트」로 바로 확인한다. */
(function () {
  "use strict";

  const BASE = "/api/admin/team-chat";
  const POLL_MS = 10000;
  const STALE_MS = 15000;
  const MENTION_ALL = "all";
  /* 폰에서 자동 새로고침 기본값(2026-12-11 v=129) — 부장님 요청: PC는 10초 자동이 편하지만
     폰에서는 수동으로 받고 싶다고 해, 좁은 화면은 체크를 풀어 둔 상태로 열고
     직접 켜고 끈 선택은 이 기기에 기억한다. */
  const AUTO_LS = "moa-admin.team-chat.auto";
  /* 보내는 사람은 부장님(boss) 고정 — 서버도 senderId 가 없으면 boss 로 저장한다. */
  const SENDER_ID = "boss";
  /* 첨부 한도 — 서버(lib/admin-team-chat-attachments.js)와 같은 값. 여기서 먼저 막아
     큰 파일을 올렸다가 기다릴 필요 없이 바로 알려 준다. */
  const ATTACH_MAX = 5;
  const IMAGE_MAX = 10 * 1024 * 1024;
  const VIDEO_MAX = 30 * 1024 * 1024;
  const PDF_MAX = 20 * 1024 * 1024;
  const ATTACH_TYPES = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime)|application\/pdf)$/;

  let request = null;
  let destroyed = false;

  const root = () => document.getElementById("tc-root");
  function narrowScreen() {
    try { return window.matchMedia("(max-width: 820px)").matches; } catch (err) { return false; }
  }
  /* 이 기기에서 고른 값이 있으면 그것을, 없으면 좁은 화면(폰)은 끔·넓은 화면(PC)은 켬(2026-12-11 v=129). */
  function defaultAuto() {
    try {
      const saved = localStorage.getItem(AUTO_LS);
      if (saved === "1") return true;
      if (saved === "0") return false;
    } catch (err) { /* 무시 */ }
    return !narrowScreen();
  }
  function syncAutoBox() {
    const box = $("#tc-auto");
    if (box) box.checked = Boolean(state.auto);
  }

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
    sender: SENDER_ID,
    membersOpen: false,
    replyTo: null,
    auto: true,
    lastSync: "",
    pending: [],
    drafts: [],
    draftSeq: 0,
    lightbox: false,
    modal: null,
    pollTimer: 0,
    /* 화면이 맨 아래(최신 글)를 따라가고 있는지 — 방 진입·탭 열기·내가 보낸 직후엔 true,
       사용자가 과거 글을 보려고 위로 올려 두면 false(v=123). */
    stickBottom: true,
    pinTimers: []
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

  /* 서버 주소 — 이 화면은 moa-kr.github.io 에서 열리므로, 서버가 준 '/api/…' 상대 주소에는
     복지모아 주소를 붙어야 <img>/<video> 가 실제 파일을 찾는다(2026-12-09 v=115).
     bokjimoa.com 이 보안 확인 페이지를 돌려줄 때를 위해 Render 직접 주소를 한 번 더 둔다. */
  function apiOrigins() {
    const list = [];
    const primary = String((typeof window !== "undefined" && window.MOA_ADMIN_API) || "").replace(/\/+$/, "");
    if (primary) list.push(primary);
    if (primary && primary.indexOf("bokjimoa.com") !== -1) list.push("https://bokjimoa.onrender.com");
    return list;
  }
  function absoluteUrl(path) {
    const raw = String(path || "");
    if (!raw) return "";
    if (/^(https?:|blob:|data:)/i.test(raw)) return raw;
    const origins = apiOrigins();
    if (!origins.length) return raw;
    return origins[0] + (raw.charAt(0) === "/" ? "" : "/") + raw;
  }

  /* ───────── 🔔 알림 — 팀 채팅 새 글 Web Push (2026-12-09 v=120) ─────────
     서버(bokjinabi)가 VAPID 로 보내면 sw.js 가 알림창에 띄운다. 여기서는 그 구독만 관리한다.
     - 구독은 ‘기기’ 단위 — 이 브라우저가 만든 이름(deviceId)을 서버에 함께 보내
       내가 보낸 글의 알림이 내 폰으로 되돌아오지 않게 한다.
     - 권한·구독 실패는 화면 동작을 막지 않는다(안내만). */
  const PUSH_DEVICE_KEY = "moa-admin.tcDevice";
  const push = {
    checked: false,     // 서버 설정을 한 번 읽었는가
    enabled: false,     // 서버가 VAPID 로 보낼 준비가 됐는가
    publicKey: "",
    devices: 0,
    on: false,          // 이 기기가 지금 구독 중인가
    busy: false,
    reason: "",
    unsupported: false
  };

  function pushSupported() {
    return typeof navigator !== "undefined"
      && "serviceWorker" in navigator
      && typeof window !== "undefined" && "PushManager" in window && "Notification" in window;
  }

  /* 이 기기의 이름 — 서버가 보낸 기기(나)를 알아보는 데만 쓴다. 대화·개인정보와 무관.
     v=121 부터는 📝 메모장과 같은 이름을 쓰도록 device-id.js 에 맡기고, 그것이 없을 때만
     아래 예전 코드로 직접 만든다(파일을 못 받은 화면도 그대로 동작하게). */
  function deviceId() {
    if (window.MOA_DEVICE_ID && typeof window.MOA_DEVICE_ID.get === "function") return window.MOA_DEVICE_ID.get();
    try {
      const saved = localStorage.getItem(PUSH_DEVICE_KEY);
      if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
      const raw = (window.crypto && typeof window.crypto.randomUUID === "function")
        ? window.crypto.randomUUID()
        : `d${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
      const fresh = String(raw).replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
      localStorage.setItem(PUSH_DEVICE_KEY, fresh);
      return fresh;
    } catch (err) { return ""; }
  }

  function deviceLabel() {
    const ua = String((navigator && navigator.userAgent) || "");
    if (/iPhone|iPad|iPod/i.test(ua)) return "아이폰";
    if (/Android/i.test(ua)) return "안드로이드 폰";
    if (/Macintosh/i.test(ua)) return "맥";
    if (/Windows/i.test(ua)) return "윈도우 PC";
    return "브라우저";
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = window.atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  function subscriptionJson(sub) {
    const raw = sub && typeof sub.toJSON === "function" ? sub.toJSON() : (sub || {});
    const keys = raw.keys || {};
    return { endpoint: raw.endpoint, keys: { p256dh: keys.p256dh || "", auth: keys.auth || "" } };
  }

  /* 버튼은 화면 제목 줄(.panel-head)에 있어 #tc-root 바깥이다 — id 로 직접 찾는다. */
  function pushButton() { return typeof document !== "undefined" ? document.getElementById("tc-notify") : null; }
  function pushTestButton() { return typeof document !== "undefined" ? document.getElementById("tc-notify-test") : null; }

  function renderPush() {
    const btn = pushButton();
    const test = pushTestButton();
    if (!btn) return;
    const label = push.unsupported ? "🔕 알림 미지원"
      : push.busy ? "⏳ 준비 중…"
        : (push.on ? "🔔 알림 켜짐" : "🔔 알림 켜기");
    btn.textContent = label;
    btn.classList.toggle("is-on", Boolean(push.on));
    btn.disabled = Boolean(push.busy || push.unsupported || !request);
    btn.title = push.unsupported
      ? "이 브라우저는 알림을 지원하지 않습니다 — 크롬(안드로이드)이나 홈 화면에 설치한 어드민에서 켜 주세요."
      : push.on
        ? "이 기기로 팀 채팅 새 글 알림을 받고 있습니다. 누르면 끕니다."
        : push.checked && !push.enabled
          ? (push.reason || "서버 알림 설정이 아직 준비되지 않았습니다.")
          : "이 기기로 팀 채팅 새 글 알림을 받습니다(폰 알림창).";
    if (test) test.hidden = !push.on;
  }

  /* 서버 설정(VAPID 공개키·구독 기기 수)과 이 기기의 구독 상태를 함께 읽는다. */
  async function refreshPush(force) {
    if (!pushSupported()) { push.unsupported = true; renderPush(); return; }
    if (!request) { renderPush(); return; }
    if (push.checked && !force) { renderPush(); return; }
    const res = await api("GET", `${BASE}/push`);
    if (destroyed) return;
    push.checked = true;
    if (!res.ok) { push.enabled = false; push.reason = res.error || ""; renderPush(); return; }
    const data = res.data || {};
    push.enabled = Boolean(data.enabled);
    push.publicKey = String(data.publicKey || "");
    push.devices = Number(data.devices) || 0;
    push.reason = String(data.reason || "");
    push.on = false;
    if (push.enabled) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        push.on = Boolean(sub && sub.endpoint);
      } catch (err) { push.on = false; }
    }
    renderPush();
  }

  async function enablePush() {
    if (push.busy) return;
    if (!pushSupported()) {
      toastError("이 브라우저는 알림을 지원하지 않습니다. 크롬(안드로이드)이나 홈 화면에 설치한 어드민에서 켜 주세요.");
      return;
    }
    push.busy = true;
    renderPush();
    try {
      if (!push.checked) await refreshPush(true);
      if (!push.enabled || !push.publicKey) {
        toastError(push.reason || "서버의 알림 설정이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도해 주세요.");
        return;
      }
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") {
        toastError("브라우저가 알림을 막았습니다. 주소창 옆 자물쇠(ⓘ) → ‘알림’ → 허용으로 바꾼 뒤 다시 눌러 주세요.");
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        toastError("서비스 워커가 아직 준비되지 않았습니다. 화면을 한 번 새로고침한 뒤 다시 눌러 주세요.");
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(push.publicKey)
      });
      const saved = await api("POST", `${BASE}/push-subscribe`, {
        deviceId: deviceId(),
        label: deviceLabel(),
        subscription: subscriptionJson(sub)
      });
      if (!saved.ok) {
        try { await sub.unsubscribe(); } catch (err) { /* 무시 */ }
        toastError(saved.error || "알림 구독을 서버에 저장하지 못했습니다.");
        return;
      }
      push.on = true;
      push.devices = Number((saved.data || {}).devices) || push.devices;
      toast("이 기기로 팀 채팅 알림을 받습니다. 옆의 ‘테스트’로 바로 확인해 보세요.");
    } catch (err) {
      toastError(`알림을 켜지 못했습니다: ${(err && err.message) || err}`);
    } finally {
      push.busy = false;
      renderPush();
    }
  }

  async function disablePush() {
    if (push.busy) return;
    if (!window.confirm("이 기기에서 팀 채팅 알림을 끌까요?")) return;
    push.busy = true;
    renderPush();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        const payload = { endpoint: sub.endpoint, deviceId: deviceId() };
        try { await sub.unsubscribe(); } catch (err) { /* 무시 */ }
        await api("POST", `${BASE}/push-unsubscribe`, payload);
      }
      push.on = false;
      toast("이 기기의 팀 채팅 알림을 껐습니다.");
    } finally {
      push.busy = false;
      await refreshPush(true);
    }
  }

  async function sendTestPush() {
    const res = await api("POST", `${BASE}/push-test`, {});
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "테스트 알림을 보내지 못했습니다."); return; }
    const data = res.data || {};
    if (!data.devices) toast("알림을 켠 기기가 없습니다. 먼저 ‘🔔 알림 켜기’를 눌러 주세요.");
    else if (data.sent) toast(data.message || "테스트 알림을 보냈습니다.");
    else toastError(data.message || "테스트 알림을 보내지 못했습니다.");
  }

  /* ───────── 📎 사진·동영상 (2026-12-09 v=115) ───────── */
  function fmtSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return `${size}B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)}KB`;
    return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)}MB`;
  }
  function draftOf(key) { return state.drafts.find((draft) => draft.key === key) || null; }
  function readyDrafts() { return state.drafts.filter((draft) => draft.status === "ready" && draft.id); }
  function uploadingDrafts() { return state.drafts.filter((draft) => draft.status === "uploading"); }

  /* 고른 파일을 한도(5개·형식·용량) 안에서 받아 바로 올린다. */
  function addFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (!request) { toastError("로그인하면 사진·동영상·PDF를 붙일 수 있습니다."); return; }
    let rejected = 0;
    files.forEach((file) => {
      if (rejected) return;
      if (state.drafts.length >= ATTACH_MAX) {
        toastError(`사진·동영상·PDF는 한 번에 ${ATTACH_MAX}개까지 붙일 수 있습니다. 보내거나 ✕ 로 지운 뒤 더 붙여 주세요.`);
        rejected += 1;
        return;
      }
      const mime = String(file.type || "").toLowerCase();
      if (!ATTACH_TYPES.test(mime)) {
        toastError(`‘${file.name || "파일"}’ 은(는) 붙일 수 없는 형식입니다 — 사진(PNG·JPG·WEBP·GIF)·동영상(MP4·WEBM·MOV)·PDF만 됩니다.`);
        return;
      }
      const video = mime.indexOf("video/") === 0;
      const pdf = mime === "application/pdf";
      const limit = video ? VIDEO_MAX : pdf ? PDF_MAX : IMAGE_MAX;
      if (file.size > limit) {
        toastError(`‘${file.name || "파일"}’ 은(는) ${video ? "30MB" : pdf ? "20MB" : "10MB"}를 넘습니다 (${fmtSize(file.size)}). 줄여서 다시 올려 주세요.`);
        return;
      }
      state.draftSeq += 1;
      const draft = {
        key: `d${state.draftSeq}`,
        file,
        name: file.name || (video ? "동영상" : pdf ? "PDF 문서" : "사진"),
        size: file.size,
        kind: video ? "video" : pdf ? "pdf" : "image",
        mime,
        preview: video || pdf ? "" : URL.createObjectURL(file),
        status: "uploading",
        id: "",
        url: "",
        error: ""
      };
      state.drafts.push(draft);
      renderDrafts();
      uploadDraft(draft.key);
    });
  }

  async function uploadDraft(key) {
    const draft = draftOf(key);
    if (!draft || !request) return;
    const path = `${BASE}/attachments?filename=${encodeURIComponent(draft.name)}`;
    const res = await request(path, {
      method: "POST",
      headers: { "Content-Type": draft.mime || "application/octet-stream" },
      body: draft.file
    });
    if (destroyed) return;
    const row = draftOf(key);
    if (!row) return;
    if (!res || !res.ok) {
      row.status = "error";
      row.error = (res && res.error) || "첨부하지 못했습니다.";
      renderDrafts();
      return;
    }
    const attachment = (res.data && res.data.attachment) || null;
    if (!attachment || !attachment.id) {
      row.status = "error";
      row.error = "서버가 첨부 주소를 주지 않았습니다.";
      renderDrafts();
      return;
    }
    row.status = "ready";
    row.id = attachment.id;
    row.url = attachment.url || `${BASE}/attachments/${attachment.id}`;
    row.error = "";
    renderDrafts();
  }

  /* 미리보기에서 ✕ — 아직 보내지 않은 첨부는 서버에서도 지운다(실패해도 화면은 지운다). */
  async function removeDraft(key) {
    const index = state.drafts.findIndex((draft) => draft.key === key);
    if (index === -1) return;
    const draft = state.drafts[index];
    state.drafts.splice(index, 1);
    if (draft.preview) URL.revokeObjectURL(draft.preview);
    renderDrafts();
    if (draft.status === "ready" && draft.id && request) {
      request(`${BASE}/attachments/${draft.id}`, { method: "DELETE" });
    }
  }

  function clearDrafts() {
    state.drafts.forEach((draft) => { if (draft.preview) URL.revokeObjectURL(draft.preview); });
    state.drafts = [];
    renderDrafts();
  }

  function draftHtml(draft) {
    const thumb = draft.kind === "image" && draft.preview
      ? `<img src="${esc(draft.preview)}" alt="">`
      : `<span class="tc-draft-icon">${draft.kind === "video" ? "🎬" : draft.kind === "pdf" ? "📄" : "🖼"}</span>`;
    const state1 = draft.status === "uploading"
      ? `<span class="tc-draft-state is-loading">올리는 중…</span>`
      : draft.status === "error"
        ? `<span class="tc-draft-state is-bad" title="${esc(draft.error)}">⚠ ${esc(draft.error)}</span>`
        : `<span class="tc-draft-state is-ok">✓ 올라갔습니다</span>`;
    return `<div class="tc-draft${draft.status === "error" ? " is-bad" : ""}" data-tc-draft="${esc(draft.key)}">
      <div class="tc-draft-thumb">${thumb}</div>
      <div class="tc-draft-meta"><b title="${esc(draft.name)}">${esc(draft.name)}</b><span>${esc(fmtSize(draft.size))} · ${draft.kind === "video" ? "동영상" : draft.kind === "pdf" ? "PDF" : "사진"}</span>${state1}</div>
      <button type="button" class="tc-draft-x" data-tc-draft-remove="${esc(draft.key)}" aria-label="이 첨부 취소">✕</button>
    </div>`;
  }

  function renderDrafts() {
    const box = $("#tc-drafts");
    if (!box) return;
    if (!state.drafts.length) { box.hidden = true; box.innerHTML = ""; return; }
    const count = `<span class="tc-draft-count">${state.drafts.length}/${ATTACH_MAX}</span>`;
    box.innerHTML = state.drafts.map(draftHtml).join("") + count;
    box.hidden = false;
  }

  /* 말풍선 안의 첨부 — 사진은 누르면 라이트박스, 동영상은 그 자리에서 재생. */
  function attachmentsHtml(list) {
    const items = list.map((att) => {
      const name = esc(att.filename || "첨부파일");
      const size = esc(att.sizeLabel || fmtSize(att.size));
      const url = esc(absoluteUrl(att.url || ""));
      const download = esc(absoluteUrl(att.downloadUrl || att.url || ""));
      if (att.kind === "pdf") {
        return `<figure class="tc-att is-file">
          <a class="tc-att-file" href="${url}" target="_blank" rel="noopener" title="새 탭에서 열기">
            <span class="tc-att-file-icon" aria-hidden="true">📄</span>
            <span class="tc-att-file-name" title="${name}">${name}</span>
          </a>
          <figcaption><span class="tc-att-size">${size} · PDF</span><a class="tc-att-save" href="${download}" download title="내려받기">⬇ 저장</a></figcaption>
        </figure>`;
      }
      if (att.kind === "video") {
        return `<figure class="tc-att is-video">
          <video src="${url}" controls playsinline preload="metadata"></video>
          <figcaption><span class="tc-att-name" title="${name}">${name}</span><span class="tc-att-size">${size}</span><a class="tc-att-save" href="${download}" download title="원본 저장">⬇ 저장</a></figcaption>
        </figure>`;
      }
      return `<figure class="tc-att is-image">
        <button type="button" class="tc-att-open" data-tc-photo="${esc(att.id)}" data-tc-photo-url="${url}" data-tc-photo-name="${name}" data-tc-photo-dl="${download}" title="크게 보기">
          <img src="${url}" alt="${name}" loading="lazy">
        </button>
        <figcaption><span class="tc-att-name" title="${name}">${name}</span><span class="tc-att-size">${size}</span><a class="tc-att-save" href="${download}" download title="원본 저장">⬇ 저장</a></figcaption>
      </figure>`;
    });
    return `<div class="tc-atts${items.length > 1 ? " is-multi" : ""}">${items.join("")}</div>`;
  }

  function openLightbox(el) {
    const box = $("#tc-lightbox");
    if (!box) return;
    const url = el.getAttribute("data-tc-photo-url") || "";
    if (!url) return;
    const name = el.getAttribute("data-tc-photo-name") || "사진";
    const img = $("#tc-lightbox-img");
    const label = $("#tc-lightbox-name");
    const download = $("#tc-lightbox-download");
    if (img) { img.src = url; img.alt = name; }
    if (label) label.textContent = name;
    if (download) {
      download.href = el.getAttribute("data-tc-photo-dl") || url;
      download.setAttribute("download", name);
    }
    box.hidden = false;
    state.lightbox = true;
  }

  function closeLightbox() {
    const box = $("#tc-lightbox");
    if (!box || box.hidden) return;
    box.hidden = true;
    state.lightbox = false;
    const img = $("#tc-lightbox-img");
    if (img) img.removeAttribute("src");
  }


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
      pinBottomSoon();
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
    state.sender = SENDER_ID;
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
    if (uploadingDrafts().length) {
      toast("사진·동영상을 올리는 중입니다. 잠시만 기다려 주세요.");
      return;
    }
    const ready = readyDrafts();
    if (!content.trim() && !ready.length) {
      if (state.drafts.length) toastError("올리지 못한 첨부가 있습니다. ✕ 로 지우거나 다시 골라 주세요.");
      else { input.focus(); toast("보낼 내용을 적거나 사진·동영상을 붙여 주세요."); }
      return;
    }
    const mentions = detectMentions(content);
    state.sending = true;
    const btn = $("#tc-send");
    if (btn) { btn.disabled = true; btn.textContent = ready.length ? `보내는 중… (사진 ${ready.length})` : "보내는 중…"; }
    const payload = { senderId: state.sender, content, mentions };
    /* 이 기기가 보낸 글이면 같은 기기에는 알림을 되돌려 보내지 않는다(서버가 deviceId 로 가른다). */
    const myDevice = deviceId();
    if (myDevice) payload.deviceId = myDevice;
    if (ready.length) payload.attachments = ready.map((draft) => draft.id);
    if (state.replyTo) payload.replyTo = state.replyTo;
    const res = await api("POST", `${BASE}/messages`, payload);
    state.sending = false;
    if (btn) { btn.disabled = false; btn.textContent = "보내기"; }
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "메시지를 보내지 못했습니다."); return; }
    input.value = "";
    state.replyTo = null;
    renderReplyBar();
    clearDrafts();
    state.stickBottom = true;   // 내가 보낸 직후엔 늘 맨 아래(내 말)가 보이게
    await load({ silent: true, keepScroll: false });
    scrollBottom(true);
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
    state.stickBottom = true;
    renderTimeline();
    pinBottomSoon();
    const history = state.messages.slice(-10).map((row) => ({ senderType: row.senderType, content: row.content }));
    const res = await api("POST", `${BASE}/invoke`, { agentId, content, history });
    state.pending = state.pending.filter((row) => row.agentId !== agentId);
    if (destroyed) return;
    if (!res.ok) {
      renderTimeline();
      pinBottomSoon();
      toastError(res.error || `‘${agent.name}’ 호출에 실패했습니다.`);
      return;
    }
    const data = res.data || {};
    if (data.notice) {
      renderTimeline();
      pinBottomSoon();
      toast(data.notice);
      if (!data.stored) return;
    }
    await load({ silent: true, keepScroll: false });
    scrollBottom(true);
  }

  async function deleteMessage(id) {
    const message = state.messages.find((row) => String(row.id) === String(id));
    const files = message && Array.isArray(message.attachments) && message.attachments.length
      ? `(첨부 ${message.attachments.length}개)`
      : "";
    const preview = message ? String(message.content || "").slice(0, 40) || (message.attachments && message.attachments[0] ? message.attachments[0].filename : "") : "이 메시지";
    if (!window.confirm(`‘${preview}’ ${files}메시지를 지울까요?\n지운 메시지와 첨부는 되돌릴 수 없습니다.`)) return;
    const res = await api("DELETE", `${BASE}/messages/${encodeURIComponent(id)}`);
    if (destroyed) return;
    if (!res.ok) { toastError(res.error || "메시지를 지우지 못했습니다."); return; }
    state.messages = state.messages.filter((row) => String(row.id) !== String(id));
    state.total = Math.max(0, state.total - 1);
    toast("메시지를 지웠습니다.");
    renderTimeline();
    pinBottomSoon();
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
  /* 참여자 배지 — 접힌 패널 안에서도 한 줄에 들어가도록 이모지·이름만. 역할은 title 로만 알려 준다. */
  function agentBadgesHtml() {
    return state.agents.map((agent) => {
      const hint = `${agent.name}${agent.role ? " · " + agent.role : ""}`;
      return `<button type="button" class="tc-agent${agent.type === "user" ? " is-user" : ""}" data-tc-agent="${esc(agent.id)}" title="${esc(hint)}">`
        + `<span class="tc-dot" style="background:${esc(agent.color || "#e8eefc")}22">${esc(agent.emoji)}</span>`
        + `<span>${esc(agent.name)}</span>`
        + `</button>`;
    }).join("");
  }

  /* 참여자 패널 접기/펴기 — 기본은 접힘(v=117). */
  function renderMembers() {
    const box = $("#tc-members");
    const toggle = $("#tc-members-toggle");
    const panel = $("#tc-members-panel");
    const count = $("#tc-members-count");
    if (count) count.textContent = String(state.agents.length || 0);
    if (toggle) toggle.setAttribute("aria-expanded", state.membersOpen ? "true" : "false");
    if (panel) panel.hidden = !state.membersOpen;
    if (box) box.classList.toggle("is-open", state.membersOpen);
  }

  function mentionChipsHtml() {
    const chips = state.agents
      .filter((agent) => agent.type !== "user")
      .map((agent) => `<button type="button" class="tc-chip" data-tc-mention="${esc(agent.name)}">@${esc(agent.name)}</button>`);
    chips.push(`<button type="button" class="tc-chip is-all" data-tc-mention="전체">@전체</button>`);
    return chips.join("");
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
    const text = String(row.content || "").replace(/\s+/g, " ").slice(0, 60);
    if (text) return text;
    const files = Array.isArray(row.attachments) ? row.attachments : [];
    if (!files.length) return "";
    if (files.some((att) => att.kind === "pdf")) return "[PDF]";
    return files.some((att) => att.kind === "video") ? "[동영상]" : "[사진]";
  }

  /* ───────── 카톡식 말풍선 묶음 (2026-12-09 v=121) ─────────
     부장님 요청: "말풍선 사이의 간격도 카톡 처럼해줘", "지금 처럼 하면 카톡은 붙어 있잖아 그치".
     같은 사람이 4분 안에 이어 보낸 말은 한 묶음으로 본다(카톡이 같은 방식으로 묶는다).
       · 첫 말풍선 — 아바타 + 이름
       · 이어지는 말풍선 — 아바타는 자리만 남기고 이름 생략, 위 간격 4px
       · 시각 — 묶음의 마지막 말풍선 옆에만 (묶음 안에는 시각 줄이 없다)
     다른 사람으로 바뀌거나 4분 넘게 벌어지면 새 묶음이라 기존 14px 간격을 지킨다. */
  const GROUP_GAP_MS = 4 * 60 * 1000;

  /* 각 메시지의 묶음 위치 — cont(앞 말에 이어짐) · tight(뒤 말이 이어져 아래 간격을 좁힘). */
  function groupFlagsOf(list) {
    const flags = list.map(() => ({ cont: false, tight: false }));
    let prev = null;
    for (let i = 0; i < list.length; i += 1) {
      const message = list[i];
      // 📣 호출 기록 한 줄은 대화가 아니라서 묶음을 끊는다.
      if (isCallRecord(message)) { prev = null; continue; }
      const key = dayKey(message.createdAt);
      if (prev && key && prev.key && key !== prev.key) prev = null;
      if (prev) {
        const gap = Date.parse(message.createdAt) - Date.parse(prev.message.createdAt);
        const sameSender = String(message.senderId) === String(prev.message.senderId)
          && String(message.senderType || "") === String(prev.message.senderType || "");
        if (sameSender && gap >= 0 && gap <= GROUP_GAP_MS) {
          flags[i].cont = true;
          flags[prev.index].tight = true;
        }
      }
      prev = { message, index: i, key };
    }
    return flags;
  }

  function messageHtml(message, flag) {
    const marks = flag || {};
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
    const files = Array.isArray(message.attachments) ? message.attachments : [];
    const contentHtml = message.content ? `<div class="tc-bubble">${highlightMentions(message.content)}</div>` : "";
    const filesHtml = files.length ? attachmentsHtml(files) : "";
    /* 이름은 묶음의 첫 말에만(내 말은 카톡처럼 이름 없이), 시각은 묶음의 마지막 말 옆에만. */
    const nameHtml = !marks.cont && !mine ? `<b class="tc-name">${esc(message.senderName)}</b>` : "";
    const metaHtml = nameHtml || via ? `<div class="tc-meta">${nameHtml}${via}</div>` : "";
    const timeHtml = marks.tight ? ""
      : `<span class="tc-time" title="${esc(message.createdAt || "")}">${esc(fmtTime(message.createdAt))}</span>`;
    return `<article class="tc-msg${mine ? " is-mine" : ""}${marks.cont ? " is-cont" : ""}${marks.tight ? " is-tight" : ""}" data-tc-msg="${esc(message.id)}">
      <div class="tc-avatar" style="background:${esc(color)}22" aria-hidden="true">${esc(message.senderEmoji || "💬")}</div>
      <div class="tc-wrap">
        ${metaHtml}
        <div class="tc-line">
          <div class="tc-body">${contentHtml}${filesHtml}</div>
          ${timeHtml}
        </div>
        ${quote}
        <div class="tc-actions">
          <button type="button" data-tc-reply="${esc(message.id)}" title="이 메시지에 답글">↪ 답글</button>
          <button type="button" data-tc-del="${esc(message.id)}" title="이 메시지 지우기">🗑</button>
        </div>
      </div>
    </article>`;
  }

  /* 📣 호출 기록 — pickle-ping 이 POST /messages 로 남긴 meta.kind==='ping' 메시지.
     말풍선이 아니라 타임라인 가운데 한 줄로 그려, 대화와 호출 기록이 섞이지 않게 한다. */
  function isCallRecord(message) {
    return Boolean(message && message.meta && message.meta.kind === "ping");
  }
  function callRecordHtml(message) {
    const text = String(message.content || "").replace(/^📣\s*/, "");
    const where = message.meta && message.meta.source === "memo" ? "메모장" : "";
    return `<div class="tc-call" data-tc-msg="${esc(message.id)}" title="${esc(message.meta && message.meta.by ? message.meta.by + " 호출" : "호출 기록")} · ${esc(message.createdAt || "")}">
      <span class="tc-call-emoji" aria-hidden="true">📣</span>
      <b class="tc-call-time">${esc(fmtTime(message.createdAt))}</b>
      <span class="tc-call-text">${esc(text)}</span>
      ${where ? `<span class="tc-call-where">${esc(where)}</span>` : ""}
    </div>`;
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
    const flags = groupFlagsOf(state.messages);
    state.messages.forEach((message, index) => {
      const key = dayKey(message.createdAt);
      if (key && key !== lastDay) {
        html += `<div class="tc-day"><span>${esc(dayLabel(key))}</span></div>`;
        lastDay = key;
      }
      if (isCallRecord(message)) { html += callRecordHtml(message); return; }
      html += messageHtml(message, flags[index]);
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

  /* ───────── 맨 아래(최신 글)에 붙이기 (v=123) ─────────
     카톡처럼 오래된 글이 위, 최신 글이 아래다. 방에 들어오거나 #team-chat 탭을 열면 최신 글이
     보이도록 맨 아래로 내려 두고, 사진·동영상이 늦게 붙어 높이가 커져도 다시 아래에 붙인다.
     다만 사용자가 과거 글을 보려고 위로 올려 둔 동안(state.stickBottom=false)에는
     10초 자동 새로고침·미디어 로드가 보던 자리를 끌어내리지 않는다. */
  const BOTTOM_GAP = 160;

  function timelineEl() { return $("#tc-timeline"); }

  function isNearBottom(list) {
    const el = list || timelineEl();
    if (!el) return false;
    /* 타임라인 자체가 스크롤되는 화면(넓은 화면) */
    if (el.scrollHeight - el.clientHeight > 4) {
      return el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_GAP;
    }
    /* 폰(≤640px)은 타임라인이 max-height 없이 길게 펼쳐져 문서 전체가 스크롤된다 —
       화면 아래 끝이 타임라인 끝에 가까운지로 본다. */
    return el.getBoundingClientRect().bottom - window.innerHeight <= BOTTOM_GAP;
  }

  /* 붙일 수 있으면 붙인다 — 화면에 아직 그려지지 않았으면(clientHeight 0, 숨은 탭)
     다음 시도에 맡기고 아무 것도 하지 않는다. */
  function pinBottom() {
    const list = timelineEl();
    if (!list || !state.stickBottom || !list.clientHeight) return;
    if (list.scrollHeight - list.clientHeight > 4) {
      /* 넓은 화면 — 타임라인 상자를 맨 아래(최신 글)로. */
      const target = list.scrollHeight - list.clientHeight;
      if (Math.abs(list.scrollTop - target) < 2) return;
      list.scrollTop = target;
      return;
    }
    /* 폰 — 문서를 최신 글·입력칸까지 내린다(타임라인이 길게 펼쳐지는 화면이라
       타임라인의 scrollTop 으로는 내려가지 않는다). */
    const input = $("#tc-input");
    const compose = input && input.closest ? input.closest(".tc-compose") : null;
    const anchor = compose || list;
    const bottom = anchor.getBoundingClientRect().bottom + (window.pageYOffset || 0);
    const target = Math.max(0, Math.round(bottom - window.innerHeight + 12));
    if (Math.abs((window.pageYOffset || 0) - target) < 2) return;
    window.scrollTo(0, target);
  }

  /* 붙인 뒤에도 사진·동영상이 늦게 로드되면 높이가 커져 위로 밀린다 — 몇 번 더 붙여 둔다. */
  function pinBottomSoon() {
    pinBottom();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(pinBottom);
    state.pinTimers.forEach(clearTimeout);
    state.pinTimers = [60, 180, 450, 900].map((ms) => setTimeout(pinBottom, ms));
  }

  /* force=true — 사용자가 위로 올려 둔 상태여도 맨 아래로(방 진입·탭 열기·내가 보낸 직후).
     force 없이 — 이미 가까이 있을 때만(10초 자동 새로고침). */
  function scrollBottom(force) {
    const list = timelineEl();
    if (!list) return;
    if (force === true || isNearBottom(list)) state.stickBottom = true;
    pinBottomSoon();
  }

  function renderAll(options) {
    const opts = options || {};
    const list = timelineEl();
    /* 다시 그리기 전에 ‘맨 아래에 있었는지’와 ‘보던 자리’를 기억한다 —
       list.innerHTML 을 갈아 끼우면 scrollTop 이 0(맨 위)으로 돌아가기 때문. */
    const prevTop = list ? list.scrollTop : 0;
    const wasNearBottom = list ? isNearBottom(list) : true;
    const bar = $("#tc-agents");
    if (bar) bar.innerHTML = agentBadgesHtml();
    const chips = $("#tc-mentions");
    if (chips) chips.innerHTML = mentionChipsHtml();
    renderMembers();
    renderTimeline();
    if (opts.keepScroll === true && !wasNearBottom) {
      /* 과거 글을 보던 중 — 보던 자리를 그대로 두고 맨 아래로 끌어내리지 않는다. */
      state.stickBottom = false;
      const el = timelineEl();
      if (el) el.scrollTop = prevTop;
      return;
    }
    state.stickBottom = true;
    pinBottomSoon();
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

    /* 🔔 알림 버튼(v=120) — 제목 줄은 #tc-root 바깥이라 여기서 직접 건다. */
    const notifyBtn = pushButton();
    if (notifyBtn && !notifyBtn.__tcPushBound) {
      notifyBtn.__tcPushBound = true;
      notifyBtn.addEventListener("click", () => { if (push.on) disablePush(); else enablePush(); });
    }
    const testBtn = pushTestButton();
    if (testBtn && !testBtn.__tcPushBound) {
      testBtn.__tcPushBound = true;
      testBtn.addEventListener("click", () => { sendTestPush(); });
    }

    r.addEventListener("click", (event) => {
      if (event.target.closest("#tc-members-toggle")) {
        state.membersOpen = !state.membersOpen;
        renderMembers();
        return;
      }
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
      if (event.target.closest("#tc-attach")) { const file = $("#tc-file"); if (file) file.click(); return; }
      const draftX = event.target.closest("[data-tc-draft-remove]");
      if (draftX) { removeDraft(draftX.getAttribute("data-tc-draft-remove")); return; }
      const photo = event.target.closest("[data-tc-photo]");
      if (photo) { openLightbox(photo); return; }
      if (event.target.closest("#tc-lightbox-close")) { closeLightbox(); return; }
      if (event.target.closest("#tc-lightbox-body") && event.target.id === "tc-lightbox-body") { closeLightbox(); return; }
      if (event.target.closest("#tc-modal-close") || event.target.closest("#tc-f-cancel")) { closeModal(); return; }
      if (event.target.closest("#tc-f-save")) { saveAgent(); return; }
      if (event.target.closest("#tc-f-delete")) { deleteAgent(); return; }
    });

    r.addEventListener("change", (event) => {
      const el = event.target;
      if (el.id === "tc-auto") {
        state.auto = Boolean(el.checked);
        try { localStorage.setItem(AUTO_LS, state.auto ? "1" : "0"); } catch (err) { /* 무시 */ }
        toast(state.auto ? "10초마다 새로고침합니다." : "자동 새로고침을 껐습니다 — 🔄 로 직접 받으세요.");
        return;
      }
      if (el.id === "tc-file") { addFiles(el.files); el.value = ""; return; }
      if (el.id === "tc-f-type") { syncModalFields(); return; }
    });

    /* 사용자가 위로 올려 과거 글을 보는 중이면 맨 아래 고정을 푼다 — 그 상태에서 10초
       자동 새로고침이 돌아도 보던 자리를 끌어내리지 않는다(v=123). 다시 맨 아래로
       내리면 저절로 다시 붙는다. */
    r.addEventListener("scroll", (event) => {
      const list = event.target;
      if (!list || list.id !== "tc-timeline") return;
      state.stickBottom = isNearBottom(list);
    }, true);

    /* 폰처럼 타임라인이 길게 펼쳐져 문서가 스크롤되는 화면 — 문서 스크롤도 같은 규칙으로 본다. */
    window.addEventListener("scroll", () => {
      const list = timelineEl();
      if (!list || list.scrollHeight - list.clientHeight > 4) return;
      state.stickBottom = isNearBottom(list);
    }, { passive: true });

    /* 사진·동영상이 늦게 로드돼 높이가 커지면 맨 아래로 다시 붙인다(img.onload).
       과거 글을 보는 중(state.stickBottom=false)이면 그대로 둔다. */
    r.addEventListener("load", (event) => {
      const el = event.target;
      if (!el || (el.tagName !== "IMG" && el.tagName !== "VIDEO")) return;
      if (!el.closest || !el.closest("#tc-timeline")) return;
      if (!state.stickBottom) return;
      pinBottomSoon();
    }, true);

    /* 화면 회전·창 크기가 바뀌면 타임라인 높이가 달라진다 — 맨 아래를 따라가던 중이면 다시 붙인다.
       폰(문서 스크롤)에서는 키보드가 올라오거나 주소창이 접힐 때도 resize 가 나므로 건드리지 않는다. */
    window.addEventListener("resize", () => {
      const list = timelineEl();
      if (!list || list.scrollHeight - list.clientHeight <= 4) return;
      if (state.stickBottom) pinBottomSoon();
    });

    /* 미디어 로드 실패 — bokjimoa.com 보안 확인 페이지를 만나면 Render 직접 주소로 한 번 더 시도한다. */
    r.addEventListener("error", (event) => {
      const el = event.target;
      if (!el || (el.tagName !== "IMG" && el.tagName !== "VIDEO")) return;
      const origins = apiOrigins();
      if (origins.length < 2 || el.getAttribute("data-tc-fallback") === "1") return;
      const src = el.getAttribute("src") || "";
      if (src.indexOf(origins[0]) !== 0) return;
      el.setAttribute("data-tc-fallback", "1");
      el.setAttribute("src", origins[1] + src.slice(origins[0].length));
      if (el.tagName === "VIDEO") { try { el.load(); } catch (err) { /* 무시 */ } }
    }, true);

    /* 끌어다 놓기 — 타임라인·입력칸 어디에 놓아도 받는다. */
    r.addEventListener("dragover", (event) => {
      const types = event.dataTransfer && event.dataTransfer.types ? Array.from(event.dataTransfer.types) : [];
      if (types.indexOf("Files") === -1) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      r.classList.add("is-dragover");
    });
    r.addEventListener("dragleave", (event) => {
      if (event.target === r) r.classList.remove("is-dragover");
    });
    r.addEventListener("drop", (event) => {
      const dt = event.dataTransfer;
      if (!dt || !dt.files || !dt.files.length) return;
      event.preventDefault();
      r.classList.remove("is-dragover");
      addFiles(dt.files);
    });
    /* 클립보드 붙여넣기 — 캡처 도구로 찍은 사진을 그대로 붙인다. */
    r.addEventListener("paste", (event) => {
      const items = (event.clipboardData && event.clipboardData.items) || [];
      const files = [];
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].kind !== "file") continue;
        const file = items[i].getAsFile();
        if (file) files.push(file);
      }
      if (!files.length) return;
      event.preventDefault();
      addFiles(files);
    });

    r.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && state.lightbox) { closeLightbox(); return; }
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
      state.auto = defaultAuto();
      syncAutoBox();
      state.stickBottom = true;
      renderAll({});
      setSync("로그인하면 불러옵니다");
      startPolling();
      refreshPush(true);
    },
    /* 탭을 열 때 — 처음이거나 15초 넘게 지났으면 서버에서 다시 읽는다.
       어느 경우든 #team-chat 을 여는 순간엔 최신 글(맨 아래)이 보이게 붙인다(v=123). */
    async enter() {
      if (!request) return;
      state.stickBottom = true;
      const stale = !state.loaded || (Date.now() - Date.parse(state.lastSync || 0)) > STALE_MS;
      if (stale) await load({ keepScroll: false });
      else renderAll({});
      pinBottomSoon();
      refreshPush();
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
      state.membersOpen = false;
      state.sender = SENDER_ID;
      closeModal();
      closeLightbox();
      clearDrafts();
      const input = $("#tc-input");
      if (input) input.value = "";
      renderReplyBar();
      showWarn("");
      renderAll({});
      setSync("로그인하면 불러옵니다");
    },
    /* 위쪽 ‘채팅 보내기’ 버튼 — 입력칸의 말(또는 붙인 사진)을 방에 보낸다. */
    sendNow() {
      const input = $("#tc-input");
      const typed = input && String(input.value || "").trim();
      if (typed || state.drafts.length) { send(); return true; }
      toast("보낼 내용을 적거나 사진·동영상을 붙여 주세요.");
      return false;
    },
    /* 📣 호출 기록(pickle-ping)이 방에 남은 뒤 — 열려 있는 타임라인을 조용히 다시 읽는다(v=117). */
    refresh() {
      if (!request || destroyed) return;
      load({ silent: true, keepScroll: true });
    },
    isLoaded() { return state.loaded; },
    _debug: { state, push, load, send, openModal, saveAgent, addFiles, removeDraft, uploadDraft, renderMembers, refreshPush, enablePush, disablePush }
  };
})();
