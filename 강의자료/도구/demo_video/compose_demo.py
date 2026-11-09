"""시연 영상 편집: ScreenKite 원본 녹화 + timing.json → 1920×1080 MP4 (작업 구간 배속, 결과 구간 실제 속도, 하단 자막).

사용: python3 강의자료/도구/demo_video/compose_demo.py <시연용/V9/시각 폴더> [출력.mp4]
- 기본 출력: 강의자료/슬라이드/media/<영상>.mp4
- 글자는 PIL로 그린 PNG를 얹음 (이 ffmpeg에는 drawtext가 없음)
- 화면 위 녹화 창(높이 930), 아래 자막 띠(150): 진녹색 바탕, 흰 글자. 문장 아래 오른쪽에 'Claude 데스크톱 앱 실제 실행 · 날짜'(videos.json `_label`로 바꿀 수 있음)
- 작업 구간 우상단에 배속 표시(×N)
"""
import datetime
import json
import pathlib
import subprocess
import shutil
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CFG = json.loads((HERE / "videos.json").read_text(encoding="utf-8"))
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"
BOLD, MED = 6, 2
FOREST, LIME, WHITE, MUTED = (16, 29, 20), (161, 182, 28), (255, 255, 255), (186, 194, 183)
W, H, TERM_H, BAND_H = 1920, 1080, 930, 150
NICE = [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40]

base = pathlib.Path(sys.argv[1]).resolve()
timing = json.loads((base / "timing.json").read_text(encoding="utf-8"))
vid = timing["video"]
cfg = CFG[vid]
out = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "강의자료" / "슬라이드" / "media" / f"{vid}.mp4"
if cfg.get("standalone_builder"):
    subprocess.run([sys.executable, str(HERE / cfg["standalone_builder"]), str(out)], check=True)
    sys.exit(0)
tmp = base / "compose"
tmp.mkdir(exist_ok=True)
media = timing["media"]
dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", media],
                           capture_output=True, text=True, check=True).stdout)

# 구간: work_i(배속), hold_i(실제 속도)
segs = []
for i, st in enumerate(timing["steps"], 1):
    start = timing["t_go"] if i == 1 else st["start"]
    segs.append(("work", i, max(0, start - 0.2), min(dur, st["done"])))
    segs.append(("hold", i, min(dur, st["done"]), min(dur, st["done"] + st["hold"])))
work_len = sum(b - a for k, _, a, b in segs if k == "work")
hold_len = sum(b - a for k, _, a, b in segs if k == "hold")
need = work_len / max(10.0, cfg.get("target", 85) - hold_len)
speed = next((n for n in NICE if n >= need), NICE[-1]) if need > 1 else 1

# 출력 시각
t = 0.0
spans = {}
for k, i, a, b in segs:
    s = speed if k == "work" else 1
    d = (b - a) / s
    spans[f"{k}{i}"] = (t, t + d)
    t += d
total = t


def at(anchor):
    name, frac = anchor.split(":")
    a, b = spans[name]
    return a + (b - a) * float(frac)


def font(size, idx=BOLD):
    return ImageFont.truetype(FONT, size, index=idx)


date = datetime.datetime.strptime(timing["stamp"][:8], "%Y%m%d").strftime("%Y-%m-%d")
app_label = cfg.get("label", CFG.get("_label", "Claude 데스크톱 앱 실제 실행"))
label = f"{app_label} · {date}"


def band(text=None, source_label=label):
    im = Image.new("RGB", (W, BAND_H), FOREST)
    d = ImageDraw.Draw(im)
    margin = 96
    width = W - 2 * margin
    d.text((W - margin, 121), source_label, font=font(23, MED), fill=MUTED, anchor="rm")
    if text:
        # Keep the whole sentence in one cue. Reserve a separate row for the source.
        for size in range(56, 35, -2):
            face = font(size)
            if d.textlength(text, font=face) <= width:
                d.text((W / 2, 60), text, font=face, fill=WHITE, anchor="mm")
                break
        else:
            raise ValueError(f"한 줄에 들어가도록 자막 문장을 줄여 주세요: {text}")
    return im


subs = [(s["text"], at(s["from"]), at(s["to"])) for s in cfg.get("subtitles", [])]
works = [v for k, v in spans.items() if k.startswith("work")]


def badge_img():
    im = Image.new("RGBA", (150, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 149, 63], fill=LIME, outline=FOREST, width=2)
    d.text((75, 32), f"×{speed:g}", font=font(38), fill=FOREST, anchor="mm")
    return im


# 자막 띠·배속 표시를 구간별 전체 화면 투명 이미지로 합쳐 한 번만 겹침
# (ffmpeg 8.1에서 overlay를 여러 번 잇면 'Invalid argument'로 실패)
cuts = sorted({0.0, total, *[x for _, a, b in subs for x in (a, b)], *[x for a, b in works for x in (a, b)]})
cuts = [c for c in cuts if 0 <= c <= total]
cache, frames = {}, []
for a, b in zip(cuts, cuts[1:]):
    if b - a < 0.02:
        continue
    mid = (a + b) / 2
    text = next((tx for tx, s0, s1 in subs if s0 <= mid < s1), None)
    has_badge = speed > 1 and any(s0 <= mid < s1 for s0, s1 in works)
    key = (text, has_badge)
    if key not in cache:
        im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        im.paste(band(text), (0, TERM_H))
        if has_badge:
            bi = badge_img()
            im.paste(bi, (W - 150 - 24, 24), bi)
        p = tmp / f"ov{len(cache)}.png"
        im.save(p)
        cache[key] = p
    frames.append((cache[key], b - a))
