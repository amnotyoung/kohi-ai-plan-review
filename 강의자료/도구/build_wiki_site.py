"""GitHub Pages LLM Wiki 지식그래프 뷰어용 데이터 생성기.

실습자료/wiki/*.md를 읽어 docs/wiki-data.js (window.WIKI_DATA)를 생성한다.
외부 Python 패키지 없이 표준 라이브러리만 사용한다.

실행: python3 강의자료/도구/build_wiki_site.py
"""
from __future__ import annotations

import json
import math
import random
import re
import shutil
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WIKI_DIR = ROOT / "실습자료" / "wiki"
SLIDES_SRC = ROOT / "강의자료" / "슬라이드"
OUT_DIR = ROOT / "docs"
OUT_FILE = OUT_DIR / "wiki-data.js"
SLIDES_OUT = OUT_DIR / "slides"
META_PAGES = {"README", "log"}

WIKILINK_RE = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]")
H1_RE = re.compile(r"^#\s+(.+)$", re.M)


def classify_group(page_id: str) -> str:
    if page_id in META_PAGES:
        return "meta"
    if page_id.startswith("문서_"):
        return "card"
    if page_id.startswith("딜리_"):
        return "dili"
    if page_id.startswith("아이나로_"):
        return "ainaro"
    if page_id.startswith("KOICA중기전략_") or page_id.startswith("CP2022_"):
        return "koica"
    if page_id.startswith("NHSSP_"):
        return "nhssp"
    if page_id.startswith("DHS2016_") or page_id.startswith("WHO"):
        return "stats"
    if page_id.startswith("DAC평가기준_"):
        return "dac"
    return "other"


def parse_frontmatter(text: str) -> tuple[dict[str, str], str]:
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---", 4)
    if end == -1:
        return {}, text
    raw = text[4:end]
    body = text[end + 4:].lstrip("\n")
    meta: dict[str, str] = {}
    for line in raw.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, body


def extract_title(page_id: str, body: str, meta: dict[str, str]) -> str:
    m = H1_RE.search(body)
    if m:
        return m.group(1).strip()
    if "인용 표기" in meta:
        return meta["인용 표기"]
    return page_id.replace("_", " ")


def compute_layout(graph_ids: list[str], groups: dict[str, str], edges: list[tuple[int, int]]) -> list[tuple[float, float]]:
    """그룹별 초기 앵커를 둔 2D Fruchterman-Reingold 배치."""
    n = len(graph_ids)
    if n == 0:
        return []

    # 그룹별 초기 위치(원형 클러스터)로 배치해 초기부터 의미 있는 군집을 형성
    anchors = {
        "dili": (-0.42, -0.18),
        "ainaro": (-0.12, -0.52),
        "koica": (-0.48, 0.36),
        "dac": (-0.02, 0.55),
        "stats": (0.42, 0.42),
        "nhssp": (0.48, -0.15),
        "card": (0.0, 0.0),
        "other": (0.0, 0.65),
    }

    rng = random.Random(42)
    pos: list[list[float]] = []
    for pid in graph_ids:
        ax, ay = anchors.get(groups[pid], (0.0, 0.0))
        jitter = 0.28 if groups[pid] != "card" else 0.35
        pos.append([ax + rng.uniform(-jitter, jitter), ay + rng.uniform(-jitter, jitter)])

    area = 4.0
    k = math.sqrt(area / n) * 1.18
    temp = 0.28

    for _ in range(260):
        disp = [[0.0, 0.0] for _ in range(n)]
        # 반발력
        for i in range(n):
            xi, yi = pos[i]
            for j in range(i + 1, n):
                dx = xi - pos[j][0]
                dy = yi - pos[j][1]
                dist2 = dx * dx + dy * dy
                if dist2 < 1e-6:
                    dx, dy = rng.uniform(-1e-3, 1e-3), rng.uniform(-1e-3, 1e-3)
                    dist2 = dx * dx + dy * dy
                dist = math.sqrt(dist2)
                force = (k * k) / dist
                fx = (dx / dist) * force
                fy = (dy / dist) * force
                disp[i][0] += fx
                disp[i][1] += fy
                disp[j][0] -= fx
                disp[j][1] -= fy

        # 인력 (간선)
        for a, b in edges:
            dx = pos[a][0] - pos[b][0]
            dy = pos[a][1] - pos[b][1]
            dist = math.sqrt(dx * dx + dy * dy) or 1e-4
            force = (dist * dist) / (k * 1.15)
            fx = (dx / dist) * force
            fy = (dy / dist) * force
            disp[a][0] -= fx
            disp[a][1] -= fy
            disp[b][0] += fx
            disp[b][1] += fy

        # 약한 중심 인력 + 이동 적용
        for i in range(n):
            disp[i][0] -= pos[i][0] * 0.08
            disp[i][1] -= pos[i][1] * 0.08
            dl = math.sqrt(disp[i][0] ** 2 + disp[i][1] ** 2) or 1e-4
            step = min(dl, temp)
            pos[i][0] += (disp[i][0] / dl) * step
            pos[i][1] += (disp[i][1] / dl) * step

        temp *= 0.985

    # 중심 정렬 및 정규화 (-1 ~ 1)
    cx = sum(p[0] for p in pos) / n
    cy = sum(p[1] for p in pos) / n
    pos = [[p[0] - cx, p[1] - cy] for p in pos]
    max_r = max((math.sqrt(p[0] ** 2 + p[1] ** 2) for p in pos), default=1.0) or 1.0
    return [(round(p[0] / max_r, 4), round(p[1] / max_r, 4)) for p in pos]


