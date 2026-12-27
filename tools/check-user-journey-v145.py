"""모아 어드민 v=145 가입자 체류 동선 모달 로컬 검증 (2026-12-27).

정적 파일은 이 스크립트가 띄운 로컬 서버(8898)에서 읽고, 복지모아 API 는 모두 가짜 응답으로 가로챈다.
복지모아 v1.348.2 GET /api/admin/users/:id/journey 의 실제 응답 모양(확정·추정·기록 없음)을 그대로 넣어
  · 가입자 표 각 줄의 「🧭 체류 동선」 버튼 → 모달 열림
  · 매칭 배지(확정/추정(참고용)/기록 없음)·요약 5칸·회사 칩·타임라인 행
  · Esc · ✕ · 배경 클릭 닫기
  · JS 오류 0건
을 데스크톱(1280×900)·폰(390×844)에서 확인하고 그림을 /workspace/feat-user-journey/shots 에 남긴다.
"""
import json
import os
import threading
import time
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8898
SHOTS = "/workspace/feat-user-journey/shots"
os.makedirs(SHOTS, exist_ok=True)

NOW = "2026-12-27T02:10:00.000Z"
USERS = {
    "ok": True, "generatedAt": NOW, "limit": 500, "count": 3, "total": 3, "verified": 2, "unverified": 1,
    "kakaoLinked": 1, "newLast7Days": 3, "newLast30Days": 3, "banned": 0, "suspended": 0,
    "lastSignupAt": NOW,
    "memberTypeCounts": {"viewer": 1, "worker": 1, "worker_unverified": 1, "student": 0, "jobseeker": 0},
    "companyStats": [], "schoolStats": [], "studentTotal": 0, "companyAssignedTotal": 0,
    "users": [
        {
            "id": 101, "email": "confirmed@hyundai.com", "company": "현대자동차", "companyLabel": "현대자동차",
            "schoolName": "", "schoolDomain": "", "schoolLabel": "", "manuallyVerified": False,
            "companyDomainStatus": "verified", "memberType": "worker", "memberTypeLabel": "직장인",
            "authorBadge": "현대자동차", "nickname": "동선확정", "verified": True,
            "verificationMethod": "company_mail", "verificationLabel": "회사메일",
            "lastLoginAt": NOW, "lastSeenAt": NOW, "lastActiveAt": NOW,
            "welfareCount": 0, "postCount": 0, "commentCount": 0, "activityTotal": 0,
            "verifiedAt": NOW, "kakaoLinked": False, "kakaoNickname": "", "hrVerified": False,
            "hrVerifiedAt": None, "hrNote": "", "status": "normal", "isBanned": False,
            "suspendedUntil": None, "banReason": "", "restricted": False, "createdAt": NOW
        },
        {
            "id": 102, "email": "estimated@samsung.com", "company": "삼성전자", "companyLabel": "삼성전자",
            "schoolName": "", "schoolDomain": "", "schoolLabel": "", "manuallyVerified": False,
            "companyDomainStatus": "verified", "memberType": "worker", "memberTypeLabel": "직장인",
            "authorBadge": "삼성전자", "nickname": "동선추정", "verified": True,
            "verificationMethod": "company_mail", "verificationLabel": "회사메일",
            "lastLoginAt": NOW, "lastSeenAt": NOW, "lastActiveAt": NOW,
            "welfareCount": 1, "postCount": 0, "commentCount": 0, "activityTotal": 1,
            "verifiedAt": NOW, "kakaoLinked": False, "kakaoNickname": "", "hrVerified": False,
            "hrVerifiedAt": None, "hrNote": "", "status": "normal", "isBanned": False,
            "suspendedUntil": None, "banReason": "", "restricted": False, "createdAt": "2026-12-26T23:00:00.000Z"
        },
        {
            "id": 103, "email": "kakao-950000101@kakao-user.invalid", "company": "", "companyLabel": "열람회원",
            "schoolName": "", "schoolDomain": "", "schoolLabel": "", "manuallyVerified": False,
            "companyDomainStatus": "unverified", "memberType": "viewer", "memberTypeLabel": "열람회원",
            "authorBadge": "열람회원", "nickname": "신규회원", "verified": True,
            "verificationMethod": "kakao", "verificationLabel": "카카오",
            "lastLoginAt": NOW, "lastSeenAt": NOW, "lastActiveAt": NOW,
            "welfareCount": 0, "postCount": 0, "commentCount": 0, "activityTotal": 0,
            "verifiedAt": NOW, "kakaoLinked": True, "kakaoNickname": "신규회원", "hrVerified": False,
            "hrVerifiedAt": None, "hrNote": "", "status": "normal", "isBanned": False,
            "suspendedUntil": None, "banReason": "", "restricted": False, "createdAt": "2026-12-25T23:00:00.000Z"
        }
    ]
}

