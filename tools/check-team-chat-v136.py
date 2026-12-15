#!/usr/bin/env python3
"""v=136 검증 — 팀 채팅 제목 줄 정리(#653) · 호출 한 곳 통일(#654).

로컬 정적 서버로 moa-admin 을 띄우고 /api/admin/** 응답은 모킹한다(실서버·실데이터 접근 없음).
Playwright 로 PC(1280×900)·폰(390×844)에서 확인한다.

확인 항목
 1. ⓘ 안내·규칙(#tc-help)이 제목 줄(.panel-title-row) 안, 🔔 알림 켜기 오른쪽에 있다
 2. 접힌 상태에서 안내 글이 보이지 않고, 제목 줄이 한 줄 높이를 넘지 않는다
 3. 펼치면 안내 판이 화면 안에 뜨고, 대화 칸·입력칸을 밀지 않는다(대화 칸 높이·입력칸 바닥 그대로)
 4. 위쪽에 [📣 깨우기] 버튼이 없다(.tc-wake 0개)
 5. 🔴 멈춘 AI의 상태 점은 누를 수 있고, 누르면 그 AI만 호출(POST /api/admin/pickle-ping targets=[muse])
 6. 호출 UI는 아래 호출 바 한 곳(📣 셋 다 · 코코만 · 주디만 · 리나만)
 7. v=135 고정 레이아웃 회귀 없음 — 바깥 스크롤 없음 · 대화 칸만 스크롤 · 입력칸 화면 바닥
 8. JS 오류 0건
"""
import json
import os
import re
import threading
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = "/workspace/screenshots/teamchat-v136-2026-12-15"
KST = timezone(timedelta(hours=9))
now = datetime.now(KST)


def iso(dt):
    return dt.isoformat(timespec="seconds")


AGENTS = [
    {"id": "boss", "name": "부장님", "emoji": "👤", "color": "#2c5bf6", "type": "user", "isBoss": True, "role": "사람"},
    {"id": "coco", "name": "코코", "emoji": "🥥", "color": "#f59e0b", "type": "pickle", "role": "실행",
     "lastSeenAt": iso(now - timedelta(minutes=1)), "everyMin": 5},
    {"id": "judy", "name": "주디", "emoji": "🐰", "color": "#8b5cf6", "type": "pickle", "role": "메인·컨펌",
     "lastSeenAt": iso(now - timedelta(minutes=2)), "everyMin": 5},
    # 리나는 한참 조용한 상태(🔴 멈춤) — 위쪽 빨간 점을 누르면 그 AI만 호출되는지 본다.
    {"id": "muse", "name": "리나", "emoji": "🎨", "color": "#ec4899", "type": "external_api", "role": "데이터 확충·분석",
     "lastSeenAt": iso(now - timedelta(minutes=90)), "everyMin": 10},
]

PINGS = {
    "ok": True,
    "targets": ["coco", "judy", "muse"],
    "pings": {
        "coco": {"target": "coco", "label": "코코", "emoji": "🥥", "pending": False, "calls": 1},
        "judy": {"target": "judy", "label": "주디", "emoji": "🐰", "pending": False, "calls": 1},
        "muse": {"target": "muse", "label": "리나", "emoji": "🎨", "pending": False, "calls": 1},
    },
    "pendingTargets": [],
    "serverTime": iso(now),
}

LINES = [
    ("boss", "여기 채팅창에 안내 규칙 이거 알림 켜기 옆으로 옮기자 칸이 너무 작다 ㅋㅋㅋ"),
    ("coco", "네 부장님, 제목 줄 안 칩으로 옮기고 펼친 글은 떠 있는 판으로 띄우겠습니다."),
    ("judy", "폰으로 보면 아래쪽에 호출도 있는데 위에도 호출 있어 통합해 줘야 할 것 같아요."),
    ("muse", "위쪽은 상태 점만 남기고 부르는 곳은 아래 호출 바 한 곳으로 모으면 됩니다."),
    ("boss", "호출 누르면 나한테는 왜 알림 뜨는 거지?"),
    ("coco", "호출 기록은 알림에서 빠지는데, 부른 직후 AI 답변이 새 글로 와서 울린 겁니다."),
    ("judy", "방을 보고 있으면 알림을 겹쳐 띄우지 않게 막겠습니다."),
    ("boss", "그래, 그렇게 해줘."),
    ("muse", "안내 글은 그대로 두고 자리만 옮기면 됩니다."),
    ("coco", "대화 칸 높이는 건드리지 않습니다."),
]

