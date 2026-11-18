"""제출용 단일 HTML 생성: 슬라이드와 글꼴·이미지·시연 영상을 파일 하나로 묶음.

실행: python3 강의자료/도구/build_single_html.py
"""
import base64
from html import escape
import json
import re
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "슬라이드"
OUT = SRC / "제출용" / "AI사업계획서검증_김우영.html"


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def sync_student_prompts():
    """수강생 요청문의 표시된 코드 블록을 발표 원본과 단일 HTML에 그대로 반영한다."""
    handout = (SRC.parents[1] / "실습_요청문.md").read_text(encoding="utf-8")
    blocks = re.findall(
        r"<!-- prompt:([\w-]+) -->\s*```text\n(.*?)\n```", handout, re.S
    )
    prompts = dict(blocks)
    if not blocks or len(prompts) != len(blocks):
        raise ValueError("요청문 식별자가 없거나 중복됩니다.")
    source = SRC / "index.html"
    original = source.read_text(encoding="utf-8")
    used = set()

    def substitute(match):
        key = match["key"]
        used.add(key)
        return match["opening"] + escape(prompts[key]) + "</p>"

    synced = re.sub(
        r'(?P<opening><p\b[^>]*?data-prompt-text="(?P<key>[\w-]+)"[^>]*>).*?</p>',
        substitute, original, flags=re.S,
    )
    if prompts.keys() != used:
        raise ValueError(f"슬라이드에서 빠진 요청문: {prompts.keys() - used}")
    if synced != original:
        source.write_text(synced, encoding="utf-8")
    return synced


css = (SRC / "slides.css").read_text(encoding="utf-8")
css = css.replace(
    'url("assets/fonts/PretendardVariable.woff2")',
    f'url("{data_uri(SRC / "assets/fonts/PretendardVariable.woff2", "font/woff2")}")',
)
html = sync_student_prompts()
html, note_count = re.subn(r'\s*<aside class="notes">.*?</aside>', "", html, flags=re.S)
if not note_count or note_count != len(re.findall(r'<section class="slide(?:\s|")', html)):
    raise ValueError("제출용 HTML을 만들 때 장별 노트를 모두 제거했는지 확인하세요.")
html = re.sub(r'\s*<aside id="notes-panel"[^>]*></aside>', "", html)
html = re.sub(r'\s*<button id="notes-toggle"[^>]*>.*?</button>', "", html)
if 'id="notes-panel"' in html or 'id="notes-toggle"' in html:
    raise ValueError("제출용 HTML에 발표자 노트 조작 요소가 남았습니다.")
link = '<link rel="stylesheet" href="slides.css">'
assert link in html
html = html.replace(link, f"<style>\n{css}</style>")
# 이미지: src="assets/..." 를 data URI로
MIME = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml"}
for name in sorted(set(re.findall(r'src="assets/([^"]+\.(?:jpg|jpeg|png|svg))"', html))):
    html = html.replace(f'src="assets/{name}"', f'src="{data_uri(SRC / "assets" / name, MIME[Path(name).suffix])}"')
# 원본 HTML도 file://로 열 수 있도록 실제 배포 DB를 브라우저용 사본으로 저장한다.
db = SRC.parents[1] / "실습자료/데이터/심화/project.db"
db64 = base64.b64encode(db.read_bytes()).decode("ascii")
(SRC / "assets/sqlite/project-db.js").write_text(f'window.classDatabase="{db64}";\n')
# 스크립트: <script src="assets/x.js"></script> 를 인라인으로
for name in sorted(set(re.findall(r'<script src="assets/([^"]+\.js)"></script>', html))):
    code = (SRC / "assets" / name).read_text(encoding="utf-8")
    html = html.replace(f'<script src="assets/{name}"></script>', f"<script>\n{code}</script>")
assert "assets/" not in html, "인라인되지 않은 assets 참조가 남음"

# 작은 시연 칸과 큰 재생창이 같은 내장 영상을 사용한다.
video_ids = sorted(set(re.findall(r'data-video="(V[0-9]+)"', html)))
videos = {vid: data_uri(SRC / "media" / f"{vid}.mp4", "video/mp4") for vid in video_ids}
manifest = '<script id="embedded-videos" type="application/json">'
assert html.count(manifest + "{}</script>") == 1
html = html.replace(manifest + "{}</script>", manifest + json.dumps(videos) + "</script>")

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")
print(OUT, f"{OUT.stat().st_size / 1e6:.1f} MB")
