// WP6 rest: detented editor sheet, paywall layout, background copy gate.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the editor sheet collapses to its tab row with the controls.tsx spring", () => {
  const controls = read("src/studio/controls.tsx");
  assert.match(controls, /collapsed\?: boolean/);
  assert.match(controls, /onActiveTap/);
  // Same snap spring as SwipePanel: speed 24, no bounce.
  const sheet = controls.slice(controls.indexOf("export function EditorSheet"));
  assert.match(sheet, /Animated\.spring\(open[\s\S]*speed: 24[\s\S]*bounciness: 0/);
  assert.match(sheet, /maxHeight: space === undefined \? undefined : open\.interpolate/);
  assert.match(sheet, /outputRange: \[0, space\]/);
  assert.doesNotMatch(sheet, /setNatural|outputRange: \[0, natural\]/);
  const create = read("app/create.tsx");
  assert.match(create, /collapsed: sheetShut/);
  const player = read("src/studio/preview-player.tsx");
  assert.match(player, /<Text\s+accessibilityRole="progressbar"\s+accessibilityState=\{\{ busy: true \}\}/);
  assert.doesNotMatch(player, /style=\{styles\.statusLine\}\s+accessible\s+accessibilityState/);
  assert.match(create, /sheetShut \? "preview-shrink" : "preview-expand"/);
  assert.match(create, /onPress=\{\(\) => setSheetShut\(\(v\) => !v\)\}/);
  assert.match(read("src/studio/controls.tsx"), /if \(reduceMotion\) \{\s*open\.setValue\(shut \? 0 : 1\)/);
  assert.match(create, /onActiveTap=\{\(\) => setSheetShut/);
  // Picking another tool opens the sheet again.
  assert.match(create, /function chooseTool[\s\S]*setSheetShut\(false\)/);
});

test("render progress: proxy keeps looping; background copy only with native support", () => {
  const create = read("app/create.tsx");
  assert.match(create, /\(progress !== null && !proxy\)/);
  assert.match(create, /background: hasBackgroundRender\(\)/);
  assert.match(read("src/product.ts"), /export function hasBackgroundRender\(\): boolean/);
  const player = read("src/studio/preview-player.tsx");
  assert.match(player, /Hazırlanıyor, uygulamadan çıkabilirsin/);
  // The old line stays for builds without background rendering.
  assert.match(player, /Bitene kadar açık kalsın/);
});

test("paywall: own-video hero, two plan rows, weekly behind Diğer planlar, ids kept", () => {
  const src = read("app/paywall.tsx");
  assert.match(src, /testID="paywall-hero"/);
  // Short phones drop the hero so every plan row sits above the footer.
  assert.match(src, /heroOn = !!ownVideo && !compact/);
  assert.match(src, /compact && styles\.compactPlan/);
  assert.match(src, /compactHeading: displayMetrics\(26, MaxScale\.paywallTitle\)/);
  assert.match(src, /height \* 0\.45/);
  assert.match(src, /testID="paywall-more-plans"/);
  assert.match(read("src/pro-rules.ts"), /p\.period !== "week"/);
  assert.match(src, /planRows\(/);
  assert.match(src, /"paywall-plan-" \+ product\.period/);
  for (const id of ["paywall-buy", "paywall-close", "paywall-restore", "paywall-proof"])
    assert.ok(src.includes(id), id);
  // Prices, ids and purchase logic are not part of this layout change.
  assert.match(src, /pro\.purchase\(id\)/);
});

test("buy and restore share a synchronous lock until the store finishes", () => {
  const src = read("app/paywall.tsx");
  const run = src.slice(src.indexOf("async function run("), src.indexOf("const buy ="));
  assert.match(run, /if \(storeBusy.current\) return;\s*storeBusy.current = true;[\s\S]*await job\(\)/);
  assert.match(run, /finally \{\s*storeBusy.current = false;/);
  for (const action of ["buy", "restore"]) assert.ok(src.includes(`void run("${action}",`));
});
