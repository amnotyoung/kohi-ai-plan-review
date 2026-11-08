"""ODA Intelligence 게이트웨이 동시 접속 시험.
수강생 1명 = MCP 세션 1개: initialize → initialized 알림 → tools/list → tools/call(실습 0과 같은 조회).
사용: python3 -I mcp_load.py <동시 수강생 수> [시작 간격 초]
"""
import json
import sys
import threading
import time
import urllib.error
import urllib.request

URL = "https://oda-mcp.fly.dev/oda-intelligence/v2/mcp"
N = int(sys.argv[1])
GAP = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
results = []
lock = threading.Lock()


def post(body, session=None):
    headers = {"Content-Type": "application/json",
               "Accept": "application/json, text/event-stream",
               "User-Agent": "kohi-class-loadtest"}
    if session:
        headers["Mcp-Session-Id"] = session
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers=headers, method="POST")
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            r.read()
            return r.status, r.headers.get("Mcp-Session-Id"), time.time() - t
    except urllib.error.HTTPError as e:
        return e.code, None, time.time() - t
    except Exception as e:  # 연결 오류·시간 초과
        return type(e).__name__, None, time.time() - t


def student(i):
    steps = []
    st, sid, dt = post({"jsonrpc": "2.0", "id": 1, "method": "initialize",
                        "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                                   "clientInfo": {"name": f"student{i}", "version": "1"}}})
    steps.append(("initialize", st, dt))
    if st == 200:
        st2, _, dt2 = post({"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)
        steps.append(("initialized", st2, dt2))
        st3, _, dt3 = post({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, sid)
        steps.append(("tools/list", st3, dt3))
        st4, _, dt4 = post({"jsonrpc": "2.0", "id": 3, "method": "tools/call",
                            "params": {"name": "country_report_context", "arguments": {"countryCode": "TL"}}}, sid)
        steps.append(("tools/call", st4, dt4))
    with lock:
        results.append((i, steps))


threads = []
t0 = time.time()
for i in range(N):
    th = threading.Thread(target=student, args=(i,))
    th.start()
    threads.append(th)
    if GAP:
        time.sleep(GAP)
for th in threads:
    th.join()

from collections import Counter
by_step = {}
for _, steps in results:
    for name, st, dt in steps:
        by_step.setdefault(name, []).append((st, dt))
print(f"수강생 {N}명, 시작 간격 {GAP}s, 전체 {time.time()-t0:.1f}s")
for name in ["initialize", "initialized", "tools/list", "tools/call"]:
    v = by_step.get(name, [])
    if not v:
        continue
    c = Counter(str(s) for s, _ in v)
    ok = [d for s, d in v if s in (200, 202)]
    med = sorted(ok)[len(ok) // 2] if ok else 0
    print(f"  {name:12s} 응답 {dict(c)}  성공 중앙값 {med:.1f}s  최대 {max(ok) if ok else 0:.1f}s")
full = sum(1 for _, s in results if len(s) == 4 and all(x[1] in (200, 202) for x in s))
print(f"  끝까지 성공한 수강생: {full}/{N}")
