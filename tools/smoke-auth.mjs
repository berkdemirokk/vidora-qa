// Real-network smoke test of Vidora's Firebase REST layer.
// Creates ONE throwaway account at example.com, exercises every call, deletes it.
// Prints shapes and error codes only: never tokens, never the password.
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";

const root = process.argv[2];
const m = await import(
  pathToFileURL(root + "/apps/mobile/src/auth/firebase-rest.ts").href
);
const { signUp, signIn, refresh, deleteAccount, sendPasswordReset, AuthError } = m;

const stamp = Date.now().toString(36);
const email = `qa+${stamp}@example.com`;
const ghost = `qa+none${stamp}@example.com`;
const pw = crypto.randomBytes(12).toString("base64url") + "aA1!";
const shape = (t) =>
  t && {
    idTokenLen: t.idToken.length,
    refreshLen: t.refreshToken.length,
    uidLen: t.uid.length,
    expiresInSec: t.expiresInSec,
  };

let pass = 0,
  fail = 0;
async function expectOk(name, fn, show = (x) => x) {
  try {
    const r = await fn();
    pass++;
    console.log("PASS", name, JSON.stringify(show(r) ?? null));
    return r;
  } catch (e) {
    fail++;
    console.log(
      "FAIL", name,
      e instanceof AuthError ? `code=${e.code} raw=${e.raw}` : String(e),
    );
    return null;
  }
}
async function expectErr(name, fn, want) {
  try {
    await fn();
    fail++;
    console.log("FAIL", name, "expected error", want, "but call succeeded");
  } catch (e) {
    const got = e instanceof AuthError ? e.code : "non-AuthError:" + String(e);
    const ok = want.includes(got);
    ok ? pass++ : fail++;
    console.log(ok ? "PASS" : "FAIL", name, `code=${got} raw=${e?.raw}`, "want", want.join("|"));
  }
}

let live = null;
try {
  await expectErr("signIn unknown account", () => signIn(ghost, pw), ["badCredentials"]);
  await expectErr("signUp weak password", () => signUp(ghost, "12345"), ["weakPassword"]);
  await expectErr("signUp bad email", () => signUp("not-an-email", pw), ["invalidEmail"]);
  const created = await expectOk("signUp", () => signUp(email, pw), shape);
  live = created;
  if (created) {
    await expectErr("signUp same email again", () => signUp(email, pw), ["emailInUse"]);
    const again = await expectOk("signIn", () => signIn(email, pw), shape);
    if (again) {
      live = again;
      console.log("INFO same uid on signIn:", again.uid === created.uid);
    }
    await expectErr("signIn wrong password", () => signIn(email, pw + "x"), ["badCredentials"]);
    const fresh = await expectOk("refresh", () => refresh(live.refreshToken), shape);
    if (fresh) {
      console.log("INFO same uid on refresh:", fresh.uid === created.uid);
      live = fresh;
    }
  }
  await expectOk("sendPasswordReset unknown address (no mail is sent)", () =>
    sendPasswordReset(ghost, "tr"),
  );
  await expectErr("refresh garbage token", () => refresh("not-a-token"), ["sessionExpired"]);
  await expectErr("delete garbage idToken", () => deleteAccount("not-a-token"), [
    "sessionExpired",
    "needsRecentLogin",
    "badCredentials",
    "unknown",
  ]);
} finally {
  if (live) {
    const oldRefresh = live.refreshToken;
    await expectOk("deleteAccount", () => deleteAccount(live.idToken));
    await expectErr("signIn after delete", () => signIn(email, pw), ["badCredentials"]);
    await expectErr("refresh after delete", () => refresh(oldRefresh), [
      "sessionExpired",
      "disabled",
      "badCredentials",
      "unknown",
    ]);
  }
}
console.log(`RESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
