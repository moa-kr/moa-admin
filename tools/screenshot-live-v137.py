#!/usr/bin/env python3
"""v=137 라이브 확인 — 배포된 https://moa-kr.github.io/moa-admin/ 를 폰(390)·PC(1280)로 열어
팀 채팅 모바일 간소화 5가지를 눈으로 확인하고 사진을 남긴다.

대화·참여자 응답만 모킹한다(/api/** 는 전부 가로챔). 실서버·실데이터에는 쓰지 않는다.
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import util as _util  # noqa: E402

_spec = _util.spec_from_file_location("chk", os.path.join(os.path.dirname(os.path.abspath(__file__)), "check-team-chat-v137.py"))
chk = _util.module_from_spec(_spec)
_spec.loader.exec_module(chk)

URL = "https://moa-kr.github.io/moa-admin/"
SHOT_DIR = "/workspace/screenshots/teamchat-v137-live-2026-12-15"


def run():
    from playwright.sync_api import sync_playwright

    os.makedirs(SHOT_DIR, exist_ok=True)
    now = chk.now
    session = {"mode": "idpw", "token": "mock-token", "key": "", "remember": True, "login": "mock",
               "avatar": "", "repos": {"pokemoa": True, "bokjimoa": True},
               "expiresAt": chk.iso(now + timedelta(days=3))}
    results = []
    errors = []

    def check(name, ok, detail=""):
        results.append((name, bool(ok), detail))
        print(("PASS " if ok else "FAIL ") + name + ("  [" + str(detail) + "]" if detail else ""))

    def api_route(route):
        req = route.request
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*",
                                                      "Access-Control-Allow-Headers": "*",
                                                      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"})
        url = req.url.split("?")[0]
        if url.endswith("/team-chat/messages"):
            since = 0
            m = re.search(r"since=(\d+)", req.url)
            if m:
                since = int(m.group(1))
            return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                      "Access-Control-Allow-Origin": "*", "cache-control": "no-store"},
                                 body=json.dumps({"ok": True, "messages": [r for r in chk.MESSAGES if r["id"] > since],
                                                  "agents": chk.AGENTS, "total": len(chk.MESSAGES),
                                                  "serverTime": chk.iso(now), "nextSince": chk.MESSAGES[-1]["id"],
                                                  "etag": '"live-mock"'}, ensure_ascii=False))
        if url.endswith("/team-chat/status"):
            return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                      "Access-Control-Allow-Origin": "*"},
                                 body=json.dumps({"ok": True, "agents": chk.AGENTS}, ensure_ascii=False))
        if url.endswith("/pickle-ping"):
            return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                      "Access-Control-Allow-Origin": "*"},
                                 body=json.dumps(chk.PINGS, ensure_ascii=False))
        return route.fulfill(status=200, headers={"content-type": "application/json; charset=utf-8",
                                                  "Access-Control-Allow-Origin": "*"},
                             body=json.dumps({"ok": True, "targets": []}, ensure_ascii=False))

    with sync_playwright() as p:
        browser = p.chromium.launch()

        def open_page(ctx):
            page = ctx.new_page()
            page.on("console", lambda m: errors.append(f"console:{m.type}:{m.text}") if (m.type == "error" and not chk.is_known_noise(m.text)) else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror:{e}") if not chk.is_known_noise(str(e)) else None)
            page.route("**/api/**", api_route)
            page.add_init_script("localStorage.setItem('moa-admin.session', %s);" % json.dumps(json.dumps(session)))
            page.add_init_script("try{localStorage.removeItem('moa-admin.team-chat.auto');}catch(e){}")
            page.goto(URL + "#team-chat", wait_until="load")
            page.wait_for_selector("#tc-timeline .tc-msg", timeout=25000)
            page.wait_for_timeout(1500)
            return page

        # 라이브 JS·CSS 가 새 판인지 먼저 확인
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        page = open_page(ctx)
        live = page.evaluate("""() => ({
            build: (document.getElementById('build-chip') || {}).textContent || '',
            css: [...document.querySelectorAll('link[rel=stylesheet]')].map(l => l.href).filter(h => h.includes('team-chat')),
            js: [...document.querySelectorAll('script[src]')].map(s => s.src).filter(s => s.includes('team-chat.js') || s.includes('pickle-ping.js')),
        })""")
        print("LIVE:", json.dumps(live, ensure_ascii=False))
        check("라이브: 빌드 칩 v=137", live["build"].strip() == "v=137", live["build"])
        check("라이브: team-chat.css v=137", any("team-chat.css?v=137" in h for h in live["css"]), live["css"])
        check("라이브: team-chat.js·pickle-ping.js v=137", all("?v=137" in s for s in live["js"]), live["js"])

        m = page.evaluate(chk.SNAPSHOT_JS)
        print("MOBILE:", json.dumps({k: m[k] for k in ("vw", "vh", "titleRowH", "syncDisplay", "autoDisplay",
                                                      "refreshTxtDisplay", "clearTxtDisplay", "callBtns",
                                                      "memoCalls", "mentions", "foot")}, ensure_ascii=False))
        check("라이브 폰: @멘션 칩 숨김", not m["mentions"] or not m["mentions"]["visible"], m["mentions"] and m["mentions"]["display"])
        check("라이브 폰: 하단 상태 문구 숨김", m["syncDisplay"] == "none" and m["autoDisplay"] == "none",
              f"{m['syncDisplay']}/{m['autoDisplay']}")
        check("라이브 폰: 이모지 버튼", m["refreshTxtDisplay"] == "none" and m["clearTxtDisplay"] == "none",
              f"{m['refreshTxtDisplay']}/{m['clearTxtDisplay']}")
        vis = [b for b in m["footBtns"] if b["r"] and b["r"]["visible"]]
        check("라이브 폰: 하단은 셋뿐·한 줄·슬라이딩 없음",
              [b["ppCall"] or b["id"] for b in vis] == ["all", "tc-refresh", "tc-clear-room"]
              and (max(b["r"]["top"] for b in vis) - min(b["r"]["top"] for b in vis)) <= 2
              and m["foot"]["scrollWidth"] <= m["foot"]["clientWidth"] + 1,
              [(b["ppCall"] or b["id"], b["text"], b["r"]["left"], b["r"]["right"]) for b in vis])
        check("라이브 폰: AI 칩 3개가 버튼", [c["tag"] for c in m["chips"]] == ["BUTTON"] * 3, [c["tag"] + ":" + c["id"] for c in m["chips"]])
        page.screenshot(path=os.path.join(SHOT_DIR, "live-mobile-390x844.png"))
        page.screenshot(path=os.path.join(SHOT_DIR, "live-mobile-foot-390x844.png"),
                        clip={"x": 0, "y": max(0, m["foot"]["top"] - 100), "width": 390,
                              "height": min(844 - max(0, m["foot"]["top"] - 100), 250)})

        # 위 칩 탭 → 그 AI만 호출(라이브 배포본에서 실제 동작)
        posts = []
        page.on("request", lambda r: posts.append(r.post_data) if (r.method == "POST" and "pickle-ping" in r.url) else None)
        for target in ("coco", "judy", "muse"):
            posts.clear()
            page.tap(f'#tc-alive button[data-tc-wake="{target}"]')
            page.wait_for_timeout(700)
            sent = " ".join([x or "" for x in posts])
            only = f'"{target}"' in sent and all(f'"{o}"' not in sent for o in ("coco", "judy", "muse") if o != target)
            check(f"라이브 폰: 칩 {target} 탭 → 그 AI만 호출", len(posts) == 1 and only, f"{len(posts)}건 {sent[:120]}")
        page.screenshot(path=os.path.join(SHOT_DIR, "live-mobile-after-call.png"))
        ctx.close()

        # PC
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = open_page(ctx)
        d = page.evaluate(chk.SNAPSHOT_JS)
        check("라이브 PC: 멘션 칩·상태 문구·글씨 그대로",
              bool(d["mentions"] and d["mentions"]["visible"]) and d["syncDisplay"] != "none"
              and d["refreshTxtDisplay"] != "none" and d["clearTxtDisplay"] != "none",
              f"{d['mentions'] and d['mentions']['display']}/{d['syncDisplay']}/{d['refreshTxtDisplay']}")
        check("라이브 PC: 호출 바는 셋 다 하나", d["callBtns"] == ["all"], d["callBtns"])
        check("라이브 PC: 메모장 바는 넷 그대로", d["memoCalls"] == ["all", "coco", "judy", "muse"], d["memoCalls"])
        page.screenshot(path=os.path.join(SHOT_DIR, "live-pc-1280x900.png"))
        ctx.close()
        browser.close()

    check("라이브 JS 오류 0건", not errors, f"{len(errors)}건 {errors[:3]}")
    failed = [r for r in results if not r[1]]
    print("\n결과: %d/%d 통과" % (len(results) - len(failed), len(results)))
    for name, _, detail in failed:
        print("  FAIL:", name, detail)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(run())
