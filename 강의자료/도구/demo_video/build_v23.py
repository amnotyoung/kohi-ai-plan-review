"""ScreenKite로 녹화한 Codex 창의 대화·출처·결과표를 V2/V3로 편집한다."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / "시연용/V2V3/20261110-0904"
RECORD = ROOT / "강의자료/실험기록/2026-11-10_V2_V3_공식API"
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"


def encode(out):
    shots = json.loads((RECORD / "편집구간.json").read_text())[out.stem]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for i, (source, start, seconds, crop, caption) in enumerate(shots):
            band = Image.new("RGB", (1920, 150), "#101d14")
            pen = ImageDraw.Draw(band)
            font = ImageFont.truetype(FONT, 46, index=6)
            assert pen.textlength(caption, font=font) < 1820, caption
            pen.text((960, 55), caption, anchor="mm", font=font, fill="white")
            pen.text((1824, 117), "ChatGPT 데스크톱 · Codex 실제 실행 · 2026-11-10",
                     anchor="rm", font=ImageFont.truetype(FONT, 24, index=2), fill="#c7d2c8")
            img = work / "band.png"
            band.save(img)
            vf = (f"[0:v]fps=30,crop={crop},scale=1920:930:force_original_aspect_ratio=decrease,"
                  "pad=1920:930:(ow-iw)/2:(oh-ih)/2:white,setsar=1[screen];"
                  "[screen][1:v]vstack=inputs=2,format=yuv420p[out]")
            subprocess.run(["ffmpeg","-nostdin","-loglevel","error","-y","-ss",str(start),
                            "-i",str(RAW / (source+".mp4")),"-loop","1","-framerate","30","-i",str(img),
                            "-filter_complex",vf,"-map","[out]","-an","-t",str(seconds),"-c:v","libx264",
                            "-preset","veryfast","-crf","17","-threads","3",str(work/f"{i}.mp4")],check=True)
        listing = work/"shots.txt"
        listing.write_text("".join(f"file '{i}.mp4'\n" for i in range(len(shots))))
        subprocess.run(["ffmpeg","-nostdin","-loglevel","error","-y","-f","concat","-safe","0",
                        "-i",str(listing),"-c","copy","-movflags","+faststart",str(out)],check=True)


if __name__ == "__main__":
    encode(Path(sys.argv[1]).resolve())
