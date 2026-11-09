"""PDF 글자색 후보를 TSV로 출력한다. 실행: python3 pdf_text_colors.py 원본.pdf"""
import argparse
import csv
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def colored_text(pdf):
    raw = subprocess.check_output(["pdftohtml", "-xml", "-i", "-stdout", str(pdf)])
    # 일부 한글 PDF의 글꼴 이름이 UTF-8로 기록되지 않는다.
    xml = raw.decode("utf-8", errors="replace")
    xml = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", xml)
    fonts = {}
    for page in ET.fromstring(xml).findall("page"):
        for spec in page.findall("fontspec"):
            fonts[spec.attrib["id"]] = spec.attrib["color"].upper()
        for span in page.findall("text"):
            color = fonts[span.attrib["font"]]
            if color[1:3] == color[3:5] == color[5:7]:
                continue
            text = " ".join("".join(span.itertext()).split())
            if text:
                yield page.attrib["number"], color, text


def main():
    parser = argparse.ArgumentParser(description="PDF 텍스트층에서 유채색 글자의 PDF 쪽수·RGB·문구 추출")
    parser.add_argument("pdf", type=Path)
    args = parser.parse_args()
    if not args.pdf.is_file():
        parser.error(f"PDF 파일 확인 필요: {args.pdf}")
    if not shutil.which("pdftohtml"):
        parser.error("Poppler의 pdftohtml이 필요합니다. 사용할 수 없으면 원본 PDF를 화면으로 확인하세요.")
    writer = csv.writer(sys.stdout, delimiter="\t", lineterminator="\n")
    writer.writerow(("PDF쪽", "글자색", "문구"))
    writer.writerows(colored_text(args.pdf))


if __name__ == "__main__":
    main()
