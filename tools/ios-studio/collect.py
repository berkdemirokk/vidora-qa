"""Preserve partial proof even if a semantic assertion or a digest check fails."""
from hashlib import sha256
from pathlib import Path
import sys

REQUIRED = ["01-studio","02-chooser","03-sky-text","04-ember-text","05-workspace","06-drafts","07-ember-resumed","08-sky-resumed","09-cut","10-result","11-share","12-saved","13-library"]
OPTIONAL = ["14-compact","15-picker","16-chooser-large","17-editor-large"]

def collect(roots, dest):
    dest.mkdir(parents=True, exist_ok=True)
    paths = {name: set() for name in REQUIRED + OPTIONAL}
    for root in roots:
        if not root.is_dir():
            continue
        for path in root.rglob("*.png"):
            if path.stem in paths and not path.is_symlink() and dest.resolve() not in path.resolve().parents:
                paths[path.stem].add(path.resolve())
    seen, issues, lines = {}, [], []
    for name, files in paths.items():
        if not files and name in OPTIONAL:
            continue
        variants = {}
        for f in files:
            data = f.read_bytes()
            if not data.startswith(b"\x89PNG\r\n\x1a\n") or b"IEND" not in data[-16:]:
                issues.append("invalid PNG " + name)
                continue
            variants[sha256(data).hexdigest()] = data
        if len(variants) != 1:
            issues.append(f"{name}: expected one distinct file, found {len(variants)}")
            continue
        digest, data = next(iter(variants.items()))
        (dest / (name + ".png")).write_bytes(data)
        lines.append(f"{digest}  {name}.png")
        if digest in seen:
            issues.append(f"duplicate {seen[digest]} / {name}")
        seen[digest] = name
    (dest / "SHA256SUMS.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    if issues:
        raise ValueError(", ".join(issues))

if __name__ == "__main__":
    collect([Path(x) for x in sys.argv[2:]], Path(sys.argv[1]))

