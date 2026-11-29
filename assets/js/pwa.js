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

  /* ── 새 배포 자동 반영(v=78) ─────────────────────────────────────────── */
  var RELOAD_KEY = "moa-admin.reloadFor";
  var CHECK_MS = 3 * 60 * 1000;      // 화면을 보고 있는 동안 3분마다
  var TOAST_GAP_MS = 5 * 60 * 1000;  // 같은 안내를 너무 자주 띄우지 않는다
  var checking = false;
  var reloading = false;
  var lastToastAt = 0;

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

  function unsavedWork() {
    var chip = document.getElementById("dirty-chip");
    if (chip && !chip.hidden) return true;
    var active = document.activeElement;
    return !!(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
  }

  function sayNewVersion(latest, dirty) {
    var now = Date.now();
    if (now - lastToastAt < TOAST_GAP_MS) return;
    lastToastAt = now;
    note(dirty
      ? "새 버전 v=" + latest + " 이(가) 나왔어요 — 저장한 뒤 화면을 새로고침해 주세요."
      : "새 버전 v=" + latest + " 이(가) 나왔어요 — 잠시 뒤 자동으로 새로고침합니다.");
  }

  function reloadFor(latest) {
    reloading = true;
    store(RELOAD_KEY, String(latest));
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
        if (!latest || latest <= mine) { store(RELOAD_KEY, null); return; }
        var tried = Number(stored(RELOAD_KEY)) || 0;
        /* 같은 판으로 이미 한 번 새로고침했는데도 화면이 그대로면(중간 캐시), 다시 돌지 않고 안내만 남긴다. */
        if (tried >= latest) { if (!quiet) sayNewVersion(latest, true); return; }
        var dirty = unsavedWork();
        if (dirty) { if (!quiet) sayNewVersion(latest, true); return; }
        if (quiet && document.hidden) return;  // 백그라운드에서는 다음에 보일 때
        reloadFor(latest);
      })
      .catch(function () { checking = false; });
  }

  // 주소에 남은 _v 는 지운다(새로고침 흔적이 주소창에 남지 않게).
  try {
    var current = new URL(location.href);
    if (current.searchParams.get("_v")) {
      current.searchParams.delete("_v");
      history.replaceState(null, "", current.pathname + (current.search || "") + current.hash);
    }
  } catch (err) { /* 무시 */ }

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

  /* 새 서비스 워커가 화면을 넘겨받으면 한 번만 새로고침 — 첫 설치(컨트롤러 없음)에서는 하지 않는다. */
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (!hadController || reloadedByWorker) return;
    reloadedByWorker = true;
    if (unsavedWork()) { sayNewVersion(buildVersion(), true); return; }
    reloading = true;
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