CONFIRMED = {
    "ok": True, "generatedAt": NOW,
    "user": {"id": 101, "email": "confirmed@hyundai.com", "nickname": "동선확정", "company": "현대자동차", "memberType": "worker", "memberTypeLabel": "직장인", "verifiedAt": NOW, "createdAt": NOW},
    "session": {"matchType": "confirmed", "matchLabel": "확정", "sessionId": "journey-confirm-sess-0001", "eventCount": 4,
                "evidence": {"method": "signup_session_id", "reason": "signup_session_id"}},
    "summary": {
        "entry": {"referrerHost": "l.instagram.com", "utmSource": "instagram", "utmMedium": "social", "utmCampaign": "dec_push", "source": "events"},
        "device": {"deviceType": "mobile", "osName": "Android"},
        "firstCompany": "포스코", "firstCompanyAt": "2026-12-27T01:48:00.000Z",
        "signupTriggerPage": "/#/company/현대자동차", "signupTriggerRawPath": "/#/company/%ED%98%84%EB%8C%80%EC%9E%90%EB%8F%99%EC%B0%A8",
        "signupTriggerCompany": "현대자동차", "signupTriggerSource": "signup_modal_open",
        "totalDurationSec": 135, "totalDurationText": "2분 15초", "companyCount": 2,
        "companies": [{"company": "포스코", "seconds": 95, "views": 1, "firstAt": "2026-12-27T01:48:00.000Z", "lastAt": "2026-12-27T01:48:00.000Z"},
                      {"company": "현대자동차", "seconds": 40, "views": 1, "firstAt": "2026-12-27T01:54:00.000Z", "lastAt": "2026-12-27T01:54:00.000Z"}],
        "eventCount": 4, "pageViewCount": 2, "firstAt": "2026-12-27T01:48:00.000Z", "lastAt": "2026-12-27T02:10:00.000Z"
    },
    "timeline": [
        {"id": 1, "created_at": "2026-12-27T01:48:00.000Z", "event_type": "page_view", "page_path": "/#/company/%ED%8F%AC%EC%8A%A4%EC%BD%94", "decoded_path": "/#/company/포스코", "company_name": "포스코", "tab_name": "복지", "duration_sec": 95, "referrer_host": "l.instagram.com", "utm_source": "instagram", "utm_medium": "social", "utm_campaign": "dec_push", "device_type": "mobile", "os_name": "Android", "is_view": True},
        {"id": 2, "created_at": "2026-12-27T01:54:00.000Z", "event_type": "page_view", "page_path": "/#/company/%ED%98%84%EB%8C%80%EC%9E%90%EB%8F%99%EC%B0%A8", "decoded_path": "/#/company/현대자동차", "company_name": "현대자동차", "tab_name": "임단협", "duration_sec": 40, "referrer_host": "l.instagram.com", "utm_source": "instagram", "utm_medium": "social", "utm_campaign": "dec_push", "device_type": "mobile", "os_name": "Android", "is_view": True},
        {"id": 3, "created_at": "2026-12-27T02:09:00.000Z", "event_type": "signup_modal_open", "page_path": "/#/company/현대자동차", "decoded_path": "/#/company/현대자동차", "company_name": "현대자동차", "tab_name": "임단협", "duration_sec": 0, "referrer_host": "l.instagram.com", "utm_source": "instagram", "utm_medium": "social", "utm_campaign": "dec_push", "device_type": "mobile", "os_name": "Android", "is_view": False},
        {"id": 4, "created_at": "2026-12-27T02:10:00.000Z", "event_type": "signup_success", "page_path": "/signup", "decoded_path": "/signup", "company_name": "", "tab_name": "", "duration_sec": 0, "referrer_host": "l.instagram.com", "utm_source": "instagram", "utm_medium": "social", "utm_campaign": "dec_push", "device_type": "etc", "os_name": "etc", "is_view": False}
    ],
    "notes": ["가입할 때 저장한 익명 세션(signup_session_id)의 방문 기록을 시간순으로 보여 줍니다 — 확정 매칭입니다."]
}

