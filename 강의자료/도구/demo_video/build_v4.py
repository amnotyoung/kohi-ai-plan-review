"""실제 Obsidian 탐색과 Codex 화면 녹화로 V4를 재생성한다."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

LECTURE = Path(__file__).resolve().parents[2]
RECORDINGS = LECTURE.parent / "시연용"
OBSIDIAN = RECORDINGS / "V9/20261109-160752/obsidian/raw/Obsidian.skbundle/media/raw/screen_display_0.mp4"
CODEX = RECORDINGS / "V4/20261109-175016/compose/with-inserts.mp4"
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"
# time, seconds, crop (w:h:x:y), on-screen action
GRAPH = [
    (2, 3, "2494:1208:0:0", "Obsidian 전체 그래프에서 딜리 사업과 관련 문서를 찾습니다."),
    (24, 5, "1980:958:290:0", "딜리 예비조사의 ‘우리 정부·KOICA 전략’ 노트를 엽니다."),
    (34, 7, "2410:1166:66:4", "‘로컬 그래프 열기’를 실행하면 이 노트에 연결된 문서만 오른쪽에 나타납니다."),
    (57.5, 4.5, "992:480:1490:646", "연결선 끝에서 ‘CP2022 동티모르 프로그램·성과지표·예산’ 노드를 찾습니다."),
    (62, 8, "1980:958:490:308", "CP 노드를 선택하면 왼쪽에 국가지원계획 노트가 열립니다."),
    (70, 4, "1032:500:503:827", "보건 안전망의 성과지표 옆에 출처 ‘KOICA CP2022 p.4’가 있습니다."),
    (104, 10, "1980:958:490:305", "딜리 모자보건 현황의 로컬 그래프에서 NHSSP 모성보건 노트로 이동합니다."),
    (119, 6, "1260:610:475:406", "NHSSP 노트에서 ‘응급산과’를 찾으면 원문 58쪽을 다시 확인할 수 있습니다."),
]
# Codex 실제 대화 중 위키 사용 장면과 두 조건의 답을 함께 띄운 장면.
CHAT = [(46, 6), (69, 6)]


def ffmpeg(*args):
    subprocess.run(["ffmpeg","-nostdin","-y","-loglevel","error","-filter_complex_threads","3",*map(str,args)],check=True)


def strip(path, message):
    image = Image.new("RGB", (1920,150), "#101d14")
    draw = ImageDraw.Draw(image)
    size = 52
    while True:
        font = ImageFont.truetype(FONT, size, index=6)
        if draw.textlength(message, font=font) <= 1830:
            break
        size -= 1
    draw.text((48,34), message, fill="white", font=font, anchor="lt")
    draw.text((1873,109), "Obsidian  ·  실습 위키 실제 화면", anchor="rt", fill="#cad6ca",
              font=ImageFont.truetype(FONT, 28, index=4))
    image.save(path)


def build(target):
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        encoding = ["-an","-c:v","libx264","-preset","veryfast","-crf","18","-threads","4",
                    "-pix_fmt","yuv420p","-video_track_timescale","30000"]
        shots = []
        for i,(start,seconds,crop,caption) in enumerate(GRAPH):
            shot = work/f"graph{i}.mp4"
            band = work/f"band{i}.png"
            strip(band,caption)
            vf = (f"[0:v]fps=30,crop={crop},scale=1920:930:force_original_aspect_ratio=decrease:"
                  "force_divisible_by=2,pad=1920:930:(ow-iw)/2:(oh-ih)/2:white,setsar=1[top];"
                  "[top][1:v]vstack[out]")
            ffmpeg("-ss",start,"-i",OBSIDIAN,"-loop","1","-framerate","30","-i",band,
                   "-t",seconds,"-filter_complex",vf,"-map","[out]",*encoding,shot)
            shots.append(shot)
        for i,(start,seconds) in enumerate(CHAT):
            shot = work/f"chat{i}.mp4"
            ffmpeg("-ss",start,"-i",CODEX,"-t",seconds,"-vf","fps=30,setsar=1",*encoding,shot)
            shots.append(shot)
        (work/"shots.txt").write_text("".join(f"file '{p.name}'\n" for p in shots))
        ffmpeg("-f","concat","-safe","0","-i",work/"shots.txt","-c","copy","-movflags","+faststart",work/"V4.mp4")
        shutil.copyfile(work/"V4.mp4",target)


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv)>1 else LECTURE/"슬라이드/media/V4.mp4")
