"""Windows ikonunu gerçek TAILLESS FOX logosundan üretir.

Kaynak: build/tailless-fox-logo-v2.png (2048x2048 RGBA ana kopya)
Çıktı:  build/icon.ico (16..256 arası boyutlar)
Kullanım: python build/generate-icon.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).parent
SOURCE = ROOT / "tailless-fox-logo-v2.png"
OUTPUT = ROOT / "icon.ico"
SIZES = (16, 24, 32, 48, 64, 128, 256)


def main():
    logo = Image.open(SOURCE).convert("RGBA")
    images = [logo.resize((size, size), Image.Resampling.LANCZOS) for size in SIZES]
    images[-1].save(OUTPUT, format="ICO", sizes=[(size, size) for size in SIZES])
    print(f"Generated {OUTPUT} ({OUTPUT.stat().st_size} bytes) from {SOURCE.name}")


if __name__ == "__main__":
    main()
