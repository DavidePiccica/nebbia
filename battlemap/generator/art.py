# -*- coding: utf-8 -*-
"""
Nebbia — motore grafico delle battlemap.

Disegno vettoriale su tela 2x (poi ridotta) + texture procedurali + luci.
Nessuna dipendenza oltre Pillow e numpy.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SQ = 70          # pixel per casella nell'immagine finale
SS = 2           # supersampling del disegno vettoriale

INK = (27, 21, 16, 255)
INK_SOFT = (45, 36, 27, 255)

WOOD = (103, 72, 48, 255)
WOOD_L = (139, 101, 66, 255)
WOOD_D = (58, 38, 25, 255)

STONE = (111, 104, 92, 255)
STONE_L = (139, 131, 117, 255)
STONE_D = (73, 68, 60, 255)

IRON = (56, 53, 48, 255)
IRON_L = (88, 84, 76, 255)
BRASS = (173, 137, 76, 255)
BRASS_L = (214, 180, 116, 255)

CREAM = (199, 185, 159, 255)
PAPER = (210, 197, 172, 255)
FABRIC_RED = (97, 46, 40, 255)
FABRIC_RED_D = (69, 31, 27, 255)
FABRIC_GREEN = (56, 69, 51, 255)
FABRIC_BLUE = (51, 63, 76, 255)
FABRIC_GOLD = (142, 112, 63, 255)
WATER = (50, 66, 70, 255)
BLOOD = (83, 22, 19, 210)


def P(v: float) -> int:
    return int(round(v * SS))


def jitter(col, rng: random.Random, amt: int = 9):
    r, g, b = col[:3]
    a = col[3] if len(col) > 3 else 255
    return (
        max(0, min(255, r + rng.randint(-amt, amt))),
        max(0, min(255, g + rng.randint(-amt, amt))),
        max(0, min(255, b + rng.randint(-amt, amt))),
        a,
    )


def mix(a, b, t: float):
    n = min(len(a), len(b))
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(n))


@dataclass
class R:
    x: float
    y: float
    w: float
    h: float

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2

    @property
    def right(self) -> float:
        return self.x + self.w

    @property
    def bottom(self) -> float:
        return self.y + self.h

    def inset(self, d: float) -> "R":
        return R(self.x + d, self.y + d, max(1, self.w - 2 * d), max(1, self.h - 2 * d))

    def intersects(self, o: "R", pad: float = 0.0) -> bool:
        return not (
            self.right + pad <= o.x or o.right + pad <= self.x
            or self.bottom + pad <= o.y or o.bottom + pad <= self.y
        )


class Pen:
    """Disegno in pixel 'finali' su una tela 2x."""

    def __init__(self, draw: ImageDraw.ImageDraw):
        self.d = draw

    def rect(self, x, y, w, h, fill=None, outline=None, width=1.1, r=0.0):
        box = [P(x), P(y), P(x + w), P(y + h)]
        wd = max(1, int(round(width * SS)))
        if r > 0:
            self.d.rounded_rectangle(box, radius=P(r), fill=fill, outline=outline, width=wd)
        else:
            self.d.rectangle(box, fill=fill, outline=outline, width=wd)

    def ellipse(self, cx, cy, rx, ry, fill=None, outline=None, width=1.1):
        self.d.ellipse(
            [P(cx - rx), P(cy - ry), P(cx + rx), P(cy + ry)],
            fill=fill, outline=outline, width=max(1, int(round(width * SS))),
        )

    def line(self, pts, fill, width=1.2):
        self.d.line([(P(x), P(y)) for x, y in pts], fill=fill,
                    width=max(1, int(round(width * SS))), joint="curve")

    def poly(self, pts, fill=None, outline=None, width=1.1):
        self.d.polygon([(P(x), P(y)) for x, y in pts], fill=fill, outline=outline,
                       width=max(1, int(round(width * SS))))

    def arc(self, cx, cy, rx, ry, start, end, fill, width=1.1):
        self.d.arc(
            [P(cx - rx), P(cy - ry), P(cx + rx), P(cy + ry)],
            start=start, end=end, fill=fill, width=max(1, int(round(width * SS))),
        )

    def dot(self, cx, cy, r, fill):
        self.ellipse(cx, cy, r, r, fill=fill)


# --------------------------------------------------------------------------- #
#  Texture procedurali                                                       #
# --------------------------------------------------------------------------- #
def fbm(w: int, h: int, seed: int, scale: int = 64, octaves: int = 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    total = 0.0
    for _ in range(octaves):
        sw = max(2, int(w / scale))
        sh = max(2, int(h / scale))
        grid = rng.random((sh, sw)).astype(np.float32)
        layer = Image.fromarray((grid * 255).astype(np.uint8), "L").resize((w, h), Image.BICUBIC)
        out += np.asarray(layer, dtype=np.float32) / 255.0 * amp
        total += amp
        amp *= 0.52
        scale = max(2, scale // 2)
    return out / max(0.001, total)


def texture(w: int, h: int, base, amp: float, seed: int, fine: float = 5.0) -> Image.Image:
    n = fbm(w, h, seed, scale=max(8, min(w, h) // 12), octaves=4)
    rng = np.random.default_rng(seed + 17)
    arr = np.asarray(base, dtype=np.float32)[None, None, :3].repeat(h, 0).repeat(w, 1)
    arr *= (1.0 + (n[..., None] - 0.5) * amp)
    if fine:
        arr += rng.normal(0, fine, (h, w, 1))
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def brick_texture(w: int, h: int, seed: int, base=(88, 56, 43), mortar=(52, 40, 33)) -> Image.Image:
    img = texture(w, h, base, 0.28, seed, fine=4)
    d = ImageDraw.Draw(img)
    rng = random.Random(seed)
    bh = 13
    bw = 30
    for row, y in enumerate(range(-bh, h + bh, bh)):
        off = (bw // 2) if row % 2 else 0
        for x in range(-bw, w + bw, bw):
            xx = x + off + rng.randint(-1, 1)
            d.rectangle([xx, y, xx + bw - 2, y + bh - 2],
                        fill=jitter(base, rng, 12), outline=mortar)
    return img


def cobble_image(w: int, h: int, seed: int) -> Image.Image:
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h), (41, 36, 30))
    d = ImageDraw.Draw(img)
    row_h = 24
    row = 0
    for y in range(-row_h, h + row_h, row_h):
        x = -30 + (18 if row % 2 else 0)
        while x < w + 30:
            sw = rng.randint(30, 54)
            sh = row_h - rng.randint(2, 5)
            col = jitter((63, 57, 48), rng, 11)
            d.rounded_rectangle([x, y, x + sw, y + sh], radius=6, fill=col)
            d.line([(x + 5, y + 3), (x + sw - 5, y + 3)], fill=(84, 76, 64), width=1)
            x += sw + rng.randint(3, 7)
        y += row_h
        row += 1
    return img


def grass_image(w: int, h: int, seed: int) -> Image.Image:
    rng = random.Random(seed)
    img = texture(w, h, (42, 52, 36), 0.45, seed, fine=7)
    d = ImageDraw.Draw(img)
    for _ in range(w * h // 550):
        x = rng.randint(0, w - 1)
        y = rng.randint(0, h - 1)
        c = jitter((60, 73, 47), rng, 15)
        d.line([(x, y), (x + rng.randint(-2, 2), y - rng.randint(2, 6))], fill=c, width=1)
    return img


def rock_image(w: int, h: int, seed: int) -> Image.Image:
    rng = random.Random(seed)
    img = texture(w, h, (45, 42, 38), 0.5, seed, fine=8)
    d = ImageDraw.Draw(img)
    for _ in range(w * h // 5000):
        x = rng.randint(0, w - 10)
        y = rng.randint(0, h - 10)
        pts = [(x, y)]
        for _ in range(rng.randint(2, 5)):
            x += rng.randint(-22, 22)
            y += rng.randint(-16, 16)
            pts.append((x, y))
        d.line(pts, fill=(30, 28, 25), width=1)
    return img


def gravel_image(w: int, h: int, seed: int) -> Image.Image:
    rng = random.Random(seed)
    img = texture(w, h, (68, 62, 53), 0.28, seed, fine=7)
    d = ImageDraw.Draw(img)
    for _ in range(w * h // 160):
        x = rng.randint(0, w - 2)
        y = rng.randint(0, h - 2)
        r = rng.randint(1, 3)
        d.ellipse([x, y, x + r, y + r], fill=jitter((91, 84, 72), rng, 14))
    return img


# --------------------------------------------------------------------------- #
#  Pavimenti                                                                  #
# --------------------------------------------------------------------------- #
def wood_floor(p: Pen, r: R, rng: random.Random, base=WOOD, vertical=False):
    p.rect(r.x, r.y, r.w, r.h, fill=base)
    plank = 20
    seam = mix(base, WOOD_D, 0.55)
    if vertical:
        x = r.x
        while x < r.right:
            y = r.y - rng.randint(0, 140)
            while y < r.bottom:
                ln = rng.randint(210, 430)
                col = jitter(base, rng, 4)
                p.rect(x, y, min(plank, r.right - x), min(ln, r.bottom - y),
                       fill=col, outline=seam, width=0.55)
                gx = x + plank * 0.55
                p.line([(gx, y + 10), (gx, min(y + ln, r.bottom) - 10)],
                       fill=jitter(WOOD_L, rng, 3), width=0.45)
                if rng.random() < 0.06:
                    p.ellipse(x + plank / 2, y + rng.randint(20, 60), 2.0, 1.3,
                              fill=seam)
                y += ln
            x += plank
        return
    y = r.y
    while y < r.bottom:
        x = r.x - rng.randint(0, 180)
        while x < r.right:
            ln = rng.randint(210, 430)
            col = jitter(base, rng, 4)
            p.rect(x, y, min(ln, r.right - x), min(plank, r.bottom - y),
                   fill=col, outline=seam, width=0.55)
            gy = y + plank * 0.55
            p.line([(x + 12, gy), (min(x + ln, r.right) - 12, gy)],
                   fill=jitter(WOOD_L, rng, 3), width=0.45)
            if rng.random() < 0.06:
                p.ellipse(x + rng.randint(30, max(31, min(ln, r.right - x) - 30)),
                          y + plank / 2, 2.1, 1.3, fill=seam)
            x += ln
        y += plank


def stone_floor(p: Pen, r: R, rng: random.Random, base=STONE):
    p.rect(r.x, r.y, r.w, r.h, fill=base)
    rh = 38
    row = 0
    y = r.y
    while y < r.bottom:
        x = r.x - (26 if row % 2 else 0)
        while x < r.right:
            sw = rng.randint(56, 104)
            col = jitter(base, rng, 8)
            p.rect(x, y, min(sw, r.right - x), min(rh - 3, r.bottom - y),
                   fill=col, outline=STONE_D, width=0.9, r=1.5)
            p.line([(x + 4, y + 3), (min(x + sw, r.right) - 4, y + 3)],
                   fill=STONE_L, width=0.5)
            if rng.random() < 0.10:
                sx = x + rng.randint(8, max(9, sw - 8))
                p.line([(sx, y + 5), (sx + rng.randint(-8, 8), y + rh - 8)],
                       fill=STONE_D, width=0.6)
            x += sw
        y += rh
        row += 1


def tile_floor(p: Pen, r: R, rng: random.Random, a=(178, 168, 145), b=(50, 48, 43),
               size=35.0, diamond=False):
    p.rect(r.x, r.y, r.w, r.h, fill=mix(a, b, 0.35))
    yy = r.y
    row = 0
    while yy < r.bottom:
        xx = r.x - (size if row % 2 else 0)
        while xx < r.right:
            col = a if (row + int((xx - r.x) // size)) % 2 == 0 else b
            col = jitter(col, rng, 5)
            p.rect(xx, yy, min(size, r.right - xx), min(size, r.bottom - yy),
                   fill=col, outline=(32, 30, 27, 255), width=0.6)
            if diamond and rng.random() < 0.5:
                p.line([(xx + size / 2, yy + 5), (xx + size - 5, yy + size / 2),
                        (xx + size / 2, yy + size - 5), (xx + 5, yy + size / 2),
                        (xx + size / 2, yy + 5)], fill=(28, 27, 24, 160), width=0.5)
            xx += size
        yy += size
        row += 1


def marble_floor(p: Pen, r: R, rng: random.Random, base=(178, 170, 152)):
    p.rect(r.x, r.y, r.w, r.h, fill=base)
    slab = 105
    for y in range(int(r.y), int(r.bottom), slab):
        for x in range(int(r.x), int(r.right), slab):
            p.rect(x, y, min(slab, r.right - x), min(slab, r.bottom - y),
                   fill=jitter(base, rng, 6), outline=(138, 131, 116, 255), width=1.1)
            for _ in range(rng.randint(1, 3)):
                sx = x + rng.randint(4, max(5, slab - 8))
                sy = y + rng.randint(4, max(5, slab - 8))
                pts = [(sx, sy)]
                for _ in range(rng.randint(2, 4)):
                    sx += rng.randint(-28, 28)
                    sy += rng.randint(-22, 22)
                    pts.append((sx, sy))
                p.line(pts, fill=(126, 119, 106, 90), width=0.7)


def brick_floor(p: Pen, r: R, rng: random.Random, base=(104, 70, 52)):
    p.rect(r.x, r.y, r.w, r.h, fill=(61, 47, 38, 255))
    bh = 16
    bw = 34
    row = 0
    y = r.y
    while y < r.bottom:
        x = r.x - (bw // 2 if row % 2 else 0)
        while x < r.right:
            p.rect(x, y, min(bw - 3, r.right - x), min(bh - 3, r.bottom - y),
                   fill=jitter(base, rng, 10), outline=(56, 42, 33, 255), width=0.6)
            x += bw
        y += bh
        row += 1


def dirt_floor(p: Pen, r: R, rng: random.Random, base=(78, 63, 48)):
    p.rect(r.x, r.y, r.w, r.h, fill=base)
    for _ in range(int(r.w * r.h / 5000)):
        x = r.x + rng.random() * r.w
        y = r.y + rng.random() * r.h
        p.ellipse(x, y, rng.randint(2, 7), rng.randint(1, 4),
                  fill=jitter(base, rng, 12))


# --------------------------------------------------------------------------- #
#  Arredi e oggetti                                                           #
# --------------------------------------------------------------------------- #
def rug(p: Pen, r: R, rng: random.Random, base=FABRIC_RED, border=FABRIC_GOLD, fringe=True):
    p.rect(r.x, r.y, r.w, r.h, fill=base, outline=border, width=2.2, r=2)
    p.rect(r.x + 9, r.y + 9, r.w - 18, r.h - 18, outline=border, width=1.2, r=1)
    step = 34
    if r.w > 90 and r.h > 70:
        for i in range(int(r.x + 24), int(r.right - 20), step):
            p.line([(i, r.y + r.h / 2), (i + step / 2, r.y + 20),
                    (i + step, r.y + r.h / 2), (i + step / 2, r.bottom - 20), (i, r.y + r.h / 2)],
                   fill=mix(border, base, 0.45), width=0.7)
    if fringe:
        for x in range(int(r.x) + 4, int(r.right) - 2, 7):
            p.line([(x, r.y - 4), (x, r.y + 2)], fill=CREAM, width=0.6)
            p.line([(x, r.bottom - 2), (x, r.bottom + 4)], fill=CREAM, width=0.6)


def round_table(p: Pen, cx, cy, rad, rng: random.Random, chairs=8, cloth=False):
    p.ellipse(cx + 3, cy + 4, rad, rad, fill=(20, 16, 12, 80))
    p.ellipse(cx, cy, rad, rad, fill=WOOD_D, outline=INK, width=1.6)
    p.ellipse(cx, cy, rad * 0.93, rad * 0.93,
              fill=mix(WOOD, WOOD_L, 0.35) if not cloth else FABRIC_GREEN,
              outline=mix(WOOD_L, CREAM, 0.15), width=1.0)
    p.ellipse(cx, cy, rad * 0.72, rad * 0.72, outline=mix(WOOD_L, WOOD_D, 0.35), width=0.6)
    p.ellipse(cx, cy, rad * 0.35, rad * 0.35, outline=mix(WOOD_L, WOOD_D, 0.35), width=0.5)
    p.arc(cx, cy, rad * 0.82, rad * 0.82, 18, 162, mix(WOOD_L, CREAM, 0.22), width=0.6)
    for _ in range(4):
        a = rng.random() * math.tau
        rr = rng.random() * rad * 0.55
        p.rect(cx + math.cos(a) * rr - 5, cy + math.sin(a) * rr - 4, 10, 8,
               fill=PAPER, outline=(120, 106, 84, 255), width=0.4, r=0.5)
    p.dot(cx, cy, rad * 0.10, BRASS)
    p.dot(cx, cy, rad * 0.045, (255, 214, 140, 255))
    if chairs:
        for i in range(chairs):
            a = (i / chairs) * math.tau + 0.18
            chair(p, cx + math.cos(a) * (rad + 24), cy + math.sin(a) * (rad + 24), a,
                  FABRIC_RED)


def table(p: Pen, r: R, rng: random.Random, cloth=False, items=True):
    p.rect(r.x + 3, r.y + 4, r.w, r.h, fill=(18, 14, 10, 70), r=2)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.4, r=2)
    inner = r.inset(3)
    p.rect(inner.x, inner.y, inner.w, inner.h, fill=FABRIC_GREEN if cloth else WOOD,
           outline=WOOD_L, width=0.8, r=1)
    for i in range(2):
        gy = inner.y + inner.h * (0.3 + i * 0.3)
        p.line([(inner.x + 5, gy), (inner.right - 5, gy)], fill=mix(WOOD_L, WOOD_D, 0.4), width=0.5)
    if items:
        for _ in range(rng.randint(1, 3)):
            px = inner.x + rng.uniform(8, max(9, inner.w - 22))
            py = inner.y + rng.uniform(6, max(7, inner.h - 18))
            p.rect(px, py, 13, 10, fill=PAPER, outline=(122, 107, 84, 255), width=0.4, r=0.5)
        if rng.random() < 0.6:
            candle(p, inner.cx + rng.uniform(-inner.w / 3, inner.w / 3),
                   inner.cy + rng.uniform(-inner.h / 3, inner.h / 3), rng, light=False)


def chair(p: Pen, cx, cy, angle, fabric=WOOD):
    s = 31
    p.rect(cx - s / 2 + 2, cy - s / 2 + 3, s, s, fill=(18, 14, 10, 55), r=2)
    p.rect(cx - s / 2, cy - s / 2, s, s, fill=WOOD_D, outline=INK, width=1.0, r=2)
    p.rect(cx - s / 2 + 4, cy - s / 2 + 4, s - 8, s - 8,
           fill=mix(fabric, WOOD, 0.28), outline=mix(fabric, INK, 0.35), width=0.5, r=1)
    bx = cx + math.cos(angle) * (s * 0.53)
    by = cy + math.sin(angle) * (s * 0.53)
    dx = -math.sin(angle) * (s * 0.47)
    dy = math.cos(angle) * (s * 0.47)
    p.line([(bx - dx, by - dy), (bx + dx, by + dy)], fill=WOOD_D, width=4.2)
    p.line([(bx - dx * 0.86, by - dy * 0.86), (bx + dx * 0.86, by + dy * 0.86)],
           fill=WOOD_L, width=0.8)


def bed(p: Pen, r: R, rng: random.Random, quilt=FABRIC_RED):
    p.rect(r.x + 3, r.y + 4, r.w, r.h, fill=(18, 14, 10, 70), r=2)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.4, r=2)
    inner = r.inset(5)
    p.rect(inner.x, inner.y, inner.w, inner.h, fill=CREAM, r=1)
    qh = inner.h * 0.62
    p.rect(inner.x, inner.y + inner.h - qh, inner.w, qh, fill=quilt,
           outline=mix(quilt, INK, 0.4), width=0.7, r=1)
    for i in range(1, 4):
        yy = inner.y + inner.h - qh + qh * i / 4
        p.line([(inner.x + 4, yy), (inner.right - 4, yy)], fill=mix(quilt, CREAM, 0.25), width=0.6)
    pw = inner.w * 0.42
    p.rect(inner.x + 5, inner.y + 5, pw, inner.h * 0.20, fill=(224, 214, 194, 255),
           outline=(150, 139, 118, 255), width=0.6, r=3)
    p.rect(inner.right - pw - 5, inner.y + 5, pw, inner.h * 0.20, fill=(224, 214, 194, 255),
           outline=(150, 139, 118, 255), width=0.6, r=3)


def bookshelf(p: Pen, r: R, rng: random.Random, vertical=False):
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.3, r=1)
    inner = r.inset(4)
    p.rect(inner.x, inner.y, inner.w, inner.h, fill=(41, 29, 20, 255))
    rows = 4
    cols = 6 if not vertical else 3
    for row in range(rows):
        ry = inner.y + inner.h * row / rows
        for col in range(cols):
            bx = inner.x + inner.w * col / cols + 2
            bw = inner.w / cols - 4
            hh = inner.h / rows * rng.uniform(0.55, 0.82)
            colr = rng.choice([(112, 44, 36), (50, 66, 54), (55, 62, 84),
                               (120, 94, 52), (74, 58, 46), (92, 84, 68)])
            p.rect(bx, ry + inner.h / rows - hh - 2, max(2, bw), hh,
                   fill=(*colr, 255), outline=(28, 22, 16, 255), width=0.3)


def cabinet(p: Pen, r: R, rng: random.Random, tall=False):
    p.rect(r.x + 2, r.y + 3, r.w, r.h, fill=(18, 14, 10, 60), r=1)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.3, r=1)
    if tall:
        p.rect(r.x + 4, r.y + 4, r.w - 8, r.h * 0.44, fill=WOOD, outline=WOOD_L, width=0.5)
        p.rect(r.x + 4, r.y + r.h * 0.52, r.w - 8, r.h * 0.42, fill=WOOD, outline=WOOD_L, width=0.5)
        p.dot(r.cx, r.y + r.h * 0.47, 2.2, BRASS)
        p.dot(r.cx, r.y + r.h * 0.55, 2.2, BRASS)
    else:
        p.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, fill=WOOD, outline=WOOD_L, width=0.5)
        p.line([(r.cx, r.y + 6), (r.cx, r.bottom - 6)], fill=WOOD_D, width=0.7)
        p.dot(r.cx - 6, r.cy, 1.8, BRASS)
        p.dot(r.cx + 6, r.cy, 1.8, BRASS)


def desk(p: Pen, r: R, rng: random.Random):
    table(p, r, rng, items=False)
    p.rect(r.x + 10, r.y + 8, 24, 15, fill=PAPER, outline=(120, 106, 84, 255), width=0.4)
    p.rect(r.x + 15, r.y + 11, 24, 15, fill=PAPER, outline=(120, 106, 84, 255), width=0.4)
    p.dot(r.right - 18, r.y + r.h / 2, 5, BRASS)
    p.dot(r.right - 18, r.y + r.h / 2, 2.2, (255, 216, 150, 255))


def fireplace(p: Pen, r: R, rng: random.Random, stone=STONE):
    p.rect(r.x, r.y, r.w, r.h, fill=STONE_D, outline=INK, width=1.6, r=2)
    p.rect(r.x + 5, r.y + 5, r.w - 10, r.h - 8, fill=STONE, outline=STONE_L, width=0.8, r=1)
    hearth = R(r.x + r.w * 0.18, r.y + r.h * 0.20, r.w * 0.64, r.h * 0.62)
    p.rect(hearth.x, hearth.y, hearth.w, hearth.h, fill=(28, 20, 16, 255), outline=(62, 48, 38, 255), width=0.8, r=2)
    for _ in range(5):
        fx = hearth.x + rng.uniform(8, max(9, hearth.w - 16))
        fy = hearth.y + hearth.h - rng.uniform(5, 15)
        p.poly([(fx - 7, fy), (fx, fy - rng.uniform(14, 28)), (fx + 7, fy)],
               fill=(214, 92, 38, 230))
        p.poly([(fx - 3, fy), (fx, fy - rng.uniform(8, 18)), (fx + 3, fy)],
               fill=(252, 198, 92, 240))
    p.rect(r.x + 4, r.y - 3, r.w - 8, 6, fill=STONE_L, outline=INK, width=0.6)


def stove(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=IRON, outline=INK, width=1.4, r=2)
    p.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, fill=(44, 42, 38, 255), outline=IRON_L, width=0.5)
    for i in range(2):
        p.ellipse(r.x + r.w * (0.3 + i * 0.4), r.y + r.h * 0.42,
                  r.w * 0.10, r.h * 0.10, fill=(20, 18, 16, 255), outline=(120, 74, 42, 255), width=0.7)
    p.rect(r.x + 5, r.bottom - 10, r.w - 10, 5, fill=(32, 30, 27, 255))


def counter(p: Pen, r: R, rng: random.Random, vertical=False):
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.2, r=1)
    p.rect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, fill=(80, 64, 48, 255), outline=WOOD_L, width=0.5, r=1)
    if vertical:
        for i in range(2):
            p.line([(r.x + 6, r.y + r.h * (0.33 + i * 0.33)), (r.right - 6, r.y + r.h * (0.33 + i * 0.33))],
                   fill=WOOD_D, width=0.5)
    else:
        for i in range(2):
            p.line([(r.x + r.w * (0.33 + i * 0.33), r.y + 6), (r.x + r.w * (0.33 + i * 0.33), r.bottom - 6)],
                   fill=WOOD_D, width=0.5)


def sink(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=STONE, outline=INK, width=1.2, r=1)
    p.ellipse(r.cx, r.cy, r.w * 0.32, r.h * 0.30, fill=(56, 66, 66, 255),
              outline=(166, 158, 142, 255), width=0.8)
    p.ellipse(r.cx, r.cy, r.w * 0.20, r.h * 0.18, fill=(37, 45, 47, 255))
    p.line([(r.cx, r.y + 4), (r.cx, r.y + r.h * 0.3)], fill=IRON_L, width=2.0)
    p.arc(r.cx, r.y + r.h * 0.28, r.w * 0.12, r.h * 0.12, 0, 180, IRON_L, width=1.2)


def bathtub(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=(226, 218, 200, 255), outline=INK, width=1.4, r=r.w * 0.3)
    inner = r.inset(6)
    p.rect(inner.x, inner.y, inner.w, inner.h, fill=(58, 82, 88, 255), outline=(190, 204, 198, 255),
           width=0.8, r=r.w * 0.24)
    p.ellipse(inner.cx - inner.w * 0.2, inner.cy - inner.h * 0.2, inner.w * 0.12, inner.h * 0.05,
              fill=(132, 162, 164, 120))
    p.line([(r.x + 4, r.y + 4), (r.right - 4, r.y + 4)], fill=(245, 240, 226, 255), width=1.0)


def crate(p: Pen, r: R, rng: random.Random, size=None):
    p.rect(r.x + 2, r.y + 3, r.w, r.h, fill=(18, 14, 10, 65), r=1)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.3, r=1)
    p.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, fill=jitter(WOOD, rng, 8),
           outline=WOOD_L, width=0.7)
    p.line([(r.x + 5, r.y + 5), (r.right - 5, r.bottom - 5)], fill=WOOD_D, width=2.0)
    p.line([(r.right - 5, r.y + 5), (r.x + 5, r.bottom - 5)], fill=WOOD_D, width=2.0)
    for x in (r.x + 5, r.right - 5):
        for y in (r.y + 5, r.bottom - 5):
            p.dot(x, y, 1.8, (44, 38, 30, 255))


def barrel(p: Pen, cx, cy, rad, rng: random.Random):
    p.ellipse(cx + 2, cy + 3, rad, rad, fill=(16, 12, 9, 70))
    p.ellipse(cx, cy, rad, rad, fill=WOOD_D, outline=INK, width=1.2)
    p.ellipse(cx, cy, rad * 0.82, rad * 0.82, fill=jitter(WOOD, rng, 8))
    p.arc(cx, cy, rad * 0.55, rad * 0.55, 0, 360, WOOD_L, width=0.6)
    p.ellipse(cx, cy, rad * 0.93, rad * 0.93, outline=IRON, width=1.4)
    p.ellipse(cx, cy, rad * 0.48, rad * 0.48, outline=IRON, width=1.0)
    for a in range(0, 360, 45):
        ar = math.radians(a)
        p.line([(cx + math.cos(ar) * rad * 0.86, cy + math.sin(ar) * rad * 0.86),
                (cx + math.cos(ar) * rad * 0.98, cy + math.sin(ar) * rad * 0.98)],
               fill=WOOD_D, width=0.7)


def sack(p: Pen, cx, cy, rad, rng: random.Random):
    p.ellipse(cx, cy + 2, rad, rad * 0.82, fill=(24, 19, 14, 60))
    p.ellipse(cx, cy, rad, rad * 0.82, fill=(146, 128, 96, 255), outline=(68, 56, 41, 255), width=1.0)
    p.ellipse(cx, cy - rad * 0.55, rad * 0.28, rad * 0.18, fill=(108, 92, 66, 255),
              outline=(68, 56, 41, 255), width=0.6)
    p.line([(cx - rad * 0.2, cy - rad * 0.5), (cx + rad * 0.2, cy - rad * 0.5)],
           fill=(76, 62, 45, 255), width=1.2)


def candle(p: Pen, cx, cy, rng: random.Random, light=True):
    p.ellipse(cx, cy, 5.0, 5.0, fill=(204, 192, 166, 255), outline=(112, 98, 76, 255), width=0.6)
    p.ellipse(cx, cy, 2.0, 2.6, fill=(255, 206, 116, 255))
    if light:
        p.ellipse(cx, cy, 9, 9, fill=(255, 196, 100, 26))


def candelabra(p: Pen, cx, cy, rng: random.Random, add_light=None):
    p.ellipse(cx, cy, 12, 12, fill=(22, 17, 12, 55))
    p.ellipse(cx, cy, 10, 10, fill=BRASS, outline=INK, width=1.0)
    p.line([(cx, cy), (cx, cy - 26)], fill=BRASS, width=2.4)
    for dx in (-14, 0, 14):
        p.line([(cx, cy - 26), (cx + dx, cy - 34)], fill=BRASS, width=1.2)
        candle(p, cx + dx, cy - 34, rng, light=False)
    if add_light:
        add_light(cx, cy - 28, 125, (1.0, 0.64, 0.32), 0.85)


def brazier(p: Pen, cx, cy, rng: random.Random, add_light=None):
    p.ellipse(cx, cy, 20, 20, fill=(20, 15, 10, 60))
    p.ellipse(cx, cy, 18, 18, fill=(48, 42, 35, 255), outline=INK, width=1.2)
    p.ellipse(cx, cy, 14, 14, fill=(29, 23, 18, 255), outline=(105, 78, 52, 255), width=0.8)
    for _ in range(5):
        fx = cx + rng.uniform(-7, 7)
        fy = cy + rng.uniform(-4, 5)
        p.poly([(fx - 4, fy), (fx, fy - rng.uniform(8, 16)), (fx + 4, fy)],
               fill=(226, 112, 44, 235))
    if add_light:
        add_light(cx, cy, 210, (1.0, 0.48, 0.20), 1.0)


def altar(p: Pen, r: R, rng: random.Random, add_light=None):
    p.rect(r.x, r.y, r.w, r.h, fill=STONE_D, outline=INK, width=1.5, r=1)
    p.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, fill=STONE, outline=STONE_L, width=0.8, r=1)
    p.rect(r.x + 8, r.y + 8, r.w - 16, r.h * 0.35, fill=FABRIC_GOLD,
           outline=(78, 57, 30, 255), width=0.7, r=1)
    p.rect(r.cx - 15, r.cy - 8, 30, 18, fill=(64, 41, 32, 255), outline=BRASS, width=1.0, r=1)
    p.line([(r.cx - 10, r.cy + 2), (r.cx + 10, r.cy + 2)], fill=PAPER, width=1.4)
    for dx in (-r.w * 0.34, r.w * 0.34):
        candle(p, r.cx + dx, r.y + 13, rng, light=False)
    if add_light:
        add_light(r.cx, r.cy - 6, 240, (1.0, 0.72, 0.38), 0.75)


def beacon(p: Pen, cx, cy, rng: random.Random, add_light=None):
    p.ellipse(cx, cy + 4, 32, 32, fill=(15, 10, 8, 80))
    p.ellipse(cx, cy + 4, 28, 28, fill=(43, 37, 30, 255), outline=INK, width=1.4)
    p.ellipse(cx, cy + 4, 22, 22, fill=BRASS, outline=(73, 54, 28, 255), width=1.0)
    p.ellipse(cx, cy + 4, 15, 15, fill=(29, 22, 16, 255))
    for a in (0, 120, 240):
        ar = math.radians(a)
        p.line([(cx + math.cos(ar) * 18, cy + 4 + math.sin(ar) * 18),
                (cx + math.cos(ar) * 30, cy + 4 + math.sin(ar) * 30)], fill=BRASS, width=2.2)
        p.dot(cx + math.cos(ar) * 32, cy + 4 + math.sin(ar) * 32, 3.0, BRASS_L)
    p.poly([(cx, cy - 34), (cx + 11, cy - 18), (cx, cy - 2), (cx - 11, cy - 18)],
           fill=(144, 106, 198, 255), outline=(216, 192, 255, 255), width=1.0)
    p.poly([(cx, cy - 28), (cx + 6, cy - 18), (cx, cy - 8), (cx - 6, cy - 18)],
           fill=(205, 180, 255, 255))
    if add_light:
        add_light(cx, cy - 18, 300, (0.62, 0.42, 0.95), 1.0)
        add_light(cx, cy - 18, 120, (0.95, 0.82, 1.0), 1.3)


def ritual_circle(p: Pen, cx, cy, rad, rng: random.Random, color=(132, 56, 44)):
    p.ellipse(cx, cy, rad, rad, outline=(*color, 210), width=2.4)
    p.ellipse(cx, cy, rad * 0.88, rad * 0.88, outline=(*color, 170), width=0.8)
    p.ellipse(cx, cy, rad * 0.55, rad * 0.55, outline=(*color, 160), width=0.7)
    pts = []
    for i in range(5):
        a = -math.pi / 2 + i * math.tau / 5
        pts.append((cx + math.cos(a) * rad * 0.55, cy + math.sin(a) * rad * 0.55))
    for i in range(5):
        p.line([pts[i], pts[(i + 2) % 5]], fill=(*color, 180), width=0.9)
    for i in range(24):
        a = i * math.tau / 24
        r1 = rad * 0.93
        r2 = rad * 0.99
        p.line([(cx + math.cos(a) * r1, cy + math.sin(a) * r1),
                (cx + math.cos(a) * r2, cy + math.sin(a) * r2)], fill=(*color, 190), width=0.8)
    for _ in range(10):
        a = rng.random() * math.tau
        rr = rad * rng.uniform(0.2, 0.5)
        p.dot(cx + math.cos(a) * rr, cy + math.sin(a) * rr, rng.uniform(1.2, 2.6), (*color, 200))


def cage(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=(17, 13, 10, 50), r=2)
    p.rect(r.x, r.y, r.w, r.h, outline=IRON, width=1.6, r=2)
    bars = max(3, int(r.w / 14))
    for i in range(1, bars):
        x = r.x + r.w * i / bars
        p.line([(x, r.y + 3), (x, r.bottom - 3)], fill=IRON_L, width=1.0)
    for i in range(1, 3):
        y = r.y + r.h * i / 3
        p.line([(r.x + 3, y), (r.right - 3, y)], fill=IRON, width=0.8)
    p.rect(r.x + 3, r.y + 3, r.w - 6, 4, fill=IRON, r=1)


def debris(p: Pen, r: R, rng: random.Random):
    for _ in range(max(4, int(r.w * r.h / 1800))):
        x = r.x + rng.random() * r.w
        y = r.y + rng.random() * r.h
        if rng.random() < 0.5:
            p.line([(x, y), (x + rng.randint(8, 24), y + rng.randint(-6, 6))],
                   fill=jitter(WOOD_D, rng, 10), width=rng.uniform(1.2, 2.8))
        else:
            p.ellipse(x, y, rng.randint(2, 5), rng.randint(2, 4),
                      fill=jitter(STONE, rng, 10), outline=STONE_D, width=0.4)


def puddle(p: Pen, cx, cy, rx, ry, rng: random.Random):
    p.ellipse(cx, cy, rx, ry, fill=(43, 55, 58, 150))
    p.ellipse(cx, cy, rx * 0.8, ry * 0.8, fill=(58, 74, 78, 120))
    for _ in range(3):
        p.line([(cx + rng.uniform(-rx * 0.5, rx * 0.2), cy + rng.uniform(-ry * 0.2, ry * 0.5)),
                (cx + rng.uniform(rx * 0.1, rx * 0.5), cy + rng.uniform(-ry * 0.4, ry * 0.1))],
               fill=(150, 166, 162, 60), width=0.9)


def blood(p: Pen, cx, cy, rx, ry, rng: random.Random):
    p.ellipse(cx, cy, rx, ry, fill=(70, 16, 14, 170))
    for _ in range(7):
        a = rng.random() * math.tau
        d = rng.uniform(0.3, 1.2)
        p.ellipse(cx + math.cos(a) * rx * d, cy + math.sin(a) * ry * d,
                  rng.uniform(1, 4), rng.uniform(1, 3), fill=(63, 14, 12, 190))


def cobweb(p: Pen, x, y, r, rng: random.Random, flip=1):
    for i in range(4):
        a = (i / 4) * (math.pi / 2)
        p.line([(x, y), (x + math.cos(a) * r * flip, y + math.sin(a) * r)], fill=(160, 156, 142, 95), width=0.5)
    for rr in (r * 0.35, r * 0.65, r * 0.9):
        p.arc(x, y, rr, rr, 0, 90, (160, 156, 142, 80), width=0.5)


def plant(p: Pen, cx, cy, rng: random.Random, size=1.0):
    p.ellipse(cx, cy + 4, 12 * size, 12 * size, fill=(17, 13, 10, 55))
    p.ellipse(cx, cy + 2, 10 * size, 9 * size, fill=(92, 64, 44, 255), outline=INK, width=0.8)
    for _ in range(7):
        a = rng.random() * math.tau
        d = rng.uniform(2, 12) * size
        p.ellipse(cx + math.cos(a) * d, cy - 8 * size + math.sin(a) * d * 0.6,
                  rng.uniform(5, 9) * size, rng.uniform(3, 5) * size,
                  fill=jitter((48, 67, 43), rng, 10), outline=(32, 46, 29, 255), width=0.4)


def bench(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=(18, 14, 10, 60), r=1)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.2, r=1)
    n = max(2, int(r.w / 34))
    for i in range(n):
        p.rect(r.x + 4 + i * (r.w - 8) / n, r.y + 4, (r.w - 8) / n - 3, r.h - 8,
               fill=jitter(WOOD, rng, 8), outline=WOOD_L, width=0.4, r=1)
    p.line([(r.x + 4, r.y + 4), (r.right - 4, r.y + 4)], fill=WOOD_L, width=1.0)


def pew(p: Pen, r: R, rng: random.Random):
    bench(p, r, rng)
    p.line([(r.x + 2, r.y + 3), (r.right - 2, r.y + 3)], fill=WOOD_D, width=3.0)


def pillar(p: Pen, cx, cy, rad, rng: random.Random):
    p.ellipse(cx + 3, cy + 4, rad, rad, fill=(16, 12, 9, 75))
    p.ellipse(cx, cy, rad, rad, fill=STONE_D, outline=INK, width=1.5)
    p.ellipse(cx, cy, rad * 0.82, rad * 0.82, fill=STONE, outline=STONE_L, width=0.9)
    p.ellipse(cx, cy, rad * 0.55, rad * 0.55, outline=STONE_D, width=0.7)
    p.arc(cx, cy, rad * 0.98, rad * 0.98, 40, 220, STONE_L, width=1.0)


def statue(p: Pen, cx, cy, rng: random.Random):
    p.ellipse(cx, cy + 3, 26, 26, fill=(16, 12, 9, 65))
    p.ellipse(cx, cy + 3, 23, 23, fill=STONE_D, outline=INK, width=1.2)
    p.ellipse(cx, cy + 3, 18, 18, fill=STONE, outline=STONE_L, width=0.8)
    p.poly([(cx - 8, cy + 10), (cx - 4, cy - 18), (cx + 4, cy - 18), (cx + 8, cy + 10)],
           fill=(156, 148, 132, 255), outline=STONE_D, width=0.6)
    p.ellipse(cx, cy - 22, 7, 8, fill=(166, 158, 140, 255), outline=STONE_D, width=0.6)


def sarcophagus(p: Pen, r: R, rng: random.Random):
    p.rect(r.x + 2, r.y + 3, r.w, r.h, fill=(16, 12, 9, 70), r=2)
    p.rect(r.x, r.y, r.w, r.h, fill=STONE_D, outline=INK, width=1.4, r=3)
    p.rect(r.x + 5, r.y + 5, r.w - 10, r.h - 10, fill=STONE, outline=STONE_L, width=0.8, r=2)
    p.ellipse(r.cx, r.y + r.h * 0.24, r.w * 0.18, r.h * 0.12, fill=STONE_L, outline=STONE_D, width=0.5)
    p.poly([(r.cx - r.w * 0.22, r.bottom - 12), (r.cx - r.w * 0.12, r.y + r.h * 0.38),
            (r.cx + r.w * 0.12, r.y + r.h * 0.38), (r.cx + r.w * 0.22, r.bottom - 12)],
           outline=STONE_D, width=0.7)


def stairs(p: Pen, r: R, rng: random.Random, vertical=True, down=False):
    p.rect(r.x, r.y, r.w, r.h, fill=STONE_D, outline=INK, width=1.2, r=1)
    steps = 7
    for i in range(steps):
        if vertical:
            sy = r.y + r.h * i / steps
            p.rect(r.x + 3, sy, r.w - 6, r.h / steps - 1,
                   fill=mix(STONE, STONE_L, 0.25 + i * 0.07), outline=STONE_D, width=0.4)
        else:
            sx = r.x + r.w * i / steps
            p.rect(sx, r.y + 3, r.w / steps - 1, r.h - 6,
                   fill=mix(STONE, STONE_L, 0.25 + i * 0.07), outline=STONE_D, width=0.4)
    p.rect(r.x, r.y, 4 if vertical else r.w, r.h if vertical else 4, fill=WOOD_D, outline=INK, width=0.7)
    if down:
        p.line([(r.cx, r.cy - 12), (r.cx, r.cy + 12)], fill=(220, 210, 190, 90), width=2.0)
        p.line([(r.cx - 6, r.cy + 6), (r.cx, r.cy + 12), (r.cx + 6, r.cy + 6)],
               fill=(220, 210, 190, 90), width=2.0)


def piano(p: Pen, r: R, rng: random.Random):
    p.poly([(r.x + 2, r.y + 12), (r.x + r.w * 0.30, r.y + 2), (r.right - 6, r.y + 6),
            (r.right - 2, r.bottom - 8), (r.x + 10, r.bottom - 2)],
           fill=(28, 25, 22, 255), outline=INK, width=1.4)
    p.poly([(r.x + 10, r.y + r.h * 0.42), (r.right - 10, r.y + r.h * 0.42),
            (r.right - 16, r.bottom - 12), (r.x + 16, r.bottom - 12)],
           fill=(225, 218, 200, 255), outline=(60, 52, 44, 255), width=0.6)
    for i in range(12):
        x = r.x + 18 + (r.w - 36) * i / 12
        p.line([(x, r.y + r.h * 0.44), (x, r.bottom - 14)], fill=(40, 36, 31, 255), width=0.8)


def lamp_post(p: Pen, cx, cy, rng: random.Random, add_light=None):
    p.ellipse(cx, cy + 8, 26, 26, fill=(12, 10, 8, 70))
    p.ellipse(cx, cy + 8, 20, 20, fill=(24, 22, 19, 255), outline=INK, width=1.0)
    p.ellipse(cx, cy + 8, 9, 9, fill=IRON, outline=IRON_L, width=0.8)
    p.rect(cx - 3, cy - 10, 6, 20, fill=IRON, outline=INK, width=0.8)
    p.rect(cx - 10, cy - 30, 20, 22, fill=(35, 31, 25, 255), outline=BRASS, width=1.2, r=2)
    p.rect(cx - 7, cy - 27, 14, 16, fill=(255, 206, 120, 190), outline=(120, 90, 45, 255), width=0.6, r=1)
    p.poly([(cx - 12, cy - 30), (cx, cy - 38), (cx + 12, cy - 30)], fill=BRASS, outline=INK, width=0.8)
    if add_light:
        add_light(cx, cy - 20, 240, (1.0, 0.66, 0.34), 0.95)


def tree(p: Pen, cx, cy, rad, rng: random.Random, tone=(40, 58, 40)):
    p.ellipse(cx + 6, cy + 8, rad * 1.02, rad * 1.02, fill=(7, 10, 6, 90))
    for k in range(4):
        a = rng.random() * math.tau
        rr = rad * rng.uniform(0.55, 0.9)
        p.ellipse(cx + math.cos(a) * rad * 0.24, cy + math.sin(a) * rad * 0.24,
                  rr, rr * 0.92, fill=jitter(tone, rng, 11), outline=(24, 33, 23, 255), width=0.5)
    p.ellipse(cx - rad * 0.25, cy - rad * 0.24, rad * 0.42, rad * 0.34,
              fill=mix(tone, (86, 106, 70, 255), 0.35))
    p.ellipse(cx, cy, rad * 0.14, rad * 0.14, fill=(48, 36, 25, 255))


def bush(p: Pen, cx, cy, rad, rng: random.Random):
    for _ in range(4):
        p.ellipse(cx + rng.uniform(-rad, rad) * 0.4, cy + rng.uniform(-rad, rad) * 0.3,
                  rad * rng.uniform(0.45, 0.7), rad * rng.uniform(0.35, 0.55),
                  fill=jitter((45, 62, 40), rng, 9), outline=(27, 38, 25, 255), width=0.4)


def rock(p: Pen, cx, cy, rad, rng: random.Random):
    pts = []
    for i in range(7):
        a = i * math.tau / 7
        rr = rad * rng.uniform(0.7, 1.05)
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr * 0.75))
    p.poly(pts, fill=STONE_D, outline=INK, width=1.0)
    p.poly([(x, y) for x, y in pts[:4]], fill=STONE, outline=None)
    p.line([(cx - rad * 0.3, cy - rad * 0.15), (cx + rad * 0.1, cy + rad * 0.3)],
           fill=(45, 42, 37, 255), width=0.7)


def cart(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=(18, 14, 10, 65), r=2)
    p.rect(r.x, r.y, r.w, r.h, fill=WOOD_D, outline=INK, width=1.4, r=2)
    for i in range(4):
        p.line([(r.x + 5 + i * (r.w - 10) / 4, r.y + 4),
                (r.x + 5 + i * (r.w - 10) / 4, r.bottom - 4)], fill=WOOD, width=3.2)
    p.ellipse(r.x + 8, r.bottom - 6, 10, 10, fill=IRON, outline=INK, width=1.0)
    p.ellipse(r.right - 8, r.bottom - 6, 10, 10, fill=IRON, outline=INK, width=1.0)
    p.line([(r.x + 2, r.y + 8), (r.right - 2, r.y + 8)], fill=WOOD_L, width=1.0)


def bedroll(p: Pen, r: R, rng: random.Random):
    p.rect(r.x, r.y, r.w, r.h, fill=(72, 65, 51, 255), outline=(39, 34, 27, 255), width=1.0, r=r.w * 0.3)
    p.rect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, fill=(96, 86, 67, 255), r=r.w * 0.25)
    p.line([(r.x + 6, r.cy), (r.right - 6, r.cy)], fill=(48, 43, 34, 255), width=0.7)


def pipe(p: Pen, pts, rng: random.Random, width=9):
    p.line(pts, fill=(45, 43, 38, 255), width=width)
    p.line(pts, fill=(83, 79, 69, 255), width=max(2, width - 4))
    for i in range(1, len(pts)):
        x, y = pts[i]
        p.ellipse(x, y, width * 0.7, width * 0.7, outline=IRON, width=1.2)


def ladder(p: Pen, x, y, h, rng: random.Random):
    p.rect(x - 9, y, 18, h, fill=(18, 15, 12, 55))
    p.line([(x - 6, y), (x - 6, y + h)], fill=WOOD_D, width=2.2)
    p.line([(x + 6, y), (x + 6, y + h)], fill=WOOD_D, width=2.2)
    yy = y + 6
    while yy < y + h - 4:
        p.line([(x - 6, yy), (x + 6, yy)], fill=WOOD, width=1.4)
        yy += 12
