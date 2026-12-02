"""제출용 PDF의 화면·링크·본문을 PowerPoint 슬라이드·클릭 영역·메모로 옮긴다."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Pt
from pypdf import PdfReader


def export(pdf):
    reader = PdfReader(pdf)
    deck = Presentation()
    box = reader.pages[0].mediabox
    deck.slide_width = Pt(float(box.width))
    deck.slide_height = Pt(float(box.height))
    slides = [deck.slides.add_slide(deck.slide_layouts[6]) for _ in reader.pages]
    text = subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"]).decode().split("\f")
    with TemporaryDirectory(dir=pdf.parent) as work:
        prefix = Path(work) / "page"
        subprocess.run(["pdftoppm", "-scale-to", "1920", "-png", str(pdf), str(prefix)], check=True)
        images = sorted(prefix.parent.glob("page-*.png"), key=lambda p: int(p.stem.split("-")[-1]))
        for slide, page, image, content in zip(slides, reader.pages, images, text[:len(slides)], strict=True):
            slide.shapes.add_picture(str(image), 0, 0, deck.slide_width, deck.slide_height)
            slide.notes_slide.notes_text_frame.text = content.strip()
            for ref in page.get("/Annots", []):
                link = ref.get_object()
                dest = str(link.get("/Dest", "")).lstrip("/")
                uri = link.get("/A", {}).get("/URI")
                if not (dest.isdigit() and 1 <= int(dest) <= len(slides)) and not uri:
                    continue
                x, y, right, top = map(float, link["/Rect"])
                shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Pt(x), deck.slide_height - Pt(top),
                                               Pt(right - x), Pt(top - y))
                shape.line.fill.background()
                shape.fill.solid()
                shape.fill.fore_color.rgb = RGBColor(255, 255, 255)
                alpha = OxmlElement("a:alpha")
                alpha.set("val", "0")
                shape._element.spPr.solidFill.srgbClr.append(alpha)
                if uri:
                    shape.click_action.hyperlink.address = str(uri)
                else:
                    shape.click_action.target_slide = slides[int(dest) - 1]
        out = Path(work) / "slides.pptx"
        deck.save(out)
        out.replace(pdf.with_suffix(".pptx"))


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[1] / "슬라이드" / "제출용"
    export(folder / "AI사업계획서검증_김우영.pdf")
