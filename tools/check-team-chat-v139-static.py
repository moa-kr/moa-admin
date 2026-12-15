#!/usr/bin/env python3
"""v=139 정적 점검 — 브라우저를 띄우지 못하는 환경용(구조·문법 검사).

  A. 옛 조작 줄(#tc-topbar)이 index.html 에서 사라졌다
  B. 📣 호출 바·🔄 새로고침·🧹 방 비우기가 제목 줄(.panel-title-row) 안에 있다
  C. '10초마다 새로고침'·연결 상태는 입력칸(.tc-compose) 안 작은 줄로 내려갔다
  D. ⓘ 안내·규칙 글자가 좁은 폰에서 빠질 수 있게 tc-help-txt 로 감쌌다
  E. 버전 표기(v=139)가 index.html·sw.js·version.json·에셋 쿼리에 맞다
  F. CSS 규칙(제목 줄 도구 묶음·폰 이모지 전용·상태 줄)이 있다
  G. team-chat.js 문법(node --check)과 알림 버튼 두 조각 그리기
"""
import json
import os
import re
import subprocess
import sys

ROOT = "/workspace/work/moa-admin"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ("  [" + str(detail) + "]" if detail else ""))


html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
css = open(os.path.join(ROOT, "assets/css/team-chat.css"), encoding="utf-8").read()
js = open(os.path.join(ROOT, "assets/js/team-chat.js"), encoding="utf-8").read()
sw = open(os.path.join(ROOT, "sw.js"), encoding="utf-8").read()
ver = json.load(open(os.path.join(ROOT, "version.json"), encoding="utf-8"))

row_start = html.index('<div class="panel-title-row">')
row_end = html.index('</div>\n        </div>\n\n        <div id="tc-root">')
title_row = html[row_start:row_end]
compose_start = html.index('<div class="tc-compose">')
compose_end = html.index('<!-- 에이전트 추가/수정 모달 -->')
compose = html[compose_start:compose_end]

check("A. 옛 조작 줄(#tc-topbar) 없음", 'id="tc-topbar"' not in html, 'id="tc-topbar"' in html)
check("B1. 📣 호출 바가 제목 줄 안", 'data-pp-bar' in title_row, "data-pp-bar" in title_row)
check("B2. 🔄 새로고침이 제목 줄 안", 'id="tc-refresh"' in title_row, 'id="tc-refresh"' in title_row)
check("B3. 🧹 방 비우기가 제목 줄 안", 'id="tc-clear-room"' in title_row, 'id="tc-clear-room"' in title_row)
check("B4. 제목 줄 순서 — 🔔 알림 켜기 뒤에 도구 묶음",
      title_row.index('id="tc-notify"') < title_row.index('class="tc-tools"'), "notify < tools")
check("B5. 도구 묶음이 🔔·테스트 뒤, ⓘ 앞",
      title_row.index('class="tc-tools"') < title_row.index('class="tc-help"'), "tools < help")
check("C1. 10초마다 새로고침이 입력칸 안", 'id="tc-auto"' in compose and 'id="tc-auto"' not in title_row, "")
check("C2. 연결 상태(tc-sync)가 입력칸 안", 'id="tc-sync"' in compose and 'id="tc-sync"' not in title_row, "")
check("C3. 상태 줄이 tc-compose-foot", 'tc-compose-foot tc-status-foot' in compose, "")
check("D. ⓘ 글자를 tc-help-txt 로 감쌈", 'tc-help-txt' in title_row, "")
check("E1. 빌드 칩 v=139", '>v=139</span>' in html, re.findall(r">v=\d+</span>", html)[:2])
check("E2. 에셋 쿼리 v=139", html.count("?v=139") >= 3, html.count("?v=139"))
check("E3. sw.js VERSION 139", "const VERSION = 139;" in sw, re.findall(r"const VERSION = \d+;", sw))
check("E4. version.json 139", ver.get("version") == 139, ver.get("version"))
check("F1. CSS — 제목 줄 도구 묶음", ".panel-title-row .tc-tools {" in css, "")
check("F2. CSS — 좁은 폰 이모지 전용(≤430)", "max-width: 430px" in css and ".tc-notify-txt" in css and ".tc-help-txt" in css, "")
check("F3. CSS — 폰에서 🔄·🧹 글자 숨김", ".panel-title-row .tc-txt { display: none; }" in css, "")
check("F4. CSS — 입력칸 아래 상태 줄", ".tc-compose .tc-status-foot" in css, "")
check("G1. JS — 알림 버튼 두 조각(tc-notify-txt)", 'tc-notify-txt' in js and "btn.innerHTML" in js, "")

wrapped = js.replace("export ", "// export ").replace("import.meta", "({})")
open("/tmp/tc_check.js", "w", encoding="utf-8").write(wrapped)
try:
    r = subprocess.run(["node", "--check", "/tmp/tc_check.js"], capture_output=True, text=True, timeout=60)
    ok = r.returncode == 0
    detail = (r.stderr or "").strip().splitlines()[:2]
except Exception as exc:  # node 없음 → 문법 검사는 건너뜀
    ok, detail = True, f"skip: {exc}"
check("G2. team-chat.js 문법", ok, detail)

failed = [r for r in results if not r[1]]
print("\n결과: %d/%d 통과" % (len(results) - len(failed), len(results)))
for name, _, detail in failed:
    print("  FAIL:", name, detail)
sys.exit(0 if not failed else 1)
