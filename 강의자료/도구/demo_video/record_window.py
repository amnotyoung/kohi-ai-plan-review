"""데스크톱 앱 시연 창 녹화: ScreenKite CLI로 창 하나를 녹화하고, ctl/stop 파일이 생기면 멈춤.

사용: python3 record_window.py <창 제목> <녹화 폴더(시연용/영상/시각)> <영상 이름>
- 시작 시각(epoch)을 ctl/started, 끝 시각과 원본 경로를 timing_raw.json에 남김
- 요청문을 보낸 시각은 ctl/sent(epoch)에 따로 기록 → compose 전에 timing.json으로 합침
"""
import json
import pathlib
import subprocess
import sys
import time

title, base, vid = sys.argv[1], pathlib.Path(sys.argv[2]), sys.argv[3]
ctl, raw = base / "ctl", base / "raw"
ctl.mkdir(parents=True, exist_ok=True)
raw.mkdir(exist_ok=True)


def sk(*args, timeout=120):
    r = subprocess.run(["screenkite", *args, "--json"], capture_output=True, text=True, timeout=timeout)
    d = json.loads(r.stdout)
    if r.returncode != 0 or d.get("result", {}).get("ok") is False:
        raise SystemExit(f"screenkite {' '.join(args)} 실패: {r.stdout[:600]}")
    return d["result"]


cat = sk("recording", "sources", "--refresh")
src = [s for s in cat["sources"] if s.get("kind") == "window" and s.get("displayName") == title]
if not src:
    raise SystemExit(f"창 없음: {title}")
begin = sk("recording", "start", "--source-id", src[0]["sourceID"], "--catalog-revision", cat["revision"],
           "--output-directory", str(raw), "--base-name", vid, "--completion", "returnPath", "--deterministic")
t0 = time.time()
(ctl / "started").write_text(f"{t0}")
print("RECORDING", begin["recordingID"], flush=True)
try:
    while not (ctl / "stop").exists():
        time.sleep(0.5)
        if time.time() - t0 > 1800:
            break
finally:
    end = sk("recording", "stop", "--recording-id", begin["recordingID"], timeout=300)
    t1 = time.time()
    out = {"video": vid, "t0": t0, "t_stop_epoch": t1, "media": end["finalization"]["primaryMediaPath"],
           "source": src[0]["displayName"]}
    (base / "timing_raw.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False), flush=True)
