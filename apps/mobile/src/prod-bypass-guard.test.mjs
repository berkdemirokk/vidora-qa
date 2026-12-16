// Run with: node --test apps/mobile/src/prod-bypass-guard.test.mjs
// Static guard: no QA / screenshot / tester / Pro-unlock bypass may reach a store build.
// Fails if a new ungated bypass of the known patterns is added.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const mobile = join(here, "..");
const root = join(mobile, "..", "..");
const read = (p) => readFileSync(p, "utf8").split(String.fromCharCode(13)).join("");
// Comments may name a flag; only code counts.
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const rel = (p) => relative(mobile, p).replaceAll("\\", "/");

function walk(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "Pods", "dist", ".expo", ".maestro"].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e)) && !/\.test\.mjs$/.test(name)) out.push(p);
  }
  return out;
}
const appSources = [
  ...walk(join(mobile, "app"), [".ts", ".tsx"]),
  ...walk(join(mobile, "src"), [".ts", ".tsx"]),
];

// Env names that are allowed to exist at all. A new bypass-looking name must be reviewed here.
const KNOWN_ENV = new Set([
  "EXPO_PUBLIC_SCREENSHOT_MODE",
  "EXPO_PUBLIC_TESTER_PRO",
  "EXPO_PUBLIC_ACCOUNTS",
  "EXPO_PUBLIC_CLOUD_URL",
  "EXPO_PUBLIC_QA_DIAG",
  "EXPO_PUBLIC_QA_QUALITY",
  "EXPO_PUBLIC_QA_RECIPE",
  "EXPO_PUBLIC_QA_EDITORIAL",
  "EXPO_PUBLIC_QA_LOCK",
  "EXPO_PUBLIC_QA_COVER",
  "EXPO_PUBLIC_QA_MASK",
  "EXPO_PUBLIC_QA_COVER_CONTROL",
]);
const BYPASS_NAME = /(SCREENSHOT|TESTER|QA_|BYPASS|FORCE|DEBUG|UNLOCK|SKIP|DEMO|GOD|PRO\b)/i;
// Files that may read process.env.
const ENV_READERS = new Set(["src/config.ts", "src/cloud.ts", "src/review-prompt.ts"]);
// Files that may consult the Pro-granting flags.
const PRO_FLAG_USERS = new Set([
  "src/config.ts",
  "src/pro-context.tsx",
  "src/diag.ts",
  "app/(tabs)/(settings)/settings.tsx",
  "app/batch.tsx",
]);

const eas = JSON.parse(read(join(mobile, "eas.json")));
const STORE_PROFILES = ["production", "preview"];

test("store profiles in eas.json do not enable any bypass env var", () => {
  for (const name of STORE_PROFILES) {
    const env = eas.build[name]?.env ?? {};
    for (const [k, v] of Object.entries(env)) {
      if (/SCREENSHOT_MODE|TESTER_PRO|QA_|BYPASS|FORCE/i.test(k))
        assert.ok(["0", "", "false"].includes(String(v)), `${name}.${k}=${v} enables a bypass`);
      assert.ok(KNOWN_ENV.has(k), `${name} sets unknown env ${k}; review it`);
    }
    assert.equal(env.EXPO_PUBLIC_SCREENSHOT_MODE, "0", `${name} must pin SCREENSHOT_MODE to "0"`);
  }
  assert.equal(eas.build.production.distribution, "store");
});

test("app.json carries no bypass flags in extra / env", () => {
  const raw = read(join(mobile, "app.json"));
  assert.doesNotMatch(raw, /EXPO_PUBLIC_|tester|screenshot|qa_|bypass/i);
});

test("no committed .env file feeds a bypass into store builds", () => {
  for (const dir of [mobile, root])
    for (const f of readdirSync(dir).filter((n) => n.startsWith(".env"))) {
      const t = read(join(dir, f));
      assert.doesNotMatch(t, /^\s*EXPO_PUBLIC_(SCREENSHOT_MODE|TESTER_PRO|QA_\w+)\s*=\s*"?(1|true|[a-z0-9]+)"?\s*$/im, f);
    }
});

