#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Nebbia — generatore di battlemap.

Esempi:
    python generator/generate.py --all
    python generator/generate.py safehouse
    python generator/generate.py safehouse --seed 42
    python generator/generate.py --list
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

from themes import build_safehouse  # noqa: E402

PRESETS = {
    "safehouse": (build_safehouse, 1101),
}


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera le battlemap di Nebbia")
    parser.add_argument("names", nargs="*", help="nomi delle mappe (default: --all)")
    parser.add_argument("--all", action="store_true", help="genera tutte le mappe")
    parser.add_argument("--seed", type=int, default=None, help="seed globale (opzionale)")
    parser.add_argument("--out", default=str(ROOT / "maps"), help="cartella di output")
    parser.add_argument("--list", action="store_true", help="elenca le mappe disponibili")
    args = parser.parse_args()

    if args.list:
        for name, (_, seed) in PRESETS.items():
            print(f"  {name:16s} seed {seed}")
        return

    names = args.names or (list(PRESETS) if args.all else [])
    if not names:
        parser.print_help()
        return

    out = Path(args.out)
    for i, name in enumerate(names):
        if name not in PRESETS:
            print(f"[!] mappa sconosciuta: {name}")
            continue
        builder, default_seed = PRESETS[name]
        seed = args.seed if args.seed is not None else default_seed
        print(f"[*] {name} (seed {seed})...", flush=True)
        scene = builder(seed)
        img, meta, thumb = scene.save(out, name)
        print(f"    -> {img.name}  ({img.stat().st_size // 1024} KB)")
        print(f"    -> {meta.name}")


if __name__ == "__main__":
    main()
