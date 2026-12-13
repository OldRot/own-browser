"""Yeni sekme arka planları: 10 farklı gece/gündüz sahnesi (düz illüstrasyon).

Dış görsel indirilmez; tüm sahneler PIL ile prosedürel çizilir.
Çıktı: src/renderer/assets/wallpapers/<id>.jpg (1600x900)
Kullanım: python build/generate-wallpapers.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

W, H = 1600, 900
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "src" / "renderer" / "assets" / "wallpapers"
OUT_DIR.mkdir(parents=True, exist_ok=True)
LOGO = ROOT / "build" / "tailless-fox-logo.png"


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(stops):
    col = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / (H - 1)
        for i in range(len(stops) - 1):
            if stops[i][0] <= t <= stops[i + 1][0]:
                local = (t - stops[i][0]) / max(0.0001, stops[i + 1][0] - stops[i][0])
                col.putpixel((0, y), lerp(stops[i][1], stops[i + 1][1], local))
                break
    return col.resize((W, H)).convert("RGBA")


def stars(img, count, ymax, seed, bright=True):
    rng = random.Random(seed)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(count):
        x, y = rng.uniform(0, W), rng.uniform(0, ymax)
        r = rng.uniform(0.7, 2.0)
        a = int(rng.uniform(70, 230)) if bright else int(rng.uniform(30, 110))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 250, 235, a))
    return Image.alpha_composite(img, layer)


def moon(img, x, y, r):
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((x - r * 2.1, y - r * 2.1, x + r * 2.1, y + r * 2.1), fill=(215, 210, 195, 42))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(10)))
    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse((x - r, y - r, x + r, y + r), fill=(238, 233, 220, 255))
    d.ellipse((x - r * 0.35, y - r * 0.3, x - r * 0.05, y), fill=(216, 210, 194, 255))
    d.ellipse((x + r * 0.15, y + r * 0.25, x + r * 0.38, y + r * 0.48), fill=(216, 210, 194, 255))
    return img


def ridge(img, points, color, base_y=H):
    d = ImageDraw.Draw(img, "RGBA")
    d.polygon(points + [(W, base_y), (0, base_y)], fill=color)
    return img


def pine(d, x, base_y, height, color):
    trunk_w = height * 0.07
    d.rectangle((x - trunk_w / 2, base_y - height * 0.18, x + trunk_w / 2, base_y), fill=color)
    for i, frac in enumerate((0.45, 0.65, 0.85, 1.0)):
        w = height * 0.34 * (1.05 - frac * 0.62)
        top = base_y - height * frac
        bot = top + height * 0.30
        d.polygon([(x - w, bot), (x + w, bot), (x, top - height * 0.22)], fill=color)


def pine_detailed(d, x, base_y, height, color, rng):
    """Katmanlı dallar + iğne vuruşlarıyla dokulu çam."""
    trunk_w = height * 0.07
    d.rectangle((x - trunk_w / 2, base_y - height * 0.16, x + trunk_w / 2, base_y), fill=color)
    tiers = 5
    for i in range(tiers):
        frac = 0.30 + i * 0.17
        cy = base_y - height * (frac + 0.22)
        w = height * 0.36 * (1.08 - frac * 0.72)
        d.polygon([(x - w, cy + height * 0.20), (x + w, cy + height * 0.20), (x, cy - height * 0.16)], fill=color)
        # İğne vuruşları: dal uçlarından aşağı sarkan ince çizgiler
        for _ in range(26):
            nx = x + rng.uniform(-w, w) * 0.92
            ny = cy + rng.uniform(-height * 0.06, height * 0.20)
            ln = rng.uniform(height * 0.05, height * 0.11)
            shade = tuple(min(255, c + rng.randint(-14, 22)) for c in color[:3]) + (255,)
            d.line((nx, ny, nx + rng.uniform(-4, 4), ny + ln), fill=shade, width=2)


def brick_texture(d, x0, y0, x1, y1, seed):
    rng = random.Random(seed)
    row_h = 17
    y = y0
    while y < y1:
        d.line((x0, y, x1, y), fill=(0, 0, 0, 52), width=2)
        offset = 14 if (int(y) // row_h) % 2 else 0
        x = x0 + offset
        while x < x1:
            d.line((x, y, x, min(y + row_h, y1)), fill=(0, 0, 0, 40), width=2)
            x += 28
        y += row_h


def canopy(d, cx, cy, r, colors, rng, count=110):
    for _ in range(count):
        ang = rng.uniform(0, math.tau)
        dist = abs(rng.gauss(0, r * 0.42))
        x = cx + math.cos(ang) * dist
        y = cy + math.sin(ang) * dist * 0.72
        rr = rng.uniform(r * 0.10, r * 0.24)
        d.ellipse((x - rr, y - rr * 0.8, x + rr, y + rr * 0.8), fill=rng.choice(colors))


def lit_windows(d, boxes, seed):
    rng = random.Random(seed)
    for (x0, y0, x1, y1) in boxes:
        cols = max(1, int((x1 - x0) / 24))
        rows = max(1, int((y1 - y0) / 32))
        for c in range(cols):
            for r in range(rows):
                if rng.random() < 0.42:
                    continue
                wx = x0 + 8 + c * 24
                wy = y0 + 10 + r * 32
                d.rounded_rectangle((wx, wy, wx + 7, wy + 12), radius=2, fill=(255, 190, 92, 240))


def sitting_fox(d, cx, base_y, s, color):
    """Oturan tilki silüeti (profil, sağa bakıyor). s: ölçek (yükseklik ~150*s)."""
    def P(points):
        return [(cx + x * s, base_y + y * s) for x, y in points]

    # Kuyruk: yere serili (solda)
    d.polygon(P([(-38, 0), (-92, -2), (-104, -16), (-82, -28), (-44, -16)]), fill=color)
    # Gövde + baş (tek parça profil)
    d.polygon(P([
        (-44, 0), (-52, -26), (-54, -52), (-44, -76), (-28, -94),   # arka hat (kalça->sırt)
        (-16, -108), (-4, -112),                                     # boyun->kafa arkası
        (2, -136), (16, -144), (24, -126),                           # kulak 1
        (34, -132), (42, -114),                                      # kulak 2
        (50, -108), (76, -96), (84, -90),                            # alın->burun ucu
        (58, -82), (46, -76),                                        # çene
        (42, -58), (44, -30), (48, -8), (62, 0)                      # göğüs->ön pati
    ]), fill=color)


def add_grain_vignette(img, seed=99, grain_alpha=13, vig=0.36):
    rng = random.Random(seed)
    grain = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grain)
    for _ in range(5200):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        a = int(rng.uniform(4, grain_alpha))
        shade = rng.choice([(255, 255, 255), (0, 0, 0)])
        gd.point((x, y), fill=shade + (a,))
    img = Image.alpha_composite(img, grain)
    mask = Image.new("L", (W, H), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse((-W * 0.25, -H * 0.35, W * 1.25, H * 1.35), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(180))
    black = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    inv = mask.point(lambda v: int((255 - v) * vig))
    black.putalpha(inv)
    return Image.alpha_composite(img, black)


def cloud(img, x, y, w, color=(200, 205, 225, 26)):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for (dx, dy, r) in [(0, 0, 0.32), (-0.28, 0.06, 0.24), (0.3, 0.05, 0.26), (0.08, -0.1, 0.28)]:
        d.ellipse((x + dx * w - r * w, y + dy * w * 0.4 - r * w * 0.36, x + dx * w + r * w, y + dy * w * 0.4 + r * w * 0.36), fill=color)
    return Image.alpha_composite(img, layer.filter(ImageFilter.GaussianBlur(10)))


def birds(d, spots, color=(12, 12, 18, 255), s=14):
    for (x, y) in spots:
        d.arc((x - s, y - s * 0.55, x, y + s * 0.45), start=200, end=330, fill=color, width=3)
        d.arc((x, y - s * 0.55, x + s, y + s * 0.45), start=210, end=340, fill=color, width=3)


def scene_castle():
    rng = random.Random(11)
    img = gradient([(0, (7, 11, 26)), (0.45, (24, 22, 46)), (0.68, (66, 40, 52)), (0.84, (126, 76, 52)), (1, (28, 22, 28))])
    img = stars(img, 320, int(H * 0.62), 7)
    img = moon(img, 1350, 170, 54)
    img = cloud(img, 340, 150, 520)
    img = cloud(img, 1080, 230, 640, (190, 195, 220, 20))
    _d = ImageDraw.Draw(img, "RGBA")
    birds(_d, [(1240, 290), (1295, 262), (1350, 292), (1185, 318)], s=13)
    img = ridge(img, [(0, 700), (220, 640), (420, 690), (640, 620), (860, 680), (1080, 630), (1300, 690), (1520, 650), (1600, 675)], (17, 19, 32, 255))
    img = ridge(img, [(0, 860), (300, 780), (560, 720), (760, 665), (900, 640), (1180, 640), (1360, 690), (1600, 790)], (13, 11, 15, 255))
    d = ImageDraw.Draw(img, "RGBA")
    d.rectangle((0, 810, W, H), fill=(10, 13, 20, 255))
    for _ in range(110):
        x, y = rng.uniform(0, W), rng.uniform(820, 890)
        d.line((x, y, x + rng.uniform(14, 64), y), fill=(240, 200, 140, int(rng.uniform(18, 70))), width=2)
    wall, edge = (26, 22, 29, 255), (58, 48, 58, 255)

    def tower(x0, ytop, x1):
        d.rectangle((x0, ytop, x1, 645), fill=wall, outline=edge)
        x = x0
        while x < x1 - 8:
            d.rectangle((x, ytop - 16, min(x + 14, x1), ytop), fill=wall)
            x += 26

    tower(688, 448, 762); tower(864, 428, 944); tower(778, 366, 840)
    # Merkez kulede sancak direği + turuncu sancak
    d.line((809, 366, 809, 316), fill=(90, 80, 70, 255), width=4)
    d.polygon([(809, 316), (809, 338), (846, 327)], fill=(255, 170, 70, 255))
    d.rectangle((754, 520, 872, 645), fill=wall, outline=edge)
    d.polygon([(688, 560), (754, 520), (754, 645), (688, 645)], fill=wall)
    d.polygon([(872, 520), (944, 560), (944, 645), (872, 645)], fill=wall)
    d.rounded_rectangle((800, 592, 840, 645), radius=18, fill=(8, 7, 10, 255))
    for (bx0, by0, bx1, by1) in [(688, 448, 762, 645), (864, 428, 944, 645), (778, 366, 840, 645), (754, 520, 872, 645)]:
        brick_texture(d, bx0, by0, bx1, by1, bx0)
    lit_windows(d, [(700, 470, 750, 630), (878, 450, 930, 630), (792, 392, 826, 580), (764, 540, 862, 630)], 12)
    for i in range(9):
        x, y = 640 + i * 52, 668 + abs(i - 4) * 9
        d.ellipse((x - 5, y - 6, x + 5, y + 6), fill=(255, 186, 92, 255))
    d.polygon([(0, H), (0, 950), (180, 990), (260, H)], fill=(7, 7, 10, 255))
    d.polygon([(W, H), (W, 960), (1440, 1000), (1360, H)], fill=(7, 7, 10, 255))
    return img


def scene_forest():
    img = gradient([(0, (6, 12, 24)), (0.55, (16, 32, 48)), (0.8, (32, 52, 64)), (1, (10, 16, 20))])
    img = stars(img, 260, int(H * 0.5), 21)
    img = moon(img, 800, 470, 120)
    d = ImageDraw.Draw(img, "RGBA")
    far_c = (20, 34, 44, 255)
    for x in range(-20, W, 46):
        pine(d, x + (18 if x % 92 == 0 else 0), 640, 150 + (x % 70), far_c)
    # Sis bantları (ağaç katmanlarının arasında)
    for (mx, my, mw) in [(320, 600, 700), (1050, 630, 800), (700, 560, 600)]:
        img = cloud(img, mx, my, mw, (190, 210, 220, 30))
    d = ImageDraw.Draw(img, "RGBA")
    img = ridge(img, [(0, 720), (400, 660), (800, 700), (1200, 665), (1600, 720)], (12, 22, 28, 255))
    d = ImageDraw.Draw(img, "RGBA")
    for x in range(10, W, 92):
        pine(d, x, 800, 210 + (x % 90), (9, 17, 21, 255))
    img = ridge(img, [(0, 800), (500, 748), (1100, 760), (1600, 810)], (7, 12, 14, 255))
    d = ImageDraw.Draw(img, "RGBA")
    # Ortada oturan tilki (ayın önünde silüet)
    sitting_fox(d, 800, 786, 1.55, (4, 6, 8, 255))
    # Ön planda çimen kümeleri
    rng_g = random.Random(23)
    for _ in range(90):
        gx, gy = rng_g.uniform(0, W), rng_g.uniform(790, 885)
        for dx in (-6, 0, 6):
            d.line((gx + dx, gy, gx + dx * 1.6, gy - rng_g.uniform(10, 22)), fill=(4, 7, 9, 255), width=3)
    # Öndeki ağaçlar yandan çerçeveler (detaylı iğne dokusu)
    pine_detailed(d, 90, 900, 380, (4, 7, 9, 255), random.Random(90))
    pine_detailed(d, 1510, 900, 420, (4, 7, 9, 255), random.Random(1510))
    pine_detailed(d, 180, 900, 300, (4, 7, 9, 255), random.Random(180))
    pine_detailed(d, 1430, 900, 310, (4, 7, 9, 255), random.Random(1430))
    return img


def scene_moon_sea():
    rng = random.Random(31)
    img = gradient([(0, (5, 9, 24)), (0.5, (18, 28, 52)), (0.62, (40, 48, 66)), (0.63, (16, 24, 38)), (1, (8, 12, 22))])
    img = stars(img, 300, int(H * 0.55), 31)
    img = moon(img, 800, 210, 92)
    img = cloud(img, 420, 140, 560, (190, 200, 230, 20))
    img = cloud(img, 1200, 300, 480, (190, 200, 230, 16))
    _d = ImageDraw.Draw(img, "RGBA")
    birds(_d, [(520, 330), (565, 310), (610, 335)], color=(230, 235, 245, 200), s=12)
    d = ImageDraw.Draw(img, "RGBA")
    # Ay yansıması sütunu
    for i in range(140):
        y = rng.uniform(575, 880)
        spread = 30 + (y - 575) * 0.55
        x = 800 + rng.uniform(-spread, spread)
        length = rng.uniform(18, 86)
        alpha = int(rng.uniform(50, 170))
        d.line((x - length / 2, y, x + length / 2, y), fill=(240, 235, 215, alpha), width=3)
    for _ in range(90):
        x, y = rng.uniform(0, W), rng.uniform(580, 890)
        if abs(x - 800) < 190 and y < 800:
            continue
        d.line((x, y, x + rng.uniform(10, 46), y), fill=(180, 200, 230, int(rng.uniform(18, 60))), width=2)
    # Uzak ada + deniz feneri
    d.polygon([(0, 575), (150, 548), (300, 575)], fill=(10, 14, 24, 255))
    d.rectangle((1268, 500, 1300, 578), fill=(14, 16, 26, 255))
    d.rectangle((1274, 486, 1294, 504), fill=(20, 22, 34, 255))
    d.polygon([(1330, 488), (1470, 510), (1300, 512)], fill=(255, 220, 140, 22))
    d.ellipse((1276, 488, 1292, 504), fill=(255, 214, 120, 255))
    # Ön planda kayalar
    d.polygon([(0, 900), (0, 820), (120, 790), (210, 840), (260, 900)], fill=(8, 10, 16, 255))
    d.polygon([(1600, 900), (1600, 830), (1500, 800), (1420, 850), (1380, 900)], fill=(8, 10, 16, 255))
    # Yelkenli silüeti
    hull = [(1050, 640), (1180, 640), (1150, 668), (1080, 668)]
    d.polygon(hull, fill=(8, 10, 18, 255))
    d.line((1115, 640, 1115, 540), fill=(8, 10, 18, 255), width=5)
    d.polygon([(1115, 545), (1115, 632), (1060, 632)], fill=(16, 20, 32, 255))
    d.polygon([(1120, 555), (1120, 632), (1168, 632)], fill=(22, 26, 40, 255))
    return img


def scene_city():
    rng = random.Random(41)
    img = gradient([(0, (8, 10, 24)), (0.6, (30, 28, 52)), (0.82, (74, 48, 58)), (1, (20, 16, 20))])
    img = stars(img, 220, int(H * 0.45), 41)
    img = moon(img, 280, 150, 44)
    layers = [((24, 26, 44, 255), 560, 130, 55), ((15, 17, 30, 255), 660, 170, 95), ((9, 10, 18, 255), 780, 220, 135)]
    for li, (color, base, wmin, wvar) in enumerate(layers):
        d = ImageDraw.Draw(img, "RGBA")
        x = -10
        while x < W:
            bw = rng.uniform(wmin, wmin + wvar)
            bh = rng.uniform(170, 420) * (0.75 + li * 0.18)
            d.rectangle((x, base - bh, x + bw, base + 240), fill=color)
            if li == 2 and rng.random() < 0.3:
                d.rectangle((x + bw * 0.42, base - bh - 26, x + bw * 0.58, base - bh), fill=color)
            x += bw + rng.uniform(6, 30)
    img = ridge(img, [(0, 800), (1600, 800)], (6, 6, 10, 255), base_y=900)
    d = ImageDraw.Draw(img, "RGBA")
    # Ön binalar pencereleri
    rng2 = random.Random(43)
    x = 8
    while x < W - 60:
        bw = rng2.uniform(120, 210)
        bh = rng2.uniform(220, 420)
        top = 800 - bh
        d.rectangle((x, top, x + bw, 900), fill=(6, 6, 11, 255))
        for _ in range(int(bh * bw / 2600)):
            wx = rng2.uniform(x + 8, x + bw - 12)
            wy = rng2.uniform(top + 12, 880)
            if rng2.random() < 0.62:
                d.rectangle((wx, wy, wx + 6, wy + 9), fill=(255, 196, 110, int(rng2.uniform(140, 255))))
        if rng2.random() < 0.35:
            d.line((x + bw / 2, top, x + bw / 2, top - 34), fill=(6, 6, 11, 255), width=3)
            d.ellipse((x + bw / 2 - 4, top - 40, x + bw / 2 + 4, top - 32), fill=(255, 90, 80, 255))
        if rng2.random() < 0.22:
            # Su kulesi silüeti
            tx = x + bw * 0.62
            d.rectangle((tx, top - 30, tx + 22, top), fill=(6, 6, 11, 255))
            d.polygon([(tx - 3, top - 30), (tx + 11, top - 48), (tx + 25, top - 30)], fill=(6, 6, 11, 255))
        x += bw + rng2.uniform(10, 34)
    # Sokak ışığı kırmızı/beyaz izleri (alt kenar)
    for _ in range(26):
        sx = rng2.uniform(0, W)
        sy = rng2.uniform(858, 888)
        col = (255, 210, 150, int(rng2.uniform(60, 150))) if rng2.random() < 0.5 else (255, 120, 110, int(rng2.uniform(40, 110)))
        d.line((sx, sy, sx + rng2.uniform(40, 130), sy), fill=col, width=3)
    img = cloud(img, 500, 170, 620, (190, 195, 225, 18))
    return img


def scene_dunes():
    img = gradient([(0, (16, 20, 48)), (0.4, (92, 52, 66)), (0.62, (196, 110, 66)), (0.78, (240, 168, 92)), (1, (120, 70, 44))])
    img = stars(img, 160, int(H * 0.32), 53, bright=False)
    d = ImageDraw.Draw(img, "RGBA")
    # Güneş
    d.ellipse((800 - 86, 500 - 86, 800 + 86, 500 + 86), fill=(255, 214, 140, 255))
    d.ellipse((800 - 120, 500 - 120, 800 + 120, 500 + 120), outline=(255, 220, 160, 90), width=3)
    layers = [
        ([(0, 620), (280, 560), (620, 610), (980, 550), (1320, 605), (1600, 565)], (150, 84, 52, 255)),
        ([(0, 720), (340, 650), (760, 700), (1150, 640), (1600, 700)], (110, 60, 40, 255)),
        ([(0, 820), (420, 750), (900, 800), (1600, 770)], (74, 40, 30, 255)),
    ]
    for pts, color in layers:
        img = ridge(img, pts, color)
        d = ImageDraw.Draw(img, "RGBA")
    # Sırt çizgilerinde ışık vuruşu
    for pts, col in layers:
        d.line(pts, fill=col[:3] + (120,), width=3, joint="curve")
    # Kaktüsler
    def cactus(x, base, h, color):
        w = h * 0.16
        d.rounded_rectangle((x - w / 2, base - h, x + w / 2, base), radius=int(w / 2), fill=color)
        rib = (color[0] + 26, color[1] + 22, color[2] + 20, 255)
        d.line((x - w * 0.18, base - h + 12, x - w * 0.18, base - 8), fill=rib, width=3)
        d.line((x + w * 0.18, base - h + 16, x + w * 0.18, base - 8), fill=rib, width=3)
        d.rounded_rectangle((x - w * 1.5, base - h * 0.72, x - w * 0.5, base - h * 0.58), radius=int(w / 2), fill=color)
        d.rounded_rectangle((x - w * 1.5, base - h * 0.72, x - w * 1.1, base - h * 0.38), radius=int(w / 2), fill=color)
        d.rounded_rectangle((x + w * 0.5, base - h * 0.58, x + w * 1.5, base - h * 0.46), radius=int(w / 2), fill=color)
        d.rounded_rectangle((x + w * 1.1, base - h * 0.58, x + w * 1.5, base - h * 0.30), radius=int(w / 2), fill=color)

    cactus(280, 790, 190, (20, 16, 14, 255))
    cactus(1330, 830, 230, (16, 12, 12, 255))
    cactus(1460, 800, 130, (16, 12, 12, 255))
    # Kum dalgalanmaları (her katman üzerinde ince kıvrımlar)
    rng_r = random.Random(59)
    for (base_y, alpha) in [(660, 60), (760, 80), (845, 100)]:
        for _ in range(16):
            sx = rng_r.uniform(0, W - 180)
            sy = base_y + rng_r.uniform(-16, 22)
            pts = [(sx + i * 18, sy + math.sin(i * 0.9) * 4) for i in range(11)]
            d.line(pts, fill=(255, 220, 180, alpha), width=2)
    # Deve izleri / yansımalar
    rng = random.Random(57)
    for _ in range(40):
        x, y = rng.uniform(0, W), rng.uniform(760, 870)
        d.line((x, y, x + rng.uniform(16, 44), y), fill=(255, 205, 150, int(rng.uniform(16, 50))), width=2)
    return img


def scene_snow():
    img = gradient([(0, (8, 14, 34)), (0.55, (22, 36, 62)), (0.8, (52, 72, 96)), (1, (96, 120, 148))])
    img = stars(img, 240, int(H * 0.5), 61)
    # Aurora şeritleri
    aur = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ad = ImageDraw.Draw(aur)
    for band, (col, ybase, amp) in enumerate([((64, 230, 170, 70), 190, 60), ((70, 170, 230, 50), 260, 80), ((150, 110, 230, 36), 140, 50)]):
        pts_top = [(x, ybase + math.sin(x / 340 + band) * amp) for x in range(0, W + 80, 80)]
        pts_bot = [(x, ybase + 120 + math.sin(x / 300 + band + 1) * amp * 0.7) for x in range(W, -80, -80)]
        ad.polygon(pts_top + pts_bot, fill=col)
    img = Image.alpha_composite(img, aur.filter(ImageFilter.GaussianBlur(18)))
    d = ImageDraw.Draw(img, "RGBA")
    # Karlı dağlar (beyaz tepeli)
    peaks = [(0, 640), (240, 470), (460, 600), (720, 420), (980, 590), (1240, 460), (1480, 600), (1600, 540)]
    img = ridge(img, peaks, (58, 74, 102, 255))
    d = ImageDraw.Draw(img, "RGBA")
    for (x, y) in [(240, 470), (720, 420), (1240, 460)]:
        d.polygon([(x - 62, y + 78), (x, y), (x + 62, y + 78), (x + 26, y + 62), (x, y + 82), (x - 26, y + 62)], fill=(226, 236, 248, 255))
    img = ridge(img, [(0, 760), (400, 700), (800, 740), (1200, 705), (1600, 750)], (34, 48, 70, 255))
    d = ImageDraw.Draw(img, "RGBA")
    for x in range(20, W, 74):
        pine_detailed(d, x, 820, 120 + (x % 80), (14, 24, 36, 255), random.Random(x))
    # Kulübe + sıcak pencere + duman
    d.rectangle((1080, 742, 1210, 812), fill=(18, 14, 12, 255))
    d.polygon([(1064, 744), (1145, 696), (1226, 744)], fill=(10, 8, 8, 255))
    d.polygon([(1064, 744), (1145, 696), (1226, 744), (1145, 712)], fill=(230, 238, 248, 255))
    # Kulübeye giden ayak izleri
    for i in range(7):
        fx = 1020 - i * 34
        fy = 812 + (i % 2) * 14
        d.ellipse((fx - 7, fy - 4, fx + 7, fy + 4), fill=(200, 218, 240, 130))
    # Çit (sol ön plan)
    for fx in (150, 230, 310, 390):
        d.rectangle((fx, 782, fx + 10, 826), fill=(16, 12, 10, 255))
    d.line((140, 794, 420, 794), fill=(16, 12, 10, 255), width=6)
    for ly in range(750, 812, 11):
        d.line((1082, ly, 1208, ly), fill=(52, 38, 26, 255), width=3)
    d.rectangle((1128, 758, 1162, 786), fill=(255, 190, 96, 255))
    d.rectangle((1180, 706, 1194, 736), fill=(12, 10, 10, 255))
    for i, r in enumerate((10, 16, 24)):
        d.ellipse((1182 - r, 690 - i * 26, 1182 + r, 690 - i * 26 + r * 1.4), fill=(220, 228, 240, int(120 - i * 32)))
    # Kar taneleri
    rng = random.Random(67)
    for _ in range(220):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        r = rng.uniform(1, 3)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255, int(rng.uniform(90, 220))))
    return img


def scene_space():
    img = gradient([(0, (4, 5, 16)), (0.6, (8, 10, 28)), (1, (14, 12, 30))])
    img = stars(img, 420, H, 71)
    # Nebula bulutları (bulanık renk lekeleri)
    neb = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    nd = ImageDraw.Draw(neb)
    for (nx, ny, nr, col) in [(350, 250, 260, (110, 70, 180, 52)), (1250, 620, 320, (40, 110, 160, 44)), (900, 150, 200, (180, 80, 140, 36))]:
        nd.ellipse((nx - nr, ny - nr * 0.55, nx + nr, ny + nr * 0.55), fill=col)
    img = Image.alpha_composite(img, neb.filter(ImageFilter.GaussianBlur(46)))
    d = ImageDraw.Draw(img, "RGBA")
    # Büyük gezegen + halka (ortada)
    cx, cy, r = 800, 430, 190
    d.ellipse((cx - r * 1.9, cy - r * 0.52, cx + r * 1.9, cy + r * 0.52), outline=(170, 190, 230, 200), width=10)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(52, 62, 96, 255))
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(120, 140, 190, 160), width=3)
    for i, (bx, by, br) in enumerate([(cx - 70, cy - 40, 34), (cx + 40, cy + 30, 24), (cx - 10, cy + 80, 18), (cx + 90, cy - 70, 14)]):
        d.ellipse((bx - br, by - br, bx + br, by + br), outline=(140, 160, 210, 150), width=3)
    # Halkanın ön kısmı
    d.pieslice((cx - r * 1.9, cy - r * 0.52, cx + r * 1.9, cy + r * 0.52), start=200, end=340, outline=(190, 205, 240, 230), width=10)
    # Atom yörüngeleri (küçük, sol üst)
    atom = Image.new("RGBA", (420, 420), (0, 0, 0, 0))
    ad = ImageDraw.Draw(atom)
    for ang in (0, 60, 120):
        ring = Image.new("RGBA", (400, 150), (0, 0, 0, 0))
        rd = ImageDraw.Draw(ring)
        rd.ellipse((8, 8, 392, 142), outline=(150, 200, 255, 200), width=4)
        atom.alpha_composite(ring.rotate(ang, resample=Image.BICUBIC, center=(210, 210)), (0, 0))
    ad = ImageDraw.Draw(atom)
    ad.ellipse((192, 192, 228, 228), fill=(200, 225, 255, 255))
    img.paste(atom, (120, 70), atom)
    # Küçük uydu + sinyal
    d = ImageDraw.Draw(img, "RGBA")
    d.rectangle((1240, 300, 1330, 340), fill=(60, 66, 88, 255))
    d.rectangle((1180, 310, 1240, 330), fill=(90, 110, 170, 255))
    d.rectangle((1330, 310, 1390, 330), fill=(90, 110, 170, 255))
    d.line((1285, 300, 1285, 262), fill=(160, 170, 200, 255), width=3)
    for rr in (18, 34, 50):
        d.arc((1285 - rr, 262 - rr, 1285 + rr, 262 + rr), start=300, end=400, fill=(170, 200, 255, 160), width=3)
    # Alt ufuk çizgisi + yansıma kırıntıları
    d.rectangle((0, 820, W, H), fill=(6, 8, 18, 255))
    rng = random.Random(73)
    for _ in range(70):
        x, y = rng.uniform(0, W), rng.uniform(832, 890)
        d.line((x, y, x + rng.uniform(12, 50), y), fill=(160, 190, 240, int(rng.uniform(20, 70))), width=2)
    return img


def scene_sakura():
    img = gradient([(0, (36, 32, 64)), (0.45, (96, 66, 92)), (0.72, (190, 120, 130)), (1, (64, 44, 52))])
    img = stars(img, 120, int(H * 0.4), 83, bright=False)
    d = ImageDraw.Draw(img, "RGBA")
    # Alçalan güneş
    d.ellipse((800 - 120, 430 - 120, 800 + 120, 430 + 120), fill=(255, 214, 170, 255))
    img = ridge(img, [(0, 660), (400, 600), (800, 645), (1200, 605), (1600, 650)], (52, 36, 52, 255))
    d = ImageDraw.Draw(img, "RGBA")
    # Pagoda (sol merkez)
    def tier(cx, top, w, h):
        d.polygon([(cx - w * 0.72, top + h * 0.4), (cx, top), (cx + w * 0.72, top + h * 0.4), (cx + w * 0.5, top + h * 0.52), (cx - w * 0.5, top + h * 0.52)], fill=(24, 16, 24, 255))
        d.rectangle((cx - w * 0.36, top + h * 0.4, cx + w * 0.36, top + h), fill=(30, 20, 30, 255))

    tier(420, 330, 300, 110)
    tier(420, 420, 360, 120)
    tier(420, 520, 430, 130)
    d.rectangle((420 - 6, 292, 420 + 6, 340), fill=(24, 16, 24, 255))
    d.ellipse((414, 278, 426, 292), fill=(24, 16, 24, 255))
    # Torii kapısı (sağ)
    d.rectangle((1180, 560, 1204, 740), fill=(96, 32, 32, 255))
    d.rectangle((1376, 560, 1400, 740), fill=(96, 32, 32, 255))
    d.polygon([(1140, 560), (1440, 560), (1412, 528), (1168, 528)], fill=(110, 38, 36, 255))
    d.rectangle((1170, 610, 1410, 632), fill=(96, 32, 32, 255))
    # Sakura ağaçları + yapraklar
    rng = random.Random(89)
    def sakura(x, base, s):
        rng_t = random.Random(int(x))
        # Gövde + dallar
        d.line((x, base, x + 14 * s, base - 120 * s), fill=(20, 14, 18, 255), width=int(10 * s))
        for (dx, dy) in [(-52, -150), (0, -185), (56, -150), (-28, -125), (34, -120)]:
            d.line((x + 8 * s, base - 105 * s, x + dx * s, base + dy * s), fill=(20, 14, 18, 255), width=int(6 * s))
        # Taç: düz lekeler yerine yoğun çiçek kümeleri (ton çeşitliliğiyle)
        pinks = [(238, 178, 195, 240), (246, 198, 210, 240), (224, 148, 172, 235), (252, 216, 226, 240)]
        for (dx, dy, r) in [(-52, -150, 62), (0, -185, 76), (56, -150, 60), (-28, -125, 48), (34, -120, 46)]:
            canopy(d, x + dx * s, base + dy * s, r * s, pinks, rng_t, count=130)

    sakura(250, 790, 1.15)
    sakura(1330, 800, 0.95)
    sakura(700, 765, 0.7)
    for _ in range(180):
        x, y = rng.uniform(0, W), rng.uniform(0, H * 0.85)
        r = rng.uniform(2, 5)
        d.ellipse((x - r, y - r * 0.7, x + r, y + r * 0.7), fill=(250, 196, 208, int(rng.uniform(90, 210))))
    # Torii'ye asılı fenerler
    for fx in (1240, 1290, 1340):
        d.rectangle((fx, 600, fx + 22, 624), fill=(255, 190, 110, 255))
        d.line((fx + 11, 584, fx + 11, 600), fill=(20, 14, 18, 255), width=3)
    img = ridge(img, [(0, 830), (800, 790), (1600, 830)], (26, 18, 26, 255))
    d = ImageDraw.Draw(img, "RGBA")
    # Yerdeki yapraklar
    rng_g2 = random.Random(91)
    for _ in range(120):
        gx, gy = rng_g2.uniform(0, W), rng_g2.uniform(800, 890)
        d.ellipse((gx - 5, gy - 3, gx + 5, gy + 3), fill=(246, 190, 200, int(rng_g2.uniform(60, 150))))
    return img


def scene_volcano():
    img = gradient([(0, (12, 10, 16)), (0.5, (34, 24, 24)), (0.75, (74, 40, 30)), (1, (16, 10, 10))])
    img = stars(img, 140, int(H * 0.4), 97, bright=False)
    d = ImageDraw.Draw(img, "RGBA")
    img = ridge(img, [(0, 720), (400, 680), (800, 710), (1200, 685), (1600, 720)], (24, 16, 16, 255))
    d = ImageDraw.Draw(img, "RGBA")
    # Volkan konisi
    d.polygon([(360, 800), (700, 300), (900, 300), (1240, 800)], fill=(22, 16, 16, 255))
    d.polygon([(700, 300), (900, 300), (922, 356), (678, 356)], fill=(40, 26, 22, 255))
    # Lav akıntıları (parlama katmanında)
    lav = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lav)
    rng = random.Random(101)
    for start_x, drift in [(790, -60), (815, 30), (848, 90)]:
        pts = [(start_x, 330)]
        x, y = start_x, 330
        for _ in range(8):
            x += drift / 8 + rng.uniform(-16, 16)
            y += 58
            pts.append((x, y))
        ld.line(pts, fill=(255, 120, 40, 230), width=9, joint="curve")
        ld.line(pts, fill=(255, 190, 90, 255), width=4, joint="curve")
    ld.ellipse((758, 306, 842, 336), fill=(255, 150, 60, 255))
    # Lav çatlakları (koninin yanlarında ince damarlar)
    for pts in [[(730, 420), (700, 500), (660, 590), (620, 690)],
                [(880, 430), (920, 520), (970, 620), (1020, 720)],
                [(770, 380), (760, 470), (735, 560)]]:
        ld.line(pts, fill=(255, 130, 50, 200), width=4, joint="curve")
        ld.line(pts, fill=(255, 195, 100, 220), width=2, joint="curve")
    img = Image.alpha_composite(img, lav.filter(ImageFilter.GaussianBlur(2)))
    d = ImageDraw.Draw(img, "RGBA")
    # Kül bulutu
    cloud = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cloud)
    for (cx, cy, r) in [(740, 250, 120), (860, 220, 150), (980, 255, 110), (800, 200, 90)]:
        cd.ellipse((cx - r, cy - r * 0.45, cx + r, cy + r * 0.45), fill=(90, 74, 70, 120))
    img = Image.alpha_composite(img, cloud.filter(ImageFilter.GaussianBlur(16)))
    # Ön zemin + kayalar + kor zerrecikleri
    img = ridge(img, [(0, 800), (500, 765), (1100, 790), (1600, 800)], (12, 9, 9, 255))
    d = ImageDraw.Draw(img, "RGBA")
    for _ in range(70):
        x, y = rng.uniform(0, W), rng.uniform(300, 860)
        r = rng.uniform(1.5, 3.5)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 170, 90, int(rng.uniform(80, 200))))
    return img


def scene_minimal():
    img = gradient([(0, (8, 8, 10)), (0.7, (12, 12, 14)), (1, (16, 15, 16))])
    # Dev soluk logo filigranı (üstte belirgin, alta doğru sönümlenen)
    try:
        logo = Image.open(LOGO).convert("RGBA").resize((980, 980))
        grad = Image.new("L", (1, 980))
        for y in range(980):
            grad.putpixel((0, y), int(56 - 40 * (y / 979)))
        grad = grad.resize((980, 980))
        alpha = logo.split()[3]
        from PIL import ImageChops
        logo.putalpha(ImageChops.multiply(alpha, grad))
        img.paste(logo, (W // 2 - 490, 40), logo)
    except Exception:
        pass
    img = stars(img, 150, int(H * 0.6), 103, bright=False)
    d = ImageDraw.Draw(img, "RGBA")
    # Ufuk çizgisi + sırt
    d.line((0, 760, W, 760), fill=(120, 120, 124, 180), width=2)
    img = ridge(img, [(0, 790), (500, 752), (900, 762), (1300, 756), (1600, 785)], (22, 22, 26, 255))
    img = cloud(img, 800, 738, 1000, (205, 212, 225, 22))
    d = ImageDraw.Draw(img, "RGBA")
    pine(d, 170, 794, 96, (8, 8, 11, 255))
    pine(d, 1440, 794, 118, (8, 8, 11, 255))
    # Sırt üstünde oturan tilki
    sitting_fox(d, 800, 764, 1.35, (2, 2, 3, 255))
    # İnce hilal (+ parıltı)
    img = cloud(img, 1260, 150, 240, (230, 230, 235, 20))
    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse((1260 - 34, 150 - 34, 1260 + 34, 150 + 34), fill=(228, 228, 230, 255))
    d.ellipse((1240 - 30, 138 - 30, 1240 + 30, 138 + 30), fill=(10, 10, 12, 255))
    # Zemin dokusu noktaları
    rng_m = random.Random(107)
    for _ in range(260):
        gx, gy = rng_m.uniform(0, W), rng_m.uniform(768, 888)
        d.point((gx, gy), fill=(200, 200, 205, int(rng_m.uniform(20, 70))))
    return img


SCENES = [
    ("castle", scene_castle),
    ("forest-fox", scene_forest),
    ("moon-sea", scene_moon_sea),
    ("city", scene_city),
    ("dunes", scene_dunes),
    ("snow-aurora", scene_snow),
    ("space", scene_space),
    ("sakura", scene_sakura),
    ("volcano", scene_volcano),
    ("minimal-fox", scene_minimal),
]


def main():
    for name, fn in SCENES:
        img = add_grain_vignette(fn(), seed=sum(ord(c) for c in name) % 997, grain_alpha=8 if name == "minimal-fox" else 13)
        out = OUT_DIR / f"{name}.jpg"
        img.convert("RGB").save(out, quality=82, optimize=True, progressive=True)
        print(f"{name}: {out.stat().st_size} bayt")
    # İletişim sayfası (2 sütun x 5 satır, küçültülmüş)
    sheet = Image.new("RGB", (W, H), (10, 10, 12))
    cell_w, cell_h = W // 2, H // 5
    for i, (name, _) in enumerate(SCENES):
        thumb = Image.open(OUT_DIR / f"{name}.jpg").resize((cell_w, cell_h))
        sheet.paste(thumb, ((i % 2) * cell_w, (i // 2) * cell_h))
    sheet_path = OUT_DIR.parent.parent / "assets" / "wallpapers-contact-sheet.jpg"
    sheet.save(sheet_path, quality=80)
    print(f"contact sheet: {sheet_path}")


if __name__ == "__main__":
    main()
