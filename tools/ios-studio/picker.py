from pathlib import Path
p=Path("apps/mobile/src/product.ts")
data=p.read_bytes()
nl=b"\r\n" if b"\r\n" in data else b"\n"
anchor=b'export async function pickProductPhotos(selectionLimit = 1): Promise<string[]> {'
assert data.count(anchor)==1
# Only the main simulator has these files. When absent the native picker runs unmodified.
fixture = """
  const fixture = new File(Paths.cache, "vidora-qa-input.jpg");
  if (fixture.exists) {
    const target = new File(Paths.cache, "vidora-qa-" + Date.now() + ".jpg");
    fixture.copySync(target);
    return [target.uri];
  }
"""
p.write_bytes(data.replace(anchor,anchor+fixture.encode().replace(b"\n",nl)))
