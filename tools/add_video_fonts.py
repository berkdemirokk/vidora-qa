"""Copies the OFL fonts used for text in rendered videos into the native module
and checks that each has the Turkish letters.

    python tools/add_video_fonts.py <folder containing @expo-google-fonts packages>

The fonts come from the `@expo-google-fonts/*` npm packages (the font files are
under the SIL Open Font License; each package ships LICENSE_FONT). They are
copied to apps/mobile/modules/karevia-editor/ios/fonts/ together with the
licence texts, and the podspec bundles them as resources.
"""

from __future__ import annotations

import shutil
import struct
import sys
from pathlib import Path

DEST = Path(__file__).resolve().parent.parent / "apps" / "mobile" / "modules" / "karevia-editor" / "ios" / "fonts"

FONTS = [
    "manrope/500Medium/Manrope_500Medium.ttf",
    "manrope/700Bold/Manrope_700Bold.ttf",
    "manrope/800ExtraBold/Manrope_800ExtraBold.ttf",
    "playfair-display/500Medium/PlayfairDisplay_500Medium.ttf",
    "playfair-display/700Bold/PlayfairDisplay_700Bold.ttf",
    "cormorant-garamond/500Medium/CormorantGaramond_500Medium.ttf",
    "cormorant-garamond/700Bold/CormorantGaramond_700Bold.ttf",
    "anton/400Regular/Anton_400Regular.ttf",
    "archivo-black/400Regular/ArchivoBlack_400Regular.ttf",
]
REQUIRED = "ğĞşŞıİçÇöÖüÜ%"
NICE_TO_HAVE = "₺"  # CoreText falls back to the system font when it is missing


def tables(data: bytes) -> dict[str, int]:
    count = struct.unpack(">H", data[4:6])[0]
    out = {}
    for i in range(count):
        tag, _, offset, _ = struct.unpack(">4sIII", data[12 + 16 * i : 28 + 16 * i])
        out[tag.decode()] = offset
    return out


def postscript_name(data: bytes, table: dict[str, int]) -> str:
    off = table["name"]
    _, count, strings = struct.unpack(">HHH", data[off : off + 6])
    for i in range(count):
        pid, _, _, nid, length, o = struct.unpack(">HHHHHH", data[off + 6 + 12 * i : off + 18 + 12 * i])
        if nid == 6:
            raw = data[off + strings + o : off + strings + o + length]
            return raw.decode("utf-16-be") if pid == 3 else raw.decode("latin-1")
    return "?"


def codepoints(data: bytes, table: dict[str, int]) -> set[int]:
    off = table["cmap"]
    count = struct.unpack(">H", data[off + 2 : off + 4])[0]
    found: set[int] = set()
    for i in range(count):
        _, _, sub = struct.unpack(">HHI", data[off + 4 + 8 * i : off + 12 + 8 * i])
        s = off + sub
        fmt = struct.unpack(">H", data[s : s + 2])[0]
        if fmt == 4:
            seg2 = struct.unpack(">H", data[s + 6 : s + 8])[0]
            seg = seg2 // 2
            ends = struct.unpack(f">{seg}H", data[s + 14 : s + 14 + seg2])
            starts = struct.unpack(f">{seg}H", data[s + 16 + seg2 : s + 16 + 2 * seg2])
            for a, b in zip(starts, ends):
                found.update(range(a, b + 1))
        elif fmt == 12:
            groups = struct.unpack(">I", data[s + 12 : s + 16])[0]
            for g in range(groups):
                a, b, _ = struct.unpack(">III", data[s + 16 + 12 * g : s + 28 + 12 * g])
                found.update(range(a, b + 1))
    return found


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    DEST.mkdir(parents=True, exist_ok=True)
    failed = False
    for rel in FONTS:
        path = source / rel
        data = path.read_bytes()
        table = tables(data)
        have = codepoints(data, table)
        missing = [f"U+{ord(c):04X}" for c in REQUIRED if ord(c) not in have]
        lira = "yes" if ord(NICE_TO_HAVE) in have else "no (system fallback)"
        print(f"{path.name}: {postscript_name(data, table)}, {len(data) // 1024} KB, lira sign: {lira}, missing: {missing or 'none'}")
        failed = failed or bool(missing)
        shutil.copy(path, DEST / path.name)
    for family in sorted({rel.split("/")[0] for rel in FONTS}):
        licence = source / family / "LICENSE_FONT"
        first = licence.read_text(encoding="utf-8", errors="replace").strip().splitlines()[0]
        shutil.copy(licence, DEST / f"OFL-{family}.txt")
        print(f"{family}: {first[:90].encode('ascii', 'replace').decode()}")
    if failed:
        sys.exit("A font is missing required Turkish letters.")


if __name__ == "__main__":
    main()
