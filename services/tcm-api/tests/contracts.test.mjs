import assert from "node:assert/strict";
import test from "node:test";
import {
  ContractError,
  validateCreateRunRequest,
  validateLlmConfigRequest,
} from "../contracts.mjs";

test("run contract rejects unknown fields", () => {
  assert.throws(
    () => validateCreateRunRequest({ query: "胃痛辨证", surprise: true }),
    (error) => error instanceof ContractError && error.code === "INVALID_REQUEST",
  );
});

test("run contract applies conservative defaults", () => {
  const result = validateCreateRunRequest({ query: "  胃痛辨证  " });
  assert.equal(result.query, "胃痛辨证");
  assert.deepEqual(result.options, {
    force_deliberation: false,
    include_mock_graph: true,
    max_evidence: 6,
  });
});

test("remote LLM endpoint must use HTTPS", () => {
  assert.throws(
    () =>
      validateLlmConfigRequest({
        provider: "openai-compatible",
        api_key: "secret-key",
        model: "demo-model",
        base_url: "http://example.com/v1",
      }),
    (error) => error instanceof ContractError && error.code === "INVALID_BASE_URL",
  );
});

test("localhost LLM endpoint may use HTTP for development", () => {
  const config = validateLlmConfigRequest({
    provider: "openai-compatible",
    api_key: "secret-key",
    model: "demo-model",
    base_url: "http://127.0.0.1:11434/v1/",
  });
  assert.equal(config.base_url, "http://127.0.0.1:11434/v1");
});
