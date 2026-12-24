"""art/*.aseprite -> assets/*.png + *.json (the sheet format Phaser's load.aseprite expects).

Run this after editing a sprite in Aseprite:  python tools/export_sheets.py
"""
import json
from pathlib import Path

from asefile import read_ase, write_png

ROOT = Path(__file__).resolve().parent.parent
DIRECTIONS = ["forward", "reverse", "pingpong", "pingpong_reverse"]


def export(src, out):
    w, h, frames, tags = read_ase(src)
    n = len(frames)
    cols = min(n, max(1, 2048 // w))  # wrap into rows: some graphics cards stop at 4096 pixels
    rows = -(-n // cols)
    sheet = bytearray(w * cols * h * rows * 4)
    for f, (px, _) in enumerate(frames):
        for y in range(h):
            at = ((f // cols * h + y) * cols + f % cols) * w * 4
            sheet[at:at + w * 4] = px[y * w * 4:(y + 1) * w * 4]
    write_png(out / f"{src.stem}.png", w * cols, h * rows, sheet)

    data = {
        "frames": [{
            "filename": str(f),
            "frame": {"x": f % cols * w, "y": f // cols * h, "w": w, "h": h},
            "rotated": False, "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h},
            "sourceSize": {"w": w, "h": h},
            "duration": duration,
        } for f, (_, duration) in enumerate(frames)],
        "meta": {
            "image": f"{src.stem}.png", "format": "RGBA8888",
            "size": {"w": w * cols, "h": h * rows}, "scale": "1",
            "frameTags": [{"name": t, "from": a, "to": b, "direction": DIRECTIONS[d]}
                          for t, a, b, d in tags],
        },
    }
    (out / f"{src.stem}.json").write_text(json.dumps(data, indent=1), encoding="utf-8")
    print(f"{src.name}: {n} frame(s) {w}x{h}, tags: {', '.join(t[0] for t in tags) or '-'}")


if __name__ == "__main__":
    out_dir = ROOT / "assets"
    out_dir.mkdir(exist_ok=True)
    for source in sorted((ROOT / "art").glob("*.aseprite")):
        export(source, out_dir)
