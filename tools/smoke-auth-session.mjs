// Real-network test of Vidora's auth SESSION layer (apps/mobile/src/auth/session.ts
// on top of firebase-rest.ts) with in-memory storage standing in for the Keychain
// and the sandbox file. It plays the app's life: sign up, relaunch (restore
// without network, then a token refresh), sign out, relaunch, wrong password,
// sign in, delete with a wrong and then the right password, sign in again.
// Creates ONE throwaway account at example.com and deletes it.
// Prints states and error codes only: never tokens, never the password.
//
//   node tools/smoke-auth-session.mjs <repo root>
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";

const root = process.argv[2];
const load = (p) => import(pathToFileURL(root + "/apps/mobile/src/auth/" + p).href);
const rest = await load("firebase-rest.ts");
const { createAuth } = await load("session.ts");
const { SECURE_KEYS } = await load("config.ts");
const { AuthError } = rest;

const memory = () => {
  const m = new Map();
  return {
    m,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    set: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
  };
};
const store = memory();
const sandbox = memory();
const notices = [];
const launch = () => {
  const seen = [];
  const auth = createAuth({
    store,
    sandbox,
    api: rest,
    onChange: (s) => seen.push(s.status),
    onNotice: (n) => notices.push(n),
  });
  return { auth, seen };
};

const stamp = Date.now().toString(36);
const email = `qa+s${stamp}@example.com`;
const pw = crypto.randomBytes(12).toString("base64url") + "aA1!";

let pass = 0,
  fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(ok ? "PASS" : "FAIL", name, extra);
};
const codeOf = async (fn) => {
  try {
    await fn();
    return "no-error";
  } catch (e) {
    return e instanceof AuthError ? e.code : "non-AuthError:" + String(e);
  }
};
const hasSecure = () => Object.values(SECURE_KEYS).some((k) => store.m.has(k));

let created = false;
try {
  let { auth } = launch();
  await auth.start();
  check("first launch is signed out", auth.getSession().status === "signedOut");
  check("welcome not dismissed yet", (await auth.getWelcomeDismissed()) === false);

  await auth.signUp(email, pw);
  created = true;
  let s = auth.getSession();
  check("sign up signs in", s.status === "signedIn" && s.email === email, s.status);
  const uid = s.status === "signedIn" ? s.uid : "";
  check("secure storage holds a session", hasSecure());
  const t1 = await auth.getIdToken();
  check("id token available after sign up", typeof t1 === "string" && t1.length > 100);

  // Relaunch: restore without network, then refresh on demand.
  ({ auth } = launch());
  await auth.start();
  s = auth.getSession();
  check("relaunch restores the session", s.status === "signedIn" && s.uid === uid, s.status);
  const t2 = await auth.getIdToken();
  check("token refresh after relaunch", typeof t2 === "string" && t2.length > 100);
  const t3 = await auth.getIdToken({ force: true });
  check("forced refresh gives a token", typeof t3 === "string" && t3.length > 100);

  await auth.dismissWelcome();
  check("welcome dismissed is remembered", (await auth.getWelcomeDismissed()) === true);

  await auth.signOut();
  check("sign out", auth.getSession().status === "signedOut");
  check("secure storage is empty after sign out", !hasSecure());
  check("no token when signed out", (await auth.getIdToken()) === null);

  ({ auth } = launch());
  await auth.start();
  check("relaunch after sign out stays signed out", auth.getSession().status === "signedOut");

  const wrong = await codeOf(() => auth.signIn(email, pw + "x"));
  check("wrong password is refused", wrong === "badCredentials", wrong);
  check("still signed out after a wrong password", auth.getSession().status === "signedOut");

  await auth.signIn(email, pw);
  s = auth.getSession();
  check("sign in", s.status === "signedIn" && s.uid === uid, s.status);

  const delWrong = await codeOf(() => auth.deleteAccount(pw + "x"));
  check("delete with a wrong password is refused", delWrong === "badCredentials", delWrong);
  check("session kept after a refused delete", auth.getSession().status === "signedIn");

  await auth.deleteAccount(pw);
  created = false;
  check("delete account signs out", auth.getSession().status === "signedOut");
  check("secure storage is empty after delete", !hasSecure());

  const gone = await codeOf(() => auth.signIn(email, pw));
  check("deleted account cannot sign in", gone === "badCredentials", gone);
  check("no unexpected notices", notices.length === 0, JSON.stringify(notices));
} catch (e) {
  fail++;
  console.log("FAIL unexpected", e instanceof AuthError ? `code=${e.code} raw=${e.raw}` : String(e));
} finally {
  if (created) {
    // Best-effort cleanup straight through the REST layer.
    try {
      const t = await rest.signIn(email, pw);
      await rest.deleteAccount(t.idToken);
      console.log("INFO cleanup: throwaway account deleted");
    } catch (e) {
      console.log("WARN cleanup failed; leftover account:", email);
    }
  }
}
console.log(`RESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
