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


# ---- players: 64x80, facing right, feet on the bottom row ----
P1 = dict(skin="#f2b888", shade="#cf8a5e", hair="#5d3a22", shirt="#e0453d", dark="#a82a3a",
          band="#ffffff", rubber="#29366f")
P2 = dict(skin="#e3a877", shade="#b97a50", hair="#24243a", shirt="#3b7ddd", dark="#2a4fa3",
          band="#ffd75e", rubber="#d83a3a")


def player_frame(c, bob=0, lean=0, feet=((24, 77), (38, 77)), knees=None,
                 elbow=(41, 46), hand=(46, 40), paddle=0.9, back=((20, 46), (25, 52)), mood="normal"):
    body, arm = Canvas(64, 80), Canvas(64, 80)
    hip = (30, 56 + bob)
    sh = (30 + lean, 37 + bob)

    # far arm, legs, shoes
    body.limb([(sh[0] - 5, sh[1] + 1), *back], 2, c["shade"])
    for k, (fx, fy) in enumerate(feet):
        side = -3 if k == 0 else 3
        knee = knees[k] if knees else ((hip[0] + side + fx) / 2 + 2, (hip[1] + fy) / 2)
        body.limb([(hip[0] + side, hip[1]), knee, (fx, fy - 3)], 2, c["shade"] if k == 0 else c["skin"])
        body.rect(fx - 2, fy - 4, 5, 2, "#ffffff")
        body.rect(fx - 2, fy - 2, 8, 3, "#f4f4f4")
        body.rect(fx - 2, fy, 8, 1, c["dark"])
    # shorts and shirt
    body.limb([(hip[0] - 3, hip[1] - 1), (hip[0] - 3, hip[1] + 5)], 4, "#333c57")
    body.limb([(hip[0] + 3, hip[1] - 1), (hip[0] + 3, hip[1] + 5)], 4, "#41506e")
    for j in range(sh[1] - 3, hip[1]):
        t = (j - sh[1] + 3) / (hip[1] - sh[1] + 3)
        x = round(sh[0] + (hip[0] - sh[0]) * t)
        body.rect(x - 7, j, 14, 1, c["shirt"])
        body.rect(x - 7, j, 4, 1, c["dark"])
    body.rect(round((sh[0] + hip[0]) / 2) - 7, sh[1] + 7, 14, 2, c["band"])
    # head
    hx, hy = sh[0] + 1 + lean // 3, sh[1] - 14
    body.rect(hx - 3, hy + 7, 6, 5, c["shade"])
    body.oval(hx, hy, 9, 9, c["skin"])
    for j in range(-10, 10):
        for i in range(-10, 11):
            if (i / 9.6) ** 2 + (j / 9.6) ** 2 <= 1 and (j < -4 or (i < -4 and j < 3)):
                body.dot(hx + i, hy + j, c["hair"])
    body.rect(hx - 8, hy - 4, 17, 2, c["band"])
    if mood == "sad":
        body.rect(hx + 1, hy + 1, 2, 1, INK)
        body.rect(hx + 6, hy + 1, 2, 1, INK)
        body.rect(hx + 3, hy + 5, 4, 1, INK)
    else:
        body.rect(hx + 2, hy, 2, 3, INK)
        body.rect(hx + 6, hy, 2, 3, INK)
        if mood == "happy":
            body.rect(hx + 3, hy + 5, 4, 2, "#ffffff")
        else:
            body.rect(hx + 4, hy + 5, 3, 1, c["shade"])
    body.outline()

    # racket arm
    dx, dy = math.cos(paddle), -math.sin(paddle)
    arm.limb([hand, (hand[0] + dx * 4, hand[1] + dy * 4)], 1, "#c98a4b")
    arm.oval(round(hand[0] + dx * 10), round(hand[1] + dy * 10), 5.4, 5.4, c["rubber"])
    arm.limb([(sh[0] + 3, sh[1] + 1), elbow, hand], 2, c["skin"])
    arm.limb([(sh[0] + 3, sh[1] + 1),
              ((sh[0] + 3 + elbow[0]) / 2, (sh[1] + 1 + elbow[1]) / 2)], 3, c["shirt"])
    arm.outline()
    return [body.px, arm.px]


