#!/usr/bin/env python3
"""v=135 검증 — 💬 팀 채팅 화면 고정(카톡·피클 대화창식).

로컬 정적 서버로 moa-admin 을 띄우고, /api/admin/** 응답은 모킹한다(실서버·실데이터 접근 없음).
Playwright 로 PC(1280×900)·폰(390×844 · 360×640)에서 확인한다.

확인 항목
 1. #team-chat 을 열면 바깥 페이지 스크롤이 없다(body/html scrollHeight == clientHeight)
 2. 대화 칸(.tc-timeline)만 안에서 스크롤된다(scrollHeight > clientHeight, overflow-y auto)
 3. 입력창(.tc-compose)이 화면 바닥에 붙어 있다(아래 여백 0~20px)
 4. 처음 열 때 최신 글(맨 아래)이 보인다(timeline.scrollTop == max)
 5. 입력 중에도 마지막 말풍선의 아래 끝이 입력창 위쪽보다 위에 있다(가려지지 않음)
 6. 폰에서 키보드가 올라온 상황(뷰포트 높이 축소)에서도 입력창이 바닥에 붙고 마지막 글이 보인다
 7. 다른 탭(① 공지·팝업)으로 나가면 예전 레이아웃(바깥 스크롤)으로 돌아온다(body.tc-fixed 없음)
 8. JS 오류 0건
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT_DIR = "/workspace/screenshots/teamchat-v135-2026-12-15"
KST = timezone(timedelta(hours=9))

# ───────── 모킹 자료 ─────────
now = datetime.now(KST)


def iso(dt):
    return dt.isoformat(timespec="seconds")


AGENTS = [
    {"id": "boss", "name": "부장님", "emoji": "👤", "color": "#2c5bf6", "type": "user", "isBoss": True, "role": "사람"},
    {"id": "coco", "name": "코코", "emoji": "🥥", "color": "#f59e0b", "type": "pickle", "role": "실행",
     "lastSeenAt": iso(now - timedelta(minutes=1)), "everyMin": 5},
    {"id": "judy", "name": "주디", "emoji": "🐰", "color": "#8b5cf6", "type": "pickle", "role": "메인·컨펌",
     "lastSeenAt": iso(now - timedelta(minutes=2)), "everyMin": 5},
    {"id": "muse", "name": "리나", "emoji": "🎨", "color": "#ec4899", "type": "external_api", "role": "데이터 확충·분석",
     "lastSeenAt": iso(now - timedelta(minutes=3)), "everyMin": 10},
]

LINES = [
    ("boss", "팀 채팅 탭 좀 손봐줘. 쓸 때마다 아래로 내려서 입력하는 게 너무 번거로워."),
    ("coco", "확인했습니다 부장님. 지금은 타임라인이 화면 길이만큼 늘어나서 문서 전체가 스크롤되는 구조예요."),
    ("judy", "카톡처럼 방 안에서만 스크롤되고 입력칸이 바닥에 붙어 있으면 그 문제가 한 번에 없어집니다."),
    ("boss", "그렇게 해줘. 작성 중일 때 내용이 안 보이는 것도 같이."),
    ("coco", "타임라인만 flex: 1 로 남기고 나머지는 고정하면 됩니다. 폰 키보드는 visualViewport 로 잡을게요."),
    ("judy", "폰에서는 100dvh 가 키보드 높이를 못 따라가는 기기가 있어서 --tc-vv-h 를 따로 넣는 게 안전합니다."),
    ("muse", "안내문·첨부 힌트·호출 규율은 접어 두면 대화 칸이 훨씬 넓어집니다. 필요할 때 펼치면 되니까요."),
    ("boss", "좋아. 그렇게 가고 라이브에서 확인까지 해줘."),
    ("coco", "네, 수정하고 PC·폰 뷰포트로 스크롤·입력창 위치 확인하겠습니다."),
    ("judy", "확인 항목은 다섯 가지로 잡았어요 — 바깥 스크롤 없음, 대화 칸만 스크롤, 입력창 바닥 고정, 최신 글 보임, 키보드 위에서도 안 가림."),
    ("muse", "말풍선이 길어지는 경우도 한 번 봐 주세요. 아주 긴 글이 와도 입력칸이 밀리면 안 됩니다."),
    ("boss", "그리고 사진 올렸을 때도 마찬가지야. 사진 불러오면서 화면이 튀면 안 돼."),
    ("coco", "이미지 로드 뒤 pinBottomSoon 으로 다시 붙이는 처리는 그대로 살아 있습니다."),
    ("judy", "넓은 화면에서는 지금처럼 오른쪽 미리보기 레일을 접고 채팅이 전체 폭을 쓰게 유지합니다."),
    ("boss", "응. 다른 탭은 건드리지 말고 채팅 화면에서만 그렇게 해줘."),
    ("coco", "body.tc-fixed 클래스로 채팅 화면에서만 규칙이 걸리게 했습니다. 다른 탭은 그대로예요."),
    ("judy", "폰에서 주소창이 접히거나 화면이 돌아갈 때도 높이를 다시 맞춥니다."),
    ("muse", "긴 안내문을 접는 대신 ‘ⓘ 안내·규칙’으로 남겨 두면 처음 쓰는 사람도 찾을 수 있습니다."),
    ("boss", "오케이. 그 상태로 배포하고 결과 알려줘."),
    ("coco", "배포 후 라이브 주소에서 실제 반영까지 확인해 보고드리겠습니다."),
    ("judy", "지금 올린 화면처럼 입력칸이 바닥에 붙어 있으면 매번 내려서 칠 일이 없어집니다."),
    ("boss", "맞아. 그게 제일 불편했어."),
    ("muse", "카톡·피클 대화창과 같은 구조라 손에 익기도 빠를 겁니다."),
    ("coco", "10초 자동 새로고침은 위로 올려 읽는 중에는 따라 내려가지 않게 그대로 두었습니다."),
    ("judy", "새 글이 와도 보던 자리를 뺏지 않고, 맨 아래를 보고 있을 때만 따라갑니다."),
    ("boss", "좋네. 이제 좀 편해지겠다."),
    ("coco", "확인 끝나면 스크린샷도 함께 붙여 두겠습니다."),
    ("judy", "PC 1280×900, 폰 390×844로 캡처합니다."),
    ("muse", "폰에서 키보드 올라온 상태도 꼭 한 장 남겨 주세요."),
    ("boss", "그래, 그게 핵심이야."),
    ("coco", "네, 높이 줄인 상태로도 확인하겠습니다."),
    ("judy", "바깥 페이지 스크롤이 남아 있으면 그 자체가 실패로 보고 고치겠습니다."),
    ("boss", "잘 부탁해."),
    ("muse", "다른 화면(공지·문구)은 예전처럼 스크롤되는지도 확인해야 합니다."),
    ("coco", "채팅 화면을 나가면 body.tc-fixed 가 풀리는지로 확인합니다."),
    ("judy", "그리고 로그아웃·세션 만료 때도 풀어 두어야 잠금 화면이 스크롤을 잃지 않습니다."),
    ("boss", "오늘 중으로 끝내줄 수 있어?"),
    ("coco", "지금 작업 중입니다. 늦어도 오후 안에 배포하겠습니다."),
    ("judy", "확인 항목 통과하면 바로 보고드릴게요."),
]

MESSAGES = []
for i, (who, text) in enumerate(LINES, start=1):
    agent = next(a for a in AGENTS if a["id"] == who)
    created = now - timedelta(minutes=(len(LINES) - i) * 7 + 30)
    MESSAGES.append({
        "id": 1000 + i,
        "senderId": who,
        "senderName": agent["name"],
        "senderEmoji": agent["emoji"],
        "senderType": "user" if who == "boss" else "agent",
        "senderKind": "boss" if who == "boss" else "ai",
        "owner": who == "boss",
        "content": text,
        "createdAt": iso(created),
        "attachments": [],
        "meta": {},
    })

API_LOG = []


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            API_LOG.append(fmt % args)

    def _json(self, payload, status=200, headers=None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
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

    def do_PUT(self):
        return self.do_POST()

    def _api(self, path, query):
        if path.endswith("/team-chat/messages"):
            since = 0
            m = re.search(r"since=(\d+)", query)
            if m:
                since = int(m.group(1))
            rows = [r for r in MESSAGES if r["id"] > since]
            etag = '"mock-%d-%d"' % (len(MESSAGES), MESSAGES[-1]["id"])
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            return self._json({
                "ok": True,
                "messages": rows,
                "agents": AGENTS,
                "total": len(MESSAGES),
                "serverTime": iso(now),
                "nextSince": MESSAGES[-1]["id"],
                "etag": etag,
            }, headers={"ETag": etag})
        if path.endswith("/team-chat/status"):
            return self._json({"ok": True, "agents": AGENTS})
        if "/pickle-ping" in path:
            return self._json({"ok": True, "targets": []})
        return self._json({"ok": True})


def serve():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


def measure(page):
    return page.evaluate("""() => {
      const box = (sel) => { const el = document.querySelector(sel); if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
                 scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTop: Math.round(el.scrollTop),
                 overflowY: getComputedStyle(el).overflowY }; };
      const last = [...document.querySelectorAll('#tc-timeline .tc-msg')].pop();
      const lastBox = last ? last.getBoundingClientRect() : null;
      return {
        vw: window.innerWidth, vh: window.innerHeight,
        docScroll: document.documentElement.scrollHeight, docClient: document.documentElement.clientHeight,
        bodyOverflow: getComputedStyle(document.body).overflow,
        bodyHeight: Math.round(document.body.getBoundingClientRect().height),
        tcFixed: document.body.classList.contains('tc-fixed'),
        vvVar: getComputedStyle(document.documentElement).getPropertyValue('--tc-vv-h').trim(),
        timeline: box('#tc-timeline'),
        compose: box('.tc-compose'),
        input: box('#tc-input'),
        lastMsg: lastBox ? { top: Math.round(lastBox.top), bottom: Math.round(lastBox.bottom) } : null,
        msgCount: document.querySelectorAll('#tc-timeline .tc-msg').length,
      };
    }""")


def is_known_noise(text):
    """이전 판부터 있던 오류 — 사이트 미리보기 iframe(CSP frame-ancestors)과
    그 iframe 안에서 localStorage 를 읽을 때 나는 접근 거부. 이번 변경과 무관하다."""
    return ("frame-ancestors" in text
            or "Access is denied for this document" in text)


def run():
    from playwright.sync_api import sync_playwright

    os.makedirs(SHOT_DIR, exist_ok=True)
    srv, port = serve()
    base = f"http://127.0.0.1:{port}/"
    results = []
    errors = []

    def check(name, ok, detail=""):
        results.append((name, bool(ok), detail))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"console:{m.type}:{m.text}") if (m.type == "error" and not is_known_noise(m.text)) else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror:{e}") if not is_known_noise(str(e)) else None)

        def route(r):
            if r.request.method == "OPTIONS":
                return r.fulfill(status=204, headers={
                    "Access-Control-Allow-Origin": "*",
                    "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
                })
            url = r.request.url.split("?")[0]
            since = 0
            m = re.search(r"since=(\d+)", r.request.url)
            if m:
                since = int(m.group(1))
            if url.endswith("/team-chat/messages"):
                rows = [x for x in MESSAGES if x["id"] > since]
                etag = '"mock-%d-%d"' % (len(MESSAGES), MESSAGES[-1]["id"])
                if r.request.headers.get("if-none-match") == etag and since:
                    return r.fulfill(status=304, headers={"ETag": etag, "Access-Control-Allow-Origin": "*"})
                return r.fulfill(status=200, headers={
                    "content-type": "application/json; charset=utf-8",
                    "Access-Control-Allow-Origin": "*",
                    "ETag": etag,
                }, body=json.dumps({
                    "ok": True, "messages": rows, "agents": AGENTS, "total": len(MESSAGES),
                    "serverTime": iso(now), "nextSince": MESSAGES[-1]["id"], "etag": etag,
                }, ensure_ascii=False))
            if url.endswith("/team-chat/status"):
                return r.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                      "Access-Control-Allow-Origin": "*"},
                                 body=json.dumps({"ok": True, "agents": AGENTS}, ensure_ascii=False))
            return r.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                  "Access-Control-Allow-Origin": "*"},
                             body=json.dumps({"ok": True, "targets": []}, ensure_ascii=False))

        page.route("**/api/**", route)
        page.route("https://bokjimoa.onrender.com/**", route)

        session = {"mode": "idpw", "token": "mock-token", "key": "", "remember": True, "login": "mock",
                   "avatar": "", "repos": {"pokemoa": True, "bokjimoa": True},
                   "expiresAt": iso(now + timedelta(days=3))}
        page.add_init_script("localStorage.setItem('moa-admin.session', %s);" % json.dumps(json.dumps(session)))
        page.add_init_script("try{localStorage.removeItem('moa-admin.team-chat.auto');}catch(e){}")

        page.goto(base + "#team-chat", wait_until="domcontentloaded")
        page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
        page.wait_for_timeout(1200)

        # ── PC 1280×900 ──
        d = measure(page)
        print("PC:", json.dumps(d, ensure_ascii=False))
        check("PC: body.tc-fixed", d["tcFixed"], d["tcFixed"])
        check("PC: 바깥 페이지 스크롤 없음", d["docScroll"] <= d["docClient"] + 1, f"docScroll={d['docScroll']} docClient={d['docClient']}")
        check("PC: 대화 칸만 스크롤", d["timeline"]["scrollHeight"] > d["timeline"]["clientHeight"] and d["timeline"]["overflowY"] == "auto",
              f"scrollHeight={d['timeline']['scrollHeight']} clientHeight={d['timeline']['clientHeight']} overflowY={d['timeline']['overflowY']}")
        check("PC: 입력창이 화면 바닥", 0 <= d["vh"] - d["compose"]["bottom"] <= 20, f"vh-compose.bottom={d['vh'] - d['compose']['bottom']}")
        check("PC: 처음에 최신 글(맨 아래)", abs(d["timeline"]["scrollTop"] - (d["timeline"]["scrollHeight"] - d["timeline"]["clientHeight"])) <= 4,
              f"scrollTop={d['timeline']['scrollTop']} max={d['timeline']['scrollHeight'] - d['timeline']['clientHeight']}")
        check("PC: 마지막 글이 입력창 위에 보임", d["lastMsg"]["bottom"] <= d["compose"]["top"] + 1,
              f"lastMsg.bottom={d['lastMsg']['bottom']} compose.top={d['compose']['top']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-1280x900.png"))

        # 안내 접기 확인 + 펼치기 캡처
        help_open = page.evaluate("() => document.querySelector('#tc-help') && document.querySelector('#tc-help').open")
        check("안내·규칙 기본 접힘", help_open is False, str(help_open))
        page.click("#tc-help > summary")
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-help-open.png"))
        page.click("#tc-help > summary")
        page.wait_for_timeout(200)

        # 입력 중(여러 줄)에도 대화가 보이는지
        page.click("#tc-input")
        page.type("#tc-input", "이 상태에서 길게 써도 위 대화가 그대로 보이는지 확인 중입니다.", delay=5)
        page.wait_for_timeout(600)
        d2 = measure(page)
        check("PC: 입력 중에도 마지막 글 안 가림", d2["lastMsg"]["bottom"] <= d2["compose"]["top"] + 1,
              f"lastMsg.bottom={d2['lastMsg']['bottom']} compose.top={d2['compose']['top']} input.h={d2['input']['height']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-typing.png"))
        page.fill("#tc-input", "")
        page.wait_for_timeout(200)

        # ── 기존 기능이 그대로인지(멘션·보내기·첨부·참여자 펼치기) ──
        posts = []
        page.on("request", lambda r: posts.append(r.url) if (r.method == "POST" and "/team-chat/messages" in r.url) else None)
        page.click("[data-tc-mention=\"코코\"]")
        check("기능: @코코 칩을 누르면 멘션이 들어감", "@코코" in (page.input_value("#tc-input") or ""), page.input_value("#tc-input"))
        page.type("#tc-input", "레이아웃 확인 중입니다", delay=5)
        page.click("#tc-send")
        page.wait_for_timeout(800)
        check("기능: 보내기가 POST 로 나감", len(posts) >= 1, f"posts={len(posts)}")
        check("기능: 보낸 뒤 입력칸이 비워짐", (page.input_value("#tc-input") or "") == "", page.input_value("#tc-input"))
        acc = page.get_attribute("#tc-file", "accept") or ""
        check("기능: 첨부 입력이 그대로(사진·동영상·PDF)", "image/" in acc and "application/pdf" in acc, acc)
        page.click("#tc-members-toggle")
        page.wait_for_timeout(300)
        dmem = measure(page)
        check("기능: 참여자 펼쳐도 입력창은 바닥", 0 <= dmem["vh"] - dmem["compose"]["bottom"] <= 20 and dmem["docScroll"] <= dmem["docClient"] + 1,
              f"gap={dmem['vh'] - dmem['compose']['bottom']} doc={dmem['docScroll']}/{dmem['docClient']}")
        page.click("#tc-members-toggle")
        page.wait_for_timeout(200)

        # 위로 올려 읽는 중에는 새 글이 와도 자리를 지키는지
        page.evaluate("() => { const t = document.querySelector('#tc-timeline'); t.scrollTop = 200; t.dispatchEvent(new Event('scroll')); }")
        page.wait_for_timeout(300)
        before = page.evaluate("() => document.querySelector('#tc-timeline').scrollTop")
        agent = next(a for a in AGENTS if a["id"] == "coco")
        MESSAGES.append({"id": 2000, "senderId": "coco", "senderName": agent["name"], "senderEmoji": agent["emoji"],
                         "senderType": "agent", "content": "새 글이 도착했습니다(자리 지키기 확인).",
                         "createdAt": iso(datetime.now(KST)), "attachments": [], "meta": {}})
        page.click("#tc-refresh")
        page.wait_for_timeout(900)
        after = page.evaluate("() => document.querySelector('#tc-timeline').scrollTop")
        check("PC: 위로 올려 읽는 중 새 글이 와도 자리 유지", abs(after - before) <= 4, f"before={before} after={after}")

        # 다른 탭으로 나가면 예전 레이아웃
        page.click('.tab[data-tab="notice"]')
        page.wait_for_timeout(500)
        d3 = measure(page)
        check("다른 탭: body.tc-fixed 해제", not d3["tcFixed"], str(d3["tcFixed"]))
        check("다른 탭: 예전처럼 문서 스크롤", d3["docScroll"] > d3["docClient"], f"docScroll={d3['docScroll']} docClient={d3['docClient']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-other-tab.png"))

        # 다시 채팅으로
        page.click("#btn-teamchat")
        page.wait_for_timeout(800)
        d4 = measure(page)
        check("채팅 복귀: 다시 고정", d4["tcFixed"] and d4["docScroll"] <= d4["docClient"] + 1,
              f"tcFixed={d4['tcFixed']} doc={d4['docScroll']}/{d4['docClient']}")
        check("채팅 복귀: 새 글까지 최신 글이 보임", d4["lastMsg"]["bottom"] <= d4["compose"]["top"] + 1,
              f"lastMsg.bottom={d4['lastMsg']['bottom']} compose.top={d4['compose']['top']}")

        ctx.close()

        # ── 폰 390×844 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"console:{m.type}:{m.text}") if (m.type == "error" and not is_known_noise(m.text)) else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror:{e}") if not is_known_noise(str(e)) else None)
        page.route("**/api/**", route)
        page.add_init_script("localStorage.setItem('moa-admin.session', %s);" % json.dumps(json.dumps(session)))
        page.goto(base + "#team-chat", wait_until="domcontentloaded")
        page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
        page.wait_for_timeout(1200)
        m = measure(page)
        print("MOBILE:", json.dumps(m, ensure_ascii=False))
        check("폰: body.tc-fixed", m["tcFixed"], m["tcFixed"])
        check("폰: 바깥 페이지 스크롤 없음", m["docScroll"] <= m["docClient"] + 1, f"docScroll={m['docScroll']} docClient={m['docClient']}")
        check("폰: 대화 칸만 스크롤", m["timeline"]["scrollHeight"] > m["timeline"]["clientHeight"] and m["timeline"]["overflowY"] == "auto",
              f"{m['timeline']['scrollHeight']}/{m['timeline']['clientHeight']} {m['timeline']['overflowY']}")
        check("폰: 입력창이 화면 바닥", 0 <= m["vh"] - m["compose"]["bottom"] <= 20, f"gap={m['vh'] - m['compose']['bottom']}")
        check("폰: 최신 글이 입력창 위에 보임", m["lastMsg"]["bottom"] <= m["compose"]["top"] + 1,
              f"lastMsg.bottom={m['lastMsg']['bottom']} compose.top={m['compose']['top']}")
        check("폰: 대화 칸이 충분(≥150px)", m["timeline"]["height"] >= 150, f"timeline.h={m['timeline']['height']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-390x844.png"))

        # 키보드가 올라온 상황 — 뷰포트 높이를 줄인다(예: 844 → 460)
        page.click("#tc-input")
        page.type("#tc-input", "키보드 위에서도 대화가 보이는지 확인", delay=5)
        page.set_viewport_size({"width": 390, "height": 470})
        page.wait_for_timeout(900)
        k = measure(page)
        kb = page.evaluate("() => document.body.classList.contains('tc-kb')")
        print("MOBILE-KEYBOARD:", json.dumps(k, ensure_ascii=False), "tc-kb=", kb)
        check("폰(키보드): 바깥 페이지 스크롤 없음", k["docScroll"] <= k["docClient"] + 1, f"{k['docScroll']}/{k['docClient']}")
        check("폰(키보드): 입력창이 보이는 바닥에 붙음", 0 <= k["vh"] - k["compose"]["bottom"] <= 20, f"gap={k['vh'] - k['compose']['bottom']}")
        check("폰(키보드): 마지막 글이 입력창 위에 남음", k["lastMsg"]["bottom"] <= k["compose"]["top"] + 1,
              f"lastMsg.bottom={k['lastMsg']['bottom']} compose.top={k['compose']['top']}")
        check("폰(키보드): 대화 칸이 살아 있음(≥120px)", k["timeline"]["height"] >= 120, f"timeline.h={k['timeline']['height']}")
        check("폰(키보드): 자리가 빠듯해 작성 줄만 남김(tc-kb)", kb, str(kb))
        check("폰(키보드): --tc-vv-h 로 높이를 맞춤", k["vvVar"].endswith("px") and abs(int(k["vvVar"][:-2]) - k["vh"]) <= 2,
              f"vvVar={k['vvVar']} vh={k['vh']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-390-keyboard.png"))
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(700)
        back = page.evaluate("() => document.body.classList.contains('tc-kb')")
        check("폰(키보드 닫힘): 군다리기 복귀", not back, str(back))
        page.fill("#tc-input", "")

        # 아주 좁은 폰 360×640
        page.set_viewport_size({"width": 360, "height": 640})
        page.wait_for_timeout(700)
        s = measure(page)
        check("작은 폰(360×640): 고정·대화칸 스크롤·바닥 입력창",
              s["tcFixed"] and s["docScroll"] <= s["docClient"] + 1 and s["timeline"]["scrollHeight"] > s["timeline"]["clientHeight"]
              and 0 <= s["vh"] - s["compose"]["bottom"] <= 20,
              f"doc={s['docScroll']}/{s['docClient']} tl={s['timeline']['scrollHeight']}/{s['timeline']['clientHeight']} gap={s['vh'] - s['compose']['bottom']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-360x640.png"))
        ctx.close()
        browser.close()

    check("JS 오류 0건", not errors, "; ".join(errors[:4]))
    srv.shutdown()

    print("\n=== 결과 ===")
    bad = 0
    for name, ok, detail in results:
        print(("PASS " if ok else "FAIL ") + name + ("" if ok else "   ⟵ " + str(detail)))
        if not ok:
            bad += 1
    print(f"\n{len(results) - bad}/{len(results)} 통과 · 스크린샷 {SHOT_DIR}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(run())
