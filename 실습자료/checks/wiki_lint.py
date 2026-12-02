"""wiki/ 페이지 점검: 링크, 인용 형식, 쪽 번호 범위, 수치가 인용 쪽에 실제 있는지.

사용: python3 -I checks/wiki_lint.py   (실습자료 폴더에서 실행)
"""
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WIKI = ROOT / "wiki"

# 인용 표기와 파싱본 경로는 문서 카드(wiki/문서_*.md) 머리말에서 읽는다
CITE = re.compile(r"\(([^()]+?) ((?:p\.\d+(?:~p\.\d+)?(?:, )?)+)\)")
NUM = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?(?=명|건|원|[^\w.,]|[.,](?!\d)|$)")
# 이번 실습에서 조회하는 두 기관의 관측값 API 주소.
API_URL = re.compile(r"https://(?:api\.worldbank\.org/v2/|ghoapi\.azureedge\.net/api/)[^\s<>\[\]()|]+", re.I)
YEAR = re.compile(r"(?:기준\s*연도|관측\s*연도)\s*[:=]?\s*\d{4}(?![\d-])|(?<![\d-])\d{4}년")
FETCH_DATE = re.compile(r"(?:조회일\s*[:=]?\s*(\d{4}-\d{2}-\d{2})(?!\d)|(\d{4}-\d{2}-\d{2})\s*조회)")


def api_citation(line):
    """오프라인에서 출처 주소와 두 날짜의 표기를 점검한다."""
    if not API_URL.search(line):
        if "조회일" in line and YEAR.search(line):
            return False, "공식 API 응답 주소 확인"
        return False, None
    metadata = API_URL.sub("", line)
    fetched = FETCH_DATE.search(metadata)
    if not fetched or not YEAR.search(FETCH_DATE.sub("", metadata)):
        return False, "API 기준연도·조회일 확인"
    try:
        date.fromisoformat(fetched.group(1) or fetched.group(2))
    except ValueError:
        return False, "API 조회일 확인"
    return True, None


def load_cards():
    cards = {}
    for f in WIKI.glob("문서_*.md"):
        meta = {}
        parts = f.read_text(encoding="utf-8").split("---")
        if len(parts) >= 3:
            for line in parts[1].splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    meta[k.strip()] = v.strip()
        if "인용 표기" in meta and "파일" in meta:
            cards[meta["인용 표기"]] = load_pages(ROOT / meta["파일"])
    return cards


def load_pages(src):
    pages, cur = {}, None
    for line in src.read_text(encoding="utf-8").splitlines():
        m = re.match(r"<!-- PDF p\.(\d+) -->", line)
        if m:
            cur = int(m.group(1))
            pages[cur] = []
        elif cur is not None:
            pages[cur].append(line)
    return {k: "\n".join(v) for k, v in pages.items()}


def cited_pages(spec):
    out = []
    for tok in spec.split(", "):
        m = re.fullmatch(r"p\.(\d+)(?:~p\.(\d+))?", tok)
        a = int(m.group(1))
        b = int(m.group(2)) if m.group(2) else a
        out.extend(range(a, b + 1))
    return out


def norm(s):
    return s.replace(",", "")


def main():
    cards = load_cards()
    names = {p.stem for p in WIKI.glob("*.md")}
    problems = []
    for f in sorted(WIKI.glob("*.md")):
        text = f.read_text(encoding="utf-8")
        for ln, line in enumerate(text.splitlines(), 1):
            for link in re.findall(r"\[\[([^\]]+)\]\]", line):
                if link not in names:
                    problems.append((f.name, ln, "깨진 링크", link))
            if f.name in ("README.md", "log.md") or f.name.startswith("문서_"):
                continue
            is_fact = line.startswith("- ") or line.startswith("| ")
            m = [(lab, spec) for lab, spec in CITE.findall(line) if lab in cards]
            api_ok, api_error = api_citation(line)
            if api_error:
                problems.append((f.name, ln, api_error, line[:40]))
            elif line.startswith("- ") and not line.startswith("- 위 ") and not (m or api_ok) and "관련:" not in line:
                problems.append((f.name, ln, "인용 없음", line[:40]))
            for lab, spec in m:
                for p in cited_pages(spec):
                    if p not in cards[lab]:
                        problems.append((f.name, ln, "없는 쪽", f"{lab} p.{p}"))
            if m and is_fact:
                blob = norm("\n".join(
                    cards[lab].get(p, "") for lab, spec in m for p in cited_pages(spec)))
                body = CITE.sub("", line)
                body = re.sub(r"\[\[[^\]]+\]\]", "", body)
                for n in NUM.findall(body):
                    n2 = norm(n).rstrip(".")
                    if len(n2) >= 2 and n2 not in blob:
                        problems.append((f.name, ln, "수치가 인용 쪽에 없음", n2))
    for p in problems:
        print(*p, sep=" | ")
    print(f"점검 완료: 문제 {len(problems)}건", file=sys.stderr)
    return bool(problems)


if __name__ == "__main__":
    sys.exit(main())
