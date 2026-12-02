#!/usr/bin/env python3
"""Compare two registered silhouette masks and optionally write a color overlay."""

import argparse
from pathlib import Path

from PIL import Image, ImageChops


def load_mask(path: Path) -> Image.Image:
    with Image.open(path) as image:
        channel = image.getchannel("A") if "A" in image.getbands() else image.convert("L")
        return channel.point(lambda value: 255 if value >= 128 else 0, mode="1")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("render", type=Path)
    parser.add_argument("--overlay", type=Path)
    args = parser.parse_args()

    reference = load_mask(args.reference)
    render = load_mask(args.render)
    if reference.size != render.size:
        parser.error("Masks need the same camera framing and pixel dimensions.")

    overlap = ImageChops.logical_and(reference, render)
    union = ImageChops.logical_or(reference, render)
    union_pixels = union.histogram()[255]
    if not union_pixels:
        parser.error("Both masks are empty.")

    common_pixels = overlap.histogram()[255]
    reference_only = ImageChops.logical_xor(reference, overlap)
    render_only = ImageChops.logical_xor(render, overlap)
    print(f"IoU {common_pixels / union_pixels:.3f}")
    print(f"Reference only {reference_only.histogram()[255]} px")
    print(f"Render only {render_only.histogram()[255]} px")

    if args.overlay:
        overlay = Image.new("RGB", reference.size, "#171e28")
        overlay.paste("#7d8996", mask=overlap)
        overlay.paste("#58d7fa", mask=reference_only)
        overlay.paste("#f49d50", mask=render_only)
        overlay.save(args.overlay)


if __name__ == "__main__":
    main()
