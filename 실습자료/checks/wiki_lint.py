"""wiki/ 페이지 점검: 링크, 인용 형식, 쪽 번호 범위, 수치가 인용 쪽에 실제 있는지.

사용: python3 -I checks/wiki_lint.py   (실습자료 폴더에서 실행)
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "파싱본" / "아이나로_모성보건_종료평가_결과보고서_2020.md"
WIKI = ROOT / "wiki"

CITE = re.compile(r"\(아이나로 종료평가 ((?:p\.\d+(?:~p\.\d+)?(?:, )?)+)\)")
NUM = re.compile(r"(?<![\w.])\d[\d,]*\.?\d*(?![\w])")


def load_pages():
    pages, cur = {}, None
    for line in SRC.read_text(encoding="utf-8").splitlines():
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
    pages = load_pages()
    names = {p.stem for p in WIKI.glob("*.md")}
    problems = []
    for f in sorted(WIKI.glob("*.md")):
        text = f.read_text(encoding="utf-8")
        for ln, line in enumerate(text.splitlines(), 1):
            for link in re.findall(r"\[\[([^\]]+)\]\]", line):
                if link not in names:
                    problems.append((f.name, ln, "깨진 링크", link))
            if f.name == "README.md":
                continue
            is_fact = line.startswith("- ") or line.startswith("| ")
            m = CITE.findall(line)
            if line.startswith("- ") and not line.startswith("- 위 ") and not m and "관련:" not in line:
                problems.append((f.name, ln, "인용 없음", line[:40]))
            for spec in m:
                for p in cited_pages(spec):
                    if p not in pages:
                        problems.append((f.name, ln, "없는 쪽", f"p.{p}"))
            if m and is_fact:
                cp = set()
                for spec in m:
                    cp.update(cited_pages(spec))
                blob = norm("\n".join(pages.get(p, "") for p in cp))
                body = CITE.sub("", line)
                body = re.sub(r"\[\[[^\]]+\]\]", "", body)
                for n in NUM.findall(body):
                    n2 = norm(n).rstrip(".")
                    if len(n2) >= 2 and n2 not in blob:
                        problems.append((f.name, ln, "수치가 인용 쪽에 없음", n2))
    for p in problems:
        print(*p, sep=" | ")
    print(f"점검 완료: 문제 {len(problems)}건", file=sys.stderr)


if __name__ == "__main__":
    main()
