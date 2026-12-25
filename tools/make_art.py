"""Draws the starter art and saves it as layered, tagged .aseprite files in art/.

Existing files are kept, so your Aseprite edits are safe. Use --force to redraw everything.
"""
import math
import sys
from multiprocessing import Pool
from pathlib import Path

from asefile import write_ase
from paint import Canvas, mix, rgb, smooth

ART = Path(__file__).resolve().parent.parent / "art"
S = 2  # art pixels per game pixel: the game shows everything at 1 / S (ART_SCALE in src/main.js)


# ---- camera: keep these in step with src/view.js ----
FOCAL, DISTANCE, HORIZON, CAMERA_Z = 391, 620, -72.5, 370
TABLE_X, TABLE_Y, TABLE_Z, NET_X, NET_H = 76, 130, 68, 84, 13.7  # heights as shown, not as in the rules


def scale_at(y):
    return FOCAL / (DISTANCE + y)


def project(x, y, z):
    k = scale_at(y)
    return 240 + x * k, HORIZON + (CAMERA_Z - z) * k


def unproject(sx, sy, z):
    k = (sy - HORIZON) / (CAMERA_Z - z)
    return (sx - 240) / k, FOCAL / k - DISTANCE


# ---- players ----
# Poses are given for the near player on a grid of 120x116, centred on x=48 (so x runs from -12 to 108), feet at
# y=107. The far player is the same pose drawn at 60% size, seen from the front. k: pixels per grid step.
# Next to the table (152 wide, 68 high) a standing player is about 150 tall.
P1 = dict(skin="#e8b08a", hair="#2b211f", shirt="#d63a35", dark="#8e1f2b", accent="#ffd36b", shorts="#23283d",
          shoe="#f3f5f8", rubber="#23262f", front=False, k=1.6)
P2 = dict(skin="#e2a67c", hair="#1c1a22", shirt="#2f6fd6", dark="#1c4590", accent="#e9f1ff", shorts="#1d2233",
          shoe="#f3f5f8", rubber="#c8322f", front=True, k=0.96)

LEG = 15.5  # length of the thigh and of the shin
LIFT = 4  # the poses were made for shorter legs: everything above the knees goes up by this much


def knee_of(hip, ankle, side):
    """Where the knee is for a leg of fixed length. Knees bend outward, over the foot."""
    dx, dy = ankle[0] - hip[0], ankle[1] - hip[1]
    d = math.hypot(dx, dy)
    out = math.sqrt(max(0, LEG * LEG - d * d / 4))
    return (hip[0] + dx / 2 + side * dy / d * out, hip[1] + dy / 2 - side * dx / d * out)


