#!/usr/bin/env python3
"""v=137 검증 — 📱 폰 팀 채팅 간소화(#669 ~ #679) · 개별 AI 호출을 위쪽 AI 칩으로 통합(#672).

로컬 정적 서버로 moa-admin 을 띄우고 /api/admin/** 응답은 모킹한다(실서버·실데이터 접근 없음).
Playwright 로 PC(1280×900)·폰(390×844)에서 확인한다.

확인 항목
 A. 폰(#669·#670) — 입력창 위 @코코 @주디 @리나 @전체 칩이 보이지 않는다 / PC 에서는 그대로
 B. 폰(#671) — 제목 줄의 「테스트」 버튼이 보이지 않는다(알림이 켜져 hidden 이 풀린 상태에서도) / PC 는 그대로
 C. 폰(#677·#678) — 하단 상태 문구(‘서버와 연결됨 · 방금 전’ · ‘10초마다 새로고침’)가 보이지 않는다 / PC 는 그대로
 D. 폰(#678·#679) — 🔄 새로고침·🧹 방 비우기가 이모지만, aria-label·title 은 남아 있다 / PC 는 글씨 그대로
 E. 폰(#672) — 하단 툴바가 [📣 셋 다] + [🔄] + [🧹] 세 개뿐이고, 가로 슬라이딩 없이 한 줄에 들어간다
 F. 위쪽 AI 칩 3개가 모두 ‘상태 점 + 그 AI만 부르는 버튼’ — 눌러서 그 AI만 호출되는지 실제 POST 로 확인
 G. v=136 회귀 없음 — ⓘ 안내·규칙 칩 위치·펼침, 고정 레이아웃(바깥 스크롤 없음·대화 칸만 스크롤·입력칸 바닥)
 H. 메모장 호출 바는 예전 그대로(📣 셋 다 + 개별 셋) — 팀 채팅만 통합한 것이 확인된다
 I. JS 오류 0건
"""
import json
import os
import re
import threading
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = "/workspace/screenshots/teamchat-v137-2026-12-15"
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
    # 리나는 한참 조용한 상태(🔴 멈춤) — 상태 색이 달라도 칩이 눌리는지 함께 본다.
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
    ("boss", "폰으로 보면 입력 위에 @코코 @주디 @리나 @전체 칩이랑 아래 상태 문구가 자리를 다 잡아먹네"),
    ("coco", "네 부장님, 폰에서는 멘션 칩·테스트·하단 상태 문구를 숨기겠습니다."),
    ("judy", "새로고침·방 비우기는 이모지만 남기고 aria-label 은 그대로 둘게요."),
    ("muse", "위쪽 AI 칩에 상태 점과 개별 호출을 합치고, 아래는 셋 다만 남기면 됩니다."),
    ("boss", "위에 있는 칩 누르면 그 AI가 불려야 해"),
    ("coco", "칩을 누르면 그 AI에게만 호출 신호가 가게 했습니다."),
    ("judy", "폰에서 한 줄에 딱 들어오는지도 봤습니다."),
    ("boss", "그래, 그렇게 해줘."),
    ("muse", "데스크톱은 그대로 두면 됩니다."),
    ("coco", "네, 폰 폭에서만 접었습니다."),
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

    def log_message(self, *args):
        pass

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


