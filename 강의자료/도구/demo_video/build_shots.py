"""ScreenKite 창 녹화 원본에서 구간을 골라 자막 띠를 붙여 시연 영상 하나로 잇는다.

사용: python3 build_shots.py <구간.json> <영상 이름> <출력.mp4>
구간.json: {"raws": {"<원본 이름>": "<원본 MP4 경로>", ...}, "label": "<자막 띠 오른쪽 출처 표시>",
            "<영상 이름>": [["<원본 이름>", 시작초, 길이초, "w:h:x:y 자르기", "자막", 배속(선택)], ...]}
배속 N이면 원본의 시작초부터 길이초×N 만큼을 길이초로 줄이고 오른쪽 위에 ×N을 표시한다.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"
W, SCREEN_H, BAND_H = 1920, 930, 150


def band(caption, label, path):
    im = Image.new("RGB", (W, BAND_H), "#101d14")
    pen = ImageDraw.Draw(im)
    for size in range(46, 33, -2):
        face = ImageFont.truetype(FONT, size, index=6)
        if pen.textlength(caption, font=face) <= 1820:
            break
    else:
        raise ValueError(f"자막이 한 줄에 들어가지 않음: {caption}")
    pen.text((W / 2, 55), caption, anchor="mm", font=face, fill="white")
    pen.text((1824, 117), label, anchor="rm", font=ImageFont.truetype(FONT, 24, index=2), fill="#c7d2c8")
    im.save(path)


def badge(speed, path):
    im = Image.new("RGBA", (150, 64), (0, 0, 0, 0))
    pen = ImageDraw.Draw(im)
    pen.rectangle([0, 0, 149, 63], fill="#a1b61c", outline="#101d14", width=2)
    pen.text((75, 32), f"×{speed:g}", anchor="mm", font=ImageFont.truetype(FONT, 38, index=6), fill="#101d14")
    im.save(path)


def encode(cfg_path, vid, out):
    cfg = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
    raws, label, shots = cfg["raws"], cfg["label"], cfg[vid]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for i, shot in enumerate(shots):
            source, start, seconds, crop, caption = shot[:5]
            speed = shot[5] if len(shot) > 5 else 1
            raw = raws[source]
            band(caption, label, work / f"band{i}.png")
            inputs = ["-ss", str(start), "-t", str(seconds * speed), "-i", raw,
                      "-loop", "1", "-framerate", "30", "-i", str(work / f"band{i}.png")]
            vf = (f"[0:v]setpts=(PTS-STARTPTS)/{speed},fps=30,crop={crop},"
                  f"scale={W}:{SCREEN_H}:force_original_aspect_ratio=decrease,"
                  f"pad={W}:{SCREEN_H}:(ow-iw)/2:(oh-ih)/2:white,setsar=1[screen]")
            if speed > 1:
                badge(speed, work / f"badge{i}.png")
                inputs += ["-i", str(work / f"badge{i}.png")]
                vf += f";[screen][2:v]overlay=W-w-24:24[screen2]"
                top = "screen2"
            else:
                top = "screen"
            vf += f";[{top}][1:v]vstack=inputs=2,format=yuv420p[out]"
            subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", *inputs,
                            "-filter_complex", vf, "-map", "[out]", "-an", "-t", str(seconds),
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", str(work / f"{i}.mp4")],
                           check=True)
        listing = work / "shots.txt"
        listing.write_text("".join(f"file '{i}.mp4'\n" for i in range(len(shots))))
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
                        "-i", str(listing), "-c", "copy", "-movflags", "+faststart", str(out)], check=True)


if __name__ == "__main__":
    encode(sys.argv[1], sys.argv[2], Path(sys.argv[3]).resolve())
