"""모아 어드민 v=146 헤더 「🛍️ 스마트스토어」 바로가기 버튼 로컬 검증 (2026-12-28).

정적 파일은 이 스크립트가 띄운 로컬 서버(8902)에서 읽고, 복지모아 API·GitHub API·스마트스토어 주소는
모두 가짜 응답으로 가로챈다. 확인하는 것:
  · 헤더 오른쪽 「📝 블로그」 바로 옆에 #btn-smartstore 앵커가 있다
  · href = https://smartstore.naver.com/_wony/ · target="_blank" · rel="noopener noreferrer"
  · 「블로그」와 같은 고스트 버튼 모양(computed style 동일)
  · 데스크톱(1600) 은 글자 「스마트스토어」, 노트북(1440)·폰(390) 은 🛍️ 아이콘만
  · 1440·1600 에서 헤더가 새로 두 줄로 넘어가지 않는다(버튼 숨겼을 때와 높이 같음)
  · 폰(390) 에서 가로 넘침 없음 · «눌러서 새 창이 스마트스토어 주소로 열림»
  · 데모 모드에서도 보임(data-auth-only 아님) · JS 오류 0건
그림은 /workspace/feat-smartstore-btn/shots 에 남긴다.
"""
import json
import os
import threading
import time
from functools import partial
from html.parser import HTMLParser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8902
SHOTS = "/workspace/feat-smartstore-btn/shots"
os.makedirs(SHOTS, exist_ok=True)

STORE_URL = "https://smartstore.naver.com/_wony/"


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def api_mock(route):
    return route.fulfill(status=200, content_type="application/json",
                         body=json.dumps({"ok": True, "data": {}, "items": [], "list": []}))


def store_mock(route):
    return route.fulfill(status=200, content_type="text/html; charset=utf-8",
                         body="<!doctype html><meta charset='utf-8'><title>스마트스토어</title>가짜 스토어")


