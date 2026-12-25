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
# Poses are given for the near player on a 120x108 canvas, centred on x=48 (so x runs from -12 to 108), feet at y=107.
# The far player is the same pose drawn at 60% size with a face.
P1 = dict(skin="#f2b888", shade="#cf8a5e", hair="#5d3a22", shirt="#e0453d", dark="#a82a3a",
          band="#ffffff", rubber="#29366f", front=False, k=1.0)
P2 = dict(skin="#e3a877", shade="#b97a50", hair="#24243a", shirt="#3b7ddd", dark="#2a4fa3",
          band="#ffd75e", rubber="#d83a3a", front=True, k=0.6)


LEG = 12.7  # length of the thigh and of the shin


def knee_of(hip, ankle, side):
    """Where the knee is for a leg of fixed length. Knees bend outward, over the foot."""
    dx, dy = ankle[0] - hip[0], ankle[1] - hip[1]
    d = math.hypot(dx, dy)
    out = math.sqrt(max(0, LEG * LEG - d * d / 4))
    return (hip[0] + dx / 2 + side * dy / d * out, hip[1] + dy / 2 - side * dx / d * out)


def player_frame(c, bob=0, lean=0, feet=((39, 105), (57, 105)), elbow=(68, 68), hand=(72, 58),
                 paddle=1.1, off=((26, 67), (30, 60)), mood="normal", across=False,
                 sway=0, turn=0, reach_front=False, palm=False, behind=False):
    """sway: hips to the side. turn: chest turned to the racket side (1) or away from it (-1).
    off: elbow and hand of the free arm. reach_front: that arm is in front of the chest.
    across: the racket arm is in front of the chest. behind: it is behind the back.
    palm: the free hand is held flat, for the ball."""
    k = c["k"]
    w, h = round(120 * k), round(108 * k)
    body, arm = Canvas(w, h), Canvas(w, h)
    P = lambda q: ((q[0] - 48) * k + w / 2, h - 1 - (107 - q[1]) * k)
    limb = lambda cv, pts, r, col: cv.limb([P(q) for q in pts], max(1, r * k), col)

    def block(cv, x, y, bw, bh, col):
        (x0, y0), (x1, y1) = P((x, y)), P((x + bw, y + bh))
        cv.rect(round(x0), round(y0), max(1, round(x1) - round(x0)), max(1, round(y1) - round(y0)), col)

    hip, sh = (48 + lean * 0.4 + sway, 76 + bob), (48 + lean, 53 + bob)
    # Turning the chest brings one shoulder forward and the other one back.
    free = (sh[0] - 10 + 16 * max(0, turn), sh[1] + 2)
    racket = (sh[0] + 10 - 8 * abs(turn), sh[1] + 2)

    def free_arm():
        limb(body, [free, *off], 3, c["skin"])
        limb(body, [off[1]] * 2, 3.8, c["skin"])  # hand
        if palm:
            block(body, off[1][0] - 5, off[1][1] - 3, 11, 3, c["skin"])
        limb(body, [free, ((free[0] + off[0][0]) / 2, (free[1] + off[0][1]) / 2)], 4, c["shirt"])

    # In front of the chest is the far side when the player is seen from behind.
    on_top = reach_front and c["front"]
    if not on_top:
        free_arm()
    shorts = []
    for n, (fx, fy) in enumerate(feet):
        side = -6 if n == 0 else 6
        joint = (hip[0] + side, hip[1])
        knee = knee_of(joint, (fx, fy - 5), side / 6)
        limb(body, [joint, knee, (fx, fy - 5)], 3.4, c["skin"])
        shorts.append((joint[0] + (knee[0] - joint[0]) * 0.6, joint[1] + (knee[1] - joint[1]) * 0.6))
        block(body, fx - 4, fy - 9, 9, 3, "#ffffff")
        block(body, fx - 5, fy - 6, 11, 7, "#f4f4f4")
        block(body, fx - 5, fy, 11, 2, c["dark"])
    limb(body, [(hip[0] - 6, hip[1] - 1), shorts[0]], 6, "#333c57")
    limb(body, [(hip[0] + 6, hip[1] - 1), shorts[1]], 6, "#41506e")
    for q in range(int(sh[1]) - 4, int(hip[1]) + 1):
        t = (q - sh[1] + 4) / (hip[1] - sh[1] + 4)
        x = sh[0] + (hip[0] - sh[0]) * t
        half = (12.5 - 2 * t) * (1 - 0.2 * abs(turn))
        block(body, x - half, q, half * 2, 1.7, c["shirt"])
        block(body, x - half, q, 5, 1.7, c["dark"])
    stripe = 11.5 * (1 - 0.2 * abs(turn))
    block(body, sh[0] - stripe, sh[1] + 10, stripe * 2, 3, c["band"])
    if on_top:
        free_arm()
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
        x, y = round(cx + turn * 3), round(cy)
        if mood == "sad":
            body.rect(x - 4, y + 1, 2, 1, INK)
            body.rect(x + 2, y + 1, 2, 1, INK)
            body.rect(x - 1, y + 4, 2, 1, INK)
        else:
            body.rect(x - 3, y, 1, 2, INK)
            body.rect(x + 2, y, 1, 2, INK)
            body.rect(x - 1, y + 4, 2, 1, "#ffffff" if mood == "happy" else c["shade"])
    else:
        block(body, hx - 2 - turn * 5, hy - 2, 4, 6, c["band"])  # headband knot
    body.outline()

    # racket arm
    dx, dy = math.cos(paddle), -math.sin(paddle)
    limb(arm, [hand, (hand[0] + dx * 6, hand[1] + dy * 6)], 1.5, "#c98a4b")
    px, py = P((hand[0] + dx * 13, hand[1] + dy * 13))
    arm.oval(round(px), round(py), 7.6 * k, 7.6 * k, c["rubber"])
    limb(arm, [racket, elbow, hand], 3, c["skin"])
    limb(arm, [racket, ((racket[0] + elbow[0]) / 2, (racket[1] + elbow[1]) / 2)], 4, c["shirt"])
    arm.outline()
    # Seen from behind, an arm in front of the chest is hidden by the body. Seen from the front,
    # an arm behind the back is.
    empty = Canvas(w, h).px
    return [arm.px, body.px, empty] if (behind if c["front"] else across) else [empty, body.px, arm.px]


