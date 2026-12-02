# -*- coding: utf-8 -*-
"""
Nebbia — layout delle location della campagna.
"""

from __future__ import annotations

from PIL import ImageDraw

from art import R, Pen, SQ, puddle, barrel, bush, crate, lamp_post, tree, rock
from scene import Scene, Room


# --------------------------------------------------------------------------- #
#  Fase 1 — Safehouse del culto del Matto                                     #
# --------------------------------------------------------------------------- #
def safehouse_outside(sc: Scene):
    p = Pen(ImageDraw.Draw(sc.props))
    dec = Pen(ImageDraw.Draw(sc.decals))
    lamp_post(p, 13.5 * SQ, 17.8 * SQ, sc.rng, sc.add_light)
    barrel(p, 3.2 * SQ, 17.5 * SQ, 0.38 * SQ, sc.rng)
    crate(p, R(5.0 * SQ, 17.2 * SQ, 0.9 * SQ, 0.9 * SQ), sc.rng)
    puddle(dec, 18.5 * SQ, 18.2 * SQ, 1.1 * SQ, 0.45 * SQ, sc.rng)
    puddle(dec, 7.4 * SQ, 17.8 * SQ, 0.7 * SQ, 0.3 * SQ, sc.rng)
    bush(p, 1.1 * SQ, 1.2 * SQ, 0.55 * SQ, sc.rng)
    bush(p, 24.7 * SQ, 1.3 * SQ, 0.5 * SQ, sc.rng)


def build_safehouse(seed: int = 1101) -> Scene:
    sc = Scene(26, 19, seed, "safehouse")
    sc.title = "Safehouse del Culto — Tingen"
    sc.subtitle = "Fase 1 · Il Richiamo"
    sc.order = 10
    sc.notes = "Casa a schiera vittoriana Usata come safehouse minore del culto del Matto. Sala del rituale a est, salotto con tavolo rotondo a ovest."
    sc.outer = R(2, 2, 22, 15)
    sc.entrances = [(13.5, 17, "h")]
    sc.ambient = (0.58, 0.55, 0.50)
    sc.light_scale = 0.66
    sc.rooms = [
        Room(2, 2, 6, 8, "kitchen", "Cucina", "brick"),
        Room(8, 2, 7, 8, "parlor", "Salotto", "wood"),
        Room(15, 2, 4, 8, "study", "Studio", "wood"),
        Room(19, 2, 5, 8, "ritual", "Sala del Rituale", "stone"),
        Room(2, 10, 22, 3, "hall", "Corridoio", "wood"),
        Room(2, 13, 7, 4, "storage", "Dispensa", "stone"),
        Room(9, 13, 3, 4, "bedroom", "Camera", "wood"),
        Room(12, 13, 3, 4, "foyer", "Ingresso", "tile"),
        Room(15, 13, 4, 4, "bath", "Bagno", "tile"),
        Room(19, 13, 5, 4, "back", "Retrobottega", "stone"),
    ]
    # il camino del salotto e la sala rituale non vogliono finestre
    sc.no_window.append(R(10 * SQ, 2 * SQ, 3 * SQ, 1 * SQ))
    sc.no_window.append(R(19 * SQ, 2 * SQ, 5 * SQ, 8 * SQ))
    sc.custom = safehouse_outside
    return sc
