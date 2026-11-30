/* 모아 어드민 PWA 등록 + ‘앱 설치’ 버튼(2026-11-25 v=49, 새 배포 자동 반영 2026-11-29 v=78)
 *
 * 1) 서비스 워커(sw.js)를 등록해, 홈 화면에 설치한 어드민이 오프라인에서도 안내 화면을 띄운다.
 * 2) 브라우저가 beforeinstallprompt 를 보내면 상단 바의 '📲 앱 설치' 버튼을 보여 주고, 누르면 설치 다이얼로그를 띄운다.
 * 3) 이미 앱(standalone)으로 실행 중이거나 설치가 끝나면 버튼을 숨긴다. 아이폰 사파리는 안내 문구로 대신한다.
 * 4) 어드민은 GitHub Pages 하위 경로(/moa-admin/)에서 열리므로 서비스 워커도 그 경로 기준으로 등록한다.
 * 5) 새 배포 자동 반영(v=78) — 예전 판이 열려 있어도 사용자가 강제 새로고침을 하지 않게:
 *    · 화면이 다시 보일 때(pageshow·visibilitychange)·3분마다 version.json 을 캐시 없이 읽어 배포 판과 비교하고,
 *      더 새 판이면 편집 중이 아닐 때 스스로 새로고침한다(편집 중이면 저장 뒤 새로고침하라고 알린다).
 *    · 서비스 워커가 새 판으로 바뀌면(controllerchange) 한 번만 새로고침한다(첫 설치에서는 하지 않음).
 * 어떤 실패도 화면 동작을 막지 않는다. */
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  if (window.top !== window.self) return; // 미리보기 iframe 안에서는 등록하지 않는다

  var button = document.getElementById("app-install");
  var deferredPrompt = null;
  var installed = false;

  function isStandalone() {
    try {
      if (window.matchMedia && (window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        window.matchMedia("(display-mode: minimal-ui)").matches)) return true;
    } catch (err) { /* matchMedia 없는 환경 */ }
    return window.navigator.standalone === true;
  }
  function isIos() {
    var ua = window.navigator.userAgent || "";
    return /iphone|ipad|ipod/i.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  }
  function showButton() {
    if (!button || installed || isStandalone()) return;
    button.hidden = false;
  }
  function hideButton() { if (button) button.hidden = true; }
  function note(text) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    el.className = "toast show";
    clearTimeout(note._timer);
    note._timer = setTimeout(function () { el.hidden = true; el.className = "toast"; }, 4600);
  }

  if (button) {
    button.addEventListener("click", function () {
      if (deferredPrompt) {
        var promptEvent = deferredPrompt;
        deferredPrompt = null;
        try { promptEvent.prompt(); } catch (err) { /* 이미 처리된 이벤트 등 */ }
        if (promptEvent.userChoice && typeof promptEvent.userChoice.then === "function") {
          promptEvent.userChoice.then(function (choice) {
            if (choice && choice.outcome === "accepted") { installed = true; hideButton(); }
            else if (!isStandalone()) { showButton(); }
          }).catch(function () { /* 무시 */ });
        }
        return;
      }
      note(isIos()
        ? "아이폰은 사파리 아래 ‘공유’ → ‘홈 화면에 추가’로 설치합니다."
        : "브라우저 메뉴(⋮) → ‘앱 설치’ 또는 ‘홈 화면에 추가’로 설치할 수 있습니다.");
    });
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    showButton();
  });
  window.addEventListener("appinstalled", function () {
    installed = true;
    deferredPrompt = null;
    hideButton();
  });

  if (isStandalone()) hideButton();
  else if (isIos()) showButton();

  /* ── 새 배포 자동 반영(v=78 → v=89) ────────────────────────────────────
     새 판이 나오면 화면을 스스로 새로고침하되, **읽던 자리를 잃지 않는다**.
       · 새로고침 전에 지금 스크롤 위치를 적어 두고, 새 화면이 뜨면 그 자리로 되돌린다.
       · 스크롤·터치·입력 중에는 새로고침하지 않고 손을 뗀 뒤 조용할 때까지 기다린다
         (가입자 목록을 드래그해 내려 보는 중에 화면이 맨 위로 튀던 원인).
       · 같은 판으로는 한 번만 새로고침한다(localStorage + 주소의 `_v` + 메모리 3중 기록).
         서비스 워커가 연결이 약할 때 예전 화면을 돌려주면, 판 비교가 계속 ‘새 판이 있다’고
         말해 새로고침이 끝없이 반복되고 그때마다 화면이 맨 위로 튀었다. 이제 한 번 시도한
         판은 다시 시도하지 않고 안내만 남긴다. */
  var RELOAD_KEY = "moa-admin.reloadFor";
  var ATTEMPT_KEY = "moa-admin.reloadAttempt";  // { version, at } — localStorage(창을 닫아도 남는다)
  var SW_KEY = "moa-admin.swReload";            // { build, at } — 서비스 워커 교체로 인한 새로고침
  var KEEP_KEY = "moa-admin.keepScroll";        // { y, at } — 새로고침 전 스크롤 위치
  var CHECK_MS = 3 * 60 * 1000;      // 화면을 보고 있는 동안 3분마다
  var TOAST_GAP_MS = 5 * 60 * 1000;  // 같은 안내를 너무 자주 띄우지 않는다
  var QUIET_MS = 2500;               // 마지막 스크롤·터치 뒤 이만큼 조용해야 새로고침한다
  var KEEP_TTL_MS = 120 * 1000;      // 되돌릴 스크롤 위치의 유효 시간
  var RETRY_STUCK_MS = 10 * 60 * 1000; // 새로고침했는데도 옛 화면이면 이만큼 지나야 한 번 더
  var checking = false;
  var reloading = false;
  var lastToastAt = 0;
  var lastScrollAt = 0;              // 마지막 스크롤(사용자·프로그램 모두)
  var startedAt = Date.now();        // 이 문서가 열린 시각
  var restoreWanted = 0;             // 되돌리려는 스크롤 위치(0이면 없음)
  var triedFromUrl = 0;              // 주소의 `_v` 로 이미 시도한 판
  var deferTimer = 0;                // ‘조용해지면 다시 확인’ 예약

  function buildVersion() {
    var chip = document.getElementById("build-chip");
    var m = /v=(\d+)/.exec((chip && chip.textContent) || "");
    return m ? Number(m[1]) : 0;
  }

  function store(key, value) {
    try { if (value == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch (err) { /* 무시 */ }
  }
  function stored(key) {
    try { return sessionStorage.getItem(key); } catch (err) { return null; }
  }
  /* localStorage 는 사생활 보호 모드·저장 차단 환경에서 던질 수 있다 — 실패는 조용히 넘긴다. */
  function localGet(key) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (err) { return null; }
  }
  function localSet(key, value) {
    try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* 무시 */ }
  }

  /* ── 읽던 자리 지키기 ─────────────────────────────────────────────────── */
  function rememberScroll() {
    try {
      sessionStorage.setItem(KEEP_KEY, JSON.stringify({ y: Math.round(window.scrollY || 0), at: Date.now() }));
    } catch (err) { /* 무시 */ }
  }
  function takeRememberedScroll() {
    try {
      var raw = sessionStorage.getItem(KEEP_KEY);
      sessionStorage.removeItem(KEEP_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }
  /* 사용자가 직접 만졌는가 — 이 문서가 열린 뒤 첫 입력(휠·터치·키보드·클릭)이 있었는가. */
  function userMoved() { return lastInputAt > startedAt; }
  /* 새로고침 직후에는 문서가 다 그려지기 전이라 높이가 짧아 목표 지점에 못 닿을 수 있다.
     짧게 몇 번 더 맞추되, 그 사이 사용자가 직접 스크롤하면 되돌리기를 그만둔다. */
  function restoreScroll(spot) {
    if (!spot || !(Number(spot.y) > 0)) return;
    if (Date.now() - Number(spot.at || 0) > KEEP_TTL_MS) return;
    restoreWanted = Number(spot.y) || 0;
    var tries = 0;
    (function attempt() {
      if (!restoreWanted) return;
      if (userMoved()) { restoreWanted = 0; return; }
      var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      var target = Math.min(restoreWanted, max);
      if (Math.abs((window.scrollY || 0) - target) > 2) {
        try { window.scrollTo(0, target); } catch (err) { /* 무시 */ }
      }
      /* 목표 지점에 닿았으면 끝. 아직 문서가 짧으면(자료를 불러오는 중) 조금씩 더 기다린다. */
      if (max >= restoreWanted) { restoreWanted = 0; return; }
      tries += 1;
      if (tries >= 25) { restoreWanted = 0; return; }
      setTimeout(attempt, tries < 6 ? 150 : 400);
    })();
  }
  var lastInputAt = 0;
  ["wheel", "touchstart", "touchmove", "keydown", "mousedown", "pointerdown"].forEach(function (name) {
    window.addEventListener(name, function () {
      lastInputAt = Date.now();
      restoreWanted = 0;      // 되돌리는 중에 손대면 그 자리를 존중한다
    }, { passive: true, capture: true });
  });
  window.addEventListener("scroll", function () { lastScrollAt = Date.now(); }, { passive: true });

  function unsavedWork() {
    var chip = document.getElementById("dirty-chip");
    if (chip && !chip.hidden) return true;
    var active = document.activeElement;
    return !!(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
  }

  function sayNewVersion(latest, dirty, stuck) {
    var now = Date.now();
    if (now - lastToastAt < TOAST_GAP_MS) return;
    lastToastAt = now;
    note(stuck
      ? "새 버전 v=" + latest + " 이(가) 나왔지만 자동 새로고침이 되지 않았어요 — 잠시 뒤 화면을 직접 새로고침해 주세요."
      : dirty
        ? "새 버전 v=" + latest + " 이(가) 나왔어요 — 저장한 뒤 화면을 새로고침해 주세요."
        : "새 버전 v=" + latest + " 이(가) 나왔어요 — 잠시 뒤 자동으로 새로고침합니다.");
  }

  function reloadFor(latest) {
    reloading = true;
    store(RELOAD_KEY, String(latest));
    localSet(ATTEMPT_KEY, { version: latest, at: Date.now() });  // 창을 닫아도 남는 기록
    rememberScroll();                                            // 읽던 자리를 적어 둔다
    try {
      // 주소에 판 번호를 잠깐 붙여 새로고침이 중간 캐시를 다시 읽지 않게 한다(열리면 바로 지운다).
      var url = new URL(location.href);
      url.searchParams.set("_v", String(latest));
      location.replace(url.toString());
    } catch (err) {
      try { location.reload(); } catch (err2) { /* 무시 */ }
    }
  }

  /* 배포 판(version.json)과 지금 화면의 빌드 번호를 비교한다. quiet=true 면 안내를 띄우지 않는다. */
  function checkVersion(quiet) {
    if (checking || reloading) return;
    var mine = buildVersion();
    if (!mine) return;
    if (window.navigator.onLine === false) return;
    checking = true;
    fetch("version.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (info) {
        checking = false;
        var latest = Number(info && info.version) || 0;
        if (!latest || latest <= mine) { store(RELOAD_KEY, null); localSet(ATTEMPT_KEY, null); triedFromUrl = 0; return; }
        var attempt = localGet(ATTEMPT_KEY) || {};
        var tried = Math.max(
          Number(stored(RELOAD_KEY)) || 0,
          Number(attempt.version) || 0,
          triedFromUrl || 0
        );
        /* 같은 판으로 이미 한 번 새로고침했는데도 화면이 그대로면(서비스 워커가 예전 화면을
           돌려주는 중) **다시 새로고침하지 않는다** — 그게 화면을 계속 맨 위로 튀게 했다.
           대신 안내만 남기고, 새 화면을 받으면 새로고침 한 번으로 정리된다. */
        if (tried >= latest) {
          var lastTryAt = Number((localGet(ATTEMPT_KEY) || {}).at) || 0;
          /* 10분이 지나도 화면이 그대로면 그때 한 번 더 시도한다(오래 남은 캐시가 풀렸을 수 있으므로). */
          if (lastTryAt && Date.now() - lastTryAt > RETRY_STUCK_MS) {
            localSet(ATTEMPT_KEY, { version: latest, at: Date.now() });
            store(RELOAD_KEY, null);
            triedFromUrl = 0;
          } else {
            if (!quiet) sayNewVersion(latest, true, true);
            return;
          }
        }
        var dirty = unsavedWork();
        if (dirty) { if (!quiet) sayNewVersion(latest, true); return; }
        if (document.hidden) return;  // 백그라운드에서는 다음에 보일 때
        /* 스크롤·터치 중이면 손을 뗄 때까지 미룬다 — 읽던 화면이 갑자기 맨 위로 올라가지 않게. */
        var idleFor = Date.now() - Math.max(lastInputAt, lastScrollAt);
        if (idleFor < QUIET_MS) {
          if (!deferTimer) {
            deferTimer = setTimeout(function () { deferTimer = 0; checkVersion(quiet); }, QUIET_MS - idleFor + 300);
          }
          return;
        }
        reloadFor(latest);
      })
      .catch(function () { checking = false; });
  }

  /* 주소에 남은 _v 는 지운다(새로고침 흔적이 주소창에 남지 않게).
     지우기 전에 값은 기억해 둔다 — 이 판으로 이미 새로고침을 시도했다는 표시(저장이 막힌
     환경에서도 살아남는 유일한 기록)라, 같은 판으로 또 새로고침하지 않는 데 쓴다. */
  try {
    var current = new URL(location.href);
    var vParam = current.searchParams.get("_v");
    if (vParam) {
      triedFromUrl = Number(vParam) || 0;
      current.searchParams.delete("_v");
      history.replaceState(null, "", current.pathname + (current.search || "") + current.hash);
    }
  } catch (err) { /* 무시 */ }

  /* 새로고침 뒤 첫 화면 — 적어 둔 읽던 자리로 돌아간다(사용자가 직접 옮기기 전까지). */
  restoreScroll(takeRememberedScroll());

  checkVersion(true);
  setTimeout(function () { checkVersion(true); }, 6000);
  setInterval(function () { if (!document.hidden) checkVersion(true); }, CHECK_MS);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) checkVersion(false); });
  window.addEventListener("pageshow", function (event) { if (event.persisted) checkVersion(false); });
  window.addEventListener("online", function () { checkVersion(false); });

  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;

  var hadController = !!navigator.serviceWorker.controller;
  var reloadedByWorker = false;

  /* 새 서비스 워커가 화면을 넘겨받으면 한 번만 새로고침 — 첫 설치(컨트롤러 없음)에서는 하지 않는다.
     지금 보고 있는 판마다 6시간에 한 번으로 제한한다(워커가 계속 갈아 끼워질 때 화면이
     끝없이 새로고침되어 맨 위로 튀는 일을 막는다). */
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (!hadController || reloadedByWorker) return;
    reloadedByWorker = true;
    if (unsavedWork()) { sayNewVersion(buildVersion(), true); return; }
    var rec = localGet(SW_KEY) || {};
    if (rec.build === buildVersion() && Date.now() - Number(rec.at || 0) < 6 * 60 * 60 * 1000) return;
    localSet(SW_KEY, { build: buildVersion(), at: Date.now() });
    reloading = true;
    rememberScroll();
    try { location.reload(); } catch (err) { /* 무시 */ }
  });

  window.addEventListener("load", function () {
    // updateViaCache: 'none' — sw.js 자체도 HTTP 캐시에 남은 예전 판을 쓰지 않게 한다.
    navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
      .then(function (reg) {
        try { reg.update(); } catch (err) { /* 무시 */ }
        setInterval(function () { try { reg.update(); } catch (err) { /* 무시 */ } }, 15 * 60 * 1000);
      })
      .catch(function () { /* 등록 실패는 무시 */ });
  });
})();
