import assert from "node:assert/strict";
import test from "node:test";
import { Image } from "./test-support/react-native.mjs";
import { nativeModules } from "./test-support/expo.mjs";
await import("./test-support/register.mjs");

nativeModules.set("KareviaProduct", {
  async cutout(uri) {
    if (uri.endsWith("bottle.jpg"))
      return { uri: "mask.png", width: 420, height: 920, fill: 0.6 };
    if (uri.endsWith("box.jpg"))
      return { uri: "full.png", width: 999, height: 1490, fill: 0.995 };
    throw new Error(uri.split("/").at(-1));
  },
});
Image.getSize = (uri, ok, fail) => uri.includes("broken") ? fail() : ok(1000, 1500);
const { prepareProductPhoto } = await import("./product.ts");

test("editor and batch use a readable original when no subject can be isolated", async () => {
  for (const code of ["product-no-subject", "product-cutout-failed"]) {
    const uri = "file:///cache/" + code;
    const { cutout, size, whole } = await prepareProductPhoto(uri, true);
    assert.deepEqual(size, { width: 1000, height: 1500 });
    assert.deepEqual(cutout, { uri, ...size });
    assert.equal(whole, true);
    await assert.rejects(prepareProductPhoto(uri, false), { code });
  }
});

test("missing pixels, low storage and background stops must not turn into a successful mask", async () => {
  for (const code of ["product-no-space", "product-cutout-backgrounded"]) {
    await assert.rejects(prepareProductPhoto("file:///cache/" + code, true), { code });
  }
  await assert.rejects(prepareProductPhoto("file:///broken/product-no-subject", true), /Could not open/);
});

test("whole-image masks never become product layers and true masks retain their measurements", async () => {
  assert.equal((await prepareProductPhoto("file:///box.jpg", true)).whole, true);
  const item = await prepareProductPhoto("file:///bottle.jpg", true);
  assert.equal(item.whole, false);
  assert.equal(item.cutout.fill, 0.6);
});
