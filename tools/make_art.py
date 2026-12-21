"""Draws the starter art and saves it as layered, tagged .aseprite files in art/.

Existing files are kept, so your Aseprite edits are safe. Use --force to redraw everything.
"""
import math
import sys
from pathlib import Path

from asefile import write_ase

ART = Path(__file__).resolve().parent.parent / "art"
INK = "#1a1c2c"


class Canvas:
    def __init__(self, w, h):
        self.w, self.h, self.px = w, h, bytearray(w * h * 4)

    def dot(self, x, y, color):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            i = (y * self.w + x) * 4
            self.px[i:i + 4] = bytes.fromhex(color[1:]) + b"\xff"

    def rect(self, x, y, w, h, color):
        for j in range(int(y), int(y + h)):
            for i in range(int(x), int(x + w)):
                self.dot(i, j, color)

    def oval(self, cx, cy, rx, ry, color):
        for j in range(math.floor(cy - ry), math.ceil(cy + ry) + 1):
            for i in range(math.floor(cx - rx), math.ceil(cx + rx) + 1):
                if ((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 <= 1:
                    self.dot(i, j, color)

    def limb(self, points, r, color):
        for (x0, y0), (x1, y1) in zip(points, points[1:]):
            steps = int(max(abs(x1 - x0), abs(y1 - y0), 1) * 2)
            for s in range(steps + 1):
                t = s / steps
                self.oval(round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t), r, r, color)

    def outline(self, color=INK):
        solid = {(i, j) for j in range(self.h) for i in range(self.w)
                 if self.px[(j * self.w + i) * 4 + 3]}
        for i, j in solid:
            for n in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if n not in solid:
                    self.dot(*n, color)


# ---- camera: keep these in step with src/view.js ----
FOCAL, DISTANCE, HORIZON, CAMERA_Z = 735, 620, -74, 193
TABLE_X, TABLE_Y, TABLE_Z, NET_X, NET_H = 76, 130, 24, 82, 10


def scale_at(y):
    return FOCAL / (DISTANCE + y)


def project(x, y, z):
    k = scale_at(y)
    return 240 + x * k, HORIZON + (CAMERA_Z - z) * k


def unproject(sx, sy, z):
    k = (sy - HORIZON) / (CAMERA_Z - z)
    return (sx - 240) / k, FOCAL / k - DISTANCE


# ---- players ----
# Poses are given for the near player on a 96x108 canvas, centred on x=48, feet at y=107.
# The far player is the same pose drawn at 60% size with a face.
P1 = dict(skin="#f2b888", shade="#cf8a5e", hair="#5d3a22", shirt="#e0453d", dark="#a82a3a",
          band="#ffffff", rubber="#29366f", front=False, k=1.0)
P2 = dict(skin="#e3a877", shade="#b97a50", hair="#24243a", shirt="#3b7ddd", dark="#2a4fa3",
          band="#ffd75e", rubber="#d83a3a", front=True, k=0.6)


def player_frame(c, bob=0, lean=0, feet=((39, 105), (57, 105)), elbow=(68, 68), hand=(72, 58),
                 paddle=1.1, off=((28, 66), (30, 76)), mood="normal", across=False):
    k = c["k"]
    w, h = round(96 * k), round(108 * k)
    body, arm = Canvas(w, h), Canvas(w, h)
    P = lambda q: ((q[0] - 48) * k + w / 2, h - 1 - (107 - q[1]) * k)
    limb = lambda cv, pts, r, col: cv.limb([P(q) for q in pts], max(1, r * k), col)

    def block(cv, x, y, bw, bh, col):
        (x0, y0), (x1, y1) = P((x, y)), P((x + bw, y + bh))
        cv.rect(round(x0), round(y0), max(1, round(x1) - round(x0)), max(1, round(y1) - round(y0)), col)

    hip, sh = (48 + lean * 0.4, 76 + bob), (48 + lean, 53 + bob)
    limb(body, [(sh[0] - 10, sh[1] + 2), *off], 3, c["skin"])
    limb(body, [(sh[0] - 10, sh[1] + 2),
                ((sh[0] - 10 + off[0][0]) / 2, (sh[1] + 2 + off[0][1]) / 2)], 4, c["shirt"])
    for n, (fx, fy) in enumerate(feet):
        side = -6 if n == 0 else 6
        knee = ((hip[0] + side + fx) / 2 + side * 0.35, (hip[1] + fy) / 2)
        limb(body, [(hip[0] + side, hip[1]), knee, (fx, fy - 5)], 3.4, c["skin"])
        block(body, fx - 4, fy - 9, 9, 3, "#ffffff")
        block(body, fx - 5, fy - 6, 11, 7, "#f4f4f4")
        block(body, fx - 5, fy, 11, 2, c["dark"])
    limb(body, [(hip[0] - 6, hip[1] - 1), (hip[0] - 6, hip[1] + 7)], 6, "#333c57")
    limb(body, [(hip[0] + 6, hip[1] - 1), (hip[0] + 6, hip[1] + 7)], 6, "#41506e")
    for q in range(int(sh[1]) - 4, int(hip[1]) + 1):
        t = (q - sh[1] + 4) / (hip[1] - sh[1] + 4)
        x = sh[0] + (hip[0] - sh[0]) * t
        half = 12.5 - 2 * t
        block(body, x - half, q, half * 2, 1.7, c["shirt"])
        block(body, x - half, q, 5, 1.7, c["dark"])
    block(body, sh[0] - 11.5, sh[1] + 10, 23, 3, c["band"])
    # head
    hx, hy = sh[0] + lean * 0.3, sh[1] - 17
    block(body, hx - 4, hy + 9, 8, 7, c["shade"])
    cx, cy = P((hx, hy))
    r = 11.5 * k
    body.oval(cx, cy, r, r, c["skin"])
    for j in range(-13, 14):
        for i in range(-13, 14):
            if (i / (r + .4)) ** 2 + (j / (r + .4)) ** 2 > 1:
                continue
            if j < -r * 0.35 or (not c["front"] and j < r * 0.6):
                body.dot(round(cx) + i, round(cy) + j, c["hair"])
    block(body, hx - 11, hy - 5, 22, 3, c["band"])
    if c["front"]:
        x, y = round(cx), round(cy)
        if mood == "sad":
            body.rect(x - 4, y + 1, 2, 1, INK)
            body.rect(x + 2, y + 1, 2, 1, INK)
            body.rect(x - 1, y + 4, 2, 1, INK)
        else:
            body.rect(x - 3, y, 1, 2, INK)
            body.rect(x + 2, y, 1, 2, INK)
            body.rect(x - 1, y + 4, 2, 1, "#ffffff" if mood == "happy" else c["shade"])
    else:
        block(body, hx - 2, hy - 2, 4, 6, c["band"])  # headband knot
    body.outline()

    # racket arm
    dx, dy = math.cos(paddle), -math.sin(paddle)
    limb(arm, [hand, (hand[0] + dx * 6, hand[1] + dy * 6)], 1.5, "#c98a4b")
    px, py = P((hand[0] + dx * 13, hand[1] + dy * 13))
    arm.oval(round(px), round(py), 7.6 * k, 7.6 * k, c["rubber"])
    limb(arm, [(sh[0] + 10, sh[1] + 2), elbow, hand], 3, c["skin"])
    limb(arm, [(sh[0] + 10, sh[1] + 2),
               ((sh[0] + 10 + elbow[0]) / 2, (sh[1] + 2 + elbow[1]) / 2)], 4, c["shirt"])
    arm.outline()
    # Seen from behind, an arm reaching across the chest is hidden by the body.
    empty = Canvas(w, h).px
    return [arm.px, body.px, empty] if across and not c["front"] else [empty, body.px, arm.px]


def player(name, c):
    F = lambda **k: player_frame(c, **k)
    frames = [
        # idle 0-3
        F(), F(bob=1, hand=(72, 59)), F(bob=2, elbow=(68, 70), hand=(72, 60)), F(bob=1, hand=(72, 59)),
        # run 4-7
        F(lean=2, feet=((38, 98), (59, 105))),
        F(bob=2, feet=((41, 105), (55, 105))),
        F(lean=-2, feet=((37, 105), (58, 98))),
        F(bob=2, feet=((41, 105), (55, 105))),
        # swing 8-12: wind-up, forward, contact, follow-through, recover
        F(lean=3, bob=3, elbow=(68, 72), hand=(76, 80), paddle=-0.4),
        F(lean=1, bob=2, elbow=(70, 68), hand=(78, 66), paddle=0.3),
        F(lean=-1, feet=((37, 105), (59, 103)), elbow=(67, 60), hand=(70, 48), paddle=1.2),
        F(lean=-3, feet=((37, 105), (59, 103)), elbow=(60, 48), hand=(48, 40), paddle=2.4),
        F(lean=-1, elbow=(66, 62), hand=(66, 52), paddle=1.5),
        # backhand 13-17: the same five steps with the racket arm across the body
        F(lean=-3, bob=3, elbow=(52, 70), hand=(34, 72), paddle=3.4, across=True),
        F(lean=-2, bob=2, elbow=(48, 66), hand=(30, 63), paddle=2.8, across=True),
        F(feet=((37, 103), (59, 105)), elbow=(46, 60), hand=(27, 52), paddle=2.0, across=True),
        F(lean=2, feet=((37, 103), (59, 105)), elbow=(48, 54), hand=(31, 43), paddle=1.9, across=True),
        F(lean=1, elbow=(67, 66), hand=(68, 55), paddle=1.4),
        # win 18-19
        F(mood="happy", elbow=(68, 42), hand=(68, 28), paddle=1.5, off=((28, 42), (27, 28))),
        F(mood="happy", bob=-6, feet=((38, 98), (58, 98)), elbow=(68, 36), hand=(68, 22),
          paddle=1.5, off=((28, 36), (27, 22))),
        # lose 20
        F(mood="sad", bob=5, elbow=(63, 72), hand=(63, 84), paddle=-1.3, off=((33, 72), (33, 85))),
    ]
    durations = [160] * 4 + [80] * 4 + [50, 40, 80, 70, 60] * 2 + [180] * 2 + [500]
    k = c["k"]
    save(name, round(96 * k), round(108 * k), ["racket arm (behind)", "body", "racket arm"], frames, durations,
         [("idle", 0, 3), ("run", 4, 7), ("swing", 8, 12), ("backhand", 13, 17),
          ("win", 18, 19), ("lose", 20, 20)])


def table():
    t, net = Canvas(480, 270), Canvas(480, 270)
    near_y = round(project(0, -TABLE_Y, TABLE_Z)[1])
    for x in (-62, 62):
        sx = round(project(x, -TABLE_Y + 8, 0)[0])
        foot = round(project(x, -TABLE_Y + 8, 0)[1])
        t.rect(sx - 3, near_y, 7, foot - near_y, "#566c86")
        t.rect(sx - 3, near_y, 2, foot - near_y, "#94b0c2")
        t.rect(sx - 6, foot - 2, 13, 3, "#333c57")
    for sy in range(270):
        for sx in range(480):
            x, y = unproject(sx + 0.5, sy + 0.5, TABLE_Z)
            if abs(x) > TABLE_X or abs(y) > TABLE_Y:
                continue
            edge = abs(x) > TABLE_X - 2.2 or abs(y) > TABLE_Y - 3.4
            t.dot(sx, sy, "#ffffff" if edge or abs(x) < 0.7 else "#23809c" if y < 0 else "#1f7490")
    x0 = round(project(-TABLE_X, -TABLE_Y, TABLE_Z)[0])
    t.rect(x0, near_y, 480 - 2 * x0, 5, "#14485c")
    t.rect(x0, near_y, 480 - 2 * x0, 1, "#1c627c")

    left, top = (round(v) for v in project(-NET_X, 0, TABLE_Z + NET_H))
    bottom = round(project(0, 0, TABLE_Z)[1])
    for y in range(top, bottom):
        for x in range(left, 480 - left):
            if (x + y) % 3 == 0 or y == bottom - 1:
                net.dot(x, y, "#dfe8f2")
    net.rect(left, top, 480 - 2 * left, 2, "#ffffff")
    for x in (left - 2, 480 - left):
        net.rect(x, top - 1, 2, bottom - top + 3, "#333c57")
    save("table", 480, 270, ["table"], [[t.px]], [100], [])
    save("net", 480, 270, ["net"], [[net.px]], [100], [])


def background():
    wall, crowd, floor = Canvas(480, 270), Canvas(480, 270), Canvas(480, 270)
    wall.rect(0, 0, 480, 80, "#2b2f52")
    shirts = ["#4a4274", "#3f5278", "#5a4468", "#46506e", "#3d5a6b"]
    heads = ["#7d6a78", "#6d5c6e", "#8a7480"]
    for row in range(4):
        y = 2 + row * 15
        for n in range(-1, 36):
            x = n * 14 + (row % 2) * 7 + (n * 7 + row * 3) % 3
            q = (n * 5 + row * 7) % 11
            crowd.oval(x + 6, y + 12, 5, 6, shirts[q % 5])
            crowd.oval(x + 6, y + 4 + q % 2, 3, 3, heads[q % 3])
            crowd.rect(x + 3, y + q % 2, 7, 3, ["#33294a", "#2c2f4d", "#4a3a4a"][q % 3])
        crowd.rect(0, y + 14, 480, 3, "#23264a")
    crowd.rect(0, 60, 480, 20, "#1d2b53")
    crowd.rect(0, 60, 480, 2, "#3b5dc9")
    for x in range(0, 480, 80):
        crowd.rect(x, 62, 1, 18, "#16213f")
    for sy in range(76, 270):
        for sx in range(480):
            x, y = unproject(sx + 0.5, sy + 0.5, 0)
            plank = math.floor(x / 14)
            color = "#c08f60" if plank % 2 else "#b98858"
            if abs(x) > 170 or y > 235:
                color = "#4d6a78" if plank % 2 else "#496573"
            if (abs(abs(x) - 170) < 2 and y < 237) or (abs(y - 235) < 4 and abs(x) < 172):
                color = "#f4ead8"
            floor.dot(sx, sy, color)
    floor.rect(0, 76, 480, 1, "#141d3a")
    save("background", 480, 270, ["wall", "crowd", "floor"],
         [[wall.px, crowd.px, floor.px]], [100], [])


def ball():
    # frame 0 is far from the camera, frame 2 is close
    frames = []
    for r in (2.0, 2.6, 3.2):
        b = Canvas(10, 10)
        b.oval(4.5, 4.5, r, r, "#fff7e0")
        b.rect(5, 6, 2, 1, "#e5b567")
        b.outline("#3a2a20")
        frames.append([b.px])
    save("ball", 10, 10, ["ball"], frames, [100] * 3, [])


def spark():
    frames = []
    for r0, r1, color in ((1, 4, "#ffffff"), (3, 8, "#ffe478"), (6, 10, "#ffa94d"), (9, 11, "#c0584d")):
        c = Canvas(24, 24)
        for k in range(8):
            a = k * math.pi / 4
            c.limb([(12 + math.cos(a) * r0, 12 + math.sin(a) * r0),
                    (12 + math.cos(a) * r1, 12 + math.sin(a) * r1)], 0.7, color)
        frames.append([c.px])
    save("spark", 24, 24, ["spark"], frames, [40] * 4, [("burst", 0, 3)])


def save(name, *args):
    path = ART / f"{name}.aseprite"
    if path.exists() and "--force" not in sys.argv:
        print(f"kept  {path.name} (use --force to redraw)")
        return
    write_ase(path, *args)
    print(f"wrote {path.name}")


if __name__ == "__main__":
    ART.mkdir(exist_ok=True)
    player("player1", P1)
    player("player2", P2)
    table()
    background()
    ball()
    spark()