def build() -> dict:
    md_files = sorted(WIKI_DIR.glob("*.md"))
    all_ids = {p.stem for p in md_files}
    pages: dict[str, dict] = {}

    for path in md_files:
        pid = path.stem
        raw = path.read_text(encoding="utf-8")
        meta, body = parse_frontmatter(raw)
        title = extract_title(pid, body, meta)
        group = classify_group(pid)

        seen_links: set[str] = set()
        links: list[str] = []
        broken: list[str] = []
        for match in WIKILINK_RE.findall(raw):
            target = match.strip()
            if not target or target == pid or target in seen_links:
                continue
            seen_links.add(target)
            if target in all_ids:
                links.append(target)
            else:
                broken.append(target)

        pages[pid] = {
            "id": pid,
            "title": title,
            "shortLabel": meta.get("인용 표기", pid[3:] if pid.startswith("문서_") else pid),
            "group": group,
            "isCard": pid.startswith("문서_"),
            "isMeta": pid in META_PAGES,
            "meta": meta,
            "links": links,
            "brokenLinks": broken,
            "content": raw,
        }

    # 그래프 대상(README, log 제외) 좌표 계산
    graph_ids = sorted(pid for pid in pages if pid not in META_PAGES)
    idx_map = {pid: i for i, pid in enumerate(graph_ids)}
    edge_set: set[tuple[int, int]] = set()
    for pid in graph_ids:
        a = idx_map[pid]
        for target in pages[pid]["links"]:
            if target in idx_map:
                b = idx_map[target]
                edge_set.add((min(a, b), max(a, b)))
    edges = sorted(edge_set)

    coords = compute_layout(graph_ids, {pid: pages[pid]["group"] for pid in graph_ids}, edges)
    for pid, (x, y) in zip(graph_ids, coords):
        pages[pid]["x"] = x
        pages[pid]["y"] = y

    kst = timezone(timedelta(hours=9))
    return {
        "generatedAt": datetime.now(kst).strftime("%Y-%m-%d %H:%M KST"),
        "source": "실습자료/wiki",
        "repoUrl": "https://github.com/amnotyoung/kohi-ai-plan-review",
        "stats": {
            "totalFiles": len(pages),
            "graphNodes": len(graph_ids),
            "cards": sum(1 for p in pages.values() if p["isCard"]),
            "edges": len(edges),
        },
        "pages": pages,
    }


def build_slides() -> None:
    """강사 발표자 노트를 제외한 웹용 강의 슬라이드를 docs/slides/에 생성한다."""
    src_html = SLIDES_SRC / "index.html"
    if not src_html.exists():
        print("슬라이드 원본이 없어 건너뜁니다:", src_html)
        return

    html = src_html.read_text(encoding="utf-8")
    html, note_count = re.subn(r'\s*<aside class="notes">.*?</aside>', "", html, flags=re.S)
    slide_count = len(re.findall(r'<section class="slide(?:\s|")', html))
    if not note_count or note_count != slide_count:
        raise ValueError(f"슬라이드 노트 제거 불일치: 노트 {note_count}개 / 슬라이드 {slide_count}장")
    html = re.sub(r'\s*<aside id="notes-panel"[^>]*></aside>', "", html)
    html = re.sub(r'\s*<button id="notes-toggle"[^>]*>.*?</button>', "", html)
    if any(m in html for m in ('class="notes"', 'id="notes-panel"', 'id="notes-toggle"')):
        raise ValueError("발표자 노트 요소가 남아 있습니다.")

    if SLIDES_OUT.exists():
        shutil.rmtree(SLIDES_OUT)
    SLIDES_OUT.mkdir(parents=True, exist_ok=True)
    (SLIDES_OUT / "index.html").write_text(html, encoding="utf-8")
    shutil.copy2(SLIDES_SRC / "slides.css", SLIDES_OUT / "slides.css")

    ignore = shutil.ignore_patterns(".DS_Store")
    shutil.copytree(SLIDES_SRC / "assets", SLIDES_OUT / "assets", ignore=ignore)
    shutil.copytree(SLIDES_SRC / "media", SLIDES_OUT / "media", ignore=ignore)
    print(f"생성 완료: {SLIDES_OUT.relative_to(ROOT)}/ ({slide_count}장, 발표자 노트 제외, 영상 스트리밍)")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / ".nojekyll").touch()
    data = build()
    payload = "window.WIKI_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    OUT_FILE.write_text(payload, encoding="utf-8")
    st = data["stats"]
    size_kb = OUT_FILE.stat().st_size / 1024
    print(
        f"생성 완료: {OUT_FILE.relative_to(ROOT)} "
        f"({st['totalFiles']}개 파일, 그래프 {st['graphNodes']}노드 / {st['edges']}연결, "
        f"문서카드 {st['cards']}개, {size_kb:.1f} KB)"
    )
    build_slides()


if __name__ == "__main__":
    main()
