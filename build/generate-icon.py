from pathlib import Path

from PIL import Image, ImageDraw

OUTPUT = Path(__file__).with_name("icon.ico")
SIZES = (16, 24, 32, 48, 64, 128, 256)
CANVAS = 1024
AMBER = (242, 163, 60, 255)
AMBER_DARK = (196, 112, 25, 255)
INK = (20, 19, 16, 255)
INK_LIGHT = (32, 30, 25, 255)
WHITE = (238, 233, 222, 255)


def rounded_rectangle(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def draw_icon(size):
    scale = CANVAS / size
    image = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    rounded_rectangle(draw, (54, 54, 970, 970), radius=190, fill=INK, outline=AMBER_DARK, width=22)
    rounded_rectangle(draw, (150, 178, 874, 728), radius=115, fill=INK_LIGHT, outline=AMBER, width=24)

    draw.ellipse((288, 286, 736, 734), fill=AMBER)
    draw.ellipse((388, 386, 636, 634), fill=INK)

    draw.rounded_rectangle((142, 118, 882, 190), radius=36, fill=AMBER)
    for x in (232, 312, 392):
        draw.ellipse((x - 20, 138, x + 20, 178), fill=INK)

    draw.arc((292, 372, 732, 664), start=205, end=510, fill=WHITE, width=34)
    image = image.resize((size, size), Image.Resampling.LANCZOS)
    return image


def main():
    images = [draw_icon(size) for size in SIZES]
    images[-1].save(OUTPUT, format="ICO", sizes=[(size, size) for size in SIZES])
    print(f"Generated {OUTPUT} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