lst = tmp / "overlay.ffconcat"
lines = ["ffconcat version 1.0"]
for p, d in frames:
    lines += [f"file '{p}'", f"duration {d:.3f}"]
lines.append(f"file '{frames[-1][0]}'")
lst.write_text("\n".join(lines) + "\n", encoding="utf-8")

# ffmpeg
inputs = ["-i", media, "-f", "concat", "-safe", "0", "-i", str(lst)]
fc = []
names = []
for n, (k, i, a, b) in enumerate(segs):
    s = speed if k == "work" else 1
    fc.append(f"[0:v]trim=start={a:.3f}:end={b:.3f},setpts=(PTS-STARTPTS)/{s}[s{n}]")
    names.append(f"[s{n}]")
fc.append(f"{''.join(names)}concat=n={len(names)}:v=1:a=0[cat]")
fc.append(f"[cat]fps=30,scale=w={W}:h={TERM_H}:force_original_aspect_ratio=decrease,"
          f"pad={W}:{H}:(ow-iw)/2:0:color=white,setsar=1[v0]")
fc.append("[1:v]fps=30,format=rgba[ov]")
fc.append(f"[v0][ov]overlay=0:0:eof_action=repeat,scale={W}:{H},setsar=1,format=yuv420p[final]")
cur = "final"
out.parent.mkdir(parents=True, exist_ok=True)
inserts = cfg.get("window_inserts")
main_video = tmp / "codex-screen.mp4" if inserts else out
cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(fc), "-map", f"[{cur}]",
       "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-preset", "medium", "-movflags", "+faststart",
       "-t", f"{total:.2f}", str(main_video)]
subprocess.run(cmd, check=True)
# Insert additional recorded window footage at anchors in the original screencast.
if inserts:
    raw_info = json.loads((base / inserts["recording"]).read_text())
    input_groups, filters, streams = [], [], []
    cursor = offset = 0.0
    shifts, added_subs = [], []

    def add_clip(path, start, seconds, crop=None, caption=None, source_label=None, still=False):
        idx = len(input_groups)
        input_options = ["-loop", "1", "-framerate", "30"] if still else ["-ss", f"{start:.6f}"]
        input_groups.append([*input_options, "-t", f"{seconds:.6f}", "-i", str(path)])
        tag = f"clip{idx}"
        vf = "fps=30,setpts=PTS-STARTPTS"
        if caption:
            if crop:
                vf += f",crop={crop}"
            vf += f",scale={W}:{TERM_H}:force_original_aspect_ratio=decrease,pad={W}:{TERM_H}:(ow-iw)/2:(oh-ih)/2:white"
            stripe = tmp / f"insert-band-{idx}.png"
            band(caption, source_label).save(stripe)
            stripe_idx = len(input_groups)
            input_groups.append(["-i", str(stripe)])
            filters.append(f"[{idx}:v]{vf},setsar=1[top{idx}]")
            filters.append(f"[top{idx}][{stripe_idx}:v]vstack,setsar=1,format=yuv420p[{tag}]")
        else:
            filters.append(f"[{idx}:v]{vf},setsar=1,format=yuv420p[{tag}]")
        streams.append(f"[{tag}]")

    for shot in inserts["shots"]:
        cut = round(at(shot["at"]) * 30) / 30
        if cut < cursor:
            raise ValueError("추가 녹화 장면의 기준점 순서를 확인하세요.")
        if cut > cursor:
            add_clip(main_video, cursor, cut - cursor)
        seconds = shot["seconds"]
        still = shot.get("image")
        source = base / still if still else raw_info["media"]
        add_clip(source, shot.get("start", 0), seconds, shot.get("crop"), shot["caption"],
                 shot.get("label", inserts["label"]), still=bool(still))
        added_subs.append((shot["caption"], cut + offset, cut + offset + seconds))
        shifts.append((at(shot["at"]), seconds))
        cursor, offset = cut, offset + seconds
    if cursor < total:
        add_clip(main_video, cursor, total - cursor)
    filters.append("".join(streams) + f"concat=n={len(streams)}:v=1:a=0[v]")
    staging = tmp / "with-inserts.mp4"
    shot_inputs = [arg for group in input_groups for arg in group]
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *shot_inputs, "-filter_complex",
                    ";".join(filters), "-map", "[v]", "-an", "-c:v", "libx264",
                    "-crf", "19", "-pix_fmt", "yuv420p", "-preset", "veryfast",
                    "-movflags", "+faststart", str(staging)], check=True)
    shutil.copyfile(staging, out)
    new_subs = []
    for tx, a, b in subs:
        boundaries = sorted({a, b, *(t for t, _ in shifts if a < t < b)})
        for lo, hi in zip(boundaries, boundaries[1:]):
            shift = sum(length for t, length in shifts if t <= lo)
            new_subs.append((tx, lo + shift, hi + shift))
    subs = sorted(new_subs + added_subs, key=lambda sub: sub[1])
    total += offset

info = {"out": str(out), "speed": speed, "work_sec": round(work_len, 1), "hold_sec": round(hold_len, 1),
        "total_sec": round(total, 1), "subtitles": [(tx, round(a, 1), round(b, 1)) for tx, a, b in subs]}
(base / "compose.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(info, ensure_ascii=False, indent=2))
