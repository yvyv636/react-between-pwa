"""Generate RE:ACT app icons from a small vector-like drawing routine."""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "icons"
OUT.mkdir(parents=True, exist_ok=True)


def make_background(size):
    """Deep forest gradient with lime + coral atmospheric glows."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    # diagonal deep-green gradient
    base_top = np.array([23, 62, 51], dtype=np.float32)
    base_bottom = np.array([9, 29, 24], dtype=np.float32)
    t = np.clip((x * 0.28 + y * 0.85) / 1.05, 0, 1)[..., None]
    arr = base_top * (1 - t) + base_bottom * t

    def glow(cx, cy, radius, color, strength):
        d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / radius
        fall = np.clip(1 - d, 0, 1) ** 2 * strength
        return np.array(color, dtype=np.float32)[None, None, :] * fall[..., None]

    arr += glow(0.28, 0.75, 0.62, (95, 123, 44), 0.68)
    arr += glow(0.84, 0.13, 0.50, (65, 52, 54), 0.65)
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def gradient_ball(size, box, top, mid, bottom, highlight=True):
    """Return an RGBA layer containing a glossy sphere inside box."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / max(w - 1, 1)) * 2 - 1
    ny = (yy / max(h - 1, 1)) * 2 - 1
    # light from top-left
    light = np.clip(0.50 - nx * 0.28 - ny * 0.34, 0, 1)
    dark = np.clip(0.5 + nx * 0.26 + ny * 0.35, 0, 1)
    t_mid = np.clip(light * 2.0, 0, 1)[..., None]
    t_dark = np.clip((dark - 0.45) * 2.2, 0, 1)[..., None]
    top_a = np.array(top, dtype=np.float32)
    mid_a = np.array(mid, dtype=np.float32)
    bottom_a = np.array(bottom, dtype=np.float32)
    rgb = mid_a * (1 - t_mid) + top_a * t_mid
    rgb = rgb * (1 - t_dark) + bottom_a * t_dark
    if highlight:
        # specular highlight top-left
        hx, hy, hr = 0.31 * w, 0.25 * h, 0.28 * w
        spec = np.clip(1 - np.sqrt((xx - hx) ** 2 + (yy - hy) ** 2) / hr, 0, 1) ** 2
        rgb += spec[..., None] * 105
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    alpha = np.zeros((h, w), dtype=np.uint8)
    D = ImageDraw.Draw(layer)
    # slightly squashed ball for a friendly molecule feel
    D.ellipse((x0, y0, x1, y1), fill=(255, 255, 255, 255))
    mask = np.array(layer.getchannel("A").crop((x0, y0, x1, y1)))
    ball = Image.fromarray(rgb, "RGB").convert("RGBA")
    ball.putalpha(Image.fromarray(mask, "L"))
    layer.alpha_composite(ball, (x0, y0))
    return layer


def orbit_points(cx, cy, rx, ry, rotation_deg, steps=260):
    rot = math.radians(rotation_deg)
    cr, sr = math.cos(rot), math.sin(rot)
    pts = []
    for i in range(steps + 1):
        a = i / steps * math.tau
        px, py = math.cos(a) * rx, math.sin(a) * ry
        pts.append((cx + px * cr - py * sr, cy + px * sr + py * cr))
    return pts


