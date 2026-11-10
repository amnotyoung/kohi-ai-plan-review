"""수강생 요청문과 Git에 등록된 실습 파일을 한 ZIP으로 배포한다. (29장 도구 경로를 빼면서 실습_시작코드는 배포하지 않는다.)"""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile
import os
import subprocess


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "강의자료/배포용/KOHI_사업계획서검증_실습키트.zip"


def main():
    filelist = subprocess.check_output(["git", "ls-files", "-z", "--", "실습자료/"], cwd=ROOT)
    files = [Path(os.fsdecode(name)) for name in filelist.split(b"\x00") if name]
    if Path("실습자료/AGENTS.md") not in files:
        raise ValueError("실습자료 파일 목록을 확인하세요.")
    OUT.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=OUT.parent, delete=False) as temp:
        pending = Path(temp.name)
    try:
        with ZipFile(pending, "w", ZIP_DEFLATED) as archive:
            for file in [Path("실습_요청문.md"), *files]:
                archive.write(ROOT / file, arcname=file.as_posix())
        with ZipFile(pending) as archive:
            if archive.testzip() is not None:
                raise ValueError("압축 파일 무결성 확인 실패")
        pending.chmod(0o644)
        pending.replace(OUT)
    finally:
        pending.unlink(missing_ok=True)
    print(f"{OUT} ({len(files) + 1}개 파일)")


if __name__ == "__main__":
    main()
