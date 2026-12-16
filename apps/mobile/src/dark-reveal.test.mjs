import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { frameSize, poseAt, specProblems } from "./product-templates.ts";
import { buildDarkReveal, DARK_REVEAL } from "./recipes/dark-reveal.ts";

const input = {
  cutout: { uri: "file:///bottle.png", width: 484, height: 1224 },
  audioUri: "file:///dark-reveal.m4a",
  watermark: true,
};

test("Dark Reveal uses the native single-product path and original pixel layer", () => {
  const spec = buildDarkReveal({ ...input, title: "  Maison    Ambre " });
  assert.deepEqual(specProblems(spec), []);
  assert.equal(spec.product, input.cutout.uri);
  assert.deepEqual(frameSize(spec.ratio, spec.quality), {
    width: 1080,
    height: 1920,
  });
  assert.equal(spec.duration * spec.fps, 300);
  assert.equal(spec.cinematic.preset, DARK_REVEAL.id);
  assert.equal(spec.scenes, undefined);
  assert.equal(spec.relief, 0);
  assert.equal(spec.reflection, false);
  assert.equal(spec.look.harmonize, 0);
  assert.equal(spec.look.edge, 0);
  assert.equal(spec.music.uri, input.audioUri);
  assert.equal(spec.watermark, true);
  assert.deepEqual(
    spec.shots.map((shot) => shot.t),
    [6, 8],
  );
  assert.deepEqual(
    DARK_REVEAL.previewSeconds.map(
      (time) => spec.shots.findLast((shot) => shot.t <= time)?.t ?? 0,
    ),
    [0, 6, 8],
  );
  assert.deepEqual(
    spec.texts.map((text) => text.text),
    ["Maison Ambre"],
  );
  assert.deepEqual(buildDarkReveal(input).texts, []);
});

test("a long closing message stays legible and never leaves a broken emoji", () => {
  const title = "Özel koleksiyon şimdi satışta";
  const [text] = buildDarkReveal({ ...input, title }).texts;
  assert.equal(text.text.split("\n").length, 2);
  assert.equal(text.text.replace("\n", " "), title);
  assert.ok(text.y <= 0.15);
  assert.equal(buildDarkReveal({ ...input, title: "A".repeat(41) + "🌿" }).texts[0].text, "A".repeat(41));
});

test("wide bottles remain in the side safe area through the detail move", () => {
  const cutout = { ...input.cutout, width: 1100, height: 600 };
  const spec = buildDarkReveal({ ...input, cutout });
  for (let frame = 0; frame < spec.duration * spec.fps; frame++) {
    const time = frame / spec.fps;
    const pose = poseAt(spec.keys, time);
    const shot = spec.shots.findLast(({ t }) => t <= time);
    const zoom = shot?.zoom ?? 1;
    const width = (((pose.scale * 16) / 9) * cutout.width) / cutout.height;
    const center = zoom > 1 ? 0.5 - zoom * (shot.focusX ?? 0) * width : pose.x;
    const half = (zoom * width) / 2;
    assert.ok(center - half >= 0.06 && center + half <= 0.94);
    assert.equal(pose.yaw, 0);
    assert.equal(pose.rotation, 0);
    assert.equal(pose.opacity, 1);
  }
});

test("a narrow bottle gets a distinct shoulder detail while closing restores the hero framing", () => {
  const spec = buildDarkReveal(input);
  const [detail, closing] = spec.shots;
  assert.ok(detail.zoom >= 2);
  assert.ok(detail.focusY < 0);
  assert.equal(closing.zoom, 1);
  const hero = poseAt(spec.keys, 4.5);
  const final = poseAt(spec.keys, 9);
  assert.equal(hero.y + hero.scale / 2, final.y + final.scale / 2);
});

test("cinematic data is rejected outside supported strengths, camera geometry and duration", () => {
  const spec = buildDarkReveal(input);
  assert.ok(
    specProblems({
      ...spec,
      cinematic: { ...spec.cinematic, rearFog: NaN },
    }).includes("cinematic"),
  );
  assert.ok(specProblems({ ...spec, duration: 12 }).includes("cinematic"));
  assert.ok(
    specProblems({ ...spec, keys: [{ ...spec.keys[0], yaw: 5 }] }).includes(
      "cinematic",
    ),
  );
  assert.ok(
    !specProblems({ ...spec, cinematic: undefined }).includes("cinematic"),
  );
});

test("original photo mode preserves every edge of tall, wide and square products in the hero and close", () => {
  for (const [width, height] of [
    [600, 1500],
    [1400, 700],
    [800, 800],
  ]) {
    const cutout = { ...input.cutout, width, height };
    const spec = buildDarkReveal({
      ...input,
      cutout,
      original: true,
      title: "Parfüm",
    });
    assert.deepEqual(specProblems(spec), []);
    assert.equal(spec.cinematic, undefined);
    assert.equal(spec.music.uri, input.audioUri);
    assert.equal(spec.watermark, input.watermark);
    assert.equal(spec.texts[0].text, "Parfüm");
    assert.deepEqual(
      spec.scenes.map((s) => s.start),
      [0, 1.5, 3.5, 6, 8],
    );
    for (const scene of spec.scenes) {
      assert.equal(scene.image, cutout.uri);
      if (scene.mode === "photo") continue;
      for (const k of scene.keys) {
        assert.ok((((k.scale * width) / height) * 16) / 9 <= 0.91);
        assert.ok(k.y - k.scale / 2 > 0.2 && k.y + k.scale / 2 < 0.88);
      }
    }
  }
});

test("cinematic export uses the approved preview and requires Pro, including after restore", () => {
  const screen = readFileSync(
    new URL("../app/cinematic.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    screen,
    /if \(!isPro\)\s*\{[^}]*offerAfterPurchase[^}]*openPaywall[^;]*;\s*return;\s*\}/,
  );
  assert.match(screen, /renderProductVideo\(\s*preview.spec,/);
  assert.match(screen, /if \(cancelled\.current\) \{[\s\S]*?removeClip\(clip\);\s*\} else if \(alive\.current\)/);
  assert.match(screen, /cancelled\.current = true;\s*setCancelling\(true\);\s*cancelProductRender\(\);/);
  assert.doesNotMatch(screen, /QA_CINEMATIC|testerPro|screenshotMode/);
});
