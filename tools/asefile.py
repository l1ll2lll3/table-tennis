"""Minimal reader/writer for .aseprite files (RGBA) plus a PNG writer. Stdlib only.

Format: https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md
"""
import struct
import zlib


def _string(s):
    b = s.encode("utf-8")
    return struct.pack("<H", len(b)) + b


def _chunk(kind, data):
    return struct.pack("<IH", len(data) + 6, kind) + data


def write_ase(path, w, h, layers, frames, durations, tags):
    """frames[f][l] is a w*h*4 RGBA bytearray; tags are (name, first, last)."""
    # The palette is only a convenience in Aseprite: the first 255 colors will do.
    colors = set()
    for frame in frames:
        for px in frame:
            for i in range(0, len(px), 4):
                if px[i + 3] == 255:
                    colors.add(bytes(px[i:i + 4]))
            if len(colors) > 255:
                break
        if len(colors) > 255:
            break
    colors = [b"\0\0\0\0"] + sorted(colors)[:255]

    body = b""
    for f, frame in enumerate(frames):
        chunks = []
        if f == 0:
            chunks.append(_chunk(0x2007, struct.pack("<HHI8x", 1, 0, 0)))
            pal = struct.pack("<III8x", len(colors), 0, len(colors) - 1)
            pal += b"".join(struct.pack("<H", 0) + c for c in colors)
            chunks.append(_chunk(0x2019, pal))
            for name in layers:
                chunks.append(_chunk(0x2004, struct.pack(
                    "<HHHHHHB3x", 3, 0, 0, 0, 0, 0, 255) + _string(name)))
            if tags:
                t = struct.pack("<H8x", len(tags))
                for name, a, b in tags:
                    t += struct.pack("<HHBH6x3Bx", a, b, 0, 0, 90, 160, 230) + _string(name)
                chunks.append(_chunk(0x2018, t))
        for l, px in enumerate(frame):
            chunks.append(_chunk(0x2005, struct.pack(
                "<HhhBHh5xHH", l, 0, 0, 255, 2, 0, w, h) + zlib.compress(bytes(px), 9)))
        data = b"".join(chunks)
        body += struct.pack("<IHHH2xI", len(data) + 16, 0xF1FA,
                            len(chunks), durations[f], len(chunks)) + data

    header = struct.pack("<IHHHHHIHIIB3xHBBhhHH84x", len(body) + 128, 0xA5E0, len(frames),
                         w, h, 32, 1, 100, 0, 0, 0, len(colors), 1, 1, 0, 0, 16, 16)
    assert len(header) == 128
    with open(path, "wb") as fh:
        fh.write(header + body)


def read_ase(path):
    """Return (w, h, [(flattened RGBA bytearray, duration)], [(name, from, to, direction)])."""
    with open(path, "rb") as fh:
        d = fh.read()
    _, magic, nframes, w, h, depth, flags = struct.unpack_from("<IHHHHHI", d, 0)
    if magic != 0xA5E0:
        raise ValueError(f"{path}: not an Aseprite file")
    if depth != 32:
        raise ValueError(f"{path}: switch to Sprite > Color Mode > RGB Color first")

    layers, frames, tags, cels = [], [], [], {}
    visible_at = {}
    pos = 128
    for f in range(nframes):
        size, _, old, duration, new = struct.unpack_from("<IHHH2xI", d, pos)
        p = pos + 16
        for _ in range(new or old):
            csize, kind = struct.unpack_from("<IH", d, p)
            q = p + 6
            if kind == 0x2004:
                lflags, ltype, level, _, _, blend, opacity = struct.unpack_from("<HHHHHHB", d, q)
                visible = bool(lflags & 1) and (level == 0 or visible_at.get(level - 1, True))
                visible_at[level] = visible
                if ltype == 2:
                    raise ValueError(f"{path}: tilemap layers are not supported")
                if visible and blend != 0:
                    raise ValueError(f"{path}: only the Normal blend mode is supported")
                layers.append((visible, opacity if flags & 1 else 255))
            elif kind == 0x2005:
                layer, x, y, opacity, ctype, z = struct.unpack_from("<HhhBHh", d, q)
                q += 16
                if ctype == 1:
                    link, = struct.unpack_from("<H", d, q)
                    cels[f, layer] = cels[link, layer]
                elif ctype in (0, 2):
                    cw, ch = struct.unpack_from("<HH", d, q)
                    raw = d[q + 4:p + csize]
                    if ctype == 2:
                        raw = zlib.decompress(raw)
                    cels[f, layer] = (x, y, cw, ch, opacity, z, raw)
            elif kind == 0x2018:
                n, = struct.unpack_from("<H", d, q)
                q += 10
                for _ in range(n):
                    a, b, direction = struct.unpack_from("<HHB", d, q)
                    ln, = struct.unpack_from("<H", d, q + 17)
                    tags.append((d[q + 19:q + 19 + ln].decode("utf-8"), a, b, direction))
                    q += 19 + ln
            p += csize
        frames.append(duration)
        pos += size

    out = []
    for f, duration in enumerate(frames):
        img = bytearray(w * h * 4)
        order = sorted((l + cels[f, l][5], cels[f, l][5], l)
                       for l in range(len(layers)) if (f, l) in cels and layers[l][0])
        for _, _, l in order:
            x, y, cw, ch, opacity, _, raw = cels[f, l]
            alpha = opacity * layers[l][1] / 65025
            for cy in range(max(0, -y), min(ch, h - y)):
                if not any(raw[cy * cw * 4:(cy + 1) * cw * 4]):
                    continue  # nothing drawn in this row
                for cx in range(max(0, -x), min(cw, w - x)):
                    s = (cy * cw + cx) * 4
                    if not raw[s + 3]:
                        continue
                    sa = raw[s + 3] * alpha / 255
                    if sa <= 0:
                        continue
                    t = ((y + cy) * w + x + cx) * 4
                    if sa == 1 or not img[t + 3]:
                        img[t:t + 3] = raw[s:s + 3]
                        img[t + 3] = round(sa * 255)
                        continue
                    da = img[t + 3] / 255
                    oa = sa + da * (1 - sa)
                    for k in range(3):
                        img[t + k] = round((raw[s + k] * sa + img[t + k] * da * (1 - sa)) / oa)
                    img[t + 3] = round(oa * 255)
        out.append((img, duration))
    return w, h, out, tags


def write_png(path, w, h, rgba):
    def part(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data)))
    rows = b"".join(b"\0" + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n"
                 + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                 + part(b"IDAT", zlib.compress(rows, 9)) + part(b"IEND", b""))
