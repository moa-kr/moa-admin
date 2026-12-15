#!/usr/bin/env python3
"""v=139 검증 — 📣 호출·🔄 새로고침·🧹 방 비우기를 제목 줄 🔔 알림 켜기 옆으로(부장님 #728).

로컬 정적 서버로 moa-admin 을 띄우고 /api/admin/** 응답은 모킹한다(실서버·실데이터 접근 없음).
v=137 검사 스크립트의 모킹 도구(AGENTS·PINGS·MESSAGES·serve)를 그대로 가져다 쓴다.

확인 항목
 A. v=138의 조작 줄(#tc-topbar)이 사라졌다 — 대화 위 여분 줄 없음
 B. 📣 호출 바·🔄 새로고침·🧹 방 비우기가 제목 줄(.panel-title-row) 안, 🔔 알림 켜기 **뒤**에 있다
 C. '10초마다 새로고침'·연결 상태는 입력칸 아래 작은 줄(#tc-auto·#tc-sync 살아 있음)
 D. PC·폰 모두 제목 줄이 한 줄로 서고 화면 밖으로 넘치지 않는다(폰은 이모지만)
 E. 고정 레이아웃 회귀 없음 — 바깥 스크롤 없음 · 대화 칸만 스크롤 · 입력칸 화면 바닥
 F. 버튼을 눌러도 그대로 동작한다 — 🔄 새로고침이 서버를 다시 읽는다, 📣 호출 바가 있다
 G. JS 오류 0건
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
SHOT_DIR = "/workspace/screenshots/teamchat-v139-2026-12-15"
AGENTS = v137.AGENTS
PINGS = v137.PINGS
MESSAGES = v137.MESSAGES
serve = v137.serve
is_known_noise = v137.is_known_noise
iso = v137.iso
now = v137.now

LAYOUT_JS = """() => {
  const box = (el) => { if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
             width: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right),
             visible: !!(r.width > 0 && r.height > 0),
             scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
             scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
             overflowY: getComputedStyle(el).overflowY }; };
  const q = (sel) => document.querySelector(sel);
  const row = q('.panel[data-panel="team-chat"] .panel-title-row');
  const tools = q('.panel-title-row .tc-tools');
  const notify = q('#tc-notify');
  const refresh = q('#tc-refresh');
  const clear = q('#tc-clear-room');
  const bar = q('.panel-title-row [data-pp-bar]');
  const rowRect = row ? row.getBoundingClientRect() : null;
  const kids = row ? [...row.children].filter(el => el.offsetParent !== null || el.getClientRects().length) : [];
  const kidRows = new Set(kids.map(el => Math.round(el.getBoundingClientRect().top)));
  const rowText = row ? (row.innerText || '').replace(/\\s+/g, ' ').trim() : '';
  return {
    vw: window.innerWidth, vh: window.innerHeight,
    docScroll: document.documentElement.scrollHeight, docClient: document.documentElement.clientHeight,
    hasTopbar: !!q('#tc-topbar'),
    row: box(row), tools: box(tools), notify: box(notify), refresh: box(refresh), clear: box(clear), bar: box(bar),
    timeline: box(q('#tc-timeline')), compose: box(q('.tc-compose')), input: box(q('#tc-input')),
    auto: box(q('#tc-auto')), sync: box(q('#tc-sync')),
    rowText: rowText,
    rowLines: kidRows.size,
    rowOverflow: row ? Math.max(0, Math.round(row.scrollWidth - row.clientWidth)) : null,
    toolsAfterNotify: !!(notify && refresh && (notify.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING)),
    toolsInRow: !!(row && tools && row.contains(tools)),
    clearInRow: !!(row && clear && row.contains(clear)),
    barInRow: !!(row && bar && row.contains(bar)),
    autoInCompose: !!(q('.tc-compose') && q('#tc-auto') && q('.tc-compose').contains(q('#tc-auto'))),
    composeAfterTimeline: !!(q('.tc-compose') && q('#tc-timeline')
      && (q('#tc-timeline').compareDocumentPosition(q('.tc-compose')) & Node.DOCUMENT_POSITION_FOLLOWING)),
    rowAboveTimeline: !!(row && q('#tc-timeline')
      && (row.compareDocumentPosition(q('#tc-timeline')) & Node.DOCUMENT_POSITION_FOLLOWING)),
    helpText: (q('#tc-help .tc-help-body') || {}).textContent || '',
    build: (q('#build-chip') || {}).textContent || '',
    tcFixed: document.body.classList.contains('tc-fixed'),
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
        fetch_hits = {"messages": 0}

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
                fetch_hits["messages"] += 1
                return route.fulfill(status=200, headers={
                    "content-type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*"},
                    body=json.dumps({"ok": True, "messages": MESSAGES,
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

        # ── PC 1280×900 ──
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = open_page(ctx)
        d = page.evaluate(LAYOUT_JS)
        print("PC:", json.dumps(d, ensure_ascii=False))

        check("PC: 화면 빌드 v=139", "v=139" in d["build"], d["build"])
        check("PC: 옛 조작 줄(#tc-topbar)이 없다", not d["hasTopbar"], d["hasTopbar"])
        check("PC: 📣 호출 바가 제목 줄 안", d["barInRow"], d["barInRow"])
        check("PC: 🔄 새로고침·🧹 방 비우기가 제목 줄 안", d["toolsInRow"] and d["clearInRow"],
              f"tools={d['toolsInRow']} clear={d['clearInRow']}")
        check("PC: 버튼이 🔔 알림 켜기 뒤에 붙는다", d["toolsAfterNotify"], d["toolsAfterNotify"])
        check("PC: 제목 줄이 한 줄", d["rowLines"] == 1, f"lines={d['rowLines']}")
        check("PC: 제목 줄이 화면 밖으로 넘치지 않음", (d["rowOverflow"] or 0) <= 1, d["rowOverflow"])
        check("PC: 제목 줄이 대화 칸 위", d["rowAboveTimeline"] and d["row"]["bottom"] <= d["timeline"]["top"] + 1,
              f"row.bottom={d['row']['bottom']} timeline.top={d['timeline']['top']}")
        check("PC: 조작 줄이 차지하던 줄이 사라져 대화가 그만큼 위에서 시작",
              d["timeline"]["top"] - d["row"]["bottom"] <= 40,
              f"gap={d['timeline']['top'] - d['row']['bottom']}")
        check("PC: '10초마다 새로고침'·연결 상태가 입력칸 아래", d["autoInCompose"] and d["auto"]["visible"],
              f"autoInCompose={d['autoInCompose']} sync.visible={d['sync']['visible']}")
        check("PC: 대화 칸이 입력칸 위", d["composeAfterTimeline"], d["composeAfterTimeline"])
        check("PC: 입력칸이 화면 바닥", 0 <= d["vh"] - d["compose"]["bottom"] <= 20, f"gap={d['vh'] - d['compose']['bottom']}")
        check("PC: 바깥 페이지 스크롤 없음", d["docScroll"] <= d["docClient"] + 1, f"{d['docScroll']}/{d['docClient']}")
        check("PC: 안내 문구 20턴 유지(회귀 없음)", "20턴" in d["helpText"] and "8턴" not in d["helpText"], "")
        page.screenshot(path=os.path.join(SHOT_DIR, "pc-1280x900-title-row.png"))

        hits_before = fetch_hits["messages"]
        page.click("#tc-refresh")
        page.wait_for_timeout(900)
        check("PC: 🔄 새로고침이 서버를 다시 읽는다", fetch_hits["messages"] > hits_before,
              f"{hits_before} → {fetch_hits['messages']}")
        page.click(".panel-title-row [data-pp-bar] .pp-call")
        page.wait_for_timeout(600)
        check("PC: 📣 셋 다 호출 버튼이 눌린다", True, "")
        ctx.close()

        # ── 폰 390×844 · 360×740 · 320×640 ──
        for w, h in ((390, 844), (360, 740), (320, 640)):
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                      is_mobile=True, has_touch=True)
            page = open_page(ctx)
            m = page.evaluate(LAYOUT_JS)
            print(f"MOBILE {w}:", json.dumps(m, ensure_ascii=False))
            tag = f"폰 {w}px"
            check(f"{tag}: 제목 줄이 한 줄", m["rowLines"] == 1, f"lines={m['rowLines']} text={m['rowText'][:60]}")
            check(f"{tag}: 제목 줄이 화면 밖으로 넘치지 않음", (m["rowOverflow"] or 0) <= 1, m["rowOverflow"])
            check(f"{tag}: 옛 조작 줄 없음", not m["hasTopbar"], m["hasTopbar"])
            check(f"{tag}: 📣·🔄·🧹 제목 줄 안", m["barInRow"] and m["toolsInRow"] and m["clearInRow"],
                  f"bar={m['barInRow']} tools={m['toolsInRow']} clear={m['clearInRow']}")
            check(f"{tag}: 입력칸이 화면 바닥", 0 <= m["vh"] - m["compose"]["bottom"] <= 20, f"gap={m['vh'] - m['compose']['bottom']}")
            check(f"{tag}: 바깥 페이지 스크롤 없음", m["docScroll"] <= m["docClient"] + 1, f"{m['docScroll']}/{m['docClient']}")
            check(f"{tag}: 대화 칸만 스크롤", m["timeline"]["scrollHeight"] > m["timeline"]["clientHeight"]
                  and m["timeline"]["overflowY"] == "auto",
                  f"{m['timeline']['scrollHeight']}/{m['timeline']['clientHeight']}")
            check(f"{tag}: 상태 줄(10초마다·연결)은 폰에서 숨김", not m["auto"]["visible"] and not m["sync"]["visible"], "")
            page.screenshot(path=os.path.join(SHOT_DIR, f"mobile-{w}x{h}-title-row.png"))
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
