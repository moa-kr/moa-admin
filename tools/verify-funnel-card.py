"""모아 어드민 v=131 가입 퍼널 카드 로컬 검증 (2026-12-13).

정적 파일은 이 스크립트가 띄운 로컬 서버(8899)에서 읽고, 복지모아 API 는 모두 가짜 응답으로 가로챈다.
- 통계 응답에 실제 서버(lib/analytics.aggregateFunnel)와 같은 모양의 funnel·attributedSignups 를 넣는다.
- 데스크톱(1280×900)과 폰(390×844)에서 카드를 그림으로 남기고, JS 오류가 없는지 센다.
"""
import json
import subprocess
import sys
import time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial

from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/moa-admin-funnel"
PORT = 8899

ANALYTICS = {
    "ok": True,
    "source": "db",
    "siteLabel": "회사복지모아",
    "days": 7,
    "summary": {
        "views": 4820, "events": 6120, "sessions": 1730, "avgDurationSec": 78, "pages": 412,
        "peakHour": 12, "empty": False,
        "sessionsBySite": {"pokemoa": 0, "bokjimoa": 1730},
    },
    "referrers": [
        {"label": "네이버", "count": 620, "share": 35.8, "hosts": [{"host": "search.naver.com", "count": 620}]},
        {"label": "직접 접속", "count": 480, "share": 27.7, "hosts": [{"host": "direct", "count": 480}]},
        {"label": "구글", "count": 310, "share": 17.9, "hosts": [{"host": "www.google.com", "count": 310}]},
    ],
    "devices": [{"label": "모바일", "count": 1280, "share": 74.0}, {"label": "PC", "count": 450, "share": 26.0}],
    "os": [{"name": "Android", "share": 61.0}, {"name": "iOS", "share": 13.0}],
    "hourly": [{"hour": h, "label": f"{h:02d}시", "count": (h * 7) % 120} for h in range(24)],
    "pages": [
        {"path": "/", "label": "홈", "siteLabel": "회사복지모아", "views": 2100, "avgDurationSec": 64},
        {"path": "/company/samsung", "label": "삼성전자", "siteLabel": "회사복지모아", "views": 640, "avgDurationSec": 95},
    ],
    "daily": [], "monthly": [], "yearly": [],
    "trend": {"totalEvents": 6120, "truncated": False},
    "dailyTotals": {"sessions": 1730, "activeDays": 7},
    "funnel": {
        "site": "bokjimoa",
        "siteLabel": "회사복지모아",
        "days": 7,
        "window": {"from": "2026-12-06T00:00:00.000Z", "to": "2026-12-13T00:00:00.000Z"},
        "sessions": 1730,
        "overall": {
            "visits": 1730, "modalOpen": 214, "submit": 83, "signedUp": 71, "verified": 46,
            "openRate": 12.4, "submitRate": 38.8, "signupRate": 85.5, "verifyRate": 64.8, "visitToVerifiedRate": 2.7,
        },
        "steps": [
            {"key": "visits", "event": "page_view", "label": "방문", "count": 1730, "rateFromPrev": 100},
            {"key": "modalOpen", "event": "signup_modal_open", "label": "가입 모달 열기", "count": 214, "rateFromPrev": 12.4},
            {"key": "submit", "event": "signup_submit", "label": "가입 시도", "count": 83, "rateFromPrev": 38.8},
            {"key": "signedUp", "event": "signup_success", "label": "인증 메일 발송", "count": 71, "rateFromPrev": 85.5},
            {"key": "verified", "event": "email_verified", "label": "이메일 인증 완료", "count": 46, "rateFromPrev": 64.8},
        ],
        "bySource": [
            {"key": "instagram", "label": "인스타그램", "via": "utm", "visits": 512, "modalOpen": 96, "submit": 41, "signedUp": 36, "verified": 27,
             "openRate": 18.8, "submitRate": 42.7, "signupRate": 87.8, "verifyRate": 75.0, "visitToVerifiedRate": 5.3,
             "hosts": [{"host": "instagram", "count": 512}]},
            {"key": "naver", "label": "네이버", "via": "referrer", "visits": 620, "modalOpen": 61, "submit": 22, "signedUp": 19, "verified": 11,
             "openRate": 9.8, "submitRate": 36.1, "signupRate": 86.4, "verifyRate": 57.9, "visitToVerifiedRate": 1.8,
             "hosts": [{"host": "search.naver.com", "count": 620}]},
            {"key": "direct", "label": "직접 접속", "via": "referrer", "visits": 480, "modalOpen": 38, "submit": 15, "signedUp": 12, "verified": 7,
             "openRate": 7.9, "submitRate": 39.5, "signupRate": 80.0, "verifyRate": 58.3, "visitToVerifiedRate": 1.5,
             "hosts": [{"host": "direct", "count": 480}]},
            {"key": "google", "label": "구글", "via": "referrer", "visits": 118, "modalOpen": 19, "submit": 5, "signedUp": 4, "verified": 1,
             "openRate": 16.1, "submitRate": 26.3, "signupRate": 80.0, "verifyRate": 25.0, "visitToVerifiedRate": 0.8,
             "hosts": [{"host": "www.google.com", "count": 118}]},
        ],
        "empty": False,
    },
    "attributedSignups": [
        {"source": "instagram", "total": 36, "verified": 27},
        {"source": "threads", "total": 9, "verified": 6},
        {"source": "direct", "total": 26, "verified": 13},
    ],
}

