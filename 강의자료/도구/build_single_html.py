"""제출용 단일 HTML 생성: 슬라이드/index.html에 CSS·글꼴·로고를 넣어 파일 하나로 묶음.

영상(media/V#.mp4)은 넣지 않음. 파일 옆에 media 폴더가 있으면 재생됨.
실행: python3 강의자료/도구/build_single_html.py
"""
import base64
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "슬라이드"
OUT = SRC / "제출용" / "AI사업계획서검증_김우영.html"


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


css = (SRC / "slides.css").read_text(encoding="utf-8")
css = css.replace(
    'url("assets/fonts/PretendardVariable.woff2")',
    f'url("{data_uri(SRC / "assets/fonts/PretendardVariable.woff2", "font/woff2")}")',
)
html = (SRC / "index.html").read_text(encoding="utf-8")
link = '<link rel="stylesheet" href="slides.css">'
assert link in html
html = html.replace(link, f"<style>\n{css}</style>")
logo = 'src="assets/any-logo-mono-reference.jpg"'
assert logo in html
html = html.replace(logo, f'src="{data_uri(SRC / "assets/any-logo-mono-reference.jpg", "image/jpeg")}"')

OUT.parent.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")
print(OUT, f"{OUT.stat().st_size / 1e6:.1f} MB")
