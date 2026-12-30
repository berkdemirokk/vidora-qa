// Run the actual screen callback with lightweight state/IO doubles. This
// targets the source-replacement contract rather than the React renderer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const create = readFileSync(new URL("../app/create.tsx", import.meta.url), "utf8");
const cinematic = readFileSync(new URL("../app/cinematic.tsx", import.meta.url), "utf8");
const take = (source, begin, end) => {
  const start = source.indexOf(begin);
  assert.notEqual(start, -1);
  const stop = source.indexOf(end, start + begin.length);
  assert.notEqual(stop, -1);
  return source.slice(start + begin.length, stop);
};
const first = { uri: "file:///old-label.png", width: 400, height: 800 };
const replacement = { uri: "file:///new-label.png", width: 450, height: 850 };
function editor(existing) {
  const details = {
    headline: existing ? "Old bottle" : "",
    price: existing ? "999" : "",
    oldPrice: existing ? "1299" : "",
    badge: existing ? "Sale" : "",
    cta: existing ? "Order Old bottle" : "Order now",
    lines: existing ? ["Old notes", "10ml", ""] : ["", "", ""],
  };
  let extras = [{ source: "file:///extra.jpg", cutout: { uri: "file:///extra.png" }, tried: true }];
  let current = existing ? first : null;
  const scope = {
    next: replacement, ask: true, cutout: current,
    editTarget: {}, draftMeta: { current: {} }, savedKey: {}, heroStyle: {},
    aiShotsNow: { current: [] }, isSample: false, extrasNow: { current: extras },
    NO_SHOTS: [null, null, null], askShotCategory: {}, editorial: true,
    discardEditorFile: () => {}, t: (_tr, en) => en,
    setExtras: (value) => { extras = typeof value === "function" ? value(extras) : value; },
    setCutout: (value) => { current = value; },
    ...Object.fromEntries(["Headline", "Price", "OldPrice", "Badge", "Cta", "Lines"].map(name =>
      ["set" + name, value => { details[name[0].toLowerCase() + name.slice(1)] = value; }],
    )),
    ...Object.fromEntries(["Output", "ShowResult", "Scene", "AiShots", "IsSample", "AiCopy", "AiNote", "PaywallProof", "PaywallVideo"].map(name => ["set" + name, () => {}])),
  };
  runInNewContext(take(create, "const openEditor = (next: Cutout, ask = false) => {", "\n  };"), scope);
  return { details: JSON.parse(JSON.stringify(details)), extras, current };
}

test("new real main photo cannot carry an old product name, prices, details or extra photo", () => {
  const state = editor(true);
  assert.deepEqual(state.details, { headline: "", price: "", oldPrice: "", badge: "", cta: "Order now", lines: ["", "", ""] });
  assert.equal(state.extras.length, 0);
  assert.equal(state.current.uri, replacement.uri);
});
test("first gallery selection keeps the other photos selected in the same picker", () => {
  const state = editor(false);
  assert.equal(state.extras.length, 1);
  assert.equal(state.current.uri, replacement.uri);
});

test("Dark Reveal clears prior title only after a different photo was successfully chosen", async () => {
  const choose = take(cinematic, "async function choosePhoto(sample = false) {", "\n  }");
  let title = "Old bottle campaign";
  let photo = { uri: "file:///old.jpg", sample: false };
  let preview = { frames: ["old-frame.jpg"] };
  let mode = "original";
  let next = null;
  const run = () => runInNewContext("(async () => {" + choose + "})()", {
    sample: false,
    photo,
    operation: { current: null }, alive: { current: true },
    setBusy() {}, setError() {}, finish() {},
    pickProductPhoto: async () => next, setPhoto: value => { photo = value; },
    setFallback() {}, setMode: value => { mode = value; }, setPreview: value => { preview = value; },
    setTitle: value => { title = value; }, describeError: String, t: (_tr, en) => en,
  });
  await run(); // cancel the picker
  assert.equal(title, "Old bottle campaign");
  assert.deepEqual(preview, { frames: ["old-frame.jpg"] });
  next = "file:///new.jpg";
  await run();
  assert.equal(photo.uri, next);
  assert.equal(title, "");
  assert.equal(mode, "studio");
  assert.equal(preview, null);
});