RESTING = dict(bob=0, lean=0, feet=((39, 105), (57, 105)), elbow=(68, 68), hand=(72, 58), paddle=1.1,
               off=((26, 67), (30, 60)), mood="normal", across=False, sway=0, turn=0, reach_front=False,
               palm=False, behind=False)


def pose(**k):
    return {**RESTING, **k}


def between(a, b, t):
    """The pose a share t of the way from a to b. Arms swing round their joints, so they keep their length."""
    mix = lambda p, q: p + (q - p) * t
    spot = lambda p, q: (mix(p[0], q[0]), mix(p[1], q[1]))

    def swing(p, q, short=True):
        d = q - p
        if short:
            d = (d + math.pi) % (2 * math.pi) - math.pi
        return p + d * t

    def arm(joint_a, joint_b, joint, end_a, end_b):
        va, vb = [(e[0] - o[0], e[1] - o[1]) for e, o in ((end_a, joint_a), (end_b, joint_b))]
        angle = swing(math.atan2(va[1], va[0]), math.atan2(vb[1], vb[0]))
        length = mix(math.hypot(*va), math.hypot(*vb))
        return (joint[0] + math.cos(angle) * length, joint[1] + math.sin(angle) * length)

    out = dict(b if t >= 0.5 else a)  # what is either on or off changes halfway
    for key in ("bob", "lean", "sway", "turn"):
        out[key] = mix(a[key], b[key])
    out["feet"] = tuple(spot(p, q) for p, q in zip(a["feet"], b["feet"]))
    out["paddle"] = swing(a["paddle"], b["paddle"])
    out["off"] = tuple(spot(p, q) for p, q in zip(a["off"], b["off"]))
    shoulder = lambda p: (48 + p["lean"] + 10 - 8 * abs(p["turn"]), 55 + p["bob"])
    out["elbow"] = arm(shoulder(a), shoulder(b), shoulder(out), a["elbow"], b["elbow"])
    out["hand"] = arm(a["elbow"], b["elbow"], out["elbow"], a["hand"], b["hand"])
    return out


