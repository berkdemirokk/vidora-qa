// Exercise the provider's real callbacks with a delayed local StoreKit double.
// The first render is enough to capture the listener and pending launch check.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as rules from "./pro-rules.ts";

const source = readFileSync(new URL("./pro-context.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

function provider({ purchaseResult, restoreResult } = {}) {
  const state = [];
  const launch = Promise.withResolvers();
  const followUp = Promise.withResolvers();
  let checks = 0;
  let onChange;
  const nativeStore = {
    products: async () => [],
    entitlement: () => (++checks === 1 ? launch : followUp).promise,
    purchase: async () => purchaseResult ? await purchaseResult : ({ status: "purchased" }),
    restore: async () => restoreResult ? await restoreResult : ({ active: true }),
    addListener: (_, handler) => { onChange = handler; },
  };
  const modules = {
    react: {
      createContext: () => ({}),
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      useRef: (current) => ({ current }),
      useEffect: (fn) => fn(),
      useState: (value) => {
        const index = state.push(value) - 1;
        return [value, (next) => { state[index] = next; }];
      },
    },
    "react/jsx-runtime": { jsx: (_, props) => props.value },
    "react-native": { AppState: { addEventListener: () => ({}) } },
    "./config": { FEATURES: {} },
    "./pro": { PRO_PRODUCT_IDS: [], nativeStore },
    "./pro-rules": rules,
  };
  const api = {};
  runInNewContext(outputText, {
    exports: api, require: (name) => modules[name], setTimeout: () => 0,
  });
  const pro = api.ProProvider({ children: null });
  return { pro, launch, followUp, onChange, state };
}

test("a purchase follow-up cannot resurrect a revoked subscription", async () => {
  const { pro, followUp, onChange, state } = provider();
  const purchase = pro.purchase("test-product");
  await new Promise((resolve) => setImmediate(resolve));
  onChange({ active: false });
  followUp.resolve({ active: true });
  await purchase;
  assert.equal(state[0], false);
});

for (const event of ["restore", "approval", "revocation"]) {
  test("a late launch check cannot override " + event, async () => {
    const { pro, launch, onChange, state } = provider();
    const active = event !== "revocation";
    if (event === "restore") assert.equal(await pro.restore(), true);
    else onChange({ active });
    assert.equal(state[0], active);
    launch.resolve({ active: !active });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(state[0], active);
    assert.equal(state[1], false, "StoreKit no longer blocks the editor");
  });
}

test("a pending purchase blocks a new purchase or restore from another screen", async () => {
  const pending = Promise.withResolvers();
  const { pro } = provider({ purchaseResult: pending.promise });
  const buying = pro.purchase("test-product");
  // The component's local ref disappears when the paywall is closed; the
  // provider must guard the native transaction shared by all screens.
  try {
    await assert.rejects(pro.restore(), /store-busy/);
    await assert.rejects(pro.purchase("test-product"), /store-busy/);
  } finally {
    pending.resolve({ status: "cancelled" });
    assert.equal(await buying, "cancelled");
  }
  assert.equal(await pro.restore(), true, "the next deliberately initiated restore can run");
});

test("a pending restore blocks purchasing even if another paywall opens", async () => {
  const pending = Promise.withResolvers();
  const { pro } = provider({ restoreResult: pending.promise, purchaseResult: Promise.resolve({ status: "cancelled" }) });
  const restoring = pro.restore();
  try {
    await assert.rejects(pro.purchase("test-product"), /store-busy/);
  } finally {
    pending.resolve({ active: false });
    assert.equal(await restoring, false);
  }
  assert.equal(await pro.purchase("test-product"), "cancelled");
});