def player(name, c):
    F = lambda **k: player_frame(c, **k)
    frames = [
        # idle 0-3
        F(), F(bob=1, elbow=(41, 47), hand=(46, 41)), F(bob=2, elbow=(41, 48), hand=(46, 42)),
        F(bob=1, elbow=(41, 47), hand=(46, 41)),
        # run 4-7
        F(lean=3, feet=((16, 74), (42, 77)), back=((22, 46), (30, 50))),
        F(lean=3, bob=1, feet=((26, 77), (32, 72)), back=((20, 46), (25, 52))),
        F(lean=3, feet=((42, 77), (16, 74)), back=((18, 45), (16, 53))),
        F(lean=3, bob=1, feet=((32, 72), (26, 77)), back=((20, 46), (25, 52))),
        # swing 8-12: wind-up, forward, contact, follow-through, recover
        F(lean=-2, bob=2, elbow=(23, 49), hand=(17, 54), paddle=3.6),
        F(lean=1, bob=1, elbow=(37, 49), hand=(42, 48), paddle=0.0),
        F(lean=4, feet=((22, 77), (41, 77)), elbow=(43, 41), hand=(50, 34), paddle=0.9),
        F(lean=4, feet=((22, 77), (41, 77)), elbow=(42, 34), hand=(44, 24), paddle=2.0),
        F(lean=2, elbow=(41, 43), hand=(46, 36), paddle=1.3),
        # win 13-14
        F(mood="happy", elbow=(39, 27), hand=(41, 17), paddle=1.5, back=((19, 28), (18, 18))),
        F(mood="happy", bob=-4, feet=((23, 72), (38, 72)), elbow=(39, 22), hand=(41, 12),
          paddle=1.5, back=((19, 23), (18, 13))),
        # lose 15
        F(mood="sad", bob=4, lean=3, elbow=(38, 52), hand=(40, 60), paddle=-1.2, back=((27, 52), (29, 60))),
    ]
    durations = [160] * 4 + [80] * 4 + [50, 40, 80, 70, 60] + [180] * 2 + [500]
    save(name, 64, 80, ["body", "racket arm"], frames, durations,
         [("idle", 0, 3), ("run", 4, 7), ("swing", 8, 12), ("win", 13, 14), ("lose", 15, 15)])


def table():
    t, net = Canvas(264, 64), Canvas(264, 64)
    # surface is at y=20, floor at y=63; x=2..262 is the playing surface
    for x in (24, 232):
        t.rect(x, 28, 5, 34, "#566c86")
        t.rect(x, 28, 2, 34, "#94b0c2")
        t.rect(x - 4, 61, 13, 3, "#333c57")
    t.rect(28, 44, 206, 2, "#566c86")
    t.rect(2, 20, 260, 8, "#1f6f8b")
    t.rect(2, 20, 260, 2, "#ffffff")
    t.rect(2, 22, 260, 2, "#2f9bb3")
    t.rect(2, 27, 260, 1, "#14485c")
    net.rect(131, 4, 2, 20, "#333c57")
    net.rect(129, 6, 6, 14, "#c0cbdc")
    for y in range(7, 20, 2):
        for x in range(129, 135, 2):
            net.dot(x + (y // 2) % 2, y, "#566c86")
    net.rect(128, 4, 8, 2, "#ffffff")
    save("table", 264, 64, ["table", "net"], [[t.px, net.px]], [100], [])


def background():
    wall, crowd, floor = Canvas(480, 270), Canvas(480, 270), Canvas(480, 270)
    wall.rect(0, 0, 480, 270, "#2b2f52")
    for x in range(0, 480, 60):
        wall.rect(x, 0, 2, 150, "#353a63")
    for x in (60, 180, 300, 420):
        wall.rect(x - 16, 0, 32, 5, "#566c86")
        wall.rect(x - 13, 5, 26, 3, "#fff3c4")
    # three rows of spectators, muted so the ball stays readable
    shirts = ["#4a4274", "#3f5278", "#5a4468", "#46506e", "#3d5a6b"]
    heads = ["#7d6a78", "#6d5c6e", "#8a7480"]
    for row in range(3):
        y = 92 + row * 20
        crowd.rect(0, y + 14, 480, 8, ["#23264a", "#212445", "#1f2140"][row])
        for k in range(-1, 31):
            x = k * 16 + (row % 2) * 8 + (k * 7 + row * 3) % 3
            s = (k * 5 + row * 7) % 11
            crowd.oval(x + 6, y + 13, 6, 6, shirts[s % 5])
            crowd.oval(x + 6, y + 4 + s % 2, 4, 4, heads[s % 3])
            crowd.rect(x + 2, y + s % 2, 9, 3, ["#33294a", "#2c2f4d", "#4a3a4a"][s % 3])
    crowd.rect(0, 146, 480, 64, "#1d2b53")
    crowd.rect(0, 146, 480, 2, "#3b5dc9")
    crowd.rect(0, 208, 480, 2, "#141d3a")
    for x in range(0, 480, 80):
        crowd.rect(x, 148, 1, 60, "#16213f")
    floor.rect(0, 210, 480, 60, "#a8503f")
    floor.rect(0, 210, 480, 2, "#c9705a")
    for j, y in enumerate((222, 238, 256)):
        floor.rect(0, y, 480, 1, "#97463a")
    floor.rect(0, 262, 480, 2, "#e8d5c0")
    save("background", 480, 270, ["wall", "crowd", "floor"],
         [[wall.px, crowd.px, floor.px]], [100], [])


def ball():
    b = Canvas(8, 8)
    b.oval(3.5, 3.5, 2.6, 2.6, "#fff7e0")
    b.rect(4, 5, 2, 1, "#e5b567")
    b.outline("#3a2a20")
    save("ball", 8, 8, ["ball"], [[b.px]], [100], [])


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
