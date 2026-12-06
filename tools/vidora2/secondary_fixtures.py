"""Prepare reproducible QA fixtures from four licensed Wikimedia Commons photos."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from urllib.parse import quote

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

SOURCES = {
    "bag": (
        "Black_handbag.jpg", "Tahrirchiqiz", "CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/",
        "3ce09a6f89de3f349dd1460e3c716082746a3fa0fc04bbe70e075d7b2d1b6a29",
    ),
    "shoes": (
        "Running_shoes.jpg", "Kulmalukko", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/",
        "10dda30f23e23331a6e7a0db86cf2a1fabe95463218ae769ef2973e6e6f30b34",
    ),
    "jewelry": (
        "750-white_gold_ring.jpg", "Mauro Cateb", "CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/",
        "2dfa1fb806e46bbfe53b28c072a2638b01f7555403ad7d21dfbc9b7aed940188",
    ),
    "cosmetics": (
        "Lipstick,_Cosmetics.jpg", "Jubair1985", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/",
        "f1b805105bde5f046299cfe120e9e7b342cd019ecff94742252d4bf9e760cd39",
    ),
}

# Coordinates are from EXIF-corrected views with a 600px longest side.
MATTES = {
    "bag": (
        [(96, 458), (99, 294), (94, 286), (94, 267), (97, 257), (109, 252), (144, 247),
         (146, 233), (148, 211), (147, 187), (152, 156), (160, 139), (171, 126), (188, 116),
         (208, 114), (225, 121), (235, 135), (246, 154), (256, 177), (272, 200), (278, 219),
         (294, 231), (303, 240), (314, 243), (341, 242), (352, 248), (359, 263), (362, 348),
         (371, 354), (367, 376), (372, 397), (373, 410), (366, 418), (363, 442), (96, 462)],
        [[(172, 245), (171, 235), (164, 224), (159, 209), (158, 185), (162, 160), (172, 143),
          (187, 130), (205, 127), (220, 132), (230, 146), (243, 173), (256, 192), (260, 207),
          (257, 224), (248, 245)]],
    ),
    "shoes": (
        [(23, 177), (22, 166), (28, 150), (46, 140), (54, 117), (77, 73), (99, 54), (160, 54),
         (184, 45), (205, 34), (235, 21), (242, 10), (255, 9), (263, 19), (289, 29), (296, 39),
         (304, 60), (335, 84), (363, 96), (411, 110), (489, 118), (516, 127), (530, 139),
         (537, 155), (530, 181), (516, 203), (488, 222), (457, 237), (455, 248), (431, 254),
         (393, 258), (377, 258), (359, 261), (345, 257), (326, 258), (304, 252), (281, 256),
         (252, 250), (221, 244), (177, 244), (157, 242), (119, 233), (75, 215), (47, 201),
         (27, 185)],
        [],
    ),
    "jewelry": (
        [(224, 224), (231, 191), (242, 163), (255, 138), (280, 112), (307, 90), (326, 89),
         (340, 94), (333, 100), (348, 106), (367, 111), (389, 117), (406, 122), (396, 137),
         (382, 149), (366, 165), (350, 190), (341, 221), (328, 246), (315, 269), (307, 288),
         (299, 295), (291, 290), (285, 274), (271, 267), (239, 247), (237, 254), (230, 246)],
        [],
    ),
    "cosmetics": (
        [(154, 121), (156, 102), (164, 86), (175, 74), (189, 67), (207, 67), (220, 72),
         (232, 82), (242, 98), (248, 119), (248, 154), (247, 236), (242, 249), (246, 257),
         (247, 303), (245, 517), (249, 532), (245, 545), (236, 551), (213, 554), (186, 553),
         (167, 549), (158, 541), (157, 528), (157, 284), (156, 253), (155, 203)],
        [],
    ),
}

CONDITIONS = {
    "phone-style": ("synthetic", "Resize, crop off-center, rotate, soften and recompress the source photo."),
    "clean-studio": ("synthetic", "Hand-traced subject matte over a plain gradient with a diffuse shadow."),
    "complex-background": ("synthetic", "Hand-traced subject matte over a procedurally generated shelf scene."),
    "low-light": ("synthetic", "Reduce gain and add a color cast, deterministic noise and vignetting."),
    "high-resolution": ("real", "Original source JPEG delivered byte for byte."),
}


def read_source(source_dir, name, expected_hash):
    path = source_dir / name
    if not path.exists():
        key = hashlib.md5(name.encode()).hexdigest()
        url = f"https://upload.wikimedia.org/wikipedia/commons/{key[0]}/{key[:2]}/{quote(name)}"
        data = subprocess.check_output(["curl", "-fLsS", "--max-time", "45", url])
    else:
        data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected_hash:
        raise ValueError(f"Unexpected SHA-256 for {name}")
    if not path.exists():
        path.write_bytes(data)
    return data


def isolate(photo, category):
    outline, holes = MATTES[category]
    ratio = max(photo.size) / 600
    mask = Image.new("L", photo.size)
    draw = ImageDraw.Draw(mask)
    draw.polygon([(round(x * ratio), round(y * ratio)) for x, y in outline], fill=255)
    for hole in holes:
        draw.polygon([(round(x * ratio), round(y * ratio)) for x, y in hole], fill=0)
    product = photo.convert("RGBA").crop(mask.getbbox())
    product.putalpha(mask.filter(ImageFilter.GaussianBlur(0.85 * ratio)).crop(mask.getbbox()))
    return product


def composite(product, complex_background):
    size = (1200, 1500)
    ramp = Image.linear_gradient("L").resize(size)
    scene = ImageOps.colorize(ramp, "#f5f2eb", "#9e9d9a").convert("RGBA")
    if complex_background:
        geometry = ImageDraw.Draw(scene)
        geometry.rectangle((0, 825, 1199, 1499), fill="#9e775a")
        geometry.rectangle((0, 820, 1199, 835), fill="#6e5746")
        for n in range(15):
            geometry.line((0, 895 + n * 36, 1199, 870 + n * 40), fill="#866348", width=3)
        geometry.rounded_rectangle((525, 260, 1035, 800), 16, fill="#5f685d")
        geometry.rectangle((550, 285, 1008, 770), fill="#8d9c83")
        geometry.ellipse((660, 420, 940, 700), fill="#bbaa85")
        geometry.ellipse((53, 314, 385, 755), fill="#817366")
        geometry.rectangle((55, 562, 382, 820), fill="#817366")
        for n in range(9):
            geometry.line((187, 558, 20 + n * 42, 350 - n * 19), fill="#526752", width=15)
            geometry.ellipse((n * 41, 310 - n * 19, 81 + n * 41, 357 - n * 19), fill="#69795e")
        scene = scene.filter(ImageFilter.GaussianBlur(8))
    product = ImageOps.contain(product, (870, 870), Image.Resampling.LANCZOS)
    x = (size[0] - product.width) // 2
    y = (size[1] - product.height) // 2 + 80
    shadow = Image.new("RGBA", size)
    base = y + product.height - 4
    ImageDraw.Draw(shadow).ellipse((x, base - 20, x + product.width, base + 35), fill=(20, 17, 12, 80))
    scene = Image.alpha_composite(scene, shadow.filter(ImageFilter.GaussianBlur(29)))
    scene.alpha_composite(product, (x, y))
    return scene.convert("RGB")


def simulate_phone(photo):
    phone = ImageOps.contain(photo, (1180, 1180), Image.Resampling.LANCZOS)
    phone = phone.rotate(2.3, Image.Resampling.BICUBIC)
    margin = round(min(phone.size) * 0.027)
    crop = (margin, margin, phone.width - margin * 2, phone.height - margin)
    phone = phone.crop(crop).filter(ImageFilter.GaussianBlur(0.65))
    return ImageEnhance.Color(phone).enhance(0.86)


def simulate_low_light(photo, seed):
    low = ImageOps.contain(photo, (1400, 1400), Image.Resampling.LANCZOS)
    pixels = np.asarray(low, dtype=np.float32)
    y, x = np.ogrid[-1:1:complex(low.height), -1:1:complex(low.width)]
    vignette = np.clip(0.48 - 0.14 * (x * x + y * y), 0.14, 0.48)
    rng = np.random.default_rng(seed)
    adjusted = pixels * vignette[..., None] * np.array([1.05, 0.87, 0.77])
    adjusted += rng.normal(0, 3.4, pixels.shape)
    return Image.fromarray(np.uint8(np.clip(adjusted, 0, 255)))


def generate(source_dir, output):
    source_dir.mkdir(parents=True, exist_ok=True)
    output.mkdir(parents=True, exist_ok=True)
    records = []
    for seed, (category, details) in enumerate(SOURCES.items()):
        name, author, license_name, license_url, source_hash = details
        original = read_source(source_dir, name, source_hash)
        with Image.open(source_dir / name) as image:
            photo = ImageOps.exif_transpose(image).convert("RGB")
        product = isolate(photo, category)
        images = {
            "phone-style": simulate_phone(photo),
            "clean-studio": composite(product, complex_background=False),
            "complex-background": composite(product, complex_background=True),
            "low-light": simulate_low_light(photo, seed),
        }
        folder = output / category
        folder.mkdir(exist_ok=True)
        for condition, (capture, changes) in CONDITIONS.items():
            path = folder / f"{condition}.jpg"
            if condition == "high-resolution":
                path.write_bytes(original)
                dimensions = photo.size
            else:
                image = images[condition]
                image.save(path, quality=72 if condition == "phone-style" else 91, optimize=True)
                dimensions = image.size
            records.append({
                "path": str(path.relative_to(output)),
                "category": category,
                "condition": condition,
                "capture": capture,
                "modification": changes,
                "displayDimensions": list(dimensions),
                "sourceTitle": name,
                "sourceUrl": f"https://commons.wikimedia.org/wiki/File:{quote(name)}",
                "sourceSha256": source_hash,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "author": author,
                "license": license_name,
                "licenseUrl": license_url,
            })
    (output / "manifest.json").write_text(json.dumps({"fixtures": records}, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", required=True, type=Path, help="Cache for verified source JPEGs")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    generate(args.source_dir, args.output)
