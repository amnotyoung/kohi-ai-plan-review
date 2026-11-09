"""시연 영상 녹화: 실습 폴더 사본에서 Claude Code를 대화형으로 실행하고 ScreenKite CLI로 그 창만 녹화.

사용: python3 강의자료/도구/demo_video/record_demo.py V9
- 시연용 사본: <저장소>/시연용/<영상>/<시각>/실습자료 (git 제외)
- 시연 창: Terminal Basic 프로필 복사본(흰 바탕, SF Mono 14pt, 110×32). 'KOHI 시연' 프로필이 Terminal에 추가됨
- 권한: --permission-mode dontAsk + 허용 도구 목록(확인 창 없이, 목록 밖 도구는 거부)
- 끝난 시점: Claude Code Stop 훅이 ctl/done_N 파일을 만듦
- 결과: timing.json(구간 시각), ScreenKite 원본 MP4 경로 → compose_demo.py로 편집
"""
import datetime
import json
import pathlib
import plistlib
import shlex
import shutil
import subprocess
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CFG = json.loads((HERE / "videos.json").read_text(encoding="utf-8"))
vid = sys.argv[1]
cfg = CFG[vid]
TOOLS = CFG["_tools"]
COLS, ROWS, FONT = 110, 32, 14.0
TITLE = f"KOHI 시연 {vid}"


def sk(*args, timeout=120):
    r = subprocess.run(["screenkite", *args, "--json"], capture_output=True, text=True, timeout=timeout)
    d = json.loads(r.stdout)
    if d.get("result", {}).get("ok") is False or r.returncode != 0:
        raise SystemExit(f"screenkite {' '.join(args)} 실패: {r.stdout[:800]} {r.stderr[:400]}")
    return d["result"]


def wait_file(p, timeout):
    t = time.time()
    while not p.exists():
        if time.time() - t > timeout:
            raise SystemExit(f"시간 초과: {p.name}")
        time.sleep(0.25)


stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
base = ROOT / "시연용" / vid / stamp
work = base / "실습자료"
ctl = base / "ctl"
raw = base / "raw"
shutil.copytree(ROOT / "실습자료", work, ignore=shutil.ignore_patterns(".obsidian", ".DS_Store"))
ctl.mkdir(parents=True)
raw.mkdir()

# 단계별 Stop 훅 설정
for i, _ in enumerate(cfg["steps"], 1):
    hook = {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": f"touch {shlex.quote(str(ctl / f'done_{i}'))}"}]}]}}
    (ctl / f"settings_{i}.json").write_text(json.dumps(hook, ensure_ascii=False), encoding="utf-8")

# 시연 창에서 실행할 스크립트
lines = [
    "#!/bin/bash",
    f"cd {shlex.quote(str(work))}",
    f"printf '\\033]0;{TITLE}\\007'",
    "clear",
    f"echo '{TITLE} 준비'",
    f"while [ ! -f {shlex.quote(str(ctl / 'go'))} ]; do sleep 0.2; done",
    "clear",
]
for i, step in enumerate(cfg["steps"], 1):
    cont = "--continue " if i > 1 else ""
    lines.append(
        f"claude {cont}--permission-mode dontAsk --allowedTools {shlex.quote(TOOLS)} "
        f"--settings {shlex.quote(str(ctl / f'settings_{i}.json'))} {shlex.quote(step['prompt'])}"
    )
lines.append(f"touch {shlex.quote(str(ctl / 'finished'))}")
script = ctl / "run.sh"
script.write_text("\n".join(lines) + "\n", encoding="utf-8")
script.chmod(0o755)

# Basic 프로필 복사 → 시연 프로필 (.terminal)
prefs = plistlib.loads(subprocess.run(["defaults", "export", "com.apple.Terminal", "-"], capture_output=True, check=True).stdout)
prof = dict(prefs["Window Settings"]["Basic"])
font = plistlib.loads(prof["Font"])
for o in font["$objects"]:
    if isinstance(o, dict) and "NSSize" in o:
        o["NSSize"] = FONT
prof.update({
    "Font": plistlib.dumps(font, fmt=plistlib.FMT_BINARY),
    "name": "KOHI 시연",
    "columnCount": COLS,
    "rowCount": ROWS,
    "CommandString": f"bash {shlex.quote(str(script))}",
    "RunCommandAsShell": False,
    "shellExitAction": 2,
    "ShowWindowSettingsNameInTitle": False,
    "ShowShellCommandInTitle": False,
    "ShowDimensionsInTitle": False,
    "ShowActiveProcessInTitle": False,
})
term = ctl / "KOHI-demo.terminal"
term.write_bytes(plistlib.dumps(prof))
subprocess.run(["open", str(term)], check=True)

# 시연 창 찾기
source = None
for _ in range(80):
    cat = sk("recording", "sources", "--refresh")
    cands = [s for s in cat["sources"] if s.get("kind") == "window" and TITLE in s.get("displayName", "")]
    if cands:
        source = cands[0]
        break
    time.sleep(0.5)
if not source:
    raise SystemExit("시연 창을 찾지 못함")
time.sleep(1.0)

begin = sk("recording", "start", "--source-id", source["sourceID"], "--catalog-revision", cat["revision"],
           "--output-directory", str(raw), "--base-name", vid, "--completion", "returnPath", "--deterministic")
t0 = time.time()
rec = begin["recordingID"]
timing = {"video": vid, "stamp": stamp, "source": source.get("displayName"), "steps": []}
try:
    time.sleep(1.5)
    (ctl / "go").touch()
    timing["t_go"] = time.time() - t0
    for i, step in enumerate(cfg["steps"], 1):
        start = time.time() - t0
        wait_file(ctl / f"done_{i}", 1200)
        done = time.time() - t0
        hold = step.get("hold", 6)
        time.sleep(hold)
        timing["steps"].append({"start": start, "done": done, "hold": hold})
        if i < len(cfg["steps"]):
            pids = subprocess.run(["pgrep", "-f", f"settings_{i}.json"], capture_output=True, text=True).stdout.split()
            for _ in range(2):
                for p in pids:
                    subprocess.run(["kill", "-INT", p])
                time.sleep(0.6)
    end = sk("recording", "stop", "--recording-id", rec, timeout=300)
    timing["t_stop"] = time.time() - t0
    timing["media"] = end["finalization"]["primaryMediaPath"]
finally:
    if "media" not in timing:
        try:
            sk("recording", "stop", "--recording-id", rec, timeout=300)
        except BaseException:
            pass
    n = len(cfg["steps"])
    for p in subprocess.run(["pgrep", "-f", f"settings_{n}.json"], capture_output=True, text=True).stdout.split():
        subprocess.run(["kill", "-INT", p])
        time.sleep(0.6)
        subprocess.run(["kill", "-INT", p])
    (base / "timing.json").write_text(json.dumps(timing, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(timing, ensure_ascii=False, indent=2))
print("BASE", base)
