import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isWholePhotoCutout, specProblems } from "./product-templates.ts";
import { cutoutTrusted } from "./recipes/stage.ts";
import { buildDarkReveal, DARK_REVEAL } from "./recipes/dark-reveal.ts";

const screen = readFileSync(new URL("../app/cinematic.tsx", import.meta.url), "utf8");
const start = screen.indexOf("async function previewShots() {");
const end = screen.indexOf("\n  async function render()", start);
assert.ok(start >= 0 && end > start);
// Run the production preview callback, not a duplicate of its decision tree.
const code = ts.transpile(screen.slice(start, end) + "\npreviewShots();", {
  target: ts.ScriptTarget.ES2022,
});
const photo = { uri: "file:///gallery/labelled-bottle.jpg", sample: false };
const size = { width: 671, height: 999 };
async function previewWith(mask, mode = "studio") {
  let currentMode = mode;
  let preview = null;
  let error = "";
  let finishCount = 0;
  let cutoutCalls = 0;
  const discarded = [];
  const stages = [];
  const fallbackEvents = [];
  const specTimes = [];
  await runInNewContext(code, {
    operation: { current: null }, photo, alive: { current: true }, mode,
    imageInfo: async uri => {
      assert.equal(uri, photo.uri);
      return size;
    },
    filmCutout: async uri => {
      assert.equal(uri, photo.uri);
      cutoutCalls++;
      if (mask instanceof Error) throw mask;
      return mask;
    },
    Asset: { loadAsync: async () => [{ localUri: "file:///audio.m4a" }] },
    soundtrack: {}, isWholePhotoCutout, cutoutTrusted, buildDarkReveal, DARK_REVEAL,
    title: "Bottle", LocalizedError: Error, setBusy() {}, setError: e => { error = e; },
    setPreviewWork: value => stages.push(JSON.parse(JSON.stringify(value))),
    setFallback: value => fallbackEvents.push(value),
    setMode: value => { currentMode = value; }, setPreview: value => { preview = value; },
    exportStill: async (spec, time) => {
      assert.deepEqual(specProblems(spec), []);
      specTimes.push(time);
      return "frame-" + time + ".jpg";
    },
    discard: uris => { discarded.push(...uris); }, describeError: String, t: (_tr, en) => en,
    finish: () => { finishCount++; },
  });
  return { currentMode, preview, discarded, specTimes, cutoutCalls, finishCount, error, stages, fallbackEvents };
}

test("ordinary gallery JPEG with a safely sized mask uses studio previews from that mask only", async () => {
  const mask = { uri: "file:///mask.png", width: 260, height: 590, fill: 0.6 };
  const { preview, currentMode, discarded, specTimes, finishCount } = await previewWith(mask);
  assert.equal(currentMode, "studio");
  assert.equal(preview.spec.product, mask.uri);
  assert.equal(preview.mask, mask.uri);
  assert.equal(preview.spec.cinematic.preset, "dark-reveal");
  assert.equal(preview.frames.length, 3);
  assert.deepEqual(specTimes, [4.5, 6.8, 9]);
  assert.deepEqual(discarded, []);
  assert.equal(finishCount, 1);
});

for (const [name, mask] of [
  ["no subject", null],
  ["whole image", { uri: "whole.png", width: 671, height: 999, fill: 0.7 }],
  ["small fragment", { uri: "fragment.png", width: 160, height: 400, fill: 0.6 }],
  ["opaque backdrop", { uri: "opaque.png", width: 260, height: 590, fill: 0.93 }],
]) test(name + " safely falls back to the exact original JPEG for all three frames", async () => {
  const out = await previewWith(mask);
  assert.equal(out.currentMode, "original");
  assert.equal(out.preview.spec.product, photo.uri);
  assert.equal(out.preview.spec.cinematic, undefined);
  assert.equal(out.preview.mask, undefined);
  assert.equal(out.preview.frames.length, 3);
  assert.ok(out.preview.spec.scenes.every(scene => scene.image === photo.uri));
  assert.deepEqual(out.discarded, mask ? [mask.uri] : []);
  assert.equal(out.error, "");
});

test("explicit original photo choice never asks the native cutout", async () => {
  const out = await previewWith(null, "original");
  assert.equal(out.cutoutCalls, 0);
  assert.equal(out.preview.spec.product, photo.uri);
});
test("an unreadable photo or storage error does not falsely announce successful fallback", async () => {
  const out = await previewWith(new Error("storage failed"));
  assert.equal(out.currentMode, "studio");
  assert.equal(out.preview, null);
  assert.match(out.error, /storage failed/);
  assert.equal(out.finishCount, 1);
});

 test("gallery preview reports real frame completion and reliable fallback", async () => {
  const out = await previewWith(null);
  assert.deepEqual(out.stages, [{stage:"source"}, {stage:"mask"}, ...[0,1,2,3].map(completed => ({stage:"frames",completed,total:3}))]);
  assert.deepEqual(out.fallbackEvents,[false,true]);
  const manual = await previewWith(null,"original");
  assert.equal(manual.stages.some(s => s.stage==="mask"),false);
  assert.deepEqual(manual.fallbackEvents,[]);
});

test("preview status renders only completed frame markers and announces source and mask stages", () => {
  const start = screen.indexOf("function PreviewWorkStatus(");
  const end = screen.indexOf("\nfunction discard(", start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpile(screen.slice(start,end) + "\nPreviewWorkStatus({work,t});", {
    target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React,
  });
  const render = work => runInNewContext(code, {
    work,t: (_tr,en) => en,
    React: {createElement: (type,props,...children) => ({type,props,children})},
    View:"View", Text:"Text", styles:{status:{},label:{}}, Space:{xs:4}, Theme:{line:"line",text:"text"},
  });
  const source = render({stage:"source"});
  assert.equal(source.children[0].children[0],"Preparing the photo…");
  assert.equal(source.children[0].props.accessibilityLiveRegion,"polite");
  assert.equal(source.children[1],false);
  const mask = render({stage:"mask"});
  assert.equal(mask.children[0].children[0],"Cutting out the product…");
  const frames=render({stage:"frames",completed:2,total:3});
  assert.equal(frames.children[0].children[0],"Preparing shots 2/3…");
  assert.deepEqual(Array.from(frames.children[1].children[0],child=>child.props.style.backgroundColor),["text","text","line"]);
});