def render_icon(scale=1.0, size=1024):
    """Base composition in 1024-space; scale around centre for maskable safe zone."""
    img = make_background(size)
    # subtle dotted grid for science texture
    grid = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    for gx in range(80, size, 120):
        for gy in range(80, size, 120):
            gd.ellipse((gx - 4, gy - 4, gx + 4, gy + 4), fill=(245, 249, 230, 22))
    img.alpha_composite(grid)

    def S(v):
        """Scale coordinate around centre (512,512)."""
        return 512 + (v - 512) * scale

    # orbit
    orbit = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    od = ImageDraw.Draw(orbit)
    cx, cy = S(512), S(500)
    rx, ry = 410 * scale, 178 * scale
    pts = orbit_points(cx, cy, rx, ry, -32, 300)
    od.line(pts, fill=(215, 255, 82, 190), width=max(2, int(26 * scale)), joint="curve")
    # small orbit dots
    for a in (-0.4, 2.55):
        px = cx + math.cos(a) * rx * math.cos(math.radians(-32)) - math.sin(a) * ry * math.sin(math.radians(-32))
        py = cy + math.cos(a) * rx * math.sin(math.radians(-32)) + math.sin(a) * ry * math.cos(math.radians(-32))
        r = 20 * scale
        od.ellipse((px - r, py - r, px + r, py + r), fill=(215, 255, 82, 245))
    img.alpha_composite(orbit)

    # bond lines behind the atoms
    bonds = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bonds)
    # big lime atom -> coral atom -> small white atom
    p_lime = (S(434), S(552))
    p_coral = (S(696), S(368))
    p_white = (S(762), S(706))
    bd.line([p_lime, p_coral], fill=(248, 244, 232, 245), width=max(2, int(48 * scale)))
    bd.line([p_coral, p_white], fill=(248, 244, 232, 245), width=max(2, int(38 * scale)))
    img.alpha_composite(bonds)

    # atom halos / shadows
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.ellipse((S(434) - 194 * scale, S(552) - 186 * scale + 20 * scale, S(434) + 194 * scale, S(552) + 186 * scale + 20 * scale), fill=(0, 12, 9, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26 * scale))
    img.alpha_composite(shadow)

    # atom helper: exact circle radius scaled
    def ball(cx, cy, r, top, mid, bottom):
        cx, cy, r = S(cx), S(cy), r * scale
        box = (int(cx - r), int(cy - r), int(cx + r), int(cy + r))
        layer = gradient_ball(size, box, top, mid, bottom)
        # soft outline
        d = ImageDraw.Draw(layer)
        d.ellipse((box[0] + 3, box[1] + 3, box[2] - 3, box[3] - 3), outline=(255, 255, 255, 74), width=max(2, int(8 * scale)))
        img.alpha_composite(layer)

    # small white atom behind
    ball(762, 706, 91, (255, 253, 243), (239, 234, 218), (183, 180, 166))
    # coral atom
    ball(696, 368, 137, (255, 190, 158), (255, 121, 94), (184, 57, 45))
    # lime atom
    ball(434, 552, 192, (244, 255, 167), (215, 255, 82), (140, 171, 47))

    # tiny decorative spark top-right
    if scale >= 0.9:
        spark = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        spd = ImageDraw.Draw(spark)
        sx, sy, sr = 259, 252, 46
        pts = []
        for i in range(8):
            ang = -math.pi / 2 + i * math.pi / 4
            rr = sr if i % 2 == 0 else sr * 0.25
            pts.append((sx + math.cos(ang) * rr, sy + math.sin(ang) * rr))
        spd.polygon(pts, fill=(248, 244, 232, 230))
        img.alpha_composite(spark)

    # subtle fine grain to keep it from looking flat
    rng = np.random.default_rng(11)
    arr = np.array(img.convert("RGB"), dtype=np.int16)
    noise = rng.normal(0, 1.25, (size, size, 1)).astype(np.float32)
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def save_resized(img, size, path):
    out = img.resize((size, size), Image.Resampling.LANCZOS)
    # RGB is enough for app icons (opaque)
    out.convert("RGB").save(path, format="PNG", optimize=True)


def main():
    normal = render_icon(scale=1.0)
    save_resized(normal, 512, OUT / "icon-512.png")
    save_resized(normal, 192, OUT / "icon-192.png")
    save_resized(normal, 180, OUT / "apple-touch-icon.png")
    save_resized(normal, 32, OUT / "favicon-32.png")
    # maskable: extra safe zone, full-bleed background
    mask = render_icon(scale=0.80)
    save_resized(mask, 512, OUT / "icon-maskable-512.png")
    print("icons written:", sorted(p.name for p in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
