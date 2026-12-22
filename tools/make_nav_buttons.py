#!/usr/bin/env python3
"""Side-nav buttons in Chakra Petch Bold (the in-game Juggernaut typeface, OFL).

Re-letters the mockup buttons in place (keeping their original icons) and builds
the custom buttons (Join the Crew, Wiki, Roadmap, Map) from the clean pill.

    pip install numpy pillow
    python3 tools/make_nav_buttons.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
UI = ROOT / "assets" / "ui"
FONT = ROOT / "tools" / "fonts" / "ChakraPetch-Bold.ttf"

PILL = (52, 17, 262, 68)     # the pill's inside, around the icon and label
ICON_C = (86, 42)            # icon centre
LABEL_X = 134                # label's left edge
LABEL_CY = 43                # label's vertical centre (cap height)
SS = 4                       # supersampling for the drawn art


def blur(a, sigma):
    """Separable Gaussian blur of a float array (H, W)."""
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    a = np.pad(a, r, mode="edge")
    a = np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 1, a)
    return np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), 0, a)


def erase_box(rgba, box, lum_thresh=75):
    """Paint bright foreground pixels out inside box from the smooth pill around them."""
    a = np.asarray(rgba).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3:]
    x0, y0, x1, y1 = box
    lum = rgb.max(2)
    mask = np.zeros(lum.shape, bool)
    mask[y0:y1, x0:x1] = lum[y0:y1, x0:x1] > lum_thresh
    m = Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5))
    mask = np.asarray(m) > 0
    keep = (~mask).astype(np.float32)
    out = rgb.copy()
    done = np.zeros(mask.shape, bool)
    for r in (3, 6, 12):
        den = blur(keep, r)
        fill = np.dstack([blur(rgb[..., c] * keep, r) for c in range(3)]) / np.maximum(den, 1e-4)[..., None]
        ok = mask & ~done & (den > 0.15 if r < 12 else den > 0)
        out[ok] = fill[ok]
        done |= ok
    return Image.fromarray(np.dstack([out, alpha]).clip(0, 255).astype(np.uint8), "RGBA")


def erase(rgba):
    """Paint both the icon and label out of the pill."""
    return erase_box(rgba, PILL)


def rehue(rgba, hue_deg, sat=1.0):
    """Turn the coloured pill to another hue; the grey rim and the blue side gems stay."""
    hsv = np.asarray(rgba.convert("RGB").convert("HSV")).astype(np.float32)
    a = np.asarray(rgba)[..., 3]
    x0, y0, x1, y1 = PILL
    m = np.zeros(a.shape, np.float32)
    m[y0 - 8:y1 + 8, x0 - 12:x1 + 36] = 1
    m = blur(m, 3)
    m *= np.clip((hsv[..., 1] - 40) / 60, 0, 1)
    h = hsv.copy()
    h[..., 0] = hue_deg / 360 * 255
    h[..., 1] = np.clip(hsv[..., 1] * sat, 0, 255)
    out = hsv * (1 - m[..., None]) + h * m[..., None]
    rgb = Image.fromarray(out.astype(np.uint8), "HSV").convert("RGB")
    return Image.merge("RGBA", (*rgb.split(), Image.fromarray(a)))


def glow_layer(shape_l, colour, radius, strength):
    g = shape_l.filter(ImageFilter.GaussianBlur(radius))
    g = g.point(lambda v: min(255, int(v * strength)))
    layer = Image.new("RGBA", shape_l.size, colour + (0,))
    layer.putalpha(g)
    return layer


def paint(shape_l, top, bottom):
    """A vertical gradient (like the mockup's icons and labels) in a shape."""
    w, h = shape_l.size
    grad = np.linspace(0, 1, h)[:, None, None]
    col = (np.array(top)[None, None] * (1 - grad) + np.array(bottom)[None, None] * grad)
    img = Image.fromarray(np.repeat(col, w, 1).astype(np.uint8), "RGB").convert("RGBA")
    img.putalpha(shape_l)
    return img


def heart(size):
    s = size * SS
    m = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(m)
    r = s * 0.26
    cy = s * 0.36
    d.ellipse((s * 0.5 - 2 * r + s * 0.02, cy - r, s * 0.5 + s * 0.02, cy + r), fill=255)
    d.ellipse((s * 0.5 - s * 0.02, cy - r, s * 0.5 + 2 * r - s * 0.02, cy + r), fill=255)
    d.polygon([(s * 0.5 - 2 * r + s * 0.05, cy + r * 0.45), (s * 0.5 + 2 * r - s * 0.05, cy + r * 0.45), (s * 0.5, s * 0.92)], fill=255)
    return m


def cog(size, teeth=8):
    s = size * SS
    m = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(m)
    c = s / 2
    ro, ri = s * 0.47, s * 0.36
    pts = []
    for i in range(teeth * 4):
        ang = (i / (teeth * 4)) * 2 * np.pi
        rad = ro if (i % 4) in (1, 2) else ri
        pts.append((c + rad * np.cos(ang), c + rad * np.sin(ang)))
    d.polygon(pts, fill=255)
    d.ellipse((c - ri * 0.98, c - ri * 0.98, c + ri * 0.98, c + ri * 0.98), fill=255)
    hole = s * 0.15
    d.ellipse((c - hole, c - hole, c + hole, c + hole), fill=0)
    return m


def route(size):
    """A flight route: three waypoints on a winding path, the last a ring (where it is headed)."""
    s = size * SS
    m = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(m)
    pts = [(s * 0.14, s * 0.84), (s * 0.40, s * 0.52), (s * 0.66, s * 0.66), (s * 0.84, s * 0.18)]
    d.line(pts, fill=255, width=int(s * 0.075), joint="curve")
    for x, y in pts[:3]:
        r = s * 0.1
        d.ellipse((x - r, y - r, x + r, y + r), fill=255)
    x, y = pts[3]
    ro, ri = s * 0.16, s * 0.08
    d.ellipse((x - ro, y - ro, x + ro, y + ro), fill=255)
    d.ellipse((x - ri, y - ri, x + ri, y + ri), fill=0)
    return m


def compass(size):
    """A navigation compass star inside a thin ring with cardinal ticks."""
    s = size * SS
    m = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(m)
    c = s / 2
    ro, ri = s * 0.46, s * 0.37
    d.ellipse((c - ro, c - ro, c + ro, c + ro), fill=255)
    d.ellipse((c - ri, c - ri, c + ri, c + ri), fill=0)
    arm, waist = s * 0.36, s * 0.095
    pts = [
        (c, c - arm), (c + waist, c - waist),
        (c + arm, c), (c + waist, c + waist),
        (c, c + arm), (c - waist, c + waist),
        (c - arm, c), (c - waist, c - waist),
    ]
    d.polygon(pts, fill=255)
    core = s * 0.055
    d.ellipse((c - core, c - core, c + core, c + core), fill=0)
    return m


def label(text, px, tracking=1.6):
    """Chakra Petch Bold (Juggernaut) uppercase with clean sci-fi tracking."""
    text = text.upper()
    font = ImageFont.truetype(str(FONT), px * SS)
    track = round(tracking * SS)
    cap = font.getbbox("H")
    cap_top, cap_h = cap[1], cap[3] - cap[1]
    advances = []
    total_w = 0
    for i, ch in enumerate(text):
        w = round(font.getlength(ch))
        advances.append((ch, total_w))
        total_w += w + (track if i + 1 < len(text) else 0)
    pad = 8 * SS
    m = Image.new("L", (total_w + 2 * pad, cap_h + 2 * pad), 0)
    d = ImageDraw.Draw(m)
    for ch, x in advances:
        d.text((pad + x, pad - cap_top), ch, font=font, fill=255)
    return m, cap_h / SS


def down(m):
    return m.resize((m.width // SS, m.height // SS), Image.LANCZOS)


def draw_label(art, text, glow, px=27, label_x=LABEL_X, label_cy=LABEL_CY,
               top=(246, 248, 252), bottom=(194, 206, 224), tracking=1.6):
    lm, cap = label(text, px, tracking=tracking)
    lm = down(lm)
    lab = Image.new("L", art.size, 0)
    lab.paste(lm, (label_x - 8, round(label_cy - 8 - cap / 2)))
    shadow = Image.new("RGBA", art.size, (0, 0, 0, 0))
    shadow.putalpha(ImageChops.offset(lab, 1, 2).filter(ImageFilter.GaussianBlur(1.2)).point(lambda v: v * 0.85))
    art.alpha_composite(shadow)
    art.alpha_composite(glow_layer(lab, glow, 3, 0.65))
    art.alpha_composite(paint(lab, top, bottom))


def make(base_img, out, text, icon, glow, hue=None, sat=1.0, px=27, label_x=LABEL_X, tracking=1.6):
    btn = erase(base_img.copy())
    if hue is not None:
        btn = rehue(btn, hue, sat)
    art = Image.new("RGBA", btn.size, (0, 0, 0, 0))
    ic = down(icon)
    pos = (ICON_C[0] - ic.width // 2, ICON_C[1] - ic.height // 2)
    full = Image.new("L", btn.size, 0)
    full.paste(ic, pos)
    art.alpha_composite(glow_layer(full, glow, 4, 1.4))
    art.alpha_composite(paint(full, (236, 244, 255), (176, 206, 240)))
    draw_label(art, text, glow, px=px, label_x=label_x, tracking=tracking)
    btn.alpha_composite(art)
    btn.save(UI / out)
    print(f"  assets/ui/{out}  {btn.width}x{btn.height}")


def relabel(src_img, out, text, glow, erase_x0=120, erase_x1=262, px=27, label_x=LABEL_X,
            top=(246, 248, 252), bottom=(194, 206, 224), tracking=1.6, lum_thresh=75):
    """Replace only the text label on a mockup button, keeping its original icon and rim intact."""
    h = src_img.height
    cy = round(h * 0.51)
    btn = erase_box(src_img.copy(), (erase_x0, 20, erase_x1, h - 20), lum_thresh=lum_thresh)
    art = Image.new("RGBA", btn.size, (0, 0, 0, 0))
    draw_label(art, text, glow, px=px, label_x=label_x, label_cy=cy, top=top, bottom=bottom, tracking=tracking)
    btn.alpha_composite(art)
    btn.save(UI / out)
    print(f"  assets/ui/{out}  {btn.width}x{btn.height}")


if __name__ == "__main__":
    home_orig = Image.open(UI / "nav-home.png").convert("RGBA")
    support_orig = Image.open(UI / "nav-support.png").convert("RGBA")

    # Custom-icon buttons built from clean pills
    make(support_orig, "nav-donate.png", "Join the Crew", heart(30), (190, 140, 255), px=19, label_x=108, tracking=0.9)
    make(home_orig, "nav-wiki.png", "Wiki", cog(44), (110, 240, 170), hue=145, sat=0.7, px=28, label_x=136)
    make(home_orig, "nav-roadmap.png", "Roadmap", route(44), (255, 110, 130), hue=350, sat=0.85, px=25, label_x=130, tracking=1.3)
    make(home_orig, "nav-map.png", "Map", compass(44), (90, 225, 255), hue=195, sat=0.9, px=28, label_x=136)

    # Mockup-icon buttons re-lettered in Chakra Petch Bold (original icons and rims kept untouched)
    relabel(Image.open(UI / "nav-download.png").convert("RGBA"), "nav-download.png", "Download", (255, 165, 80),
            erase_x0=118, erase_x1=278, px=24, label_x=122, top=(255, 232, 184), bottom=(224, 172, 108), tracking=1.1, lum_thresh=85)
    relabel(home_orig, "nav-home.png", "Home", (90, 180, 255), erase_x0=126, erase_x1=240, px=28, label_x=136)
    relabel(Image.open(UI / "nav-gallery.png").convert("RGBA"), "nav-gallery.png", "Gallery", (90, 180, 255),
            erase_x0=122, erase_x1=268, px=26, label_x=130, tracking=1.3)
    relabel(Image.open(UI / "nav-about.png").convert("RGBA"), "nav-about.png", "About", (80, 220, 240),
            erase_x0=124, erase_x1=246, px=27, label_x=134)
