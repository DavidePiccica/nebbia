# -*- coding: utf-8 -*-
"""
Nebbia — scene, muri, porte, luci e resa finale.
"""

from __future__ import annotations

import json
import math
import random
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

from art import (
    SQ, SS, P, R, Pen, jitter, mix,
    INK, INK_SOFT, WOOD, WOOD_L, WOOD_D, STONE, STONE_L, STONE_D,
    IRON, IRON_L, BRASS, BRASS_L, CREAM, PAPER,
    FABRIC_RED, FABRIC_RED_D, FABRIC_GREEN, FABRIC_BLUE, FABRIC_GOLD,
    BLOOD, WATER,
    texture, brick_texture, cobble_image, grass_image, rock_image, gravel_image,
    wood_floor, stone_floor, tile_floor, marble_floor, brick_floor, dirt_floor,
    rug, round_table, table, chair, bed, bookshelf, cabinet, desk, fireplace,
    stove, counter, sink, bathtub, crate, barrel, sack, candle, candelabra,
    brazier, altar, beacon, ritual_circle, cage, debris, puddle, blood,
    cobweb, plant, bench, pew, pillar, statue, sarcophagus, stairs, piano,
    lamp_post, tree, bush, rock, cart, bedroll, pipe, ladder,
)


@dataclass
class Room:
    x: float
    y: float
    w: float
    h: float
    kind: str
    name: str = ""
    floor: str = "wood"

    def px(self) -> R:
        return R(self.x * SQ, self.y * SQ, self.w * SQ, self.h * SQ)