MESSAGES = []
for i, (who, text) in enumerate(LINES, start=1):
    agent = next(a for a in AGENTS if a["id"] == who)
    MESSAGES.append({
        "id": 900 + i,
        "senderId": who,
        "senderName": agent["name"],
        "senderEmoji": agent["emoji"],
        "senderType": "user" if who == "boss" else "agent",
        "content": text,
        "createdAt": iso(now - timedelta(minutes=len(LINES) - i)),
        "attachments": [],
        "meta": {},
    })


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _api(self, path, query):
        if path.endswith("/team-chat/messages"):
            since = 0
            m = re.search(r"since=(\d+)", query)
            if m:
                since = int(m.group(1))
            etag = '"mock-%d-%d"' % (len(MESSAGES), MESSAGES[-1]["id"])
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            return self._json({"ok": True, "messages": [r for r in MESSAGES if r["id"] > since],
                               "agents": AGENTS, "total": len(MESSAGES), "serverTime": iso(now),
                               "nextSince": MESSAGES[-1]["id"], "etag": etag})
        if path.endswith("/team-chat/status"):
            return self._json({"ok": True, "agents": AGENTS})
        if path.endswith("/pickle-ping"):
            return self._json(PINGS)
        return self._json({"ok": True})

    def do_GET(self):
        path = self.path.split("?")[0]
        query = self.path.split("?")[1] if "?" in self.path else ""
        if path.startswith("/api/"):
            return self._api(path, query)
        return super().do_GET()

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        return self._api(self.path.split("?")[0], "")

    def do_PATCH(self):
        return self.do_POST()


def serve():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def is_known_noise(text):
    return ("frame-ancestors" in text or "Access is denied for this document" in text)


def snapshot(page):
    return page.evaluate("""() => {
      const box = (sel) => { const el = document.querySelector(sel); if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
                 height: Math.round(r.height), scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
                 scrollTop: Math.round(el.scrollTop), overflowY: getComputedStyle(el).overflowY }; };
      const row = document.querySelector('.panel[data-panel="team-chat"] .panel-title-row');
      const notify = document.querySelector('#tc-notify');
      const help = document.querySelector('#tc-help');
      const body = document.querySelector('#tc-help .tc-help-body');
      const rRow = row ? row.getBoundingClientRect() : null;
      const rNotify = notify ? notify.getBoundingClientRect() : null;
      const rHelp = help ? help.getBoundingClientRect() : null;
      const rBody = body ? body.getBoundingClientRect() : null;
      return {
        vw: window.innerWidth, vh: window.innerHeight,
        docScroll: document.documentElement.scrollHeight, docClient: document.documentElement.clientHeight,
        titleRow: rRow ? { top: Math.round(rRow.top), height: Math.round(rRow.height) } : null,
        notify: rNotify ? { left: Math.round(rNotify.left), right: Math.round(rNotify.right), top: Math.round(rNotify.top), bottom: Math.round(rNotify.bottom) } : null,
        help: rHelp ? { left: Math.round(rHelp.left), right: Math.round(rHelp.right), top: Math.round(rHelp.top), bottom: Math.round(rHelp.bottom) } : null,
        helpInsideTitleRow: !!(help && row && row.contains(help)),
        helpOpen: !!(help && help.open),
        helpBodyVisible: !!(rBody && rBody.width > 0 && rBody.height > 0 && getComputedStyle(body).visibility !== 'hidden'),
        /* 접힌 details 의 글은 Chrome 이 ::details-content 로 가려 화면에 안 그려진다 —
           그 자리를 찍어 보면(#tc-help 안이면) 진짜 보이는 것이다. */
        helpBodyHit: (() => {
          if (!rBody) return false;
          const el = document.elementFromPoint(Math.round(rBody.left + rBody.width / 2), Math.round(rBody.top + 20));
          return !!(el && document.querySelector('#tc-help') && document.querySelector('#tc-help').contains(el));
        })(),
        helpBody: rBody ? { left: Math.round(rBody.left), right: Math.round(rBody.right), top: Math.round(rBody.top), height: Math.round(rBody.height) } : null,
        tcFixed: document.body.classList.contains('tc-fixed'),
        timeline: box('#tc-timeline'),
        compose: box('.tc-compose'),
        wakeBtns: document.querySelectorAll('.tc-wake, [data-tc-wake]').length,
        wakeTags: [...document.querySelectorAll('[data-tc-wake]')].map((el) => el.tagName + ':' + el.dataset.tcWake),
        callBarButtons: [...document.querySelectorAll('.tc-compose-foot [data-pp-bar] [data-pp-call]')].map((el) => el.dataset.ppCall),
      };
    }""")