# site=pokemoa 로 열었을 때 서버가 주는 모양(funnel 은 빈 값)
ANALYTICS_POKEMOA = dict(ANALYTICS)
ANALYTICS_POKEMOA["siteLabel"] = "포켓몬카드모아"
ANALYTICS_POKEMOA["funnel"] = {
    "site": "pokemoa", "siteLabel": "포켓몬카드모아", "days": 7, "window": {"from": None, "to": None},
    "sessions": 0, "overall": {"visits": 0, "modalOpen": 0, "submit": 0, "signedUp": 0, "verified": 0,
                               "openRate": 0, "submitRate": 0, "signupRate": 0, "verifyRate": 0, "visitToVerifiedRate": 0},
    "steps": [], "bySource": [], "empty": True,
}
ANALYTICS_POKEMOA["attributedSignups"] = []

GENERIC = {
    "ok": True,
    "settings": {}, "users": [], "inquiries": [], "messages": [], "stats": {},
    "items": [], "companies": [], "schools": [], "logs": [],
}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def api_mock(route):
    url = route.request.url
    if "/api/admin/analytics" in url:
        body = ANALYTICS_POKEMOA if "site=pokemoa" in url else ANALYTICS
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
        return
    route.fulfill(status=200, content_type="application/json", body=json.dumps(GENERIC))


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=ROOT))
    import threading
    threading.Thread(target=server.serve_forever, daemon=True).start()
    time.sleep(0.3)

    shots = []
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for label, viewport in (("desktop", {"width": 1280, "height": 900}), ("mobile", {"width": 390, "height": 844})):
            ctx = browser.new_context(viewport=viewport, device_scale_factor=2 if label == "desktop" else 3)
            page = ctx.new_page()
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.on("console", lambda msg: errors.append(f"console:{msg.text}") if msg.type == "error" else None)
            page.route("https://bokjimoa.com/api/**", api_mock)
            page.route("https://bokjimoa.onrender.com/api/**", api_mock)
            page.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="{}"))
            page.add_init_script(
                "localStorage.setItem('moa-admin.session', JSON.stringify({mode:'key', key:'local-test', remember:true}));"
                "localStorage.removeItem('moa-admin.cards.collapsed');"
                "localStorage.removeItem('moa-admin.stats.hidden');"
            )
            page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="domcontentloaded")
            page.wait_for_timeout(600)
            page.click("#btn-stats")
            page.wait_for_selector("#stats-funnel-steps .funnel-step", timeout=8000)
            page.wait_for_timeout(400)
            # 캡처할 때만 위 고정 바를 흐름 안으로 내려 카드 머리를 가리지 않게 한다.
            page.add_style_tag(content=".topbar,.topbar2{position:static !important}")
            page.wait_for_timeout(200)
            card = page.query_selector('[data-stats-card="funnel"]')
            path = f"/workspace/screenshots/funnel-{label}-1280x900.png" if label == "desktop" else f"/workspace/screenshots/funnel-{label}-390x844.png"
            card.screenshot(path=path)
            shots.append(path)
            # 카드 안 값 확인
            kpis = page.eval_on_selector_all("#stats-funnel-kpis .stat-card strong", "els => els.map(e => e.textContent.trim())")
            rows = page.eval_on_selector_all("#stats-funnel-sources tbody tr", "els => els.length")
            note = page.text_content("#stats-funnel-msg")
            print(f"[{label}] KPIs={kpis} sourceRows={rows}")
            print(f"[{label}] note={note}")
            ctx.close()

        # 포켓몬카드모아를 고르면 ‘이 사이트에서는 안 센다’ 안내가 나오는지
        ctx = browser.new_context(viewport={"width": 1280, "height": 900})
        page = ctx.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.route("https://bokjimoa.com/api/**", api_mock)
        page.route("https://bokjimoa.onrender.com/api/**", api_mock)
        page.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="{}"))
        page.add_init_script("localStorage.setItem('moa-admin.session', JSON.stringify({mode:'key', key:'local-test', remember:true}));")
        page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="domcontentloaded")
        page.wait_for_timeout(500)
        page.click("#btn-stats")
        page.wait_for_selector("#stats-conn", timeout=8000)
        page.select_option("#stats-site", "pokemoa")
        page.wait_for_timeout(1200)
        print("[pokemoa] note=", page.text_content("#stats-funnel-msg"))
        ctx.close()
        browser.close()

    server.shutdown()
    print("shots:", shots)
    print("errors:", len(errors))
    for e in errors[:10]:
        print("  ", e)


if __name__ == "__main__":
    sys.exit(main())
