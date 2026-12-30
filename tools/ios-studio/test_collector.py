from pathlib import Path
from tempfile import TemporaryDirectory
from collect import REQUIRED, collect
import struct, zlib

def png(n):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB",1,1,8,2,0,0,0)) + chunk(b"IDAT",zlib.compress(bytes([0,n,10,20]))) + chunk(b"IEND",b"")

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    nested = root / "raw/maestro/2026-12-30/run/screens"
    nested.mkdir(parents=True)
    for i,name in enumerate(REQUIRED):
        (nested / (name + ".png")).write_bytes(png(i))
    (nested / "failure.png").write_bytes(png(13))
    assert not list((root / "raw").glob("0[1-9]-*.png"))
    collect([root / "raw"], root / "ok")
    assert len(list((root / "ok").glob("*.png"))) == len(REQUIRED)
    target = nested / (REQUIRED[-1] + ".png")
    for label,data in [("duplicate", png(0)),("invalid PNG", b"broken"),("expected one", None)]:
        if data is None:
            target.rename(nested / "wrong-name.png")
        else:
            target.write_bytes(data)
        try:
            collect([root / "raw"], root / label)
        except ValueError as e:
            assert label in str(e)
            assert (root / label / (REQUIRED[0]+".png")).exists()
        else:
            raise AssertionError(label)
    print("Nested capture, explicit filenames, duplicate, corrupt, missing and partial proof checks passed")

