"""Smooth-edged, softly lit shapes on an RGBA canvas. Stdlib only.

Everything is built from capsules (a line with a radius at each end). The distance to a capsule gives a
clean edge without oversampling, and the direction to its middle line gives the light and shadow.
"""
import math

LIGHT = (-0.45, -0.62, 0.64)  # from the upper left, towards the viewer
SHADOW_TINT = (0.60, 0.60, 0.74)  # shadows lean towards blue


def rgb(color):
    return tuple(color) if not isinstance(color, str) else tuple(bytes.fromhex(color[1:]))


def mix(a, b, t):
    a, b = rgb(a), rgb(b)
    return tuple(p + (q - p) * t for p, q in zip(a, b))


def smooth(low, high, v):
    t = min(1, max(0, (v - low) / (high - low)))
    return t * t * (3 - 2 * t)


class Canvas:
    def __init__(self, w, h):
        self.w, self.h, self.px = w, h, bytearray(w * h * 4)

    def blend(self, x, y, color, alpha):
        """Puts a color over what is there. x, y: whole pixels."""
        if alpha <= 0 or not (0 <= x < self.w and 0 <= y < self.h):
            return
        px, i = self.px, (y * self.w + x) * 4
        under = px[i + 3] / 255 * (1 - alpha)
        total = alpha + under
        for n in range(3):
            v = (color[n] * alpha + px[i + n] * under) / total
            px[i + n] = 0 if v < 0 else 255 if v > 255 else int(v + 0.5)
        px[i + 3] = int(total * 255 + 0.5)

    def rect(self, x, y, w, h, color, alpha=1):
        color = rgb(color)
        for j in range(int(y), int(y + h)):
            for i in range(int(x), int(x + w)):
                self.blend(i, j, color, alpha)

    def shape(self, capsules, color, line=1.0, lit=True, alpha=1, where=None, soft=0.5):
        """Draws capsules (x0, y0, r0, x1, y1, r1) as one solid form.

        line: width of the darker edge. where(x, y): limits the form to a part of itself.
        soft: half the width of the fading edge, in pixels.
        """
        color = rgb(color)
        edge = tuple(v * 0.34 for v in color)
        parts = []
        for x0, y0, r0, x1, y1, r1 in capsules:
            dx, dy = x1 - x0, y1 - y0
            parts.append((x0, y0, r0, dx, dy, r1 - r0, 1 / max(1e-6, dx * dx + dy * dy)))
        reach = soft + 1
        left = max(0, int(min(min(c[0] - c[2], c[3] - c[5]) for c in capsules) - reach))
        right = min(self.w, int(max(max(c[0] + c[2], c[3] + c[5]) for c in capsules) + reach) + 1)
        top = max(0, int(min(min(c[1] - c[2], c[4] - c[5]) for c in capsules) - reach))
        bottom = min(self.h, int(max(max(c[1] + c[2], c[4] + c[5]) for c in capsules) + reach) + 1)
        sqrt = math.sqrt
        for j in range(top, bottom):
            y = j + 0.5
            for i in range(left, right):
                x = i + 0.5
                best = 1e9
                for x0, y0, r0, dx, dy, dr, inv in parts:
                    t = ((x - x0) * dx + (y - y0) * dy) * inv
                    t = 0 if t < 0 else 1 if t > 1 else t
                    ex, ey, r = x - x0 - dx * t, y - y0 - dy * t, r0 + dr * t
                    d = sqrt(ex * ex + ey * ey) - r
                    if d < best:
                        best, nx, ny = d, ex / r, ey / r
                if best >= soft or (where and not where(x, y)):
                    continue
                cover = min(1, (soft - best) / (2 * soft)) * alpha
                if lit:
                    out = nx * nx + ny * ny
                    light = nx * LIGHT[0] + ny * LIGHT[1] + sqrt(max(0, 1 - out)) * LIGHT[2]
                    dark = 1 - smooth(-0.02, 0.38, light)
                    glow = 0.13 * smooth(0.72, 0.98, light)
                    c = [v * (1 - dark * (1 - s)) + (255 - v) * glow for v, s in zip(color, SHADOW_TINT)]
                else:
                    c = color
                if line:
                    inside = min(1, max(0, -best - line + 0.5))
                    c = [e + (v - e) * inside for e, v in zip(edge, c)]
                self.blend(i, j, c, cover)
