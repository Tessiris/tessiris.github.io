"""Extract Logo #1 (Left: Isometric Tesseract Iris) into PNG, favicon, and Windows .ico."""

from pathlib import Path
from PIL import Image, ImageDraw

SRC = Path(r"C:\Users\Inv11\.gemini\antigravity\brain\4da0ea58-1390-4ee0-84fa-45824923cd12\tessiris_app_icon_concepts_1797674340926.jpg")
OUT_DIR = Path(r"D:\EncryptedVideoChat\static\assets")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def main() -> None:
    im = Image.open(SRC).convert("RGBA")
    w, h = im.size
    # Concept #1 is the left rounded-square icon in the 16:9 3-icon sheet
    # Crop tightly around the left icon square (centered vertically)
    side = int(h * 0.48)
    cx = int(w * 0.20)
    cy = int(h * 0.50)
    left = max(0, cx - side // 2)
    top = max(0, cy - side // 2)
    crop = im.crop((left, top, left + side, top + side))

    # Apply crisp squircle alpha mask so icon has transparent corners for Windows .ico & favicon
    size = 512
    icon_512 = crop.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((8, 8, size - 8, size - 8), radius=108, fill=255)
    icon_512.putalpha(mask)

    icon_512.save(OUT_DIR / "tessiris-logo-512.png")
    icon_512.resize((192, 192), Image.Resampling.LANCZOS).save(OUT_DIR / "tessiris-logo-192.png")
    icon_512.resize((64, 64), Image.Resampling.LANCZOS).save(OUT_DIR / "favicon.png")
    icon_512.save(
        OUT_DIR / "tessiris.ico",
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"[OK] Generated Logo #1 PNG, favicon.png, and tessiris.ico in {OUT_DIR}")


if __name__ == "__main__":
    main()
