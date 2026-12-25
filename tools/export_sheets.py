"""art/*.aseprite -> assets/*.png + *.json (the sheet format Phaser's load.aseprite expects).

Run this after editing a sprite in Aseprite:  python tools/export_sheets.py
"""
import json
from pathlib import Path

from asefile import read_ase, write_png

ROOT = Path(__file__).resolve().parent.parent
DIRECTIONS = ["forward", "reverse", "pingpong", "pingpong_reverse"]


def drawn(px, w, h):
    """The box around everything that is not transparent, with a clear border: (x, y, width, height)."""
    rows = [y for y in range(h) if any(px[y * w * 4:(y + 1) * w * 4])]
    if not rows:
        return 0, 0, 1, 1
    top, bottom = max(0, rows[0] - 1), min(h, rows[-1] + 2)
    columns = [x for x in range(w) if any(px[top * w * 4 + x * 4 + 3:bottom * w * 4:w * 4])]
    left, right = max(0, columns[0] - 1), min(w, columns[-1] + 2)
    return left, top, right - left, bottom - top


def export(src, out):
    w, h, frames, tags = read_ase(src)
    n = len(frames)
    # Packed in rows, the tallest first. Some graphics cards stop at 4096 pixels.
    boxes = [drawn(px, w, h) for px, _ in frames]
    spots, x, y, row = {}, 0, 0, 0
    for f in sorted(range(n), key=lambda f: -boxes[f][3]):
        _, _, bw, bh = boxes[f]
        if x + bw > 4096:
            x, y, row = 0, y + row, 0
        spots[f] = (x, y)
        x, row = x + bw, max(row, bh)
    wide, high = max(spots[f][0] + boxes[f][2] for f in spots), y + row
    if high > 4096:
        raise ValueError(f"{src}: the frames do not fit into one 4096x4096 sheet")
    sheet = bytearray(wide * high * 4)
    for f, (px, _) in enumerate(frames):
        (left, top, bw, bh), (x, y) = boxes[f], spots[f]
        for j in range(bh):
            to, of = ((y + j) * wide + x) * 4, ((top + j) * w + left) * 4
            sheet[to:to + bw * 4] = px[of:of + bw * 4]
    write_png(out / f"{src.stem}.png", wide, high, sheet)

    data = {
        "frames": [{
            "filename": str(f),
            "frame": {"x": spots[f][0], "y": spots[f][1], "w": boxes[f][2], "h": boxes[f][3]},
            "rotated": False, "trimmed": boxes[f][2:] != (w, h),
            "spriteSourceSize": dict(zip("xywh", boxes[f])),
            "sourceSize": {"w": w, "h": h},
            "duration": duration,
        } for f, (_, duration) in enumerate(frames)],
        "meta": {
            "image": f"{src.stem}.png", "format": "RGBA8888",
            "size": {"w": wide, "h": high}, "scale": "1",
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
