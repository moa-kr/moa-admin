/* 모아 어드민 — 이 기기의 이름(deviceId) (2026-12-09 v=121)
   💬 팀 채팅과 📝 메모장이 **같은 값**을 쓴다. 서버(bokjinabi)는 알림을 보낼 때
   '보낸 기기'를 이 이름으로 가려내 그 기기에는 같은 글의 알림을 되돌려 보내지 않는다
   (팀 채팅 글·메모장 메모 모두). 대화 내용·개인정보와 무관한 임의 문자열이고,
   브라우저 localStorage 에만 남는다 — 서버에는 구독·글을 저장할 때 함께 간다.

   쓰는 곳: assets/js/team-chat.js(푸시 구독·메시지), assets/js/memo.js(새 메모).
   저장 키(moa-admin.tcDevice)는 v=120 이전부터 쓰던 이름 그대로 둬, 이미 알림을 켜 둔
   기기가 새 이름으로 바뀌지 않게 한다. */
(function () {
  "use strict";

  const KEY = "moa-admin.tcDevice";

  function get() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
      const raw = (window.crypto && typeof window.crypto.randomUUID === "function")
        ? window.crypto.randomUUID()
        : `d${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
      // 서버가 기대하는 형식(8~64자 영숫자·-·_)에 맞춰 다듬는다.
      const fresh = String(raw).replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
      localStorage.setItem(KEY, fresh);
      return fresh;
    } catch (err) { return ""; }
  }

  window.MOA_DEVICE_ID = { key: KEY, get };
})();