ESTIMATED = {
    "ok": True, "generatedAt": NOW,
    "user": {"id": 102, "email": "estimated@samsung.com", "nickname": "동선추정", "company": "삼성전자", "memberType": "worker", "memberTypeLabel": "직장인", "verifiedAt": None, "createdAt": "2026-12-26T23:00:00.000Z"},
    "session": {"matchType": "estimated", "matchLabel": "추정(참고용)", "sessionId": "journey-estimate-near-01", "eventCount": 2,
                "evidence": {"method": "nearest_signup_event", "reason": "time_window", "diffSec": -200, "eventName": "signup_modal_open",
                             "eventAt": "2026-12-26T22:56:40.000Z", "candidateSessionCount": 2, "candidateEventCount": 4,
                             "window": {"beforeMinutes": 60, "afterMinutes": 5}}},
    "summary": {
        "entry": {"referrerHost": "www.google.com", "utmSource": "google", "utmMedium": "", "utmCampaign": "", "source": "events"},
        "device": {"deviceType": "desktop", "osName": "Windows"},
        "firstCompany": "삼성전자", "firstCompanyAt": "2026-12-26T22:55:40.000Z",
        "signupTriggerPage": "/#/company/삼성전자", "signupTriggerRawPath": "/#/company/%EC%82%BC%EC%84%B1%EC%A0%84%EC%9E%90",
        "signupTriggerCompany": "삼성전자", "signupTriggerSource": "signup_modal_open",
        "totalDurationSec": 70, "totalDurationText": "1분 10초", "companyCount": 1,
        "companies": [{"company": "삼성전자", "seconds": 70, "views": 1, "firstAt": "2026-12-26T22:55:40.000Z", "lastAt": "2026-12-26T22:55:40.000Z"}],
        "eventCount": 2, "pageViewCount": 1, "firstAt": "2026-12-26T22:55:40.000Z", "lastAt": "2026-12-26T22:56:40.000Z"
    },
    "timeline": [
        {"id": 11, "created_at": "2026-12-26T22:55:40.000Z", "event_type": "page_view", "page_path": "/#/company/%EC%82%BC%EC%84%B1%EC%A0%84%EC%9E%90", "decoded_path": "/#/company/삼성전자", "company_name": "삼성전자", "tab_name": "복지", "duration_sec": 70, "referrer_host": "www.google.com", "utm_source": "google", "utm_medium": "", "utm_campaign": "", "device_type": "desktop", "os_name": "Windows", "is_view": True},
        {"id": 12, "created_at": "2026-12-26T22:56:40.000Z", "event_type": "signup_modal_open", "page_path": "/#/company/삼성전자", "decoded_path": "/#/company/삼성전자", "company_name": "삼성전자", "tab_name": "복지", "duration_sec": 0, "referrer_host": "www.google.com", "utm_source": "google", "utm_medium": "", "utm_campaign": "", "device_type": "desktop", "os_name": "Windows", "is_view": False}
    ],
    "notes": ["signup_session_id 가 없어 가입 시각과 가장 가까운 가입 이벤트(signup_modal_open · 가입 3분 20초 전)의 세션을 참고용으로 추정했습니다. 같은 시각에 다른 방문자가 있었으면 다를 수 있습니다."]
}