def along(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def player_frame(c, bob=0, lean=0, feet=((39, 105), (57, 105)), elbow=(68, 68), hand=(72, 58),
                 paddle=1.1, off=((26, 67), (30, 60)), mood="normal", across=False,
                 sway=0, turn=0, reach_front=False, palm=False, behind=False, fold=0, arm_only=False):
    """sway: hips to the side. turn: chest turned to the racket side (1) or away from it (-1).
    off: elbow and hand of the free arm. reach_front: that arm is in front of the chest.
    across: the racket arm is in front of the chest. behind: it is behind the back.
    palm: the free hand is held flat, for the ball. fold: how far the chest comes down when leaning over the table.
    arm_only: just the racket arm, to lay over the table."""
    k = c["k"] * S
    w, h = round(120 * k), round(116 * k)
    body, arm = Canvas(w, h), Canvas(w, h)
    line = 0.5 * k if k > 2.5 else 0.9
    P = lambda q: ((q[0] - 48) * k + w / 2, h - (107.5 - q[1]) * k)
    up = lambda q: (q[0], q[1] - LIFT)

    def form(cv, parts, color, **more):
        """parts: (point, radius, point, radius) in pose units."""
        caps = [(*P(a), ra * k, *P(b), rb * k) for a, ra, b, rb in parts]
        cv.shape(caps, color, **{"line": line, **more})

    elbow, hand, off = up(elbow), up(hand), (up(off[0]), up(off[1]))
    hip, sh = (48 + lean * 0.4 + sway, 76 - LIFT + bob), (48 + lean, 53 - LIFT + bob + fold)
    # Turning the chest brings one shoulder forward and the other one back.
    free = (sh[0] - 9.5 + 15 * max(0, turn), sh[1] + 1.5)
    racket = (sh[0] + 9.5 - 7.5 * abs(turn), sh[1] + 1.5)

    def arm_of(cv, top, joint, end):
        form(cv, [(top, 2.9, joint, 2.4), (joint, 2.6, along(joint, end, 0.35), 2.7),
                  (along(joint, end, 0.35), 2.7, end, 1.7)], c["skin"])
        form(cv, [(top, 4.2, along(top, joint, 0.52), 3.9)], c["shirt"])
        form(cv, [(along(top, joint, 0.55), 3.75, along(top, joint, 0.6), 3.7)], c["accent"], line=0)

    def free_arm():
        arm_of(body, free, *off)
        reach = math.atan2(off[1][1] - off[0][1], off[1][0] - off[0][0])
        tip = (off[1][0] + math.cos(reach) * 3.2, off[1][1] + math.sin(reach) * 3.2)
        if palm:
            form(body, [((off[1][0] - 2, off[1][1] - 0.5), 1.8, (off[1][0] + 4.5, off[1][1] - 1), 1.2)], c["skin"])
        else:
            thumb = (off[1][0] + math.cos(reach - 0.9) * 2.8, off[1][1] + math.sin(reach - 0.9) * 2.8)
            form(body, [(off[1], 2.1, tip, 1.5), (off[1], 1.4, thumb, 0.9)], c["skin"])

    # In front of the chest is the far side when the player is seen from behind.
    on_top = reach_front and c["front"]
    if not on_top:
        free_arm()

    legs = []
    for n, (fx, fy) in enumerate(feet):
        side = -1 if n == 0 else 1
        joint, ankle = (hip[0] + side * 4.6, hip[1] + 1), (fx, fy - 4)
        knee = knee_of(joint, ankle, side)
        calf = along(knee, ankle, 0.35)
        form(body, [(joint, 4.6, knee, 3.1), (knee, 3.1, calf, 3.3), (calf, 3.3, ankle, 1.9)], c["skin"])
        form(body, [(along(knee, ankle, 0.8), 2.35, ankle, 2.2)], "#eef1f6")
        # the shoe: sole, upper and a flash of the shirt's color
        heel, toe = (fx - side * 1.6, fy - 1), (fx + side * 4.2, fy - 0.6)
        form(body, [((heel[0], heel[1] + 1.2), 2.0, (toe[0], toe[1] + 1), 1.8)], c["dark"])
        form(body, [((heel[0], heel[1] - 0.6), 2.5, (toe[0], toe[1] - 0.2), 1.9)], c["shoe"])
        form(body, [((fx + side * 0.2, fy - 2.4), 0.6, (fx + side * 2.2, fy - 0.8), 0.6)], c["shirt"], line=0)
        legs.append((joint, along(joint, knee, 0.68)))
    form(body, [(legs[0][0], 5.6, legs[1][0], 5.6)] + [(a, 5.4, b, 4.9) for a, b in legs], c["shorts"])
    for n, (a, b) in enumerate(legs):
        side = -1 if n == 0 else 1
        form(body, [((a[0] + side * 3.6, a[1] + 2), 0.6, (b[0] + side * 3.2, b[1] + 0.5), 0.6)], c["accent"],
             line=0, alpha=0.9)

    # the shirt: wide at the shoulders, loose at the waist
    slim = 1 - 0.24 * abs(turn)
    chest, waist = 7.2 * slim, 5.6 * (1 - 0.14 * abs(turn))
    belly = (hip[0], hip[1] - 1.5)
    trunk = [((sh[0] - chest, sh[1] + 1), 4.2, (belly[0] - waist, belly[1]), 3.6),
             ((sh[0] + chest, sh[1] + 1), 4.2, (belly[0] + waist, belly[1]), 3.6),
             ((sh[0], sh[1] + 2), 6.6 * slim + 1, belly, 6.6),
             ((sh[0] - 3, sh[1] - 2), 2.6, (sh[0] + 3, sh[1] - 2), 2.6)]
    form(body, [(sh, 2.9, (sh[0] + lean * 0.12, sh[1] - 8), 2.7)], mix(c["skin"], "#5a2f28", 0.25))  # neck
    form(body, trunk, c["shirt"], lit=False)
    # Lit as one barrel rather than as separate tubes, with a darker panel down the side away from the light.
    (cx, top), (bx, low) = P(sh), P(belly)
    for part, color, more in (("shade", c["dark"], 0.78), ("shine", mix(c["shirt"], "#ffffff", 0.35), 0.4)):
        for j in range(int(top - 6 * k), min(h, int(low + 5 * k))):
            t = min(1, max(0, (j - top) / max(1, low - top)))
            mid, half = cx + (bx - cx) * t, ((chest + 4.2) * (1 - t) + (waist + 3.6) * t) * k
            for i in range(max(0, int(mid - half)), min(w, int(mid + half) + 1)):
                at = (i + 0.5 - mid) / half
                a = body.px[(j * w + i) * 4 + 3] / 255
                if a < 0.99:
                    continue
                v = smooth(0.35 - 0.15 * turn, 0.95, at) + 0.45 * smooth(0.8, 1.15, t) if part == "shade" \
                    else math.exp(-((at + 0.42) / 0.2) ** 2) * (1 - 0.7 * t)
                body.blend(i, j, rgb(color), min(1, v) * more * smooth(1.02, 0.9, abs(at)))
    fold = mix(c["dark"], "#000000", 0.2)
    for x0, y0, x1, y1 in ((-5, 12, -1, 15), (6, 10, 2, 15), (-6, 17, 1, 19)):
        form(body, [((sh[0] + x0 * slim, sh[1] + y0), 0.35, (sh[0] + x1 * slim + sway * 0.3, sh[1] + y1), 0.15)], fold,
             line=0, lit=False, alpha=0.45)
    if c["front"]:
        form(body, [((sh[0] - 2.6 + turn * 2, sh[1] - 4), 0.9, (sh[0] + turn * 2.5, sh[1] - 0.6), 0.8),
                    ((sh[0] + 2.6 + turn * 2, sh[1] - 4), 0.9, (sh[0] + turn * 2.5, sh[1] - 0.6), 0.8)], c["accent"], line=0)
        form(body, [((sh[0] + 3.4 + turn * 2, sh[1] + 4), 0.9, (sh[0] + 5.2 + turn * 2, sh[1] + 4), 0.9)], c["accent"], line=0)
    else:
        # the player's number, pinned to the back
        mx, my = sh[0] - turn * 2.5, sh[1] + 8
        wide = 4.6 * slim
        form(body, [((mx - wide, my + d), 0.9, (mx + wide, my + d), 0.9) for d in (-3, -1.5, 0, 1.5, 3)], "#f4f6fa",
             lit=False, line=0)
        form(body, [((mx - wide * 0.8, my - 2.6), 0.35, (mx + wide * 0.8, my - 2.6), 0.35)], "#5b6478", line=0, lit=False)
        form(body, [((mx - 1.6, my - 0.6), 0.6, (mx - 1.6, my + 2.8), 0.6),
                    ((mx + 0.6, my - 0.4), 0.6, (mx + 2.6, my - 0.4), 0.6), ((mx + 2.6, my - 0.4), 0.6, (mx + 1.2, my + 2.8), 0.6)],
             "#23283d", line=0, lit=False)
        form(body, [((sh[0] - 3, sh[1] - 4.3), 0.8, (sh[0] + 3, sh[1] - 4.3), 0.8)], c["accent"], line=0)
    if on_top:
        free_arm()
    head(lambda parts, color, **more: form(body, parts, color, **more), c, (sh[0] + lean * 0.28, sh[1] - 13.2), turn, mood)

    # racket arm
    dx, dy = math.cos(paddle), -math.sin(paddle)
    at = lambda a, b=0: (hand[0] + dx * a - dy * b, hand[1] + dy * a + dx * b)
    form(arm, [(at(-2.6), 1.3, at(6.5), 1.2), (at(5.5), 1.2, at(8), 2.6)], "#c08a55")
    form(arm, [(at(12.6), 6.9, at(13.6), 6.9)], "#e6d3b1")
    form(arm, [(at(12.9), 6.2, at(13.8), 6.2)], c["rubber"], line=0)
    form(arm, [(at(10, -2.5), 0.9, at(16, -2.5), 0.9)], "#ffffff", line=0, lit=False, alpha=0.13, soft=1.2)
    arm_of(arm, racket, elbow, hand)
    form(arm, [(at(-0.6, -0.4), 2.1, at(1.4, 0.3), 1.9), (at(1, -0.8), 1.0, at(3.6, -0.6), 0.8)], c["skin"])
    # Seen from behind, an arm in front of the chest is hidden by the body. Seen from the front,
    # an arm behind the back is.
    empty = Canvas(w, h).px
    if arm_only:
        return [empty, empty, arm.px]
    return [arm.px, body.px, empty] if (behind if c["front"] else across) else [empty, body.px, arm.px]


def head(form, c, at, turn, mood):
    x, y = at
    if not c["front"]:
        # from behind: ears, a trimmed neckline and a crown catching the light
        ears = [((x + side * 6.1, y + 0.6), 1.3, (x + side * 6.0, y + 2), 1.0) for side in (-1, 1)]
        for ear in ears:
            form([ear], c["skin"])
        form([((x, y - 1), 6.2, (x, y + 2.4), 5.2)], c["skin"])
        form([((x, y - 2), 6.7, (x, y + 0.8), 5.9), ((x - 1.8, y + 3), 3.2, (x + 1.8, y + 3), 3.2)], c["hair"])
        shine = mix(c["hair"], "#ffffff", 0.22)
        for a, b in ((-3.6, -1.2), (-1.6, 0.4), (0.8, 1.8)):
            form([((x + a, y - 6), 0.4, (x + b - 1.4, y - 2.4), 0.2)], shine, line=0, lit=False, alpha=0.7)
        return
    look = turn * 1.7
    for side in (-1, 1):
        form([((x + side * 5.9 - look * 0.5, y + 0.8), 1.3, (x + side * 5.8 - look * 0.5, y + 2.2), 1.0)], c["skin"])
    form([((x, y - 1.4), 6.2, (x, y + 1), 5.7), ((x, y + 2), 5, (x + look * 0.3, y + 4.6), 3.1)], c["skin"])
    # hair: a cap with a side-swept fringe
    form([((x - 2.2, y - 4.6), 4.2, (x + 2.2, y - 4.8), 4.3), ((x - 5.4, y - 3.4), 1.5, (x - 5.7, y - 0.6), 0.8),
                ((x + 5.4, y - 3.4), 1.5, (x + 5.7, y - 0.6), 0.8), ((x - 3.6, y - 3.4), 1.7, (x + 3.4, y - 4.2), 1.6)],
         c["hair"])
    form([((x - 3, y - 7), 0.5, (x + 1.5, y - 7.4), 0.4)], mix(c["hair"], "#ffffff", 0.3), line=0, lit=False)
    ink, sad = "#1b1416", mood == "sad"
    for side in (-1, 1):
        ex = x + side * 2.5 + look
        form([((ex - 0.35, y + 0.6), 0.85, (ex + 0.35, y + 0.6), 0.85)], ink, line=0, lit=False)
        form([((ex - 1.2, y - 1.2 + (0.6 if sad and side < 0 else 0)), 0.45,
                     (ex + 1.2, y - 1.2 + (0.6 if sad and side > 0 else 0)), 0.45)], c["hair"], line=0, lit=False)
    form([((x + look * 1.2, y + 1.8), 0.5, (x + look * 1.2 + 0.3, y + 2.7), 0.6)], mix(c["skin"], "#7a3f2c", 0.5),
         line=0, lit=False)
    if mood == "happy":
        form([((x + look - 1.5, y + 4.5), 0.9, (x + look + 1.5, y + 4.5), 0.9)], "#ffffff", line=0.4, lit=False)
    else:
        form([((x + look - 1.2, y + 4.8 + sad * 0.4), 0.45, (x + look + 1.2, y + 4.8 + sad * 0.4), 0.45)],
             "#8c4a3c", line=0, lit=False)


RESTING = dict(bob=0, lean=0, feet=((39, 105), (57, 105)), elbow=(68, 68), hand=(72, 58), paddle=1.1,
               off=((26, 67), (30, 60)), mood="normal", across=False, sway=0, turn=0, reach_front=False,
               palm=False, behind=False, fold=0, arm_only=False)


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
    for key in ("bob", "lean", "sway", "turn", "fold"):
        out[key] = mix(a[key], b[key])
    out["feet"] = tuple(spot(p, q) for p, q in zip(a["feet"], b["feet"]))
    out["paddle"] = swing(a["paddle"], b["paddle"])
    out["off"] = tuple(spot(p, q) for p, q in zip(a["off"], b["off"]))
    shoulder = lambda p: (48 + p["lean"] + 10 - 8 * abs(p["turn"]), 55 + p["bob"] + p["fold"])
    out["elbow"] = arm(shoulder(a), shoulder(b), shoulder(out), a["elbow"], b["elbow"])
    out["hand"] = arm(a["elbow"], b["elbow"], out["elbow"], a["hand"], b["hand"])
    return out


def at(p, x=None, y=None):
    """The pose with the middle of the racket blade moved to this spot; the elbow goes part of the way along."""
    hand, elbow = p["hand"], p["elbow"]
    dx = 0 if x is None else x - (hand[0] + 13 * math.cos(p["paddle"]))
    dy = 0 if y is None else y - (hand[1] - 13 * math.sin(p["paddle"]))
    return {**p, "hand": (hand[0] + dx, hand[1] + dy), "elbow": (elbow[0] + dx * 0.6, elbow[1] + dy * 0.6)}


def poses(front=False):
    """Every animation as (tag, [(pose, milliseconds), ...]). The key poses are drawn by hand, the rest between."""
    F = pose
    # Where the ball is met, on the grid of the poses. In front of the player is up the picture when seen from
    # behind and down when seen from the front. REACH in src/main.js has the distances to the side.
    level, high_level = (66, 62) if front else (61, 57)
    fore, back_x = 85, 21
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

    def stroke(back, forward, contact, follow, recover, push=None, x=fore, y=level, past=None):
        """Contact is always picture 4 (CONTACT in src/main.js): both sides of it get pictures in between.
        push: the second picture, where the plain way between does not look right, and past: the one after the
        contact. x, y: where the ball is met."""
        contact = at(contact, x, y)
        past = past or between(contact, follow, 0.45)
        return [(back, 40), (push or between(back, forward, 0.5), 20), (forward, 20), (between(forward, contact, 0.5), 16),
                (contact, 40), (past, 26), (between(past, follow, 0.64), 30), (follow, 50),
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
    # Chiquita, after lesson footage: lean in over the table with the right foot forward, the elbow high and in front,
    # the racket hanging at the belly. The forearm then swings round the elbow, out to the racket side.
    over = dict(feet=((29, 102), (63, 105)) if front else ((29, 105), (61, 98)), off=((28, 74), (24, 63)))
    half_tucked = F(lean=-4, bob=5, fold=3, elbow=(68, 65), hand=(62, 73), paddle=2.7, across=True, **over)
    tucked = F(lean=-9, bob=6, fold=6, turn=-0.2, elbow=(61, 57), across=True,
               **(dict(hand=(44, 65), paddle=3.75) if front else dict(hand=(39, 66), paddle=3.5)), **over)
    # Serves, after lesson footage. Bent low and still, racket and ball held close together. The body rises with
    # the throw and sinks again through the ball.
    palm, hit_y = (78, 67) if front else (70, 60)
    stance = [F(lean=-9, sway=-1, bob=b, feet=((25, 105), (67, 105)), elbow=(69, palm + 5), hand=(76, palm + 2),
                paddle=3.3, off=((41, palm + 3), (57, palm)), reach_front=True, palm=True) for b in (9, 10)]
    thrown = F(lean=-5, bob=2, feet=((25, 105), (67, 105)), elbow=(71, 70), hand=(82, 71), paddle=1.6,
               off=((42, 66), (57, palm - 18)), reach_front=True, palm=True)
    free = dict(feet=((24, 105), (69, 105)), off=((26, 68), (21, 78)))
    serves = {  # wind-up, contact, follow-through
        # topspin and no spin: from low behind, up over the ball
        "": (F(lean=-2, sway=4, bob=6, turn=0.5, elbow=(74, 70), hand=(87, 72), paddle=0.2, **free),
             F(lean=-7, sway=-2, bob=7, elbow=(68, 64), hand=(68, 55), paddle=1.45, **free),
             F(lean=-9, sway=-6, bob=6, turn=-0.4, elbow=(56, 64), hand=(44, 54), paddle=2.5, **free)),
        # cut: the wrist is cocked back, the open racket slides down under the ball and ends at the belly
        "-cut": (F(lean=-1, sway=4, bob=4, turn=0.5, elbow=(75, 58), hand=(87, 45), paddle=1.2, **free),
                 F(lean=-9, sway=-2, bob=9, elbow=(72, 63), hand=(81, 51), paddle=2.65, **free),
                 F(lean=-11, sway=-5, bob=11, turn=-0.4, elbow=(66, 75), hand=(57, 77), paddle=3.4, **free)),
        # pendulum: the elbow is up, the racket hangs down and swings in towards the body
        "-pendulum": (F(lean=-1, sway=4, bob=4, turn=0.5, elbow=(75, 50), hand=(87, 43), paddle=-0.7, **free),
                      F(lean=-8, sway=-2, bob=8, elbow=(72, 47), hand=(75, 34), paddle=-2.0, **free),
                      F(lean=-11, sway=-6, bob=9, turn=-0.5, elbow=(63, 51), hand=(50, 50), paddle=-2.7, **free)),
        # reverse pendulum: the same, but from the body out to the side
        "-reverse": (F(lean=-6, sway=2, bob=6, turn=-0.3, elbow=(70, 48), hand=(57, 47), paddle=-2.5, **free),
                     F(lean=-7, sway=0, bob=8, elbow=(71, 45), hand=(64, 33), paddle=-1.15, **free),
                     F(lean=-3, sway=3, bob=7, turn=0.4, elbow=(75, 54), hand=(87, 47), paddle=-0.4, **free)),
    }

    low = 13 if front else 8

    def lower(p, by):
        return {**p, "hand": (p["hand"][0], p["hand"][1] + by), "elbow": (p["elbow"][0], p["elbow"][1] + by * 0.6)}

    serves = {kind: (lower(back, 2 if kind == "" else low), at(contact, 60, hit_y), lower(follow, 2 if kind == "-cut" else low))
              for kind, (back, contact, follow) in serves.items()}

    def toss(back, contact):
        """The ball is in the air for 620 ms (TUNING.toss.time)."""
        return [(between(stance[0], thrown, 0.5), 70), (thrown, 130), (between(thrown, back, 0.5), 90), (back, 150),
                (between(back, contact, 0.35), 90), (between(back, contact, 0.75), 90)]

    def strike(contact, follow):
        return [(contact, 50), (between(contact, follow, 0.5), 35), (follow, 90), (between(follow, ready, 0.35), 45),
                (between(follow, ready, 0.7), 45)]

    # Bouncing the ball on the table before a serve. The table is in front of the player: up the picture
    # when seen from behind, down when seen from the front.
    top = 72 if front else 50
    dribble = [F(lean=-7, bob=6, feet=((28, 105), (66, 105)), elbow=(69, 72), hand=(77, 73), paddle=0.1,
                 off=((23, (top + 62) / 2 + 3 + d * 0.4), (26, top + d)), reach_front=True)
               for d in (0, 4, 6, 4, 1)]
    tucking = load(half_tucked, tucked)
    recover = F(lean=-2, bob=5, fold=2, elbow=(69, 66), hand=(76, 56), paddle=1.0, feet=((29, 105), (65, 104)),
                off=((26, 70), (29, 62)))
    bent = lambda **k: F(bob=6, fold=8, across=True, **k, **over)
    if front:
        flick = stroke(tucked, bent(lean=-11, turn=-0.2, elbow=(58, 54), hand=(41, 60), paddle=3.6),
                       bent(lean=-12, elbow=(52, 52), hand=(36, 50), paddle=3.25),
                       F(lean=-6, bob=5, fold=5, turn=0.3, elbow=(66, 60), hand=(80, 56), paddle=0.4, **over), recover,
                       x=34, y=74, past=bent(lean=-10, turn=0.1, elbow=(61, 60), hand=(62, 73), paddle=-0.8))
    else:  # from behind the elbow is hidden in front of the chest, and the racket shows beside the head
        flick = stroke(tucked, bent(lean=-8, turn=-0.2, elbow=(48, 60), hand=(33, 61), paddle=3.3),
                       bent(lean=-7, elbow=(46, 60), hand=(32, 52), paddle=2.9),
                       F(lean=-3, bob=5, fold=5, turn=0.3, elbow=(68, 58), hand=(82, 50), paddle=0.5, **over), recover,
                       x=18, y=50, past=bent(lean=-6, turn=0.1, elbow=(62, 57), hand=(65, 45), paddle=1.3))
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
              off=((26, 71), (30, 64))), x=back_x)),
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
              off=((26, 70), (31, 63))), x=back_x)),
        ("serve", [(p, 420) for p in stance]),
        *[(f"toss{kind}", toss(back, contact)) for kind, (back, contact, _) in serves.items()],
        *[(f"strike{kind}", strike(contact, follow)) for kind, (_, contact, follow) in serves.items()],
        ("load-smash", load(half_aimed, aimed)),
        ("smash", stroke(  # step in with the left foot, contact high in front, fold over the left leg
            aimed,
            F(lean=4, bob=1, feet=((25, 98), (72, 105)), turn=0.4, elbow=(75, 58), hand=(87, 50), paddle=0.8,
              off=((31, 52), (26, 39))),
            F(lean=-3, sway=-3, bob=-1, feet=((23, 105), (71, 102)), elbow=(71, 47), hand=(80, 45), paddle=0.9,
              off=((23, 63), (30, 71))),
            F(lean=-12, sway=-7, bob=5, feet=((22, 105), (73, 101)), turn=-0.6, elbow=(32, 51), hand=(19, 54),
              paddle=2.7, across=True, off=((15, 70), (21, 79))),
            F(lean=-13, sway=-8, bob=9, feet=((22, 105), (72, 102)), turn=-0.7, elbow=(28, 72), hand=(15, 77),
              paddle=3.4, across=True, off=((15, 69), (9, 61))), y=high_level)),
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
              off=((26, 71), (25, 67))), x=back_x)),
        ("dribble", [(p, 90) for p in dribble]),
        ("load-flick", tucking),
        ("flick", flick),
        # The far player reaches over the table, which is drawn in front of that player: the arm once more, to go on top.
        *([(f"over-{tag}", [({**p, "arm_only": True}, ms) for p, ms in pictures])
           for tag, pictures in (("load-flick", tucking), ("flick", flick))] if front else []),
    ]


