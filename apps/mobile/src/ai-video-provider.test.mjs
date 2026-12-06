import assert from "node:assert/strict";
import test from "node:test";
import { availableGenerationCapabilities } from "./ai-video-provider.ts";

test("generation is unavailable without a configured provider", async () => {
  assert.deepEqual(await availableGenerationCapabilities(undefined), []);
});

test("a negative or failed capability probe offers no generation", async () => {
  assert.deepEqual(
    await availableGenerationCapabilities({
      availability: async () => ({ ready: false, reason: "budget" }),
    }),
    [],
  );
  assert.deepEqual(
    await availableGenerationCapabilities({
      availability: async () => {
        throw new Error("offline");
      },
    }),
    [],
  );
});

test("a ready provider only offers the capabilities it reports", async () => {
  assert.deepEqual(
    await availableGenerationCapabilities({
      availability: async () => ({
        ready: true,
        capabilities: ["backgroundGeneration", "depthEstimation"],
      }),
    }),
    ["backgroundGeneration", "depthEstimation"],
  );
});
