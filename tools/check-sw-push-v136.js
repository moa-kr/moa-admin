/* v=136 검증 — 🔔 알림 겹침 방지(부장님 #658·#663)
   sw.js 의 push 처리를 가짜 self 로 돌려, 방을 보고 있을 때는 알림을 띄우지 않고
   다른 화면·뒤에 있을 때는 그대로 띄우는지 확인한다(서버·브라우저 없이 순수 로직).
   실행: node tools/check-sw-push-v136.js */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const code = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");

function load({ windows }) {
  const shown = [];
  const listeners = {};
  const self = {
    location: { href: "https://moa-kr.github.io/moa-admin/sw.js" },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => Promise.resolve(),
    clients: {
      claim: () => Promise.resolve(),
      matchAll: () => Promise.resolve(windows),
      openWindow: () => Promise.resolve(),
    },
    registration: { showNotification: (title, options) => { shown.push({ title, options }); return Promise.resolve(); } },
  };
  const sandbox = { self, caches: { keys: () => Promise.resolve([]), open: () => Promise.resolve({ match: () => Promise.resolve(null), put: () => Promise.resolve() }) }, fetch: () => Promise.resolve(null), Response: class {}, URL, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { listeners, shown };
}

async function fire(listeners, payload) {
  let pending = null;
  listeners.push({ data: { json: () => payload }, waitUntil: (pr) => { pending = pr; } });
  await pending;
}

const payload = { title: "🎨 리나", body: "넵 부장님~ 리나 호출 확인했어용", url: "https://moa-kr.github.io/moa-admin/?m=657#team-chat", tag: "moa-team-chat" };

const cases = [
  { name: "방을 보고 있음(#team-chat · focused)", windows: [{ url: "https://moa-kr.github.io/moa-admin/?m=650#team-chat", focused: true }], expect: 0 },
  { name: "방을 보고 있음(visible)", windows: [{ url: "https://moa-kr.github.io/moa-admin/#team-chat", focused: false, visibilityState: "visible" }], expect: 0 },
  { name: "다른 탭을 보고 있음(메모장)", windows: [{ url: "https://moa-kr.github.io/moa-admin/#memo", focused: true }], expect: 1 },
  { name: "앱이 뒤에 있음(창은 열려 있지만 not focused/not visible)", windows: [{ url: "https://moa-kr.github.io/moa-admin/#team-chat", focused: false, visibilityState: "hidden" }], expect: 1 },
  { name: "창이 없음(앱 닫힘)", windows: [], expect: 1 },
];

(async () => {
  let fail = 0;
  for (const c of cases) {
    const { listeners, shown } = load({ windows: c.windows });
    await fire(listeners, payload);
    const ok = shown.length === c.expect;
    if (!ok) fail += 1;
    console.log((ok ? "PASS " : "FAIL ") + c.name + `  [알림 ${shown.length}건 / 기대 ${c.expect}건]`);
  }
  // 알림 내용이 그대로인지도 한 번 확인
  const { listeners, shown } = load({ windows: [] });
  await fire(listeners, payload);
  const n = shown[0] || { title: "", options: {} };
  const shapeOk = n.title === payload.title && n.options.body === payload.body && n.options.data.url === payload.url;
  if (!shapeOk) fail += 1;
  console.log((shapeOk ? "PASS " : "FAIL ") + "알림 제목·본문·열 주소가 그대로" + `  [${n.title} / ${n.options.body} / ${n.options.data && n.options.data.url}]`);
  console.log(`\n결과: ${cases.length + 1 - fail}/${cases.length + 1} 통과`);
  process.exit(fail ? 1 : 0);
})();
