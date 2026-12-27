#!/usr/bin/env python3
"""
Build the lucky draw machine sprite sheets from the generated video (a pink capsule machine on
white: the knob turns, a gold capsule drops out and rolls to the right).

Writes to app/assets/alumni-lab/ui/:
  gacha-turn.png        idle frame, then the knob-turn loop that plays while a draw is pending
  gacha-drop-{s,a,b}.png the capsule dropping out, gold for S, repainted purple for A, blue for B

Each sheet is one row of FRAME_W x FRAME_H frames. The video itself is not committed. Extract
frames at 12 fps first (any tool; f000.png, f001.png, ...), then run from dali-api/:

    python3 scripts/prep-gacha-art.py path/to/frames
"""
import colorsys
import pathlib
import sys
from collections import deque

from PIL import Image

FRAMES = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'frames')
OUT = pathlib.Path('app/assets/alumni-lab/ui')

CROP = (200, 40, 760, 960)
FRAME_W, FRAME_H = 280, 460

IDLE = 0
TURN = [12, 13, 14, 15, 16, 17]
DROP = list(range(18, 55))

# The video flashes a capsule in the chute at frames 15 and 16, then takes it back.
CHUTE = (340, 730, 620, 880)
CHUTE_CLEAN = 14

# Below the globe only, so the capsules inside it keep their colors.
BALL_TOP = 700
GOLD = (0.126, 0.883, 0.704)
TINTS = {'s': None, 'a': (0.811, 0.561, 0.629), 'b': (0.603, 0.678, 0.71)}

# The globe's glass is as pale as the backdrop and the flood reaches it through the outline's antialiasing.
GLASS = (232, 150, 722, 490)


def load(i):
    return Image.open(FRAMES / f'f{i:03d}.png').convert('RGB')


def key_out_white(im):
    """Flood the white backdrop from the edges; light greys it reaches (shadow, edge antialias) become black at matching alpha."""
    w, h = im.size
    src = im.load()
    out = Image.new('RGBA', im.size)
    dst = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = src[x, y]
            dst[x, y] = (r, g, b, 255)
    seen = bytearray(w * h)
    gx0, gy0, gx1, gy1 = (GLASS[0] - CROP[0], GLASS[1] - CROP[1], GLASS[2] - CROP[0], GLASS[3] - CROP[1])
    for y in range(max(0, gy0), min(h, gy1)):
        for x in range(max(0, gx0), min(w, gx1)):
            seen[y * w + x] = 1
    queue = deque()
    for x in range(w):
        queue.extend(((x, 0), (x, h - 1)))
    for y in range(h):
        queue.extend(((0, y), (w - 1, y)))
    while queue:
        x, y = queue.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        r, g, b = src[x, y]
        if max(r, g, b) - min(r, g, b) > 30 or max(r, g, b) < 40:
            continue
        lum = (r + g + b) / 3
        dst[x, y] = (0, 0, 0, max(0, min(255, round((250 - lum) * 1.05))))
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                queue.append((nx, ny))
    return out


def tint_capsule(im, tint):
    if tint is None:
        return im
    th, ts, tv = tint
    gh, gs, gv = GOLD
    px = im.load()
    w, h = im.size
    for y in range(BALL_TOP, h):
        for x in range(w):
            r, g, b = px[x, y]
            hue, sat, val = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if not (0.04 < hue < 0.22 and sat > 0.2):
                continue
            nh = (th + hue - gh) % 1
            ns = min(1, sat * ts / gs)
            nv = min(1, val * tv / gv)
            nr, ng, nb = colorsys.hsv_to_rgb(nh, ns, nv)
            px[x, y] = (round(nr * 255), round(ng * 255), round(nb * 255))
    return im


def frame(i, tint=None):
    im = load(i)
    if i in (15, 16):
        im.paste(load(CHUTE_CLEAN).crop(CHUTE), CHUTE[:2])
    im = tint_capsule(im, tint)
    im = key_out_white(im.crop(CROP))
    return im.resize((FRAME_W, FRAME_H), Image.LANCZOS)


def sheet(indices, tint=None):
    out = Image.new('RGBA', (FRAME_W * len(indices), FRAME_H))
    for n, i in enumerate(indices):
        out.paste(frame(i, tint), (n * FRAME_W, 0))
    return out


def save(im, name):
    path = OUT / name
    im.quantize(colors=255, method=Image.Quantize.FASTOCTREE).save(path, optimize=True)
    print(path, im.size, path.stat().st_size // 1024, 'KB')


save(sheet([IDLE] + TURN), 'gacha-turn.png')
for rank, tint in TINTS.items():
    save(sheet(DROP, tint), f'gacha-drop-{rank}.png')
