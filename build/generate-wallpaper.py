"""Yeni sekme arka planı: gece kalesi illüstrasyonu (düz stil).

Kaynak kod ile üretilir (dış görsel indirilmez).
Çıktı: src/renderer/assets/wallpaper.jpg (1920x1080)
Kullanım: python build/generate-wallpaper.py
"""
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

W, H = 1920, 1080
OUT = Path(__file__).resolve().parent.parent / "src" / "renderer" / "assets" / "wallpaper.jpg"
random.seed(7)

STOPS = [(0.0, (7, 11, 26)), (0.45, (24, 22, 46)), (0.68, (66, 40, 52)), (0.84, (126, 76, 52)), (1.0, (28, 22, 28))]


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def sky():
    col = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / (H - 1)
        for i in range(len(STOPS) - 1):
            if STOPS[i][0] <= t <= STOPS[i + 1][0]:
                local = (t - STOPS[i][0]) / (STOPS[i + 1][0] - STOPS[i][0])
                col.putpixel((0, y), lerp(STOPS[i][1], STOPS[i + 1][1], local))
                break
    return col.resize((W, H))


def main():
    img = sky().convert("RGBA")
    draw = ImageDraw.Draw(img, "RGBA")

    # Yıldızlar + ay parıltısı (ayrı katmanda bulanık)
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for _ in range(320):
        x, y = random.uniform(0, W), random.uniform(0, H * 0.62)
        r = random.uniform(0.8, 2.2)
        a = int(random.uniform(90, 230))
        gd.ellipse((x - r, y - r, x + r, y + r), fill=(255, 250, 235, a))
    gd.ellipse((1620 - 95, 170 - 95, 1620 + 95, 170 + 95), fill=(210, 205, 190, 46))
    img = Image.alpha_composite(img, glow.filter(ImageFilter.GaussianBlur(6)))
    draw = ImageDraw.Draw(img, "RGBA")
    draw.ellipse((1620 - 52, 170 - 52, 1620 + 52, 170 + 52), fill=(236, 231, 218, 255))
    draw.ellipse((1604 - 9, 150 - 9, 1604 + 9, 150 + 9), fill=(214, 208, 192, 255))
    draw.ellipse((1642 - 6, 192 - 6, 1642 + 6, 192 + 6), fill=(214, 208, 192, 255))

    # Uzak dağlar
    far = [(0, 700), (220, 640), (420, 690), (640, 620), (860, 680), (1080, 630), (1300, 690), (1520, 650), (1720, 700), (1920, 660), (1920, 800), (0, 800)]
    draw.polygon(far, fill=(17, 19, 32, 255))

    # Ön tepe (kale burası üstünde)
    hill = [(0, 860), (300, 780), (560, 720), (760, 665), (900, 640), (1180, 640), (1360, 690), (1620, 790), (1920, 880), (1920, 1080), (0, 1080)]
    draw.polygon(hill, fill=(13, 11, 15, 255))

    # Su bandı (altta ince)
    draw.rectangle((0, 980, W, H), fill=(10, 13, 20, 255))
    for _ in range(120):
        x, y = random.uniform(0, W), random.uniform(990, 1065)
        length = random.uniform(14, 70)
        alpha = int(random.uniform(20, 80))
        draw.line((x, y, x + length, y), fill=(240, 200, 140, alpha), width=2)

    # Kale: surlar ve kuleler (tepe platosunda, taban y=645)
    wall = (26, 22, 29, 255)
    wall_edge = (58, 48, 58, 255)

    def tower(x0, ytop, x1, ybase=645):
        draw.rectangle((x0, ytop, x1, ybase), fill=wall, outline=wall_edge)
        # Mazgallar
        step = 26
        x = x0
        while x < x1 - 8:
            draw.rectangle((x, ytop - 16, min(x + 14, x1), ytop), fill=wall)
            x += step
        return (x0, ytop, x1)

    tower(818, 448, 892)
    tower(1024, 428, 1104)
    tower(928, 366, 1000)
    draw.rectangle((884, 520, 1032, 645), fill=wall, outline=wall_edge)
    # Eğik sur yolları
    draw.polygon([(818, 560), (884, 520), (884, 645), (818, 645)], fill=wall)
    draw.polygon([(1032, 520), (1104, 560), (1104, 645), (1032, 645)], fill=wall)
    # Kale kapısı
    draw.rounded_rectangle((944, 592, 984, 645), radius=18, fill=(8, 7, 10, 255))

    # Yanan pencereler (parıltı katmanında)
    lights = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lights)
    windows = []
    for (x0, y0, x1, y1) in [(832, 470, 878, 630), (1038, 450, 1090, 630), (942, 392, 986, 580), (896, 540, 1020, 630)]:
        cols = max(1, int((x1 - x0) / 26))
        rows = max(1, int((y1 - y0) / 34))
        for c in range(cols):
            for r in range(rows):
                if random.random() < 0.45:
                    continue
                wx = x0 + 10 + c * 26 + random.uniform(-2, 2)
                wy = y0 + 14 + r * 34
                if 950 < wx < 980 and wy > 590:
                    continue
                windows.append((wx, wy))
    # Tepe yolu lambaları
    for i in range(9):
        x = 760 + i * 52 + random.uniform(-6, 6)
        y = 668 + abs(i - 4) * 9 + random.uniform(-3, 3)
        windows.append((x, y))
    for (x, y) in windows:
        ld.rounded_rectangle((x - 4, y - 6, x + 4, y + 6), radius=3, fill=(255, 186, 92, 235))
        ld.rectangle((x - 1, y - 3, x + 1, y + 3), fill=(255, 226, 170, 255))
    img = Image.alpha_composite(img, lights.filter(ImageFilter.GaussianBlur(3)))
    img = Image.alpha_composite(img, lights)

    # Ön siluet kayalar (köşeler)
    draw = ImageDraw.Draw(img, "RGBA")
    draw.polygon([(0, 1080), (0, 950), (180, 990), (260, 1080)], fill=(7, 7, 10, 255))
    draw.polygon([(1920, 1080), (1920, 960), (1760, 1000), (1680, 1080)], fill=(7, 7, 10, 255))

    img.convert("RGB").save(OUT, quality=82, optimize=True, progressive=True)
    print(f"Generated {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