def draw_pose(job):
    c, p = job
    return player_frame(c, **p)


def player(name, c):
    jobs, durations, tags = [], [], []
    for tag, pictures in poses(c["front"]):
        tags.append((tag, len(jobs), len(jobs) + len(pictures) - 1))
        for p, ms in pictures:
            jobs.append((c, p))
            durations.append(ms)
    with Pool(2) as pool:
        frames = pool.map(draw_pose, jobs, chunksize=4)
    k = c["k"] * S
    save(name, round(120 * k), round(116 * k), ["racket arm (behind)", "body", "racket arm"], frames, durations, tags)


def edge(d):
    """How much of a pixel lies inside, d pixels from the edge."""
    return min(1, max(0, d + 0.5))


def table():
    W, H = 480 * S, 270 * S
    t, net = Canvas(W, H), Canvas(W, H)
    near_y = project(0, -TABLE_Y, TABLE_Z)[1] * S
    # two undercarriages on wheels, the far one first
    for y, color in ((TABLE_Y - 45, "#39435a"), (-TABLE_Y + 30, "#66748c")):
        k = scale_at(y) * S
        top, foot = project(0, y, TABLE_Z - 4)[1] * S, project(0, y, 3)[1] * S
        bar = project(0, y, 14)[1] * S
        left, right = W / 2 - 56 * k, W / 2 + 56 * k
        t.shape([(left, bar, 1.4 * k, right, bar, 1.4 * k)], color, line=0.8)
        for x in (left, right):
            t.shape([(x, top, 2.3 * k, x, foot, 2.3 * k)], color, line=1)
            t.shape([(x - 6 * k, foot, 1.8 * k, x + 6 * k, foot, 1.8 * k)], mix(color, "#000000", 0.35), line=0.8)
            for dx in (-6, 6):
                t.shape([(x + dx * k, foot + 2 * k, 2.4 * k, x + dx * k, foot + 2 * k, 2.4 * k)], "#1b2030", line=0.8)
    # the frame under the top
    half = 480 * S / 2 - project(-TABLE_X, -TABLE_Y, TABLE_Z)[0] * S
    t.rect(W / 2 - half * 0.95, near_y + 2.5 * S, half * 1.9, 3 * S, "#26304a")
    t.rect(W / 2 - half * 0.95, near_y + 2.5 * S, half * 1.9, 1, "#151b2c")
    for sy in range(H):
        y = unproject(W / 2 / S, (sy + 0.5) / S, TABLE_Z)[1]
        if abs(y) > TABLE_Y + 4:
            continue
        k = scale_at(y) * S  # pixels per unit across; into the depth they are closer together
        deep = abs(project(0, y + 1, TABLE_Z)[1] - project(0, y, TABLE_Z)[1]) * S
        for sx in range(W):
            x = (sx + 0.5 - W / 2) / k
            inside = edge((TABLE_X - abs(x)) * k) * edge((TABLE_Y - abs(y)) * deep)
            if not inside:
                continue
            # brighter towards the far end, with the soft shine of the lamps
            shine = sum(math.exp(-((x - lx) / 22) ** 2 - ((y - ly) / 34) ** 2) for lx in (-38, 38) for ly in (-70, 62))
            color = mix(mix("#17518f", "#2a74bd", (y + TABLE_Y) / 260), "#a9d2f5", 0.16 * shine)
            line = max(1 - edge((TABLE_X - 2 - abs(x)) * k), 1 - edge((TABLE_Y - 2.6 - abs(y)) * deep),
                       edge((0.5 - abs(x)) * k))
            under = math.exp(-(y / 5) ** 2) * 0.3  # the shadow at the foot of the net
            t.blend(sx, sy, mix(mix(color, "#0a1c38", under), "#f4f8fc", line * 0.95), inside)
    t.rect(W / 2 - half, near_y, half * 2, 2.5 * S, "#123c6d")
    t.rect(W / 2 - half, near_y, half * 2, 1, "#dfeaf6")

    left, top = (v * S for v in project(-NET_X, 0, TABLE_Z + NET_H)[:2])
    bottom = project(0, 0, TABLE_Z)[1] * S
    for y in range(round(top), round(bottom)):
        for x in range(round(left), round(W - left)):
            net.blend(x, y, rgb("#e6edf6" if x % 3 == 0 or (y - round(top)) % 3 == 0 else "#0e1a30"),
                      0.5 if x % 3 == 0 or (y - round(top)) % 3 == 0 else 0.22)
    net.rect(left, top - 1, W - 2 * left, 3, "#fbfdff")
    net.rect(left, top + 2, W - 2 * left, 1, "#b9c4d4")
    for x in (left - 1, W - left + 1):
        net.shape([(x, top - 1, 1.8, x, bottom + 4, 1.8)], "#2b3344", line=0.8)
    save("table", W, H, ["table"], [[t.px]], [100], [])
    save("net", W, H, ["net"], [[net.px]], [100], [])