def poses():
    """Every animation as (tag, [(pose, milliseconds), ...]). The key poses are drawn by hand, the rest between."""
    F = pose
    idle = [F(bob=b, feet=((30, 105), (66, 105)), elbow=(69, 68 + b), hand=(73, 58 + b),
              off=((25, 67 + b), (30, 60 + b))) for b in (4, 5, 6, 5)]
    ready = idle[0]
    side = F(bob=3, feet=((34, 105), (62, 105)), elbow=(69, 71), hand=(73, 61), off=((26, 71), (27, 63)))
    steps = [
        F(lean=3, bob=4, feet=((27, 100), (64, 105)), elbow=(70, 72), hand=(74, 62), off=((26, 71), (18, 65))),
        side,
        F(lean=-3, bob=4, feet=((32, 105), (69, 100)), elbow=(67, 72), hand=(72, 62), off=((23, 71), (28, 64))),
        side,
    ]

    def stroke(back, forward, contact, follow, recover, push=None):
        """Contact is always picture 4 (CONTACT in src/main.js): both sides of it get pictures in between.
        push: the second picture, where the plain way between does not look right."""
        return [(back, 40), (push or between(back, forward, 0.5), 20), (forward, 20), (between(forward, contact, 0.5), 16),
                (contact, 40), (between(contact, follow, 0.45), 26), (between(contact, follow, 0.8), 30), (follow, 50),
                (between(follow, recover, 0.3), 32), (between(follow, recover, 0.7), 32), (recover, 36),
                (between(recover, ready, 0.5), 40)]

    def load(half, full):
        return [(between(ready, half, 0.5), 30), (half, 40), (between(half, full, 0.5), 45), (full, 200)]

    # Forehand drive, after slow-motion footage. The chest turns to the racket side, the weight sinks onto
    # the right leg, the left leg stays long and the racket goes behind the back.
    loaded = F(lean=17, sway=1, bob=10, feet=((21, 105), (75, 105)), turn=1, elbow=(54, 77), hand=(37, 84),
               paddle=3.4, behind=True, off=((83, 73), (92, 80)), reach_front=True)
    half_loaded = F(lean=8, bob=6, feet=((25, 105), (71, 105)), turn=0.5, elbow=(69, 75), hand=(62, 83),
                    paddle=-2.5, off=((72, 70), (82, 66)), reach_front=True)
    # Square to the table, both knees out over the feet, racket at the left hip.
    loaded_back = F(lean=-4, sway=-2, bob=11, feet=((23, 105), (73, 105)), turn=-0.4, elbow=(58, 80),
                    hand=(31, 82), paddle=3.5, across=True, off=((21, 72), (13, 64)))
    half_back = F(lean=-2, bob=7, feet=((26, 105), (70, 105)), elbow=(60, 75), hand=(36, 76), paddle=3.3,
                  across=True, off=((23, 69), (17, 60)))
    # Smash, after footage of high balls: side-on, the free hand points up at the ball and the racket goes
    # far out to the side.
    half_aimed = F(lean=4, bob=3, feet=((26, 105), (70, 105)), turn=0.5, elbow=(71, 66), hand=(80, 72), paddle=-0.2,
                   off=((34, 48), (30, 34)))
    aimed = F(lean=8, sway=3, bob=6, feet=((23, 105), (73, 105)), turn=0.8, elbow=(74, 71), hand=(86, 73),
              paddle=-0.1, off=((37, 46), (32, 29)))
    # Cut: the racket waits high and slices down under the ball.
    high = F(lean=5, bob=6, feet=((27, 105), (69, 105)), turn=0.4, elbow=(74, 62), hand=(80, 47), paddle=1.3,
             off=((28, 70), (36, 63)))
    high_back = F(lean=-3, bob=6, feet=((27, 105), (69, 105)), elbow=(55, 66), hand=(33, 52), paddle=2.0, across=True,
                  off=((23, 69), (17, 62)))
    stance = [F(lean=-8, sway=-1, bob=b, feet=((26, 105), (66, 105)), elbow=(66, 68 + b), hand=(78, 70 + b), paddle=0.3,
                off=((45, 66 + b), (64, 63)), reach_front=True, palm=True) for b in (6, 7)]
    toss = [
        F(lean=-8, bob=4, feet=((26, 105), (66, 105)), elbow=(68, 70), hand=(81, 68), paddle=0.5,
          off=((46, 64), (66, 52)), reach_front=True, palm=True),
        F(lean=-6, sway=3, bob=6, feet=((25, 105), (68, 105)), elbow=(72, 66), hand=(85, 60), paddle=0.8,
          off=((44, 66), (60, 57)), reach_front=True),
        F(lean=-4, sway=6, bob=9, feet=((24, 105), (70, 105)), elbow=(73, 68), hand=(86, 62), paddle=0.9,
          off=((32, 70), (41, 74)), reach_front=True),
    ]
    strike = [
        F(lean=-6, sway=-2, bob=6, feet=((25, 105), (70, 105)), elbow=(66, 64), hand=(66, 55), paddle=1.45,
          off=((24, 67), (31, 75))),
        F(lean=-9, sway=-6, bob=7, feet=((23, 105), (69, 102)), elbow=(56, 68), hand=(46, 60), paddle=2.6,
          off=((18, 67), (12, 75))),
        F(lean=-3, sway=-2, bob=5, feet=((28, 105), (66, 105)), elbow=(66, 69), hand=(69, 60), paddle=1.3,
          off=((22, 70), (27, 63))),
    ]
    return [
        ("idle", [(p, 160) for p in idle]),  # feet wide, knees bent, both hands in front
        ("run", [q for n, p in enumerate(steps) for q in ((p, 45), (between(p, steps[(n + 1) % 4], 0.5), 35))]),
        ("swing", stroke(
            F(lean=6, bob=6, feet=((28, 105), (68, 105)), turn=0.5, elbow=(69, 74), hand=(78, 83), paddle=-0.5,
              off=((70, 70), (79, 64)), reach_front=True),
            F(lean=3, bob=5, feet=((28, 105), (68, 105)), elbow=(73, 70), hand=(82, 69), paddle=0.2,
              off=((25, 69), (22, 61))),
            F(lean=-1, bob=3, feet=((28, 105), (68, 104)), elbow=(71, 63), hand=(79, 54), paddle=0.8,
              off=((23, 66), (29, 56))),
            F(lean=-4, sway=-3, bob=3, feet=((28, 105), (68, 102)), turn=-0.3, elbow=(60, 50), hand=(47, 43),
              paddle=2.4, off=((20, 65), (26, 58))),
            F(lean=-1, bob=4, feet=((30, 105), (66, 105)), elbow=(67, 67), hand=(69, 57), paddle=1.4,
              off=((24, 70), (29, 63))))),
        ("backhand", stroke(  # the same steps with the racket arm in front of the body
            F(lean=-3, bob=6, feet=((28, 105), (68, 105)), elbow=(58, 74), hand=(34, 76), paddle=3.4, across=True,
              off=((23, 68), (16, 60))),
            F(lean=-2, bob=5, feet=((28, 105), (68, 105)), elbow=(54, 70), hand=(30, 66), paddle=2.9, across=True,
              off=((24, 70), (30, 78))),
            F(bob=3, feet=((28, 105), (68, 105)), elbow=(50, 62), hand=(26, 54), paddle=2.4, across=True,
              off=((25, 67), (17, 74))),
            F(lean=2, bob=3, feet=((28, 105), (68, 105)), elbow=(50, 56), hand=(31, 45), paddle=1.9, across=True,
              off=((27, 66), (18, 73))),
            F(lean=1, bob=4, feet=((30, 105), (66, 105)), elbow=(68, 69), hand=(71, 59), paddle=1.3,
              off=((26, 71), (30, 64))))),
        ("win", [(F(mood="happy", elbow=(68, 42), hand=(68, 28), paddle=1.5, off=((28, 42), (27, 28))), 180),
                 (F(mood="happy", bob=-6, feet=((38, 98), (58, 98)), elbow=(68, 36), hand=(68, 22),
                    paddle=1.5, off=((28, 36), (27, 22))), 180)]),
        ("lose", [(F(mood="sad", bob=5, elbow=(63, 72), hand=(63, 84), paddle=-1.3, off=((33, 72), (33, 85))), 500)]),
        ("load", load(half_loaded, loaded)),
        ("drive", stroke(  # hips and chest turn back, contact out wide, weight over on the left leg
            loaded,
            F(lean=10, bob=8, feet=((21, 105), (75, 105)), turn=0.5, elbow=(70, 77), hand=(78, 86), paddle=-0.6,
              off=((42, 70), (38, 60)), reach_front=True),
            F(lean=2, sway=-1, bob=5, feet=((21, 105), (75, 104)), elbow=(72, 64), hand=(83, 56), paddle=0.5,
              off=((24, 66), (31, 53))),
            F(lean=-5, sway=-8, bob=6, feet=((23, 105), (75, 102)), turn=-0.5, elbow=(56, 49), hand=(42, 40),
              paddle=2.3, off=((18, 67), (25, 57))),
            F(lean=-2, sway=-2, bob=4, feet=((28, 105), (69, 105)), elbow=(66, 66), hand=(67, 56), paddle=1.5,
              off=((23, 70), (28, 63))),
            # the racket passes low beside the knee, but not through the floor
            push=F(lean=14, bob=9, feet=((21, 105), (75, 105)), turn=0.75, elbow=(66, 78), hand=(60, 87), paddle=-1.0,
                   off=((62, 72), (66, 69)), reach_front=True))),
        ("load-backhand", load(half_back, loaded_back)),
        ("drive-backhand", stroke(
            loaded_back,
            F(lean=-2, sway=-1, bob=7, feet=((23, 105), (73, 105)), elbow=(54, 72), hand=(29, 69), paddle=2.9,
              across=True, off=((23, 71), (29, 79))),
            F(lean=0, bob=3, feet=((23, 105), (73, 105)), elbow=(50, 62), hand=(25, 54), paddle=2.5, across=True,
              off=((25, 67), (17, 74))),
            F(lean=3, sway=2, bob=3, feet=((23, 105), (73, 105)), turn=0.3, elbow=(73, 56), hand=(82, 45),
              paddle=1.0, off=((29, 67), (20, 74))),
            F(lean=1, bob=4, feet=((28, 105), (68, 105)), elbow=(69, 67), hand=(74, 57), paddle=1.2,
              off=((26, 70), (31, 63))))),
        ("serve", [(p, 320) for p in stance]),  # side-on and low, the ball on the open palm
        # The palm throws the ball up, then the racket goes back and the weight sinks to the right.
        ("toss", [(between(stance[0], toss[0], 0.5), 60), (toss[0], 130), (between(toss[0], toss[1], 0.5), 95),
                  (toss[1], 95), (between(toss[1], toss[2], 0.5), 95), (toss[2], 145)]),
        # Contact, follow-through onto the left foot, recover.
        ("strike", [(strike[0], 60), (between(strike[0], strike[1], 0.6), 40), (strike[1], 80),
                    (between(strike[1], strike[2], 0.5), 45), (strike[2], 45), (between(strike[2], ready, 0.5), 40)]),
        ("load-smash", load(half_aimed, aimed)),
        ("smash", stroke(  # step in with the left foot, contact high in front, fold over the left leg
            aimed,
            F(lean=4, bob=1, feet=((25, 98), (72, 105)), turn=0.4, elbow=(75, 58), hand=(87, 50), paddle=0.8,
              off=((31, 52), (26, 39))),
            F(lean=-3, sway=-3, bob=-1, feet=((23, 105), (71, 102)), elbow=(67, 45), hand=(76, 35), paddle=0.9,
              off=((23, 63), (30, 71))),
            F(lean=-12, sway=-7, bob=5, feet=((22, 105), (73, 101)), turn=-0.6, elbow=(32, 51), hand=(19, 54),
              paddle=2.7, across=True, off=((15, 70), (21, 79))),
            F(lean=-13, sway=-8, bob=9, feet=((22, 105), (72, 102)), turn=-0.7, elbow=(28, 72), hand=(15, 77),
              paddle=3.4, across=True, off=((15, 69), (9, 61))))),
        ("load-cut", load(between(ready, high, 0.6), high)),
        ("cut", stroke(
            high,
            F(lean=3, bob=6, feet=((26, 105), (69, 105)), turn=0.2, elbow=(74, 65), hand=(83, 55), paddle=0.9,
              off=((26, 70), (31, 62))),
            F(lean=0, bob=7, feet=((25, 105), (70, 105)), elbow=(72, 69), hand=(82, 67), paddle=0.3,
              off=((23, 69), (24, 60))),
            F(lean=-3, sway=-2, bob=9, feet=((25, 105), (70, 105)), turn=-0.2, elbow=(66, 77), hand=(69, 88), paddle=-0.4,
              off=((20, 70), (17, 62))),
            F(lean=-1, bob=6, feet=((28, 105), (68, 105)), elbow=(68, 73), hand=(74, 68), paddle=0.6,
              off=((23, 71), (26, 63))))),
        ("load-cut-backhand", load(between(ready, high_back, 0.6), high_back)),
        ("cut-backhand", stroke(
            high_back,
            F(lean=-2, bob=6, feet=((26, 105), (69, 105)), elbow=(52, 68), hand=(29, 59), paddle=2.5, across=True,
              off=((23, 70), (19, 68))),
            F(lean=0, bob=7, feet=((25, 105), (70, 105)), elbow=(51, 71), hand=(27, 69), paddle=2.9, across=True,
              off=((25, 70), (18, 76))),
            F(lean=2, sway=1, bob=8, feet=((25, 105), (70, 105)), elbow=(56, 78), hand=(38, 86), paddle=3.6, across=True,
              off=((26, 71), (17, 76))),
            F(lean=1, bob=6, feet=((28, 105), (68, 105)), elbow=(62, 76), hand=(56, 73), paddle=2.2, across=True,
              off=((26, 71), (25, 67))))),
    ]


def player(name, c):
    frames, durations, tags = [], [], []
    for tag, pictures in poses():
        tags.append((tag, len(frames), len(frames) + len(pictures) - 1))
        for p, ms in pictures:
            frames.append(player_frame(c, **p))
            durations.append(ms)
    k = c["k"]
    save(name, round(120 * k), round(108 * k), ["racket arm (behind)", "body", "racket arm"], frames, durations, tags)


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