test("only known EXPO_PUBLIC_* names are read, and only from allowed files", () => {
  for (const file of appSources) {
    const text = read(file);
    for (const m of text.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      assert.ok(ENV_READERS.has(rel(file)), `${rel(file)} reads process.env.${m[1]}; move it to src/config.ts`);
      assert.ok(KNOWN_ENV.has(m[1]), `${rel(file)}: unknown env ${m[1]} (bypass-looking: ${BYPASS_NAME.test(m[1])})`);
    }
    assert.doesNotMatch(text, /process\.env\[/, `${rel(file)} reads env dynamically`);
  }
});

test("Pro-granting flags are consulted only by reviewed files", () => {
  for (const file of appSources) {
    const text = code(read(file));
    if (/screenshotMode|testerPro/.test(text))
      assert.ok(PRO_FLAG_USERS.has(rel(file)), `${rel(file)} uses screenshotMode/testerPro; review as a bypass`);
  }
});

test("config.ts: every bypass flag is an exact-match, default-off comparison", () => {
  const text = code(read(join(mobile, "src", "config.ts")));
  for (const m of text.matchAll(/(screenshotMode|testerPro|QA_[A-Z_]+)\s*[:=][^;,]*?process\.env\.(\w+)[^;,]*/g))
    assert.match(m[0], /=== "1"|=== "(720p|1080p|instance|person|depth|color)"/, `${m[1]} not an exact-match flag`);
  assert.doesNotMatch(text, /process\.env\.\w+\s*(\?\?|\|\||!==)\s*["']?[^=]/, "env flag with truthy default");
  assert.doesNotMatch(text, /__DEV__/, "bypass keyed on __DEV__ would differ between builds");
});

test("with the production env applied, every flag in config.ts is off", () => {
  const url = pathToFileURL(join(mobile, "src", "config.ts")).href;
  for (const envSet of [{}, eas.build.production.env, eas.build.preview.env]) {
    const r = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `const m = await import(${JSON.stringify(url)}); console.log(JSON.stringify({ f: m.FEATURES, q: Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith("QA_"))) }))`],
      { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...envSet }, encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stderr);
    const { f, q } = JSON.parse(r.stdout.trim().split("\n").pop());
    assert.equal(f.screenshotMode, false);
    assert.equal(f.testerPro, false);
    for (const [k, v] of Object.entries(q)) assert.ok(!v, `${k} on in a store build (${v})`);
  }
});

test("pro-context: Pro is granted only by StoreKit or the two flags", () => {
  const text = read(join(mobile, "src", "pro-context.tsx"));
  assert.equal([...text.matchAll(/setIsPro\(true\)/g)].length, 1, "extra setIsPro(true)");
  assert.match(text, /status === "purchased"[\s\S]{0,400}setIsPro\(true\)/, "setIsPro(true) not behind a native purchase");
  assert.match(text, /isPro:\s*isPro \|\| FEATURES\.screenshotMode \|\| FEATURES\.testerPro,/, "isPro expression changed; review");
  assert.doesNotMatch(text, /useState\(true\)[\s\S]{0,40}isPro|isPro\s*=\s*true/, "isPro defaults to true");
  assert.doesNotMatch(text, /useState\(\s*(true|FEATURES)/, "isPro state initialised from a flag");
});

test("deep-link / route-param QA switches sit behind the demo flag", () => {
  const paywall = read(join(mobile, "app", "paywall.tsx"));
  assert.equal([...paywall.matchAll(/params\.qa\b/g)].length, 1);
  assert.match(paywall, /demo\s*\?\s*params\.qa/, "params.qa must be gated by demo (= screenshotMode)");
  for (const file of appSources) {
    if (rel(file) === "app/paywall.tsx") continue;
    assert.doesNotMatch(read(file), /params\.(qa|bypass|force|pro|tester|debug)\b/i, `${rel(file)} reads a bypass route param`);
  }
});

function checkCredentials(files) {
  const bad = [
    [/isPro\s*[:=]\s*true/, "isPro literal true"],
    [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, "hard-coded JWT / signed transaction"],
    [/tester@|testflight@|reviewer@|demo@[a-z]/i, "hard-coded tester e-mail"],
    [/(tester|demo|backdoor|master)[_-]?(password|passcode|token|pass)\b/i, "hard-coded tester credential"],
    [/skipAuth|skipEntitlement|skipVerify|bypassAuth|bypassPro|forcePro|alwaysPro/i, "named bypass"],
    [/originalTransactionId\s*===?\s*["']\d+/, "hard-coded subscriber id"],
  ];
  for (const file of files) {
    const text = read(file);
    for (const [re, why] of bad) assert.doesNotMatch(text, re, `${relative(root, file)}: ${why}`);
  }
}

test("no hard-coded tester account, receipt or Pro unlock in app source", () => {
  checkCredentials(appSources);
});

const cloud = join(root, "cloud", "worker", "src");
const apple = join(root, "workers", "apple-revoke");
const mobileOnly = !existsSync(cloud) && !existsSync(apple) &&
  read(join(mobile, "src", "auth", "config.ts")).includes("REDACTED-FOR-PUBLIC-REPO");
test("worker: auth is always verified and env has no debug switch", {
  skip: mobileOnly ? "Mobile-only copy: workers tested in the private repository" : false,
}, () => {
  checkCredentials([...walk(cloud, [".ts"]), ...walk(apple, [".js"])]);
  const idx = read(join(root, "cloud", "worker", "src", "index.ts"));
  const envType = idx.match(/export type Env = \{([\s\S]*?)\n\};/)?.[1] ?? "";
  const names = [...envType.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
  assert.deepEqual(names.sort(), ["AI", "ALLOW_SANDBOX", "DAILY_NEURON_BUDGET", "QUOTA", "RATE_LIMITER"]);
  // Both AI routes authenticate before reserving quota or touching env.AI.
  for (const fn of ["photoScene", "scene"]) {
    const body = idx.match(new RegExp(`async function ${fn}\\([\\s\\S]*?\\n\\}\\n`))?.[0] ?? "";
    assert.ok(body.indexOf("await authenticate(") >= 0 && body.indexOf("await authenticate(") < body.indexOf("env.AI"), `${fn} must authenticate first`);
  }
  const toml = read(join(root, "cloud", "worker", "wrangler.toml"));
  assert.match(toml, /ALLOW_SANDBOX = "true"/, "ALLOW_SANDBOX changed; update this test and docs deliberately");
  assert.match(toml, /DAILY_NEURON_BUDGET = "(\d+)"/);
  assert.ok(Number(toml.match(/DAILY_NEURON_BUDGET = "(\d+)"/)[1]) <= 10000);
});

test("native module reads no launch arguments or environment", () => {
  const dir = join(mobile, "modules");
  if (!existsSync(dir)) return;
  for (const f of walk(dir, [".swift", ".m", ".mm"]))
    assert.doesNotMatch(read(f), /processInfo\.(arguments|environment)|CommandLine\.arguments|getenv\(/, `${rel(f)} reads launch args/env`);
});

test("store / release workflows do not set bypass env; only QA workflows may", () => {
  const dir = join(root, ".github", "workflows");
  const qaOnly = /^(qa.*|screenshots|store-screens|sample-cutout)\.yml$/;
  for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n) && !qaOnly.test(n)))
    assert.doesNotMatch(read(join(dir, f)), /EXPO_PUBLIC_(SCREENSHOT_MODE|TESTER_PRO|QA_\w+)/, `.github/workflows/${f}`);
  for (const f of ["fastlane", "infrastructure"]) {
    const d = join(root, f);
    if (!existsSync(d)) continue;
    for (const p of walk(d, [".py", ".rb", ".sh", ".yml", ".json", ".lane"]))
      assert.doesNotMatch(read(p), /EXPO_PUBLIC_(SCREENSHOT_MODE|TESTER_PRO|QA_\w+)\s*["']?\s*[:=]\s*["']?1/, relative(root, p));
  }
});