def static_checks(check):
    html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
    version = json.load(open(os.path.join(ROOT, "version.json"), encoding="utf-8"))
    sw = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()

    class P(HTMLParser):
        def __init__(self):
            super().__init__()
            self.ids = []
            self.links = []

        def handle_starttag(self, tag, attrs):
            d = dict(attrs)
            if "id" in d:
                self.ids.append(d["id"])
            if tag == "a" and d.get("id") == "btn-smartstore":
                self.links.append(d)

    p = P()
    p.feed(html)
    check(p.ids.count("btn-smartstore") == 1, f"index.html #btn-smartstore 1개 (actual={p.ids.count('btn-smartstore')})")
    check(bool(p.links) and p.links[0].get("href") == STORE_URL, f"index.html href={STORE_URL}")
    check(version.get("version") == 146 and version.get("build") == "v=146", f"version.json v=146 ({version.get('version')})")
    check("const VERSION = 146;" in sw, "sw.js VERSION 146")
    check('id="build-chip"' in html and ">v=146</span>" in html, "index.html build-chip v=146")
    check("assets/css/admin.css?v=133" in html, "index.html admin.css?v=133")
    check("assets/js/app.js?v=146" in html, "index.html app.js?v=146")
    check("btn-smartstore" in html and html.count("btn-smartstore-label") >= 1, "라벨 element present")
    check(html.find('id="btn-blog"') < html.find('id="btn-smartstore"') < html.find('id="app-install"'),
          "블로그 바로 뒤 · 앱 설치 앞에 배치")
    check("data-auth-only" not in html[html.find('id="btn-smartstore"') - 300:html.find('id="btn-smartstore"') + 50],
          "스마트스토어 버튼은 data-auth-only 아님(공개 링크)")


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    time.sleep(0.3)

    failures = []
    console_errors = []
    page_errors = []
    shots = []

    def check(cond, message):
        if cond:
            print("  ok:", message)
        else:
            print("  FAIL:", message)
            failures.append(message)

    print("[static]")
    static_checks(check)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for label, viewport in (("desktop1600", {"width": 1600, "height": 900}),
                                ("laptop1440", {"width": 1440, "height": 900}),
                                ("mobile390", {"width": 390, "height": 844})):
            print(f"[{label}]")
            ctx = browser.new_context(viewport=viewport, device_scale_factor=2)
            page = ctx.new_page()
            # 미리보기 iframe(srcdoc)·새 창의 about:blank 처럼 남의 문서에서 나는 pageerror 는 테스트 장치 몫이라 따로 센다
            # (v=145 검사와 같은 방식). 어드민 스크립트 오류는 window.__moaAdminErrors 로 따로 확인한다.
            page.on("pageerror", lambda exc: page_errors.append(f"{label} pageerror: {exc}"))
            page.on("console", lambda msg: console_errors.append(f"{label} console:{msg.text[:160]}")
                    if msg.type == "error" and (msg.location or {}).get("url", "").startswith(f"http://127.0.0.1:{PORT}") else None)
            page.route("https://bokjimoa.com/api/**", api_mock)
            page.route("https://bokjimoa.onrender.com/api/**", api_mock)
            page.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="{}"))
            page.route("https://smartstore.naver.com/**", store_mock)
            page.add_init_script(
                "localStorage.setItem('moa-admin.session', JSON.stringify({mode:'key', key:'local-test', remember:true}));"
                "sessionStorage.setItem('moa-admin.ui', JSON.stringify({site:'pokemoa', tab:'notice'}));"
            )
            page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="domcontentloaded")
            page.wait_for_timeout(700)

            info = page.evaluate("""() => {
              const a = document.querySelector('#btn-smartstore');
              const blog = document.querySelector('#btn-blog');
              const cs = a ? getComputedStyle(a) : null;
              const bcs = blog ? getComputedStyle(blog) : null;
              const lab = a ? a.querySelector('.btn-smartstore-label') : null;
              const ico = a ? a.querySelector('.btn-smartstore-ico') : null;
              const r = a ? a.getBoundingClientRect() : null;
              const tb = document.querySelector('.topbar');
              const h1 = Math.round(tb.getBoundingClientRect().height);
              if (a) a.style.display = 'none';
              const h2 = Math.round(tb.getBoundingClientRect().height);
              if (a) a.style.display = '';
              return {
                exists: Boolean(a), tag: a && a.tagName, href: a && a.getAttribute('href'),
                target: a && a.getAttribute('target'), rel: a && a.getAttribute('rel'),
                cls: a && a.className, title: a && a.getAttribute('title'), aria: a && a.getAttribute('aria-label'),
                text: a && a.innerText.replace(/\\s+/g,' ').trim(),
                hidden: a ? a.hidden : null, display: cs && cs.display,
                w: r && Math.round(r.width), h: r && Math.round(r.height),
                left: r && Math.round(r.left), right: r && Math.round(r.right),
                style: cs && {bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, radius: cs.borderRadius, font: cs.fontSize, weight: cs.fontWeight},
                blogStyle: bcs && {bg: bcs.backgroundColor, color: bcs.color, border: bcs.borderColor, radius: bcs.borderRadius, font: bcs.fontSize, weight: bcs.fontWeight},
                labelW: lab && Math.round(lab.getBoundingClientRect().width), labelPos: lab && getComputedStyle(lab).position,
                icoW: ico && Math.round(ico.getBoundingClientRect().width),
                nextIsAppInstall: a && a.nextElementSibling && a.nextElementSibling.id === 'app-install',
                prevIsBlog: a && a.previousElementSibling && a.previousElementSibling.id === 'btn-blog',
                topbarH: h1, topbarHWithout: h2, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
                rightInside: [...document.querySelectorAll('.topbar-right > *')].filter(e => !e.hidden && getComputedStyle(e).display !== 'none').every(e => { const q = e.getBoundingClientRect(); return q.left >= -0.5 && q.right <= window.innerWidth + 0.5; }),
                topbarVar: getComputedStyle(document.documentElement).getPropertyValue('--topbar-h').trim(),
                topbar2Top: Math.round(document.querySelector('.topbar2').getBoundingClientRect().top),
                appHidden: document.querySelector('#app').hidden
              };
            }""")
            check(info["exists"] and not info["hidden"] and not info["appHidden"], f"{label} 버튼 보임")
            check(info["tag"] == "A", f"{label} <a> 앵커 (actual={info['tag']})")
            check(info["href"] == STORE_URL, f"{label} href={info['href']}")
            check(info["target"] == "_blank", f"{label} target=_blank (actual={info['target']})")
            check(set((info["rel"] or "").split()) >= {"noopener", "noreferrer"}, f"{label} rel noopener noreferrer ({info['rel']})")
            check("btn btn-sm btn-ghost btn-smartstore" in (info["cls"] or ""), f"{label} class ({info['cls']})")
            check(info["prevIsBlog"] and info["nextIsAppInstall"], f"{label} 블로그 바로 뒤 배치")
            check(bool(info["title"]) and "스마트스토어" in info["title"] and "새 창" in info["title"], f"{label} title ({info['title']})")
            check(bool(info["aria"]) and "스마트스토어" in info["aria"], f"{label} aria-label ({info['aria']})")
            check(info["style"] == info["blogStyle"], f"{label} 블로그 버튼과 같은 모양 ({info['style']} vs {info['blogStyle']})")
            if label == "desktop1600":
                check(info["text"] == "🛍️ 스마트스토어" or info["text"].replace(" ", "") == "🛍️스마트스토어", f"{label} 글자 노출 ({info['text']})")
                check(info["labelW"] > 40 and info["labelPos"] == "static", f"{label} 라벨 보임 (w={info['labelW']}, pos={info['labelPos']})")
                check(info["topbarH"] <= 64, f"{label} 헤더 한 줄 (h={info['topbarH']})")
            if label == "laptop1440":
                check(info["labelW"] <= 1 and info["labelPos"] == "absolute", f"{label} 라벨 접힘 (w={info['labelW']}, pos={info['labelPos']})")
                check(info["icoW"] >= 10 and info["w"] <= 60, f"{label} 아이콘만 (btnW={info['w']}, icoW={info['icoW']})")
                check(info["topbarH"] == info["topbarHWithout"] and info["topbarH"] <= 64, f"{label} 헤더 새 줄 없음 ({info['topbarH']} vs {info['topbarHWithout']})")
            if label == "mobile390":
                check(info["labelW"] <= 1 and info["labelPos"] == "absolute", f"{label} 라벨 접힘 (w={info['labelW']}, pos={info['labelPos']})")
                check(info["icoW"] >= 10 and info["w"] <= 45, f"{label} 아이콘만 (btnW={info['w']}, icoW={info['icoW']})")
                check(info["left"] >= 0 and info["right"] <= info["innerW"], f"{label} 버튼이 화면 안 (l={info['left']}, r={info['right']})")
                check(info["rightInside"], f"{label} 헤더 버튼 모두 화면 안(줄 접힘)")
                check(info["topbarVar"] == f"{info['topbarH']}px", f"{label} --topbar-h 줄 높이 동기화 ({info['topbarVar']} / {info['topbarH']}px)")
                check(info["topbar2Top"] == info["topbarH"], f"{label} 탭 줄이 헤더 바로 밑 ({info['topbar2Top']} vs {info['topbarH']})")

            # 눌러서 새 창이 스마트스토어 주소로 열리는지
            with ctx.expect_page() as popup_info:
                page.click("#btn-smartstore")
            popup = popup_info.value
            try:
                popup.wait_for_load_state("domcontentloaded", timeout=5000)
            except Exception:
                pass
            check(popup.url == STORE_URL, f"{label} 새 창 주소 ({popup.url})")
            popup.close()

            app_errors = page.evaluate("window.__moaAdminErrors || []")
            check(len(app_errors) == 0, f"{label} 어드민 스크립트 오류 0건 ({app_errors[:3]})")

            # 기본 화면은 팀 채팅(고정) — 일반 관리 탭(① 공지·팝업)으로가서도 버튼이 화면 안에 있는지 본다
            if page.is_visible('.tab[data-tab="notice"]'):
                page.click('.tab[data-tab="notice"]')
                page.wait_for_timeout(500)
                gen = page.evaluate("""() => { const a = document.querySelector('#btn-smartstore'); const r = a.getBoundingClientRect(); const tb = document.querySelector('.topbar').getBoundingClientRect();
                  return {l: Math.round(r.left), r: Math.round(r.right), inW: window.innerWidth, tbH: Math.round(tb.height), bodyCls: document.body.className,
                          rightInside: [...document.querySelectorAll('.topbar-right > *')].filter(e => !e.hidden && getComputedStyle(e).display !== 'none').every(e => { const q = e.getBoundingClientRect(); return q.left >= -0.5 && q.right <= window.innerWidth + 0.5; }),
                          topbarVar: getComputedStyle(document.documentElement).getPropertyValue('--topbar-h').trim(),
                          topbar2Top: Math.round(document.querySelector('.topbar2').getBoundingClientRect().top)}; }""")
                check(gen["rightInside"], f"{label} 일반 탭 헤더 버튼 모두 화면 안 ({gen})")
                check(gen["l"] >= 0 and gen["r"] <= gen["inW"], f"{label} 일반 탭 스마트스토어 버튼 화면 안 (l={gen['l']}, r={gen['r']})")
                check(gen["topbarVar"] == f"{gen['tbH']}px" and gen["topbar2Top"] == gen["tbH"], f"{label} 일반 탭 탭 줄 위치 ({gen['topbarVar']} / {gen['tbH']} / top2={gen['topbar2Top']})")

            shot = f"{SHOTS}/smartstore-{label}.png"
            page.screenshot(path=shot)
            shots.append(shot)

            # 데모 모드에서도 보이는지 (desktop 에서만)
            if label == "desktop1600":
                dctx = browser.new_context(viewport=viewport, device_scale_factor=2)
                dpage = dctx.new_page()
                dpage.route("https://bokjimoa.com/api/**", api_mock)
                dpage.route("https://bokjimoa.onrender.com/api/**", api_mock)
                dpage.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="{}"))
                dpage.add_init_script("localStorage.removeItem('moa-admin.session');")
                dpage.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="domcontentloaded")
                dpage.wait_for_timeout(300)
                dpage.click("#gate-demo")
                dpage.wait_for_timeout(500)
                demo_vis = dpage.evaluate("""() => { const a = document.querySelector('#btn-smartstore'); const r = a.getBoundingClientRect(); return {appHidden: document.querySelector('#app').hidden, hidden: a.hidden, w: r.width}; }""")
                check(demo_vis["appHidden"] is False and demo_vis["hidden"] is False and demo_vis["w"] > 0,
                      f"데모 모드에서도 보임 ({demo_vis})")
                dctx.close()

            ctx.close()
        browser.close()

    server.shutdown()
    print("shots:", shots)
    print("console_errors:", len(console_errors))
    for e in console_errors[:10]:
        print("  ", e)
    print("page_errors (preview iframe·about:blank, ignored):", len(page_errors))
    if console_errors:
        failures.append(f"콘솔 오류 {len(console_errors)}건")
    print(f"RESULT: {'PASS' if not failures else 'FAIL'} (failures={len(failures)})")
    for f in failures:
        print("  -", f)
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
