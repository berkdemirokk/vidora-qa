"""Verify the Dark Reveal delivery format and write review evidence."""

import argparse
import json
import re
import subprocess
from fractions import Fraction
from pathlib import Path

REVIEW_TIMES = (0.6, 2.3, 4.5, 6.8, 8.9, 9.8)


def capture(*command):
    return subprocess.run(command, check=True, capture_output=True, text=True)


def movement_checks(path):
    """Catch stalled exports and blank gaps without treating an intentional hold as a fault."""
    log = capture(
        "ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-i", str(path), "-an",
        "-vf", "scale=216:-2,freezedetect=n=0.0004:d=2.5,blackdetect=d=0.4:pix_th=0.012:pic_th=0.995",
        "-f", "null", "-",
    ).stderr
    return {
        "no_freeze_over_2_5s": "freeze_start:" not in log,
        "no_black_gap_over_400ms": "black_start:" not in log,
    }


def inspect(path):
    media = json.loads(capture(
        "ffprobe", "-v", "error", "-count_frames", "-show_streams",
        "-show_format", "-of", "json", str(path),
    ).stdout)
    tracks = media["streams"]
    video = next((track for track in tracks if track["codec_type"] == "video"), {})
    audio = next((track for track in tracks if track["codec_type"] == "audio"), {})
    checks = {
        "mp4": "mp4" in media["format"]["format_name"].split(","),
        "h264": video.get("codec_name") == "h264",
        "1080x1920": (video.get("width"), video.get("height")) == (1080, 1920),
        "30fps": Fraction(video.get("avg_frame_rate", "0")) == 30,
        "300_decoded_frames": video.get("nb_read_frames") == "300",
        "10s_video": abs(float(video.get("duration", 0)) - 10) <= 0.034,
        "aac": audio.get("codec_name") == "aac",
        "10s_container": abs(float(media["format"]["duration"]) - 10) <= 0.05,
    }
    checks.update(movement_checks(path))
    lufs = true_peak = None
    if audio:
        stats = capture(
            "ffmpeg", "-nostdin", "-hide_banner", "-i", str(path), "-map", "0:a:0",
            "-af", "ebur128=peak=true", "-f", "null", "-",
        ).stderr
        summary = stats.rsplit("Summary:", 1)[-1]
        integrated = re.search(r"\bI:\s*(-?\d+(?:\.\d+)?) LUFS", summary)
        peak = re.search(r"\bPeak:\s*(-?\d+(?:\.\d+)?) dBFS", summary)
        lufs = float(integrated[1]) if integrated else None
        true_peak = float(peak[1]) if peak else None
    checks["audible_program"] = lufs is not None and -25 <= lufs <= -10
    checks["true_peak_headroom"] = true_peak is not None and true_peak <= -1
    return {
        "technical_checks": checks,
        "integrated_lufs": lufs,
        "true_peak_dbtp": true_peak,
        "visual_review": "pending",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("evidence", type=Path)
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=True)
    report = inspect(args.clip)
    for index, time in enumerate(REVIEW_TIMES, 1):
        frame = args.evidence / f"{index:02}-{time:.1f}s.jpg"
        capture(
            "ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", str(time),
            "-i", str(args.clip), "-frames:v", "1", "-q:v", "2", str(frame),
        )
    report["review_seconds"] = REVIEW_TIMES
    payload = json.dumps(report, indent=2) + "\n"
    (args.evidence / "report.json").write_text(payload)
    print(payload, end="")
    raise SystemExit(0 if all(report["technical_checks"].values()) else 1)


if __name__ == "__main__":
    main()