NONE = {
    "ok": True, "generatedAt": NOW,
    "user": {"id": 103, "email": "kakao-950000101@kakao-user.invalid", "nickname": "신규회원", "company": "", "memberType": "viewer", "memberTypeLabel": "열람회원", "verifiedAt": NOW, "createdAt": "2026-12-25T23:00:00.000Z"},
    "session": {"matchType": "none", "matchLabel": "기록 없음", "sessionId": None, "eventCount": 0,
                "evidence": {"method": "none", "reason": "no_session", "window": {"beforeMinutes": 60, "afterMinutes": 5}}},
    "summary": {
        "entry": {"referrerHost": "direct", "utmSource": "", "utmMedium": "", "utmCampaign": "", "source": "none"},
        "device": {"deviceType": "etc", "osName": "etc"},
        "firstCompany": None, "firstCompanyAt": None,
        "signupTriggerPage": None, "signupTriggerRawPath": None, "signupTriggerCompany": "", "signupTriggerSource": "",
        "totalDurationSec": 0, "totalDurationText": "0초", "companyCount": 0, "companies": [],
        "eventCount": 0, "pageViewCount": 0, "firstAt": None, "lastAt": None
    },
    "timeline": [],
    "notes": ["signup_session_id 가 없고 가입 시각 전 60분 ~ 후 5분 안에 가입 이벤트가 있는 세션도 없어 동선을 보여 줄 수 없습니다. 이 기능 이전 가입자이거나 방문 통계 수집이 꺼진 경우입니다."]
}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def api_mock(route):
    url = route.request.url
    if "/api/admin/users/101/journey" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(CONFIRMED, ensure_ascii=False))
    if "/api/admin/users/102/journey" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(ESTIMATED, ensure_ascii=False))
    if "/api/admin/users/103/journey" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(NONE, ensure_ascii=False))
    if "/api/admin/users?" in url or url.endswith("/api/admin/users"):
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(USERS, ensure_ascii=False))
    if "/api/admin/submissions" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "items": [], "itemTotal": 0, "tips": [], "tipTotal": 0}))
    if "/api/admin/reports" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "reports": [], "counts": {}, "total": 0}))
    if "/api/admin/signup-attempts" in url:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "attempts": [], "counts": {}, "total": 0}))
    return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "data": {}, "items": [], "list": []}))