class Scene:
    def __init__(self, cols: int, rows: int, seed: int, theme: str):
        self.cols = cols
        self.rows = rows
        self.seed = seed
        self.theme = theme
        self.rng = random.Random(seed)
        self.W = cols * SQ
        self.H = rows * SQ
        self.W2 = self.W * SS
        self.H2 = self.H * SS
        self.rooms: list[Room] = []
        self.outer = R(1, 1, cols - 2, rows - 2)
        self.entrances: list[tuple[float, float, str]] = []
        self.outside = "cobble"
        self.ambient = (0.60, 0.53, 0.44)
        self.arch_doors = False
        self.light_scale = 0.72
        self.doors: list[dict] = []
        self.windows: list[dict] = []
        self.lights: list[tuple[float, float, float, tuple, float]] = []
        self.reserved: list[R] = []
        self.no_window: list[R] = []
        self.occupied: list[R] = []
        self.base2 = None
        self.decals = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
        self.extra = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
        self.props = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
        self.open_layer = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
        self.wall_layer = None
        self.wall_mask = None
        self.custom = None
        self.title = ""
        self.subtitle = ""
        self.order = 100
        self.notes = ""

    # ------------------------------------------------------------------ #
    #  utilità                                                            #
    # ------------------------------------------------------------------ #
    def room_px(self, room: Room) -> R:
        return room.px()

    def add_light(self, x, y, radius, color, intensity=1.0):
        self.lights.append((float(x), float(y), float(radius), tuple(color), float(intensity)))

    def reserve(self, rect: R):
        self.reserved.append(rect)

    def _free(self, rect: R, pad: float = 4.0) -> bool:
        for other in self.occupied:
            if rect.intersects(other, pad):
                return False
        for other in self.reserved:
            if rect.intersects(other, pad):
                return False
        return True

    def place(self, room: Room, w_sq: float, h_sq: float, side: str = "free",
              margin: float = 0.34, pos: float | None = None, tries: int = 30,
              pad: float = 4.0) -> R | None:
        r = self.room_px(room)
        w = w_sq * SQ
        h = h_sq * SQ
        m = margin * SQ
        for _ in range(tries):
            if side == "top":
                y = r.y + m
                x = r.x + m + (r.w - 2 * m - w) * (pos if pos is not None else self.rng.random())
            elif side == "bottom":
                y = r.bottom - m - h
                x = r.x + m + (r.w - 2 * m - w) * (pos if pos is not None else self.rng.random())
            elif side == "left":
                x = r.x + m
                y = r.y + m + (r.h - 2 * m - h) * (pos if pos is not None else self.rng.random())
            elif side == "right":
                x = r.right - m - w
                y = r.y + m + (r.h - 2 * m - h) * (pos if pos is not None else self.rng.random())
            elif side == "center":
                x = r.cx - w / 2
                y = r.cy - h / 2
            else:
                x = r.x + m + (r.w - 2 * m - w) * self.rng.random()
                y = r.y + m + (r.h - 2 * m - h) * self.rng.random()
            rect = R(x, y, w, h)
            if rect.w > r.w - 2 * m or rect.h > r.h - 2 * m:
                return None
            if self._free(rect, pad):
                self.occupied.append(rect)
                return rect
        return None

    def decal_rug(self, room: Room, w_sq: float, h_sq: float,
                  color=FABRIC_RED, border=FABRIC_GOLD, dx=0.0, dy=0.0):
        r = self.room_px(room)
        rr = R(r.cx - w_sq * SQ / 2 + dx * SQ, r.cy - h_sq * SQ / 2 + dy * SQ,
               w_sq * SQ, h_sq * SQ)
        p = Pen(ImageDraw.Draw(self.decals))
        rug(p, rr, self.rng, color, border)

    def add_candle(self, x, y, light=True):
        p = Pen(ImageDraw.Draw(self.props))
        candle(p, x, y, self.rng, light=False)
        if light:
            self.add_light(x, y, 120, (1.0, 0.64, 0.31), 0.65)

    def add_candelabra(self, x, y):
        p = Pen(ImageDraw.Draw(self.props))
        candelabra(p, x, y, self.rng, self.add_light)

    # ------------------------------------------------------------------ #
    #  pavimenti / base                                                   #
    # ------------------------------------------------------------------ #
    def make_base(self) -> Image.Image:
        if self.outside == "cobble":
            img = cobble_image(self.W, self.H, self.seed + 3)
        elif self.outside == "grass":
            img = grass_image(self.W, self.H, self.seed + 3)
        elif self.outside == "rock":
            img = rock_image(self.W, self.H, self.seed + 3)
        elif self.outside == "gravel":
            img = gravel_image(self.W, self.H, self.seed + 3)
        else:
            img = texture(self.W, self.H, (54, 46, 38), 0.35, self.seed + 3)
        return img.resize((self.W2, self.H2), Image.LANCZOS).convert("RGBA")

    def draw_floor(self, room: Room):
        p = Pen(ImageDraw.Draw(self.base2))
        r = self.room_px(room)
        if room.floor == "wood":
            wood_floor(p, r, self.rng, WOOD)
        elif room.floor == "wood_dark":
            wood_floor(p, r, self.rng, (73, 49, 32, 255))
        elif room.floor == "stone":
            stone_floor(p, r, self.rng, STONE)
        elif room.floor == "stone_dark":
            stone_floor(p, r, self.rng, (83, 78, 70, 255))
        elif room.floor == "tile":
            tile_floor(p, r, self.rng)
        elif room.floor == "tile_dark":
            tile_floor(p, r, self.rng, (57, 52, 46), (152, 141, 120), 35.0)
        elif room.floor == "marble":
            marble_floor(p, r, self.rng)
        elif room.floor == "brick":
            brick_floor(p, r, self.rng)
        elif room.floor == "dirt":
            dirt_floor(p, r, self.rng)
        else:
            wood_floor(p, r, self.rng, WOOD)

    # ------------------------------------------------------------------ #
    #  aperture: porte e finestre                                         #
    # ------------------------------------------------------------------ #
    @staticmethod
    def _shared_edge(a: Room, b: Room):
        if abs((a.x + a.w) - b.x) < 0.01:
            lo, hi = max(a.y, b.y), min(a.y + a.h, b.y + b.h)
            if hi - lo > 1.0:
                return ("v", a.x + a.w, lo, hi)
        if abs((b.x + b.w) - a.x) < 0.01:
            lo, hi = max(a.y, b.y), min(a.y + a.h, b.y + b.h)
            if hi - lo > 1.0:
                return ("v", a.x, lo, hi)
        if abs((a.y + a.h) - b.y) < 0.01:
            lo, hi = max(a.x, b.x), min(a.x + a.w, b.x + b.w)
            if hi - lo > 1.0:
                return ("h", a.y + a.h, lo, hi)
        if abs((b.y + b.h) - a.y) < 0.01:
            lo, hi = max(a.x, b.x), min(a.x + a.w, b.x + b.w)
            if hi - lo > 1.0:
                return ("h", a.y, lo, hi)
        return None

    def _door(self, orient: str, coord: float, center: float, width: float,
              ext: bool = False, arch: bool = False):
        if orient == "v":
            x, y = coord * SQ, center * SQ
        else:
            x, y = center * SQ, coord * SQ
        door = {"x": x, "y": y, "dir": orient, "w": width * SQ,
                "ext": ext, "arch": arch}
        self.doors.append(door)
        return door

    def _near_door(self, x: float, y: float, min_dist: float = 1.5 * SQ) -> bool:
        for d in self.doors:
            if math.hypot(d["x"] - x, d["y"] - y) < min_dist:
                return True
        return False

    def compute_openings(self):
        rooms = self.rooms
        edges = []
        for i in range(len(rooms)):
            for j in range(i + 1, len(rooms)):
                se = self._shared_edge(rooms[i], rooms[j])
                if not se:
                    continue
                orient, coord, lo, hi = se
                length = hi - lo
                if length >= 2.1:
                    edges.append((length, i, j, se))

        connected = {0} if rooms else set()
        chosen = []
        while len(connected) < len(rooms):
            best = None
            for e in edges:
                _, i, j, _ = e
                if (i in connected) != (j in connected):
                    if best is None or e[0] > best[0]:
                        best = e
            if best is None:
                break
            chosen.append(best)
            connected.add(best[1])
            connected.add(best[2])

        def add_edge(se, width=1.0):
            orient, coord, lo, hi = se
            margin = 0.8
            if hi - lo < width + margin * 2:
                center = (lo + hi) / 2
            else:
                center = self.rng.uniform(lo + width / 2 + margin, hi - width / 2 - margin)
            self._door(orient, coord, center, width, ext=False, arch=self.arch_doors)

        for _, _, _, se in chosen:
            add_edge(se)
        for length, i, j, se in edges:
            if (i, j) in {(c[1], c[2]) for c in chosen}:
                continue
            if length >= 3.0 and self.rng.random() < 0.20:
                orient, coord, lo, hi = se
                center = self.rng.uniform(lo + 1.2, hi - 1.2)
                if not any(abs(d["x"] - (coord * SQ if orient == "v" else center * SQ)) < 1.2 * SQ
                           and abs(d["y"] - (center * SQ if orient == "v" else coord * SQ)) < 1.2 * SQ
                           for d in self.doors):
                    self._door(orient, coord, center, 1.0, arch=self.arch_doors)

        for (ex, ey, orient) in self.entrances:
            self._door(orient, ey, ex, 1.2, ext=True)

        # finestre sulle pareti esterne
        ox, oy, ow, oh = self.outer.x, self.outer.y, self.outer.w, self.outer.h
        for room in rooms:
            walls = []
            if abs(room.y - oy) < 0.01:
                walls.append(("h", room.y, room.x, room.x + room.w))
            if abs(room.y + room.h - (oy + oh)) < 0.01:
                walls.append(("h", room.y + room.h, room.x, room.x + room.w))
            if abs(room.x - ox) < 0.01:
                walls.append(("v", room.x, room.y, room.y + room.h))
            if abs(room.x + room.w - (ox + ow)) < 0.01:
                walls.append(("v", room.x + room.w, room.y, room.y + room.h))
            self.rng.shuffle(walls)
            made = 0
            for orient, coord, lo, hi in walls:
                if made >= 2 or hi - lo < 2.6:
                    continue
                if self.rng.random() > 0.48:
                    continue
                for _ in range(14):
                    center = self.rng.uniform(lo + 1.0, hi - 1.0)
                    x = coord * SQ if orient == "v" else center * SQ
                    y = center * SQ if orient == "v" else coord * SQ
                    zone = R(x - 0.65 * SQ, y - 0.65 * SQ, 1.3 * SQ, 1.3 * SQ)
                    if any(zone.intersects(nw, 2) for nw in self.no_window):
                        continue
                    if self._near_door(x, y, 1.55 * SQ):
                        continue
                    if any(w["dir"] == orient and abs(w["x"] - x) < 1.1 * SQ and abs(w["y"] - y) < 1.1 * SQ
                           for w in self.windows):
                        continue
                    self.windows.append({"x": x, "y": y, "dir": orient, "w": 0.9 * SQ})
                    made += 1
                    if orient == "v":
                        inward = 1 if room.x + room.w / 2 < ox + ow / 2 else -1
                        lx, ly = x + inward * 0.8 * SQ, y
                    else:
                        inward = 1 if room.y + room.h / 2 < oy + oh / 2 else -1
                        lx, ly = x, y + inward * 0.8 * SQ
                    self.add_light(lx, ly, 0.58 * SQ, (0.52, 0.64, 0.86), 0.55)
                    break

        for d in self.doors:
            self.reserved.append(R(d["x"] - 0.65 * SQ, d["y"] - 0.65 * SQ,
                                   1.3 * SQ, 1.3 * SQ))

    # ------------------------------------------------------------------ #
    #  muri                                                              #
    # ------------------------------------------------------------------ #
    def build_walls(self):
        size = (self.W2, self.H2)
        ext = Image.new("L", size, 0)
        intr = Image.new("L", size, 0)
        t_int = 10.0 * SQ / 70.0
        t_ext = 14.0 * SQ / 70.0
        ox, oy, ow, oh = self.outer.x * SQ, self.outer.y * SQ, self.outer.w * SQ, self.outer.h * SQ

        d_ext = ImageDraw.Draw(ext)
        d_int = ImageDraw.Draw(intr)

        def seg(mask_draw, x1, y1, x2, y2, t):
            wid = max(1, P(t))
            mask_draw.line([(P(x1), P(y1)), (P(x2), P(y2))], fill=255, width=wid)
            r = wid // 2
            for x, y in ((x1, y1), (x2, y2)):
                mask_draw.ellipse([P(x) - r, P(y) - r, P(x) + r, P(y) + r], fill=255)

        for room in self.rooms:
            r = room.px()
            edges = [
                (r.x, r.y, r.right, r.y, "h"),
                (r.x, r.bottom, r.right, r.bottom, "h"),
                (r.x, r.y, r.x, r.bottom, "v"),
                (r.right, r.y, r.right, r.bottom, "v"),
            ]
            for x1, y1, x2, y2, orient in edges:
                if orient == "h":
                    is_ext = abs(y1 - oy) < 0.5 or abs(y1 - (oy + oh)) < 0.5
                else:
                    is_ext = abs(x1 - ox) < 0.5 or abs(x1 - (ox + ow)) < 0.5
                if is_ext:
                    seg(d_ext, x1, y1, x2, y2, t_ext)
                else:
                    seg(d_int, x1, y1, x2, y2, t_int)

        # cornice esterna continua
        d_ext.rectangle([P(ox), P(oy), P(ox + ow), P(oy + oh)], outline=255, width=max(1, P(t_ext)))

        # aperture
        for door in self.doors:
            gx, gy, gw = door["x"], door["y"], door["w"] + 8
            depth = 2 * t_ext + 14
            if door["dir"] == "h":
                box = [P(gx - gw / 2), P(gy - depth / 2), P(gx + gw / 2), P(gy + depth / 2)]
            else:
                box = [P(gx - depth / 2), P(gy - gw / 2), P(gx + depth / 2), P(gy + gw / 2)]
            for mask in (ext, intr):
                ImageDraw.Draw(mask).rectangle(box, fill=0)
        for win in self.windows:
            gx, gy, gw = win["x"], win["y"], win["w"] + 3
            depth = 2 * t_ext + 8
            if win["dir"] == "h":
                box = [P(gx - gw / 2), P(gy - depth / 2), P(gx + gw / 2), P(gy + depth / 2)]
            else:
                box = [P(gx - depth / 2), P(gy - gw / 2), P(gx + depth / 2), P(gy + gw / 2)]
            for mask in (ext, intr):
                ImageDraw.Draw(mask).rectangle(box, fill=0)

        int_pat = texture(self.W, self.H, (106, 90, 71), 0.17, self.seed + 11, fine=3)
        ext_pat = brick_texture(self.W, self.H, self.seed + 12)
        int_pat = int_pat.resize(size, Image.LANCZOS).convert("RGBA")
        ext_pat = ext_pat.resize(size, Image.LANCZOS).convert("RGBA")
        transparent = Image.new("RGBA", size, (0, 0, 0, 0))
        layer = Image.composite(int_pat, transparent, intr)
        layer = Image.composite(ext_pat, layer, ext)

        # bordi dei muri
        combined = ImageChops.lighter(ext, intr)
        eroded = combined.filter(ImageFilter.MinFilter(5))
        rim = ImageChops.subtract(combined, eroded)
        edge_col = Image.new("RGBA", size, (29, 23, 18, 225))
        layer = Image.composite(edge_col, layer, rim)
        edges = combined.filter(ImageFilter.FIND_EDGES).point(lambda v: 255 if v > 28 else 0)
        layer = Image.composite(edge_col, layer, edges)

        # leggero bevel interno
        glow = combined.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(P(0.8)))
        light = Image.new("RGBA", size, (198, 178, 145, 22))
        layer = Image.composite(light, layer, glow.point(lambda v: int(v * 0.22)))

        self.wall_mask = combined
        self.wall_layer = layer

        self._draw_openings()

    def _draw_openings(self):
        p = Pen(ImageDraw.Draw(self.open_layer))
        for door in self.doors:
            x, y, w, orient = door["x"], door["y"], door["w"], door["dir"]
            arch = door.get("arch", False)
            if orient == "h":
                # stipiti
                p.rect(x - w / 2 - 4, y - 9, 5, 18, fill=WOOD_D, outline=INK, width=0.7)
                p.rect(x + w / 2 - 1, y - 9, 5, 18, fill=WOOD_D, outline=INK, width=0.7)
                if arch:
                    p.rect(x - w / 2, y - 4, w, 8, fill=STONE_D, outline=STONE_L, width=0.6)
                else:
                    p.rect(x - w / 2 + 3, y - 3.5, w - 6, 7, fill=WOOD_D, outline=INK, width=0.8, r=1)
                    p.rect(x - w / 2 + 6, y - 2, w / 2 - 9, 4, fill=WOOD, outline=None, r=0.5)
                    p.rect(x + 2, y - 2, w / 2 - 9, 4, fill=WOOD, outline=None, r=0.5)
                    p.dot(x + w / 2 - 10, y + 1, 1.6, BRASS)
                if door.get("ext"):
                    p.rect(x - w / 2 - 4, y + 7, w + 8, 8, fill=STONE, outline=STONE_D, width=0.6)
            else:
                p.rect(x - 9, y - w / 2 - 4, 18, 5, fill=WOOD_D, outline=INK, width=0.7)
                p.rect(x - 9, y + w / 2 - 1, 18, 5, fill=WOOD_D, outline=INK, width=0.7)
                if arch:
                    p.rect(x - 4, y - w / 2, 8, w, fill=STONE_D, outline=STONE_L, width=0.6)
                else:
                    p.rect(x - 3.5, y - w / 2 + 3, 7, w - 6, fill=WOOD_D, outline=INK, width=0.8, r=1)
                    p.rect(x - 2, y - w / 2 + 6, 4, w / 2 - 9, fill=WOOD, outline=None, r=0.5)
                    p.rect(x - 2, y + 2, 4, w / 2 - 9, fill=WOOD, outline=None, r=0.5)
                    p.dot(x + 1, y - w / 2 + 10, 1.6, BRASS)
                if door.get("ext"):
                    p.rect(x + 7, y - w / 2 - 4, 8, w + 8, fill=STONE, outline=STONE_D, width=0.6)

        for win in self.windows:
            x, y, w, orient = win["x"], win["y"], win["w"], win["dir"]
            if orient == "h":
                p.rect(x - w / 2, y - 4, w, 8, fill=(104, 126, 138, 255), outline=(35, 32, 27, 255), width=1.0)
                p.rect(x - w / 2 + 2, y - 2.4, w - 4, 2, fill=(152, 178, 188, 255))
                p.line([(x, y - 4), (x, y + 4)], fill=(38, 34, 28, 255), width=1.1)
            else:
                p.rect(x - 4, y - w / 2, 8, w, fill=(104, 126, 138, 255), outline=(35, 32, 27, 255), width=1.0)
                p.rect(x - 2.4, y - w / 2 + 2, 2, w - 4, fill=(152, 178, 188, 255))
                p.line([(x - 4, y), (x + 4, y)], fill=(38, 34, 28, 255), width=1.1)

    # ------------------------------------------------------------------ #
    #  arredamento                                                       #
    # ------------------------------------------------------------------ #
    def furnish(self):
        for room in self.rooms:
            fn = getattr(self, f"furnish_{room.kind}", None)
            if fn:
                fn(room)
            else:
                self.furnish_generic(room)

    def furnish_generic(self, room: Room):
        r = self.room_px(room)
        p = Pen(ImageDraw.Draw(self.props))
        w = self.place(room, 1.6, 0.8, "top", pos=0.5)
        if w:
            table(p, w, self.rng)
        if self.rng.random() < 0.6:
            self.add_candle(r.cx + self.rng.uniform(-30, 30), r.cy + self.rng.uniform(-20, 20))

    def _rug(self, room, w, h, color=FABRIC_RED):
        self.decal_rug(room, w, h, color)

    def furnish_foyer(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        self._rug(room, 2.4, 1.4)
        r = self.place(room, 1.7, 0.55, "left", pos=0.4)
        if r:
            table(p, r, self.rng, items=True)
        r = self.place(room, 0.8, 0.8, "right", pos=0.65)
        if r:
            plant(p, r.cx, r.cy, self.rng, 1.0)
        r = self.place(room, 0.7, 0.7, "right", pos=0.2)
        if r:
            cabinet(p, r, self.rng, tall=True)
        self.add_candle(room.px().cx - 30, room.px().cy - 20)

    def furnish_hall(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        for i in range(3):
            x = r.x + 1.2 * SQ + i * 4.5 * SQ
            if x + 3.0 * SQ < r.right:
                rr = R(x, r.cy - 0.55 * SQ, 3.0 * SQ, 1.1 * SQ)
                rug(p, rr, self.rng, (78, 44, 38, 255), FABRIC_GOLD, fringe=False)
        for pos, side in ((0.12, "top"), (0.55, "top"), (0.27, "bottom"), (0.72, "bottom")):
            q = self.place(room, 1.5, 0.5, side, pos=pos)
            if q:
                table(p, q, self.rng, items=False)
        for pos in (0.35, 0.85):
            q = self.place(room, 0.6, 0.6, "top", pos=pos)
            if q:
                self.add_candelabra(q.cx, q.cy)
        q = self.place(room, 0.9, 0.5, "bottom", pos=0.05)
        if q:
            bench(p, q, self.rng)

    def furnish_parlor(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        self._rug(room, 5.2, 4.4)
        rad = 1.9 * SQ
        round_table(p, r.cx, r.cy, rad, self.rng, chairs=9)
        fire = self.place(room, 3.0, 0.75, "top", pos=0.5)
        if fire:
            fireplace(p, fire, self.rng)
            self.add_light(fire.cx, fire.y + 20, 2.4 * SQ, (1.0, 0.48, 0.20), 1.0)
        q = self.place(room, 1.6, 0.55, "right", pos=0.45)
        if q:
            table(p, q, self.rng, items=True)
        q = self.place(room, 0.55, 1.8, "left", pos=0.72)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        self.add_candle(r.cx, r.cy, light=True)

    def furnish_kitchen(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        c = self.place(room, 2.4, 0.7, "top", pos=0.02)
        if c:
            counter(p, c, self.rng)
        st = self.place(room, 1.15, 0.95, "top", pos=0.62)
        if st:
            stove(p, st, self.rng)
            self.add_light(st.cx, st.cy + 10, 1.3 * SQ, (1.0, 0.52, 0.22), 0.7)
        s = self.place(room, 0.95, 0.75, "top", pos=0.86)
        if s:
            sink(p, s, self.rng)
        q = self.place(room, 2.1, 1.05, "center")
        if q:
            table(p, q, self.rng, items=True)
        q = self.place(room, 0.5, 2.0, "left", pos=0.55)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        for pos in (0.10, 0.90):
            q = self.place(room, 0.8, 0.8, "bottom", pos=pos)
            if q:
                barrel(p, q.cx, q.cy, 0.36 * SQ, self.rng)
        # lampada a olio sul tavolo
        if q:
            pass
        lx, ly = r.cx, r.cy - 1.55 * SQ
        p.ellipse(lx, ly, 8, 8, fill=BRASS, outline=INK, width=0.8)
        p.ellipse(lx, ly, 3, 3, fill=(255, 210, 130, 255))
        self.add_light(lx, ly, 2.0 * SQ, (1.0, 0.66, 0.34), 0.65)
        self.add_candle(r.x + 0.8 * SQ, r.bottom - 0.8 * SQ, light=True)

    def furnish_study(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        self._rug(room, 3.2, 2.6, FABRIC_GREEN)
        d = self.place(room, 2.0, 0.9, "top", pos=0.42)
        if d:
            desk(p, d, self.rng)
            ch = R(d.cx - 16, d.bottom + 4, 32, 32)
            if self._free(ch, 1):
                self.occupied.append(ch)
                chair(p, ch.cx, ch.cy, math.pi / 2, WOOD)
        q = self.place(room, 0.55, 2.4, "left", pos=0.35)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        q = self.place(room, 1.9, 0.55, "bottom", pos=0.7)
        if q:
            bookshelf(p, q, self.rng)
        q = self.place(room, 1.0, 0.55, "right", pos=0.6)
        if q:
            cabinet(p, q, self.rng)
        self.add_candelabra(r.right - 0.7 * SQ, r.y + 0.7 * SQ)

    def furnish_ritual(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        rad = min(r.w, r.h) * 0.36
        ritual_circle(Pen(ImageDraw.Draw(self.decals)), r.cx, r.cy, rad, self.rng, (118, 48, 40))
        beacon(p, r.cx, r.cy, self.rng, self.add_light)
        a = self.place(room, 2.4, 0.8, "top", pos=0.5)
        if a:
            altar(p, a, self.rng, lambda x, y, r, c, i: self.add_light(x, y, r, c, i * 0.55))
        q = self.place(room, 0.55, 1.9, "left", pos=0.5)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        for i in range(6):
            ang = i * math.tau / 6 + 0.3
            cx = r.cx + math.cos(ang) * rad * 0.92
            cy = r.cy + math.sin(ang) * rad * 0.92
            if self._free(R(cx - 8, cy - 8, 16, 16), 2):
                self.add_candle(cx, cy, light=False)
        for dx, dy in ((0.15, 0.15), (0.85, 0.15), (0.15, 0.85), (0.85, 0.85)):
            cx, cy = r.x + r.w * dx, r.y + r.h * dy
            if self._free(R(cx - 18, cy - 18, 36, 36), 3):
                brazier(p, cx, cy, self.rng,
                        lambda x, y, rr, c, i: self.add_light(x, y, rr, c, i * 0.5))
        if self.rng.random() < 0.8:
            blood(Pen(ImageDraw.Draw(self.decals)), r.cx + rad * 0.5, r.cy + rad * 0.35,
                  rad * 0.28, rad * 0.18, self.rng)
        self.lights = [l for l in self.lights if not (l[0] == r.cx and l[1] == r.cy and l[2] >= 3.9 * SQ)]
        self.add_light(r.cx, r.cy, 4.0 * SQ, (0.55, 0.34, 0.72), 0.45)

    def furnish_storage(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        for _ in range(9):
            q = self.place(room, 0.85, 0.85, "free", margin=0.3, tries=12)
            if q:
                crate(p, q, self.rng)
        for _ in range(3):
            q = self.place(room, 0.8, 0.8, "free", margin=0.3, tries=12)
            if q:
                barrel(p, q.cx, q.cy, 0.34 * SQ, self.rng)
        for _ in range(4):
            q = self.place(room, 0.7, 0.6, "free", margin=0.3, tries=10)
            if q:
                sack(p, q.cx, q.cy, 0.3 * SQ, self.rng)
        q = self.place(room, 0.5, 2.0, "right", pos=0.8)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        self.add_candle(r.x + 0.6 * SQ, r.y + 0.6 * SQ, light=True)

    def furnish_bedroom(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        self._rug(room, 2.4, 1.9, FABRIC_BLUE)
        b = self.place(room, 1.7, 2.6, "top", pos=0.42)
        if b:
            bed(p, b, self.rng)
            for dx in (-0.4, 1.7):
                q = self.place(room, 0.55, 0.55, "top", pos=0.42 + dx / 4, tries=8)
                if q:
                    cabinet(p, q, self.rng)
        w = self.place(room, 0.55, 1.5, "left", pos=0.78)
        if w:
            cabinet(p, w, self.rng, tall=True)
        q = self.place(room, 1.0, 0.5, "bottom", pos=0.7)
        if q:
            table(p, q, self.rng, items=True)
        self.add_candle(r.cx + 0.9 * SQ, r.y + 0.8 * SQ, light=True)

    def furnish_bath(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        b = self.place(room, 1.25, 2.0, "left", pos=0.45)
        if b:
            bathtub(p, b, self.rng)
        s = self.place(room, 0.95, 0.7, "top", pos=0.7)
        if s:
            sink(p, s, self.rng)
        q = self.place(room, 1.3, 0.35, "right", pos=0.35)
        if q:
            p.rect(q.x, q.y, q.w, q.h, fill=(150, 132, 100, 255), outline=INK, width=1.0, r=1)
            p.line([(q.x + 8, q.y + q.h / 2), (q.right - 8, q.y + q.h / 2)], fill=(110, 94, 70, 255), width=0.6)
        self.add_candle(r.right - 0.6 * SQ, r.bottom - 0.6 * SQ, light=True)

    def furnish_back(self, room):
        p = Pen(ImageDraw.Draw(self.props))
        r = self.room_px(room)
        for _ in range(5):
            q = self.place(room, 0.8, 0.8, "free", margin=0.3, tries=10)
            if q:
                crate(p, q, self.rng)
        q = self.place(room, 1.1, 0.8, "left", pos=0.5)
        if q:
            barrel(p, q.cx, q.cy, 0.4 * SQ, self.rng)
        q = self.place(room, 0.5, 1.6, "right", pos=0.5)
        if q:
            bookshelf(p, q, self.rng, vertical=True)
        self.add_candle(r.cx, r.y + 0.6 * SQ, light=True)

    # ------------------------------------------------------------------ #
    #  compositing / luci                                                #
    # ------------------------------------------------------------------ #
    def composite(self):
        base = self.base2
        if self.extra:
            base.alpha_composite(self.extra)
        if self.decals:
            base.alpha_composite(self.decals)

        # ombra degli arredi
        alpha = self.props.getchannel("A")
        if alpha.getbbox():
            sh = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
            sh.putalpha(alpha.filter(ImageFilter.GaussianBlur(P(3))).point(lambda v: int(v * 0.50)))
            base.alpha_composite(sh, (P(3), P(4)))
            base.alpha_composite(self.props)

        # ombra dei muri
        if self.wall_mask is not None:
            sh = Image.new("RGBA", (self.W2, self.H2), (0, 0, 0, 0))
            mask = self.wall_mask.filter(ImageFilter.GaussianBlur(P(4)))
            sh.putalpha(mask.point(lambda v: int(v * 0.55)))
            base.alpha_composite(sh, (P(4), P(5)))
            base.alpha_composite(self.wall_layer)
            base.alpha_composite(self.open_layer)

    def apply_lighting(self, img: Image.Image) -> Image.Image:
        arr = np.asarray(img.convert("RGB"), dtype=np.float32) / 255.0
        h, w = arr.shape[:2]
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        amb = np.array(self.ambient, dtype=np.float32)
        light = np.ones((h, w, 3), dtype=np.float32) * amb[None, None, :]
        glow = np.zeros_like(arr)
        for (x, y, radius, color, intensity) in self.lights:
            r = max(20.0, radius)
            x0 = max(0, int(x - r * 1.8))
            x1 = min(w, int(x + r * 1.8))
            y0 = max(0, int(y - r * 1.8))
            y1 = min(h, int(y + r * 1.8))
            if x0 >= x1 or y0 >= y1:
                continue
            d2 = (xx[y0:y1, x0:x1] - x) ** 2 + (yy[y0:y1, x0:x1] - y) ** 2
            f = np.exp(-d2 / (2.0 * (r * 0.62) ** 2)) * intensity * self.light_scale
            c = np.array(color, dtype=np.float32)
            light[y0:y1, x0:x1] += f[..., None] * c[None, None, :]
            glow[y0:y1, x0:x1] += (f ** 2)[..., None] * c[None, None, :] * 0.10
        arr = arr * np.clip(light, 0.0, 1.32) + np.clip(glow, 0, 0.35)

        # color grade
        gray = arr.mean(axis=2, keepdims=True)
        arr = arr * 0.94 + gray * 0.06
        arr = (arr - 0.5) * 1.06 + 0.5
        arr[..., 0] *= 1.025
        arr[..., 1] *= 1.0
        arr[..., 2] *= 0.965

        # vignettatura
        dx = (xx - w / 2) / (w / 2)
        dy = (yy - h / 2) / (h / 2)
        v = 1.0 - 0.36 * np.clip((dx * dx + dy * dy) * 0.62, 0, 1)
        arr *= v[..., None]

        # grana
        rng = np.random.default_rng(self.seed + 99)
        arr += rng.normal(0, 0.010, arr.shape).astype(np.float32)
        return Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), "RGB")

    def render(self) -> Image.Image:
        self.base2 = self.make_base()
        for room in self.rooms:
            self.draw_floor(room)
        self.compute_openings()
        if self.custom:
            self.custom(self)
        self.furnish()
        self.build_walls()
        self.composite()
        img = self.base2.convert("RGB").resize((self.W, self.H), Image.LANCZOS)
        return self.apply_lighting(img)

    # ------------------------------------------------------------------ #
    #  output                                                            #
    # ------------------------------------------------------------------ #
    def meta(self) -> dict:
        rooms = []
        for room in self.rooms:
            rooms.append({
                "name": room.name,
                "kind": room.kind,
                "x": int(room.x * SQ), "y": int(room.y * SQ),
                "w": int(room.w * SQ), "h": int(room.h * SQ),
            })
        return {
            "title": self.title,
            "subtitle": self.subtitle,
            "theme": self.theme,
            "order": self.order,
            "notes": self.notes,
            "grid": {"px": SQ, "offsetX": 0, "offsetY": 0, "feet": 5},
            "rooms": rooms,
            "doors": [
                {"x": int(d["x"]), "y": int(d["y"]), "dir": d["dir"], "w": int(d["w"])}
                for d in self.doors
            ],
            "lights": [
                {"x": int(x), "y": int(y), "r": int(r),
                 "color": [round(c, 3) for c in col], "i": round(i, 2)}
                for (x, y, r, col, i) in self.lights
            ],
        }

    def save(self, out_dir: Path, name: str) -> tuple[Path, Path, Path]:
        out_dir.mkdir(parents=True, exist_ok=True)
        thumbs = out_dir / "thumbs"
        thumbs.mkdir(exist_ok=True)
        img = self.render()
        image_path = out_dir / f"{name}.webp"
        img.save(image_path, "WEBP", quality=90, method=6)
        thumb = img.copy()
        thumb.thumbnail((420, 420), Image.LANCZOS)
        thumb_path = thumbs / f"{name}.jpg"
        thumb.convert("RGB").save(thumb_path, "JPEG", quality=86, optimize=True)
        meta = self.meta()
        meta["image"] = image_path.name
        meta["thumb"] = f"thumbs/{thumb_path.name}"
        meta_path = out_dir / f"{name}.json"
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), "utf-8")
        return image_path, meta_path, thumb_path
