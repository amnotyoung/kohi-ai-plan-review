"""18장 3D 위키 그래프 데이터 생성: 실습자료/wiki의 [[링크]]로 노드·간선을 만들고 3D 배치를 미리 계산.

출력: 강의자료/슬라이드/assets/wiki-graph.js (window.WIKI_GRAPH)
실행: python3 강의자료/도구/build_wiki_graph.py
"""
import json
import math
import random
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WIKI = ROOT / "실습자료" / "wiki"
OUT = ROOT / "강의자료" / "슬라이드" / "assets" / "wiki-graph.js"
SKIP = {"README", "log"}

pages = sorted(p.stem for p in WIKI.glob("*.md") if p.stem not in SKIP)
index = {name: i for i, name in enumerate(pages)}
edges = set()
labels = {}
for name in pages:
    text = (WIKI / f"{name}.md").read_text(encoding="utf-8")
    if name.startswith("문서_"):
        m = re.search(r"^인용 표기:\s*(.+)$", text, re.M)
        labels[name] = m.group(1).strip() if m else name[3:]
    for target in re.findall(r"\[\[([^\]|#]+)", text):
        target = target.strip()
        if target in index and target != name:
            a, b = sorted((index[name], index[target]))
            edges.add((a, b))
edges = sorted(edges)


def group(name):
    if name.startswith("딜리_") or name == "문서_딜리예비조사":
        return "target"
    return "hub" if name.startswith("문서_") else "ref"


# 3D Fruchterman-Reingold
random.seed(7)
n = len(pages)
pos = [[random.uniform(-1, 1) for _ in range(3)] for _ in range(n)]
k = (8.0 / n) ** (1 / 3)
temp = 0.3
adj = [[] for _ in range(n)]
for a, b in edges:
    adj[a].append(b)
    adj[b].append(a)
for it in range(300):
    disp = [[0.0, 0.0, 0.0] for _ in range(n)]
    for i in range(n):
        pi = pos[i]
        for j in range(i + 1, n):
            pj = pos[j]
            d = [pi[0] - pj[0], pi[1] - pj[1], pi[2] - pj[2]]
            dist = math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) or 1e-4
            f = k * k / dist
            for c in range(3):
                disp[i][c] += d[c] / dist * f
                disp[j][c] -= d[c] / dist * f
    for a, b in edges:
        d = [pos[a][c] - pos[b][c] for c in range(3)]
        dist = math.sqrt(sum(x * x for x in d)) or 1e-4
        f = dist * dist / k
        for c in range(3):
            disp[a][c] -= d[c] / dist * f
            disp[b][c] += d[c] / dist * f
    for i in range(n):
        # 약한 중심 인력: 연결이 적은 노드가 멀리 흩어지지 않게
        for c in range(3):
            disp[i][c] -= pos[i][c] * 0.05
        dl = math.sqrt(sum(x * x for x in disp[i])) or 1e-4
        step = min(dl, temp)
        for c in range(3):
            pos[i][c] += disp[i][c] / dl * step
    temp *= 0.985

cx = [sum(p[c] for p in pos) / n for c in range(3)]
pos = [[p[c] - cx[c] for c in range(3)] for p in pos]
r = max(math.sqrt(sum(x * x for x in p)) for p in pos)
pos = [[x / r for x in p] for p in pos]
# 가운데에 몰린 노드를 펼침: 반지름 r -> r^0.55 (연결 관계는 그대로, 위치만 재배치)
def spread(p):
    d = math.sqrt(sum(x * x for x in p)) or 1e-9
    return [round(x / d * d ** 0.55, 4) for x in p]
pos = [spread(p) for p in pos]

data = {
    "nodes": [[*pos[i], group(name), labels.get(name, "")] for i, name in enumerate(pages)],
    "edges": edges,
    "pages": n,
    "links": len(edges),
    "docs": sum(1 for p in pages if p.startswith("문서_")),
    "target": sum(1 for p in pages if group(p) == "target"),
}
OUT.write_text("window.WIKI_GRAPH = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
print(OUT, data["pages"], "pages", data["links"], "links", data["docs"], "docs", data["target"], "target")
