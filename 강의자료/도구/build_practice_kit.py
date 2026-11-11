"""수강생 요청문, 슬라이드(노트 제외), Git에 등록된 실습 파일을 한 ZIP으로 배포한다. (29장 도구 경로를 빼면서 실습_시작코드는 배포하지 않는다.)

슬라이드는 제출용 HTML에서 강사 노트를 지워 만든다. 슬라이드를 고쳤으면 build_single_html.py를 먼저 실행한다.
"""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import os
import re
import subprocess
import time


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "강의자료/배포용/KOHI_사업계획서검증_실습키트.zip"
SLIDES = ROOT / "강의자료/슬라이드"
SUBMITTED = SLIDES / "제출용/AI사업계획서검증_김우영.html"
STUDENT_SLIDES = "AI사업계획서검증_슬라이드.html"


def student_slides():
    """제출용 HTML에서 장별 노트를 지우고 노트 버튼·패널을 숨긴다."""
    newer = [p.name for p in (SLIDES / "index.html", SLIDES / "slides.css")
             if p.stat().st_mtime > SUBMITTED.stat().st_mtime]
    if newer:
        raise ValueError(f"{', '.join(newer)}가 제출용 HTML보다 새것입니다. build_single_html.py를 먼저 실행하세요.")
    html = SUBMITTED.read_text(encoding="utf-8")
    html, count = re.subn(r'\s*<aside class="notes">.*?</aside>', "", html, flags=re.S)
    if count == 0 or 'class="notes"' in html:
        raise ValueError("슬라이드 노트를 지우지 못했습니다.")
    hide = "<style>#notes-toggle, #notes-panel { display: none !important; }</style>\n</head>"
    if html.count("</head>") != 1:
        raise ValueError("슬라이드 HTML의 </head>를 확인하세요.")
    return html.replace("</head>", hide)


def main():
    filelist = subprocess.check_output(["git", "ls-files", "-z", "--", "실습자료/"], cwd=ROOT)
    files = [Path(os.fsdecode(name)) for name in filelist.split(b"\x00") if name]
    if Path("실습자료/AGENTS.md") not in files:
        raise ValueError("실습자료 파일 목록을 확인하세요.")
    slides = student_slides()
    OUT.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=OUT.parent, delete=False) as temp:
        pending = Path(temp.name)
    try:
        with ZipFile(pending, "w", ZIP_DEFLATED) as archive:
            info = ZipInfo(STUDENT_SLIDES, date_time=time.localtime(SUBMITTED.stat().st_mtime)[:6])
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, slides)
            for file in [Path("실습_요청문.md"), *files]:
                archive.write(ROOT / file, arcname=file.as_posix())
        with ZipFile(pending) as archive:
            if archive.testzip() is not None:
                raise ValueError("압축 파일 무결성 확인 실패")
        pending.chmod(0o644)
        pending.replace(OUT)
    finally:
        pending.unlink(missing_ok=True)
    print(f"{OUT} ({len(files) + 2}개 파일, {OUT.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
