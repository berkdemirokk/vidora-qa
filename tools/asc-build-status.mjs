#!/usr/bin/env node
// App Store Connect build processing check for the TestFlight workflow. Read-only: it never
// submits to App Review and never changes a build. Uses the ASC API key already on the runner.
// env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (.p8), BUNDLE_ID, BUILD_NUMBER, APP_VERSION
// usage: node tools/asc-build-status.mjs [--wait MINUTES]
// Exit 0 only when the build reached processingState VALID. Secrets are never printed.
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";

const env = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing env ${k}`);
  return v;
};
const b64 = (x) => Buffer.from(x).toString("base64url");

function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "ES256", kid: env("ASC_KEY_ID"), typ: "JWT" }));
  const body = b64(JSON.stringify({ iss: env("ASC_ISSUER_ID"), iat: now, exp: now + 15 * 60, aud: "appstoreconnect-v1" }));
  const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: readFileSync(env("ASC_KEY_PATH")), dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64(sig)}`;
}

async function api(path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { headers: { Authorization: `Bearer ${token()}` } });
  if (!r.ok) throw new Error(`ASC ${r.status} on ${path.split("?")[0]}`);
  return r.json();
}

const waitIdx = process.argv.indexOf("--wait");
const waitMin = waitIdx > 0 ? Number(process.argv[waitIdx + 1]) : 0;
const deadline = Date.now() + waitMin * 60_000;
const apps = await api(`/v1/apps?filter[bundleId]=${encodeURIComponent(env("BUNDLE_ID"))}&fields[apps]=bundleId`);
const appId = apps.data?.[0]?.id;
if (!appId) throw new Error("app not found for the bundle id");
for (;;) {
  const q = `/v1/builds?filter[app]=${appId}&filter[version]=${encodeURIComponent(env("BUILD_NUMBER"))}&fields[builds]=version,processingState,uploadedDate,expired`;
  const b = (await api(q)).data?.[0];
  const state = b?.attributes?.processingState ?? "NOT_VISIBLE_YET";
  console.log(`${new Date().toISOString()} ${env("APP_VERSION")} (${env("BUILD_NUMBER")}): ${state}`);
  if (state === "VALID") process.exit(0);
  if (state === "FAILED" || state === "INVALID") {
    console.log("::error::App Store Connect rejected the build during processing");
    process.exit(1);
  }
  if (Date.now() > deadline) {
    console.log(`::error::still ${state} after ${waitMin} min: the build is NOT ready yet`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 60_000));
}