def run():
    from playwright.sync_api import sync_playwright

    os.makedirs(SHOT_DIR, exist_ok=True)
    srv, port = serve()
    base = f"http://127.0.0.1:{port}/"
    results = []
    errors = []

    def check(name, ok, detail=""):
        results.append((name, bool(ok), detail))
        print(("PASS " if ok else "FAIL ") + name + ("  [" + str(detail) + "]" if detail else ""))

    session = {"mode": "idpw", "token": "mock-token", "key": "", "remember": True, "login": "mock",
               "avatar": "", "repos": {"pokemoa": True, "bokjimoa": True},
               "expiresAt": iso(now + timedelta(days=3))}

    with sync_playwright() as p:
        browser = p.chromium.launch()

        def api_route(route):
            req = route.request
            if req.method == "OPTIONS":
                return route.fulfill(status=204, headers={
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
                })
            url = req.url.split("?")[0]
            if url.endswith("/team-chat/messages"):
                since = 0
                m = re.search(r"since=(\d+)", req.url)
                if m:
                    since = int(m.group(1))
                etag = '"mock-%d-%d"' % (len(MESSAGES), MESSAGES[-1]["id"])
                if req.headers.get("if-none-match") == etag and since:
                    return route.fulfill(status=304, headers={"ETag": etag, "Access-Control-Allow-Origin": "*"})
                return route.fulfill(status=200, headers={
                    "content-type": "application/json; charset=utf-8",
                    "Access-Control-Allow-Origin": "*", "ETag": etag,
                }, body=json.dumps({"ok": True, "messages": [r for r in MESSAGES if r["id"] > since],
                                   "agents": AGENTS, "total": len(MESSAGES), "serverTime": iso(now),
                                   "nextSince": MESSAGES[-1]["id"], "etag": etag}, ensure_ascii=False))
            if url.endswith("/team-chat/status"):
                return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                          "Access-Control-Allow-Origin": "*"},
                                     body=json.dumps({"ok": True, "agents": AGENTS}, ensure_ascii=False))
            if url.endswith("/pickle-ping"):
                return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                          "Access-Control-Allow-Origin": "*"},
                                     body=json.dumps(PINGS, ensure_ascii=False))
            return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                      "Access-Control-Allow-Origin": "*"},
                                 body=json.dumps({"ok": True, "targets": []}, ensure_ascii=False))

        def open_page(ctx):
            page = ctx.new_page()
            page.on("console", lambda m: errors.append(f"console:{m.type}:{m.text}") if (m.type == "error" and not is_known_noise(m.text)) else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror:{e}") if not is_known_noise(str(e)) else None)
            page.route("**/api/**", api_route)
            page.route("https://bokjimoa.onrender.com/**", api_route)
            page.add_init_script("localStorage.setItem('moa-admin.session', %s);" % json.dumps(json.dumps(session)))
            page.add_init_script("try{localStorage.removeItem('moa-admin.team-chat.auto');}catch(e){}")
            page.goto(base + "#team-chat", wait_until="domcontentloaded")
            page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
            page.wait_for_timeout(1200)
            return page

        # ── PC 1280×900 ──
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = open_page(ctx)
        d = snapshot(page)
        print("PC:", json.dumps(d, ensure_ascii=False))

        check("PC: 안내·규칙이 제목 줄 안에 있음", d["helpInsideTitleRow"], d["helpInsideTitleRow"])
        check("PC: 🔔 알림 켜기 오른쪽에 붙음", d["notify"] and d["help"] and d["help"]["left"] >= d["notify"]["right"] - 2,
              f"notify.right={d['notify'] and d['notify']['right']} help.left={d['help'] and d['help']['left']}")
        check("PC: 같은 줄(세로로 겹침)", d["notify"] and d["help"] and d["help"]["top"] < d["notify"]["bottom"] and d["notify"]["top"] < d["help"]["bottom"],
              f"notify={d['notify']} help.top={d['help'] and d['help']['top']}")
        check("PC: 접힌 상태에서 안내 글 숨김", not d["helpOpen"] and not d["helpBodyHit"], f"open={d['helpOpen']} hit={d['helpBodyHit']}")
        check("PC: 제목 줄이 한 줄(≤44px)", d["titleRow"]["height"] <= 44, f"h={d['titleRow']['height']}")
        check("PC: 위쪽 [📣 깨우기] 버튼 없음", d["wakeBtns"] == 1 and d["wakeTags"] == ["BUTTON:muse"], f"{d['wakeTags']}")
        check("PC: 호출은 아래 호출 바 한 곳", d["callBarButtons"] == ["all", "coco", "judy", "muse"], f"{d['callBarButtons']}")
        check("PC: 바깥 페이지 스크롤 없음", d["docScroll"] <= d["docClient"] + 1, f"{d['docScroll']}/{d['docClient']}")
        check("PC: 입력칸이 화면 바닥", 0 <= d["vh"] - d["compose"]["bottom"] <= 20, f"gap={d['vh'] - d['compose']['bottom']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-1280x900.png"))

        # 펼치기 — 안내 판이 떠 있는지, 대화 칸·입력칸을 밀지 않는지
        page.click("#tc-help > summary")
        page.wait_for_timeout(400)
        o = snapshot(page)
        print("PC-OPEN:", json.dumps(o, ensure_ascii=False))
        check("PC: 펼치면 안내 판이 보임", o["helpOpen"] and o["helpBodyHit"], f"open={o['helpOpen']} hit={o['helpBodyHit']}")
        check("PC: 안내 판이 화면 안(좌우)", o["helpBody"] and o["helpBody"]["left"] >= 0 and o["helpBody"]["right"] <= o["vw"],
              f"{o['helpBody']}")
        check("PC: 펼쳐도 대화 칸 높이 그대로", abs(o["timeline"]["height"] - d["timeline"]["height"]) <= 2,
              f"{d['timeline']['height']} → {o['timeline']['height']}")
        check("PC: 펼쳐도 입력칸은 바닥 그대로", 0 <= o["vh"] - o["compose"]["bottom"] <= 20, f"gap={o['vh'] - o['compose']['bottom']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-help-open.png"))
        page.click("#tc-help > summary")
        page.wait_for_timeout(250)

        # 위 빨간 점을 누르면 그 AI만 호출
        ping_posts = []
        page.on("request", lambda r: ping_posts.append(r.post_data) if (r.method == "POST" and "pickle-ping" in r.url) else None)
        page.click("button.tc-alive-dot.is-wake")
        page.wait_for_timeout(700)
        sent = " ".join([x or "" for x in ping_posts])
        check("PC: 멈춘 AI 점을 누르면 그 AI만 호출(muse)", len(ping_posts) >= 1 and '"muse"' in sent, f"{len(ping_posts)}건 {sent[:160]}")
        ctx.close()

        # ── 폰 390×844 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = open_page(ctx)
        m = snapshot(page)
        print("MOBILE:", json.dumps(m, ensure_ascii=False))
        check("폰: 안내·규칙이 제목 줄 안·알림 켜기 오른쪽", m["helpInsideTitleRow"] and m["help"] and m["notify"] and m["help"]["left"] >= m["notify"]["right"] - 2,
              f"notify.right={m['notify'] and m['notify']['right']} help.left={m['help'] and m['help']['left']}")
        check("폰: 제목 줄이 두 줄로 늘지 않음(≤44px)", m["titleRow"]["height"] <= 44, f"h={m['titleRow']['height']}")
        check("폰: 안내·규칙 칩이 화면 안", m["help"]["right"] <= m["vw"] + 1, f"right={m['help']['right']} vw={m['vw']}")
        check("폰: 바깥 페이지 스크롤 없음", m["docScroll"] <= m["docClient"] + 1, f"{m['docScroll']}/{m['docClient']}")
        check("폰: 대화 칸만 스크롤", m["timeline"]["scrollHeight"] > m["timeline"]["clientHeight"] and m["timeline"]["overflowY"] == "auto",
              f"{m['timeline']['scrollHeight']}/{m['timeline']['clientHeight']} {m['timeline']['overflowY']}")
        check("폰: 입력칸이 화면 바닥", 0 <= m["vh"] - m["compose"]["bottom"] <= 20, f"gap={m['vh'] - m['compose']['bottom']}")
        check("폰: 깨우기 버튼은 빨간 점 하나뿐", m["wakeBtns"] == 1 and m["wakeTags"] == ["BUTTON:muse"], f"{m['wakeTags']}")
        check("폰: 호출 바 한 곳", m["callBarButtons"] == ["all", "coco", "judy", "muse"], f"{m['callBarButtons']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-390x844.png"))

        page.tap("#tc-help > summary")
        page.wait_for_timeout(400)
        mo = snapshot(page)
        check("폰: 펼친 안내 판이 화면 안", mo["helpBodyHit"] and mo["helpBody"]["left"] >= 0 and mo["helpBody"]["right"] <= mo["vw"] + 1,
              f"{mo['helpBody']} vw={mo['vw']}")
        check("폰: 펼쳐도 대화 칸 높이 그대로", abs(mo["timeline"]["height"] - m["timeline"]["height"]) <= 2,
              f"{m['timeline']['height']} → {mo['timeline']['height']}")
        check("폰: 펼쳐도 입력칸 바닥", 0 <= mo["vh"] - mo["compose"]["bottom"] <= 20, f"gap={mo['vh'] - mo['compose']['bottom']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-help-open.png"))
        ctx.close()
        browser.close()

    srv.shutdown()
    check("JS 오류 0건", not errors, f"{len(errors)}건 {errors[:4]}")

    failed = [r for r in results if not r[1]]
    print("\n결과: %d/%d 통과" % (len(results) - len(failed), len(results)))
    if failed:
        for name, _, detail in failed:
            print("  FAIL:", name, detail)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(run())
