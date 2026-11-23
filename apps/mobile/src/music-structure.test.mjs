// Run with: node --test apps/mobile/src/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { renderLoop } from "./music/synth.ts";
import { MOOD_IDS, moodForCut, climaxFromShots, musicOptionsForCut } from "./music/moods.ts";
import { integratedLufs } from "./music/loudness.ts";

const RATE = 44100;
const f32 = (pcm, from = 0, to = pcm.length) =>
  Float32Array.from(pcm.subarray(from, to), (v) => v / 32768);
const rms = (pcm, a, b) => {
  let s = 0;
  for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += pcm[i] * pcm[i];
  return Math.sqrt(s / ((b - a) * RATE));
};

test("every mood lands near -16 LUFS and has a real dynamic range", () => {
  for (const mood of MOOD_IDS) {
    const pcm = renderLoop("pulse", 110, 12, RATE, { mood, climax: 7.5 });
    const lufs = integratedLufs(f32(pcm), RATE);
    assert.ok(Math.abs(lufs + 16) < 0.8, `${mood} ${lufs}`);
    // Short-term loudness (3 s windows): intro against drop at least 3 LU apart.
    const win = (a) => integratedLufs(f32(pcm, a * RATE, (a + 3) * RATE), RATE);
    assert.ok(win(5.5) - win(0) >= 3, `${mood} range ${win(5.5) - win(0)}`);
    assert.ok(pcm.every((v) => v > -32768));
  }
});

test("the drop lands on the climax second", () => {
  const pcm = renderLoop("pulse", 120, 12, RATE, { mood: "energetic", climax: 8 });
  assert.ok(rms(pcm, 8, 8.4) > rms(pcm, 0.3, 1.5) * 2); // drop against intro
  assert.ok(rms(pcm, 8, 8.4) > rms(pcm, 5, 6.5) * 1.2); // drop against build
});

test("the outro rings out and fades instead of cutting off", () => {
  for (const mood of MOOD_IDS) {
    const pcm = renderLoop("house", 120, 10, RATE, { mood, climax: 6 });
    const edges = [8.2, 8.8, 9.3, 9.6, 9.85, 10];
    const tail = edges.slice(0, -1).map((a, i) => rms(pcm, a, edges[i + 1]));
    assert.ok(tail[4] < tail[0] * 0.5, `${mood} ${tail}`);
    assert.ok(tail[4] > 0, "still a tail");
    assert.ok(Math.abs(pcm[pcm.length - 1]) <= 2);
  }
});

test("moods differ, default mood follows the pattern, climax changes the track", () => {
  const a = renderLoop("pulse", 120, 6, RATE, { mood: "calm" });
  assert.notDeepEqual(a, renderLoop("pulse", 120, 6, RATE, { mood: "energetic" }));
  assert.deepEqual(renderLoop("chill", 120, 6), renderLoop("chill", 120, 6, RATE, { mood: "calm" }));
  assert.notDeepEqual(
    renderLoop("pop", 120, 6, RATE, { climax: 2.5 }),
    renderLoop("pop", 120, 6, RATE, { climax: 4 }),
  );
  assert.throws(() => renderLoop("pop", 120, 6, RATE, { mood: "x" }));
});

test("cut helpers pick the mood and the last flash before the close", () => {
  assert.equal(moodForCut("sakin-luks", 100), "calm");
  assert.equal(moodForCut("ritim", 120), "energetic");
  assert.equal(moodForCut("doruk", 80), "energetic");
  assert.equal(moodForCut("new-cut", 90), "calm");
  const shots = [
    { start: 0, end: 4 },
    { start: 4, end: 8, transition: { kind: "flash" } },
    { start: 8, end: 9, transition: { kind: "flash" } },
    { start: 9, end: 10, transition: { kind: "flash" } },
  ];
  assert.equal(climaxFromShots(shots), 8);
  assert.equal(climaxFromShots([{ start: 0, end: 10 }]), 6.2);
  assert.deepEqual(musicOptionsForCut({ id: "ritim", bpm: 120, shots }), {
    mood: "energetic",
    climax: 8,
  });
});
