#!/usr/bin/env python3
"""Generate crisp, anti-aliased PNG extension icons (16, 32, 48, 128px) using only stdlib."""
import math
import os
import struct
import zlib

SIZES = [16, 32, 48, 128]
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "icons")

BG_COLOR = (25, 25, 24)      # #191918 warm charcoal
FG_COLOR = (247, 246, 243)   # #F7F6F3 warm bone


def sd_rounded_box(px, py, bx, by, r):
    qx = abs(px) - bx + r
    qy = abs(py) - by + r
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def sd_segment(px, py, ax, ay, bx, by):
    pax, pay = px - ax, py - ay
    bax, bay = bx - ax, by - ay
    h = max(0.0, min(1.0, (pax * bax + pay * bay) / (bax * bax + bay * bay)))
    return math.hypot(pax - bax * h, pay - bay * h)


def render_icon(size):
    samples = 4
    inv_samples = 1.0 / (samples * samples)
    raw = bytearray()

    for y in range(size):
        raw.append(0)  # PNG filter type 0 (None)
        for x in range(size):
            r_acc = g_acc = b_acc = a_acc = 0.0
            for sy in range(samples):
                for sx in range(samples):
                    # Normalize to [0, 128] coordinate space
                    u = ((x + (sx + 0.5) / samples) / size) * 128.0
                    v = ((y + (sy + 0.5) / samples) / size) * 128.0

                    # Centered coords
                    cx, cy = u - 64.0, v - 64.0

                    # Rounded square background: half-extent 56, radius 28
                    d_bg = sd_rounded_box(cx, cy, 56.0, 56.0, 28.0)
                    if d_bg > 0.0:
                        continue  # Transparent outside

                    # Outer ring: radius 34, stroke width 7 (half-width 3.5; slightly thicker at 16px)
                    stroke_half = 4.5 if size <= 16 else 3.6
                    d_ring = abs(math.hypot(cx, cy) - 34.0) - stroke_half

                    # Clock/focus hands: (64, 42) -> (64, 64) -> (79, 73)
                    d_hand1 = sd_segment(u, v, 64.0, 42.0, 64.0, 64.0) - stroke_half
                    d_hand2 = sd_segment(u, v, 64.0, 64.0, 79.0, 73.0) - stroke_half
                    d_dot = math.hypot(cx, cy) - (stroke_half + 1.0)

                    d_fg = min(d_ring, d_hand1, d_hand2, d_dot)

                    if d_fg <= 0.0:
                        r_acc += FG_COLOR[0]
                        g_acc += FG_COLOR[1]
                        b_acc += FG_COLOR[2]
                    else:
                        r_acc += BG_COLOR[0]
                        g_acc += BG_COLOR[1]
                        b_acc += BG_COLOR[2]
                    a_acc += 255.0

            a_val = a_acc * inv_samples
            if a_val > 0.0:
                # Un-premultiply RGB by sample alpha coverage
                cov = a_acc / 255.0
                r_val = int(round(r_acc / cov))
                g_val = int(round(g_acc / cov))
                b_val = int(round(b_acc / cov))
                a_int = int(round(a_val))
            else:
                r_val = g_val = b_val = a_int = 0

            raw.extend((r_val, g_val, b_val, a_int))

    return bytes(raw)


def write_png(path, width, height, raw_data):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    idat = zlib.compress(raw_data, level=9)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for size in SIZES:
        raw = render_icon(size)
        out_path = os.path.join(OUT_DIR, f"icon-{size}.png")
        write_png(out_path, size, size, raw)
        print(f"Generated {out_path}")


if __name__ == "__main__":
    main()