def main():
    server = ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    time.sleep(0.3)

    failures = []
    errors = []
    external_errors = []
    shots = []

    def check(cond, message):
        if cond:
            print("  ok:", message)
        else:
            print("  FAIL:", message)
            failures.append(message)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for label, viewport in (("desktop", {"width": 1280, "height": 900}), ("mobile", {"width": 390, "height": 844})):
            print(f"[{label}]")
            ctx = browser.new_context(viewport=viewport, device_scale_factor=2)
            page = ctx.new_page()
            page.on("pageerror", lambda exc: external_errors.append(f"{label} pageerror: {exc}"))
            page.on("console", lambda msg: errors.append(f"{label} console:{msg.text[:160]} @ {(msg.location or {}).get('url', '')}") if (msg.type == "error" and (msg.location or {}).get("url", "").startswith(f"http://127.0.0.1:{PORT}")) else None)
            page.route("https://bokjimoa.com/api/**", api_mock)
            page.route("https://bokjimoa.onrender.com/api/**", api_mock)
            page.route("https://api.github.com/**", lambda r: r.fulfill(status=200, content_type="application/json", body="{}"))
            page.add_init_script(
                "localStorage.setItem('moa-admin.session', JSON.stringify({mode:'key', key:'local-test', remember:true}));"
                "sessionStorage.setItem('moa-admin.ui', JSON.stringify({site:'bokjimoa', tab:'people'}));"
            )
            page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="domcontentloaded")
            page.wait_for_timeout(500)
            if page.is_visible('.site-btn[data-site="bokjimoa"]'):
                page.click('.site-btn[data-site="bokjimoa"]')
                page.wait_for_timeout(300)
            if not page.is_visible('.tab[data-tab="people"]'):
                page.evaluate("() => document.querySelector('.tab[data-tab=\"people\"]').hidden = false")
            page.click('.tab[data-tab="people"]')
            page.wait_for_selector('#people-users tbody button[data-journey-user="101"]', timeout=8000)
            page.wait_for_timeout(300)

            # ① 확정 모달
            page.click('#people-users tbody button[data-journey-user="101"]')
            page.wait_for_selector("#uj-modal:not([hidden])", timeout=5000)
            page.wait_for_selector("#uj-match", timeout=5000)
            page.wait_for_function("document.querySelector('#uj-match').textContent.trim() === '확정'", timeout=5000)
            badge = page.text_content("#uj-match").strip()
            check(badge == "확정", f"{label} 확정 배지 (actual={badge})")
            stats = page.eval_on_selector_all("#uj-body .uj-stat", "els => els.map(e => [e.querySelector('span').textContent.trim(), e.querySelector('strong').textContent.trim()])")
            dict_stats = dict(stats)
            check(dict_stats.get("유입 경로", "").find("instagram") >= 0 and dict_stats.get("유입 경로", "").find("l.instagram.com") >= 0, f"{label} 유입 경로 카드 ({dict_stats.get('유입 경로')})")
            check(dict_stats.get("기기") == "모바일 · Android", f"{label} 기기 카드 ({dict_stats.get('기기')})")
            check(dict_stats.get("첫 관심 회사") == "포스코", f"{label} 첫 관심 회사 ({dict_stats.get('첫 관심 회사')})")
            check("현대자동차" in dict_stats.get("가입 계기 페이지", ""), f"{label} 가입 계기 페이지 ({dict_stats.get('가입 계기 페이지')})")
            check(dict_stats.get("총 체류시간") == "135초", f"{label} 총 체류시간 ({dict_stats.get('총 체류시간')})")
            chips = page.eval_on_selector_all("#uj-body .uj-chip", "els => els.map(e => e.textContent.trim())")
            check(chips == ["포스코 · 95초 · 1회", "현대자동차 · 40초 · 1회"], f"{label} 회사별 체류 칩 ({chips})")
            rows = page.eval_on_selector_all("#uj-body .uj-table tbody tr", "els => els.map(e => e.innerText.replace(/\\s+/g, ' ').trim())")
            check(len(rows) == 4, f"{label} 타임라인 4행 (actual={len(rows)})")
            check(rows and "포스코" in rows[0] and "95초" in rows[0] and "복지" in rows[0], f"{label} 첫 행 내용 ({rows[0] if rows else ''})")
            check(any("가입 모달 열림" in r for r in rows) and any("가입 접수" in r for r in rows), f"{label} 이벤트 라벨")
            check("가입 모달을 연 화면" in page.text_content("#uj-body"), f"{label} 가입 계기 페이지 보조 설명")
            if label == "desktop":
                page.screenshot(path=f"{SHOTS}/journey-confirmed-desktop.png")
            else:
                page.screenshot(path=f"{SHOTS}/journey-confirmed-mobile.png")
                shots.append(f"{SHOTS}/journey-confirmed-mobile.png")
            # Esc 닫기
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            check(page.eval_on_selector("#uj-modal", "el => el.hidden === true"), f"{label} Esc 로 닫힘")

            # ② 추정 모달 + ✕ 닫기
            page.click('#people-users tbody button[data-journey-user="102"]')
            page.wait_for_function("document.querySelector('#uj-match').textContent.trim() === '추정(참고용)'", timeout=5000)
            body_text = page.text_content("#uj-body")
            check("가입 3분 20초 전" in body_text and "signup_modal_open" in body_text, f"{label} 추정 근거 문구")
            check(page.eval_on_selector("#uj-body .uj-notes li.is-warn", "el => Boolean(el)"), f"{label} 추정 안내 강조")
            check("삼성전자" in body_text, f"{label} 추정 타임라인 회사명")
            page.click("#uj-close")
            page.wait_for_timeout(200)
            check(page.eval_on_selector("#uj-modal", "el => el.hidden === true"), f"{label} ✕ 로 닫힘")

            # ③ 기록 없음 모달 + 배경 클릭 닫기
            page.click('#people-users tbody button[data-journey-user="103"]')
            page.wait_for_function("document.querySelector('#uj-match').textContent.trim() === '기록 없음'", timeout=5000)
            check("동선을 보여 줄 수 없습니다" in page.text_content("#uj-body"), f"{label} 기록 없음 빈 상태")
            page.click("#uj-modal", position={"x": 5, "y": 5})
            page.wait_for_timeout(200)
            check(page.eval_on_selector("#uj-modal", "el => el.hidden === true"), f"{label} 배경 클릭으로 닫힘")
            app_errors = page.evaluate("window.__moaAdminErrors || []")
            check(len(app_errors) == 0, f"{label} 어드민 스크립트 오류 0건 ({app_errors[:3]})")
            ctx.close()
        browser.close()

    server.shutdown()
    print("shots:", shots)
    print("errors:", len(errors))
    for e in errors[:10]:
        print("  ", e)
    print("third-party preview iframe errors (ignored):", len(external_errors))
    if errors:
        failures.append(f"JS 오류 {len(errors)}건")
    print(f"RESULT: {'PASS' if not failures else 'FAIL'} (failures={len(failures)})")
    for f in failures:
        print("  -", f)
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