SNAPSHOT_JS = """() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
             width: Math.round(r.width), height: Math.round(r.height), display: getComputedStyle(el).display,
             visible: !!(r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') }; };
  const box = (sel) => { const el = document.querySelector(sel); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
             height: Math.round(r.height), width: Math.round(r.width),
             scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
             scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
             scrollTop: Math.round(el.scrollTop), overflowY: getComputedStyle(el).overflowY,
             overflowX: getComputedStyle(el).overflowX }; };
  const foot = document.querySelector('.tc-compose-foot');
  const footBtns = foot ? [...foot.querySelectorAll('button')].map((el) => ({
    id: el.id || '', ppCall: el.dataset.ppCall || '', text: (el.innerText || '').replace(/\\s+/g, ' ').trim(),
    aria: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || '', r: rect(el) })) : [];
  const callBtns = [...document.querySelectorAll('.tc-compose-foot [data-pp-bar] [data-pp-call]')].map((el) => el.dataset.ppCall);
  const memoCalls = [...document.querySelectorAll('[data-pp-bar][data-pp-source="memo"] [data-pp-call]')].map((el) => el.dataset.ppCall);
  const chips = [...document.querySelectorAll('#tc-alive [data-tc-wake]')].map((el) => ({
    id: el.dataset.tcWake, tag: el.tagName, cls: el.className, r: rect(el),
    aria: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || '' }));
  const spans = [...document.querySelectorAll('#tc-alive [data-tc-alive]')].map((el) => el.dataset.tcAlive);
  const txt = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display : null; };
  const row = document.querySelector('.panel[data-panel="team-chat"] .panel-title-row');
  const notify = document.querySelector('#tc-notify');
  const help = document.querySelector('#tc-help');
  const helpBody = document.querySelector('#tc-help .tc-help-body');
  return {
    vw: window.innerWidth, vh: window.innerHeight,
    docScroll: document.documentElement.scrollHeight, docClient: document.documentElement.clientHeight,
    titleRowH: row ? Math.round(row.getBoundingClientRect().height) : null,
    notify: rect(notify), help: rect(help),
    helpInsideTitleRow: !!(help && row && row.contains(help)),
    helpBodyVisible: !!(helpBody && helpBody.getBoundingClientRect().width > 0 && getComputedStyle(helpBody).visibility !== 'hidden'),
    helpBodyRect: rect(helpBody),
    tcFixed: document.body.classList.contains('tc-fixed'),
    timeline: box('#tc-timeline'), compose: box('.tc-compose'), foot: box('.tc-compose-foot'),
    mentions: rect(document.querySelector('#tc-mentions')),
    syncDisplay: txt('#tc-sync'), autoDisplay: txt('.tc-auto'),
    refreshTxtDisplay: txt('#tc-refresh .tc-txt'), clearTxtDisplay: txt('#tc-clear-room .tc-txt'),
    refresh: rect(document.querySelector('#tc-refresh')), clear: rect(document.querySelector('#tc-clear-room')),
    refreshAria: (document.querySelector('#tc-refresh') || {}).getAttribute ? document.querySelector('#tc-refresh').getAttribute('aria-label') : null,
    refreshTitle: (document.querySelector('#tc-refresh') || {}).getAttribute ? document.querySelector('#tc-refresh').getAttribute('title') : null,
    clearAria: (document.querySelector('#tc-clear-room') || {}).getAttribute ? document.querySelector('#tc-clear-room').getAttribute('aria-label') : null,
    clearTitle: (document.querySelector('#tc-clear-room') || {}).getAttribute ? document.querySelector('#tc-clear-room').getAttribute('title') : null,
    notifyTest: rect(document.querySelector('#tc-notify-test')),
    footBtns, callBtns, memoCalls, chips, chipSpans: spans,
    ppBarDisplay: txt('.tc-compose-foot [data-pp-bar]'),
  };
}"""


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

        # ── PC 1280×900 — 폰에서만 접었는지(회귀 없음) ──
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = open_page(ctx)
        ping_posts = []
        page.on("request", lambda r: ping_posts.append(r.post_data) if (r.method == "POST" and "pickle-ping" in r.url) else None)
        d = page.evaluate(SNAPSHOT_JS)
        print("PC:", json.dumps(d, ensure_ascii=False))

        check("PC: @멘션 칩 그대로 보임", bool(d["mentions"] and d["mentions"]["visible"]),
              d["mentions"] and d["mentions"]["display"])
        check("PC: 하단 상태 문구 그대로 보임", d["syncDisplay"] != "none" and d["autoDisplay"] != "none",
              f"sync={d['syncDisplay']} auto={d['autoDisplay']}")
        check("PC: 새로고침·방 비우기 글씨 그대로", d["refreshTxtDisplay"] != "none" and d["clearTxtDisplay"] != "none",
              f"{d['refreshTxtDisplay']}/{d['clearTxtDisplay']}")
        check("PC: 아래 호출 바는 📣 셋 다 하나", d["callBtns"] == ["all"], d["callBtns"])
        check("PC: AI 칩 3개 모두 버튼", [c["tag"] for c in d["chips"]] == ["BUTTON"] * 3 and [c["id"] for c in d["chips"]] == ["coco", "judy", "muse"],
              [c["tag"] + ":" + c["id"] for c in d["chips"]])
        check("PC: 메모장 호출 바는 예전 그대로(넷)", d["memoCalls"] == ["all", "coco", "judy", "muse"], d["memoCalls"])
        check("PC: ⓘ 안내·규칙이 제목 줄·알림 오른쪽", d["helpInsideTitleRow"] and d["help"] and d["notify"] and d["help"]["left"] >= d["notify"]["right"] - 2,
              f"notify.right={d['notify'] and d['notify']['right']} help.left={d['help'] and d['help']['left']}")
        check("PC: 제목 줄 한 줄(≤44px)", d["titleRowH"] <= 44, f"h={d['titleRowH']}")
        check("PC: 바깥 페이지 스크롤 없음", d["docScroll"] <= d["docClient"] + 1, f"{d['docScroll']}/{d['docClient']}")
        check("PC: 입력칸이 화면 바닥", 0 <= d["vh"] - d["compose"]["bottom"] <= 20, f"gap={d['vh'] - d['compose']['bottom']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-1280x900.png"))

        # 테스트 버튼 — 알림이 켜져 hidden 이 풀린 상태에서도 PC 에서는 보여야 한다
        page.evaluate("() => { const b = document.getElementById('tc-notify-test'); if (b) b.hidden = false; }")
        page.wait_for_timeout(150)
        t = page.evaluate("() => { const b = document.getElementById('tc-notify-test'); const r = b.getBoundingClientRect(); return { display: getComputedStyle(b).display, visible: r.width > 0 && r.height > 0 }; }")
        check("PC: 「테스트」는 보임(알림 켠 상태)", t["display"] != "none" and t["visible"], str(t))
        page.evaluate("() => { const b = document.getElementById('tc-notify-test'); if (b) b.hidden = true; }")

        # 위쪽 AI 칩을 누르면 그 AI만 호출 — 셋 다 차례로
        for target in ("coco", "judy", "muse"):
            ping_posts.clear()
            page.click(f'#tc-alive button[data-tc-wake="{target}"]')
            page.wait_for_timeout(600)
            sent = " ".join([x or "" for x in ping_posts])
            only = f'"{target}"' in sent and all(f'"{other}"' not in sent for other in ("coco", "judy", "muse") if other != target)
            check(f"PC: 위 칩 {target} 누르면 그 AI만 호출", len(ping_posts) == 1 and only, f"{len(ping_posts)}건 {sent[:120]}")
        # 셋 다 버튼은 예전처럼 셋 모두
        ping_posts.clear()
        page.click('.tc-compose-foot [data-pp-call="all"]')
        page.wait_for_timeout(600)
        sent = " ".join([x or "" for x in ping_posts])
        check("PC: 「📣 셋 다」는 셋 모두 호출", len(ping_posts) == 1 and all(f'"{t}"' in sent for t in ("coco", "judy", "muse")),
              f"{len(ping_posts)}건 {sent[:140]}")
        ctx.close()

        # ── 폰 390×844 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = open_page(ctx)
        mp = []
        page.on("request", lambda r: mp.append(r.post_data) if (r.method == "POST" and "pickle-ping" in r.url) else None)
        m = page.evaluate(SNAPSHOT_JS)
        print("MOBILE:", json.dumps(m, ensure_ascii=False))

        check("폰: @멘션 칩 숨김(#669·#670)", not m["mentions"] or not m["mentions"]["visible"],
              m["mentions"] and f"{m['mentions']['display']} {m['mentions']['width']}x{m['mentions']['height']}")
        check("폰: 하단 상태 문구 숨김(#677·#678)", m["syncDisplay"] == "none" and m["autoDisplay"] == "none",
              f"sync={m['syncDisplay']} auto={m['autoDisplay']}")
        check("폰: 새로고침·방 비우기는 이모지만(#679)", m["refreshTxtDisplay"] == "none" and m["clearTxtDisplay"] == "none",
              f"{m['refreshTxtDisplay']}/{m['clearTxtDisplay']}")
        check("폰: aria-label·title 유지(접근성)", m["refreshAria"] == "새로고침" and m["clearAria"] == "방 비우기"
              and m["refreshTitle"] and m["clearTitle"],
              f"{m['refreshAria']}/{m['clearAria']}")
        vis_btns = [b for b in m["footBtns"] if b["r"] and b["r"]["visible"]]
        check("폰: 하단 툴바 버튼은 셋뿐(#672)", [b["ppCall"] or b["id"] for b in vis_btns] == ["all", "tc-refresh", "tc-clear-room"],
              [(b["ppCall"] or b["id"], b["text"]) for b in vis_btns])
        tops = [b["r"]["top"] for b in vis_btns]
        same_row = (max(tops) - min(tops)) <= 2  # 버튼 높이가 1px 달라도 같은 줄이면 통과
        inside = m["foot"] and all(b["r"]["right"] <= m["foot"]["right"] + 1 for b in vis_btns)
        no_slide = m["foot"] and m["foot"]["scrollWidth"] <= m["foot"]["clientWidth"] + 1
        check("폰: 셋이 한 줄에 들어감(가로 슬라이딩 없음)", same_row and inside and no_slide,
              f"tops={[b['r']['top'] for b in vis_btns]} footRight={m['foot'] and m['foot']['right']} "
              f"scrollW={m['foot'] and m['foot']['scrollWidth']}/{m['foot'] and m['foot']['clientWidth']} overX={m['foot'] and m['foot']['overflowX']}")
        check("폰: AI 칩 3개 모두 버튼(상태 점 겸 호출)", [c["tag"] for c in m["chips"]] == ["BUTTON"] * 3
              and [c["id"] for c in m["chips"]] == ["coco", "judy", "muse"] and all(c["r"]["visible"] for c in m["chips"]),
              [c["tag"] + ":" + c["id"] + f"({c['cls']})" for c in m["chips"]])

        # 기준 화면 사진은 탭 테스트 전에 찍는다(토스트가 화면을 가리지 않게).
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-390x844.png"))
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-foot-390x844.png"),
                        clip={"x": 0, "y": max(0, m["foot"]["top"] - 96), "width": 390,
                              "height": min(844 - max(0, m["foot"]["top"] - 96), 250)})

        # 폰에서 위 칩 탭 → 그 AI만 호출
        for target in ("coco", "judy", "muse"):
            mp.clear()
            page.tap(f'#tc-alive button[data-tc-wake="{target}"]')
            page.wait_for_timeout(600)
            sent = " ".join([x or "" for x in mp])
            only = f'"{target}"' in sent and all(f'"{other}"' not in sent for other in ("coco", "judy", "muse") if other != target)
            check(f"폰: 위 칩 {target} 탭하면 그 AI만 호출", len(mp) == 1 and only, f"{len(mp)}건 {sent[:120]}")

        # 폰 회귀 — 고정 레이아웃
        check("폰: 바깥 페이지 스크롤 없음", m["docScroll"] <= m["docClient"] + 1, f"{m['docScroll']}/{m['docClient']}")
        check("폰: 대화 칸만 스크롤", m["timeline"]["scrollHeight"] > m["timeline"]["clientHeight"] and m["timeline"]["overflowY"] == "auto",
              f"{m['timeline']['scrollHeight']}/{m['timeline']['clientHeight']} {m['timeline']['overflowY']}")
        check("폰: 입력칸이 화면 바닥", 0 <= m["vh"] - m["compose"]["bottom"] <= 20, f"gap={m['vh'] - m['compose']['bottom']}")
        check("폰: 제목 줄 두 줄로 늘지 않음(≤44px)", m["titleRowH"] <= 44, f"h={m['titleRowH']}")
        # 칩을 눌러 호출한 뒤의 화면(토스트)도 한 장 남긴다.
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-after-call-390x844.png"))

        # 호출 직후처럼 ‘호출 중’ 배지가 붙은 날에도 가로로 넘치지 않는지 한 번 더 본다.
        PINGS["pings"]["coco"]["pending"] = True
        PINGS["pings"]["coco"]["requestedAt"] = iso(now)
        PINGS["pendingTargets"] = ["coco"]
        page.reload(wait_until="load")
        page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
        page.wait_for_timeout(1200)
        b = page.evaluate(SNAPSHOT_JS)
        bvis = [x for x in b["footBtns"] if x["r"] and x["r"]["visible"]]
        tools = [x for x in bvis if x["ppCall"] or x["id"] in ("tc-refresh", "tc-clear-room")]
        check("폰: 호출 중 배지가 붙어도 화면 밖으로 넘치지 않음",
              (max(x["r"]["top"] for x in tools) - min(x["r"]["top"] for x in tools)) <= 2
              and all(x["r"]["right"] <= b["foot"]["right"] + 1 for x in bvis)
              and b["compose"]["scrollWidth"] <= b["compose"]["clientWidth"] + 1,
              f"tools={[(x['ppCall'] or x['id'], x['r']['top'], x['r']['right']) for x in tools]} "
              f"footRight={b['foot']['right']} composeScrollW={b['compose']['scrollWidth']}/{b['compose']['clientWidth']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-pending-390x844.png"))
        PINGS["pings"]["coco"]["pending"] = False
        PINGS["pendingTargets"] = []
        page.reload(wait_until="load")
        page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
        page.wait_for_timeout(900)

        # 테스트 버튼 — 알림이 켜져 hidden 이 풀린 상태에서도 폰에서는 숨김
        page.evaluate("() => { const b = document.getElementById('tc-notify-test'); if (b) b.hidden = false; }")
        page.wait_for_timeout(150)
        t2 = page.evaluate("() => { const b = document.getElementById('tc-notify-test'); const r = b.getBoundingClientRect(); return { display: getComputedStyle(b).display, visible: r.width > 0 && r.height > 0 }; }")
        check("폰: 「테스트」 숨김(#671)", t2["display"] == "none" and not t2["visible"], str(t2))
        page.evaluate("() => { const b = document.getElementById('tc-notify-test'); if (b) b.hidden = true; }")
        ctx.close()

        # ── 아주 좁은 폰 360×740 — 한 줄에 그대로 들어가는지 한 번 더 ──
        ctx = browser.new_context(viewport={"width": 360, "height": 740}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = open_page(ctx)
        s = page.evaluate(SNAPSHOT_JS)
        vis = [b for b in s["footBtns"] if b["r"] and b["r"]["visible"]]
        check("360폰: 셋이 한 줄·가로 슬라이딩 없음",
              (max(b["r"]["top"] for b in vis) - min(b["r"]["top"] for b in vis)) <= 2
              and all(b["r"]["right"] <= s["foot"]["right"] + 1 for b in vis)
              and s["foot"]["scrollWidth"] <= s["foot"]["clientWidth"] + 1,
              f"scrollW={s['foot']['scrollWidth']}/{s['foot']['clientWidth']} tops={[b['r']['top'] for b in vis]}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-360x740.png"))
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
