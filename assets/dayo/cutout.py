"""Cut Dayo's poses out of the Flow pose sheet and remove the off-white background.

    python assets/dayo/cutout.py

Reads assets/dayo/source/pose-sheet.jpg (3 x 2 grid) and hero.jpg, writes
transparent PNGs to assets/dayo/<pose>.png. Background removal: pixels that
are close to the sheet's off-white AND connected to the cell border become
transparent; the soft floor shadow keeps a little alpha so Dayo still sits on
the ground. Holes inside the character are never cleared.
"""

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).parent
POSES = ['calm', 'paid', 'invested', 'guard', 'skipped', 'signing']
OUT = 512  # square output, transparent


def cut(img: Image.Image) -> Image.Image:
    rgb = np.asarray(img.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    # Background colour: median of the border pixels (each cell's off-white differs slightly).
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    near = (dist < 130) & (sat < 28)  # background or grey shadow, never green/gold/ink

    # Flood fill from the border through "near background" pixels only.
    seen = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if near[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if near[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and near[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))

    alpha = np.full((h, w), 255.0)
    # Cleared region: fully transparent where it matches the background, a soft shadow where it is darker.
    shade = np.clip((dist - 8) / 110, 0, 1)
    alpha[seen] = (shade[seen] ** 1.4) * 150
    a = Image.fromarray(alpha.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    # The shadow is drawn in ink, so it reads as a shadow on light and dark screens alike.
    px = rgb.copy()
    px[seen] = (15, 26, 20)
    out = Image.fromarray(px.astype(np.uint8))
    out.putalpha(a)
    return out


def fit(img: Image.Image) -> Image.Image:
    """Trim to content, then centre on a square canvas with Dayo standing on a common baseline."""
    box = img.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
    img = img.crop(box)
    scale = (OUT * 0.9) / max(img.size)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGBA', (OUT, OUT), (0, 0, 0, 0))
    canvas.paste(img, ((OUT - img.width) // 2, OUT - img.height - round(OUT * 0.04)), img)
    return canvas


def main():
    sheet = Image.open(HERE / 'source' / 'pose-sheet.jpg')
    cw, ch = sheet.width / 3, sheet.height / 2
    inset = 6  # skip the faint seams between cells
    for i, name in enumerate(POSES):
        col, row = i % 3, i // 3
        cell = sheet.crop((round(col * cw) + inset, round(row * ch) + inset, round((col + 1) * cw) - inset, round((row + 1) * ch) - inset))
        fit(cut(cell)).save(HERE / f'{name}.png', optimize=True)
        print('wrote', name)
    fit(cut(Image.open(HERE / 'source' / 'hero.jpg'))).save(HERE / 'hero.png', optimize=True)
    print('wrote hero')


if __name__ == '__main__':
    main()