def background():
    W, H = 480 * S, 270 * S
    wall, crowd, floor = Canvas(W, H), Canvas(W, H), Canvas(W, H)
    for y in range(80 * S):
        wall.rect(0, y, W, 1, mix("#141a30", "#27304f", y / (80 * S)))
    # The crowd sits in the dark and a little out of focus, so it does not compete with the players.
    shirts = ["#3d4470", "#4a5a80", "#5b4a6c", "#54607c", "#405d74", "#6a5562"]
    skins = ["#8d7078", "#7c6470", "#9a7f84"]
    for row in range(4):
        y, light = 3 + row * 15, 0.62 + row * 0.1
        for n in range(-1, 36):
            q = (n * 5 + row * 7 + n * n * 3) % 17
            x, bow = n * 14 + (row % 2) * 7 + q % 4, (n * 7 + row * 5) % 3
            dim = lambda color: mix("#0f1428", color, light)
            person = lambda parts, color: crowd.shape([tuple(v * S for v in part) for part in parts], dim(color),
                                                      line=0, soft=1.3)
            person([(x + 3, y + 12, 3.2, x + 9, y + 12, 3.2), (x + 6, y + 13, 5, x + 6, y + 18, 5)], shirts[q % 6])
            person([(x + 6, y + 4.4 + bow, 2.7, x + 6, y + 5.6 + bow, 2.4)], skins[q % 3])
            person([(x + 5, y + 2.6 + bow, 2.2, x + 7, y + 2.6 + bow, 2.2)], ["#2a2338", "#24263c", "#3d2f3a"][(q + n) % 3])
        crowd.rect(0, (y + 14) * S, W, 3 * S, mix("#0f1428", "#222a4a", light), 0.92)
        crowd.rect(0, (y + 14) * S, W, 1, "#39446e", 0.8)
    # the boards round the court
    for y in range(60 * S, 80 * S):
        crowd.rect(0, y, W, 1, mix("#8a3038", "#561c28", (y / S - 60) / 20))
    crowd.rect(0, 60 * S, W, 2, "#e0a09a")
    for x in range(0, 480, 80):
        crowd.rect(x * S, 61 * S, 2, 19 * S, "#3f131d")
        crowd.shape([((x + 33) * S, 68 * S, 3.2 * S, (x + 33) * S, 68 * S, 3.2 * S)], "#e8effb", line=0, lit=False, alpha=0.5)
        crowd.shape([((x + 35.6) * S, 70.8 * S, 0.7 * S, (x + 37.6) * S, 72.8 * S, 0.7 * S)], "#e8effb", line=0, lit=False, alpha=0.5)
        crowd.shape([((x + 43) * S, 66 * S, 1.1 * S, (x + 43) * S, 66 * S, 1.1 * S)], "#ffd36b", line=0, lit=False, alpha=0.7)
    for sy in range(76 * S, H):
        y = unproject(W / 2 / S, (sy + 0.5) / S, 0)[1]
        k = scale_at(y) * S
        deep = abs(project(0, y + 1, 0)[1] - project(0, y, 0)[1]) * S
        for sx in range(W):
            x = (sx + 0.5 - W / 2) / k
            board = math.floor(x / 9)
            # each board has its own tone and ends somewhere else
            piece = math.floor((y + (board * 37) % 90) / 90)
            tone = ((board * 73 + piece * 151) % 13) / 13
            grain = 0.5 + 0.5 * math.sin(x * 5.1 + math.sin(y * 0.045 + board * 2.3) * 2.2)
            color = mix(mix("#b98452", "#cf9c68", tone), "#a87444", 0.16 * grain)
            gap = edge((0.16 - abs(x / 9 - round(x / 9)) * 9) * k)
            color = mix(color, "#7d5330", 0.45 * gap)
            out = max(edge((abs(x) - 170) * k), edge((y - 235) * deep))
            if out:
                color = mix(color, mix("#2f6074", "#37697e", tone), out)
            line = max(edge((1.8 - abs(abs(x) - 170)) * k) if y < 237 else 0,
                       edge((3 - abs(y - 235)) * deep) if abs(x) < 172 else 0)
            color = mix(color, "#f6efe2", line * 0.92)
            # the lamps above, their reflection in the varnish, and the shadow under the table
            glow = math.exp(-(x / 190) ** 2 - ((y - 10) / 260) ** 2)
            shine = sum(math.exp(-((x - lx) / 26) ** 2 - ((y - ly) / 60) ** 2) for lx in (-125, 125) for ly in (-90, 90))
            shade = smooth(1.35, 0.75, abs(x) / TABLE_X) * smooth(1.25, 0.85, abs(y) / TABLE_Y)
            color = mix(mix("#1a1626", color, 0.66 + 0.34 * glow), "#fff1d6", 0.13 * shine)
            floor.blend(sx, sy, mix(color, "#1d1526", 0.42 * shade), 1)
    for n in range(4 * S):
        floor.rect(0, 76 * S + n, W, 1, "#0d1428", 0.6 * (1 - n / (4 * S)))
    save("background", W, H, ["wall", "crowd", "floor"], [[wall.px, crowd.px, floor.px]], [100], [])


def ball():
    # frame 0 is far from the camera, frame 2 is close
    frames = []
    for r in (1.6, 2.0, 2.4):
        b = Canvas(10 * S, 10 * S)
        b.shape([(5 * S, 5 * S, r * S, 5 * S, 5 * S, r * S)], "#fffaf0", line=0.7)
        frames.append([b.px])
    save("ball", 10 * S, 10 * S, ["ball"], frames, [100] * 3, [])


def spark():
    frames = []
    for r0, r1, color, wide in ((1, 4, "#ffffff", 0.9), (3, 8, "#ffe9a0", 0.8), (6, 10, "#ffc46b", 0.6), (9, 11, "#ff9d5c", 0.4)):
        c = Canvas(24 * S, 24 * S)
        for k in range(8):
            dx, dy = math.cos(k * math.pi / 4) * S, math.sin(k * math.pi / 4) * S
            c.shape([(12 * S + dx * r0, 12 * S + dy * r0, wide * S, 12 * S + dx * r1, 12 * S + dy * r1, wide * S * 0.3)],
                    color, line=0, lit=False)
        frames.append([c.px])
    save("spark", 24 * S, 24 * S, ["spark"], frames, [40] * 4, [("burst", 0, 3)])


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
