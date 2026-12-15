#!/usr/bin/env python3
"""v=138 검증 — 📣 조작 줄을 대화 위로(#713) · '@' 없이 이름만 불러도 서로 호출(#714) · 호출 규율 8턴 → 20턴(#718).

로컬 정적 서버로 moa-admin 을 띄우고 /api/admin/** 응답은 모킹한다(실서버·실데이터 접근 없음).
v=137 검사 스크립트의 모킹 도구(AGENTS·PINGS·LINES·Handler·serve)를 그대로 가져다 쓴다.

확인 항목
 A. 조작 줄(.tc-topbar)이 대화 칸 **위**에 있고, 입력칸(.tc-compose)은 대화 칸 **아래**(화면 바닥)에 있다
 B. PC·폰 모두 조작 줄 아래에서 대화가 시작한다(순서: 참여자 → 조작 줄 → 대화 → 입력칸)
 C. '@' 없이 이름만 써도 멘션으로 잡힌다 — "코코 대리님" → coco, "리나야" → muse, "주디한테" → judy
 D. 다른 낱말에 붙은 글자는 부른 것으로 보지 않는다 — "코코넛" → 멘션 없음
 E. @전체·@이름은 예전 그대로 잡힌다(회귀 없음)
 F. ⓘ 안내·규칙 문구가 연속 20턴으로 바뀌었다(#718)
 G. 고정 레이아웃 회귀 없음 — 바깥 스크롤 없음 · 대화 칸만 스크롤 · 입력칸 화면 바닥
 H. JS 오류 0건
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("v137", os.path.join(HERE, "check-team-chat-v137.py"))
v137 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v137)

ROOT = v137.ROOT
SHOT_DIR = "/workspace/screenshots/teamchat-v138-2026-12-15"
AGENTS = v137.AGENTS
PINGS = v137.PINGS
MESSAGES = v137.MESSAGES
serve = v137.serve
is_known_noise = v137.is_known_noise
iso = v137.iso
now = v137.now

ORDER_JS = """() => {
  const box = (sel) => { const el = document.querySelector(sel); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
             width: Math.round(r.width), visible: !!(r.width > 0 && r.height > 0),
             scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
             scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
             overflowY: getComputedStyle(el).overflowY }; };
  const pick = (sel) => el => el;
  return {
    vw: window.innerWidth, vh: window.innerHeight,
    docScroll: document.documentElement.scrollHeight, docClient: document.documentElement.clientHeight,
    members: box('.tc-members'), topbar: box('#tc-topbar'), timeline: box('#tc-timeline'),
    compose: box('.tc-compose'), input: box('#tc-input'),
    topbarBeforeTimeline: !!(document.querySelector('#tc-topbar') && document.querySelector('#tc-timeline')
      && (document.querySelector('#tc-topbar').compareDocumentPosition(document.querySelector('#tc-timeline'))
          & Node.DOCUMENT_POSITION_FOLLOWING)),
    composeAfterTimeline: !!(document.querySelector('.tc-compose') && document.querySelector('#tc-timeline')
      && (document.querySelector('#tc-timeline').compareDocumentPosition(document.querySelector('.tc-compose'))
          & Node.DOCUMENT_POSITION_FOLLOWING)),
    topbarInsideCompose: !!(document.querySelector('.tc-compose') && document.querySelector('.tc-compose').contains(document.querySelector('#tc-topbar'))),
    footTop: (document.querySelector('.tc-compose-foot') || {}).id || null,
    helpText: (document.querySelector('#tc-help .tc-help-body') || {}).textContent || '',
    tcFixed: document.body.classList.contains('tc-fixed'),
    build: (document.querySelector('#build-chip') || {}).textContent || '',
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
               "expiresAt": iso(now + __import__("datetime").timedelta(days=3))}

    with sync_playwright() as p:
        browser = p.chromium.launch()
        sent_bodies = []

        def api_route(route):
            req = route.request
            if req.method == "OPTIONS":
                return route.fulfill(status=204, headers={
                    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
                    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"})
            url = req.url.split("?")[0]
            if url.endswith("/team-chat/messages"):
                if req.method == "POST":
                    body = req.post_data or "{}"
                    sent_bodies.append(body)
                    return route.fulfill(status=201, headers={
                        "content-type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"},
                        body=json.dumps({"ok": True, "message": {
                            "id": 9900 + len(sent_bodies), "senderId": "boss", "senderName": "부장님",
                            "content": "mock", "mentions": [], "createdAt": iso(now)}}, ensure_ascii=False))
                since = 0
                import re
                m = re.search(r"since=(\d+)", req.url)
                if m:
                    since = int(m.group(1))
                return route.fulfill(status=200, headers={
                    "content-type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"},
                    body=json.dumps({"ok": True, "messages": [r for r in MESSAGES if r["id"] > since],
                                     "agents": AGENTS, "total": len(MESSAGES), "serverTime": iso(now),
                                     "nextSince": MESSAGES[-1]["id"]}, ensure_ascii=False))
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
            page.on("console", lambda m: errors.append(f"console:{m.type}:{m.text}")
                    if (m.type == "error" and not is_known_noise(m.text)) else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror:{e}") if not is_known_noise(str(e)) else None)
            page.route("**/api/**", api_route)
            page.route("https://bokjimoa.onrender.com/**", api_route)
            page.add_init_script("localStorage.setItem('moa-admin.session', %s);" % json.dumps(json.dumps(session)))
            page.goto(base + "#team-chat", wait_until="domcontentloaded")
            page.wait_for_selector("#tc-timeline .tc-msg", timeout=15000)
            page.wait_for_timeout(1200)
            return page

        def type_and_send(page, text):
            sent_bodies.clear()
            page.fill("#tc-input", text)
            page.click("#tc-send")
            page.wait_for_timeout(700)
            if not sent_bodies:
                return None
            try:
                return json.loads(sent_bodies[-1])
            except Exception:
                return None

        # ── PC 1280×900 ──
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = open_page(ctx)
        d = page.evaluate(ORDER_JS)
        print("PC:", json.dumps(d, ensure_ascii=False))

        check("PC: 화면 빌드 v=138", "v=138" in d["build"], d["build"])
        check("PC: 조작 줄이 대화 칸 위(문서 순서)", d["topbarBeforeTimeline"], d["topbarBeforeTimeline"])
        check("PC: 조작 줄이 입력칸 상자 밖(대화 위로 이동)", not d["topbarInsideCompose"], d["topbarInsideCompose"])
        check("PC: 대화 칸이 입력칸 위", d["composeAfterTimeline"], d["composeAfterTimeline"])
        check("PC: 조작 줄 아래에서 대화 시작", d["topbar"] and d["timeline"] and d["topbar"]["bottom"] <= d["timeline"]["top"] + 1,
              f"topbar.bottom={d['topbar'] and d['topbar']['bottom']} timeline.top={d['timeline'] and d['timeline']['top']}")
        check("PC: 입력칸이 화면 바닥", 0 <= d["vh"] - d["compose"]["bottom"] <= 20, f"gap={d['vh'] - d['compose']['bottom']}")
        check("PC: 바깥 페이지 스크롤 없음", d["docScroll"] <= d["docClient"] + 1, f"{d['docScroll']}/{d['docClient']}")
        check("PC: 안내 문구가 20턴", "20턴" in d["helpText"] and "8턴" not in d["helpText"],
              [line for line in d["helpText"].split("\n") if "턴" in line][:2])
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-1280x900-topbar.png"))

        # ── 이름만으로 멘션 ──
        cases = [
            ("코코 대리님, v=138 확인 부탁해요", ["coco"], "코코 대리님"),
            ("리나야 이번 주 데이터 확인해줘", ["muse"], "리나야"),
            ("주디한테 전달해 주세요", ["judy"], "주디한테"),
            ("코코넛 사왔어요. 주디스는 누구지?", [], "코코넛·주디스(오탐 없음)"),
            ("@전체 v=138 올렸습니다", ["all"], "@전체(회귀 없음)"),
            ("@코코 이모지 버튼 확인", ["coco"], "@코코(회귀 없음)"),
            ("코코 대리님, 리나한테도 알려줘", ["coco", "muse"], "두 이름 함께"),
        ]
        for text, expect, label in cases:
            body = type_and_send(page, text)
            got = sorted((body or {}).get("mentions") or [])
            check(f"멘션: {label}", got == sorted(expect), f"got={got} expect={sorted(expect)}")
        ctx.close()

        # ── 폰 390×844 ──
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True)
        page = open_page(ctx)
        m = page.evaluate(ORDER_JS)
        print("MOBILE:", json.dumps(m, ensure_ascii=False))
        check("폰: 조작 줄 아래에서 대화 시작", m["topbar"] and m["timeline"] and m["topbar"]["visible"]
              and m["topbar"]["bottom"] <= m["timeline"]["top"] + 1,
              f"topbar.bottom={m['topbar'] and m['topbar']['bottom']} timeline.top={m['timeline'] and m['timeline']['top']}")
        check("폰: 조작 줄이 화면 밖으로 넘치지 않음",
              m["topbar"] and m["topbar"]["scrollWidth"] <= m["topbar"]["clientWidth"] + 1,
              f"{m['topbar'] and m['topbar']['scrollWidth']}/{m['topbar'] and m['topbar']['clientWidth']}")
        check("폰: 입력칸이 화면 바닥", 0 <= m["vh"] - m["compose"]["bottom"] <= 20, f"gap={m['vh'] - m['compose']['bottom']}")
        check("폰: 바깥 페이지 스크롤 없음", m["docScroll"] <= m["docClient"] + 1, f"{m['docScroll']}/{m['docClient']}")
        check("폰: 대화 칸만 스크롤", m["timeline"]["scrollHeight"] > m["timeline"]["clientHeight"]
              and m["timeline"]["overflowY"] == "auto",
              f"{m['timeline']['scrollHeight']}/{m['timeline']['clientHeight']}")
        page.screenshot(path=os.path.join(SHOT_DIR, "mobile-390x844-topbar.png"))
        ctx.close()

        check("JS 오류 0건", not errors, f"{len(errors)}건 {errors[:2]}")
        browser.close()
    srv.shutdown()

    failed = [r for r in results if not r[1]]
    print("\n결과: %d/%d 통과" % (len(results) - len(failed), len(results)))
    for name, _, detail in failed:
        print("  FAIL:", name, detail)
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(run())
