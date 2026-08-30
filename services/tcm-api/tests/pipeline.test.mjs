import assert from "node:assert/strict";
import test from "node:test";
import { evaluateG0, GATE_POLICY, TcmPipeline } from "../pipeline.mjs";

function strongEvidence() {
  return [0, 1].map((index) => ({
    evidence_id: `ev-${index}`,
    rerank_score: 0.98,
    provenance: {
      title: "演示资料",
      section: "方剂",
      locator: `mock://${index}`,
    },
  }));
}

test("G0 only allows direct answer under very low uncertainty", () => {
  assert.equal(GATE_POLICY.g0_max_uncertainty, 0.05);
  const lookup = evaluateG0({
    query: "材料记载的方剂名称是什么？",
    evidence: strongEvidence(),
  });
  assert.equal(lookup.decision, "direct_answer");

  const clinical = evaluateG0({
    query: "患者胃脘胀痛、舌淡，应如何辨证？",
    evidence: strongEvidence(),
  });
  assert.equal(clinical.decision, "deliberate");
  assert.ok(clinical.estimated_uncertainty > GATE_POLICY.g0_max_uncertainty);
});

test("force_deliberation overrides a direct lookup", () => {
  const result = evaluateG0({
    query: "材料记载的方剂名称是什么？",
    evidence: strongEvidence(),
    forceDeliberation: true,
  });
  assert.equal(result.decision, "deliberate");
  assert.equal(result.checks.not_forced, false);
});

test("pipeline remains inspectable without KG or LLM configuration", async () => {
  const pipeline = new TcmPipeline({
    secretStore: { load: async () => null },
  });
  const run = pipeline.createRun("request-test", {
    query: "患者反复胃脘胀痛，喜温喜按，舌淡苔白，应如何辨证？",
    options: {
      force_deliberation: false,
      include_mock_graph: true,
      max_evidence: 6,
    },
  });
  await pipeline.execute(run);

  assert.equal(run.status, "needs_configuration");
  assert.equal(run.providers.graph.mock, true);
  assert.equal(run.providers.deliberation.mock, true);
  assert.ok(run.graph?.mock);
  assert.ok(run.evidence_ledger.evidence.length >= 3);
  assert.equal(run.evidence_ledger.hypotheses.length, 2);
  assert.deepEqual(
    run.gate_decisions.map((gate) => gate.gate_id),
    [
      "g0-initial-evidence",
      "g1-information-need",
      "g2-post-falsification",
      "g3-stopping-escalation",
    ],
  );
  assert.equal(run.final, null);
});

test("direct lookup skips mock MAD when strict G0 conditions pass", async () => {
  const pipeline = new TcmPipeline({
    secretStore: { load: async () => null },
  });
  const run = pipeline.createRun("request-lookup", {
    query: "材料记载的方剂名称是什么？",
    options: {
      force_deliberation: false,
      include_mock_graph: true,
      max_evidence: 6,
    },
  });
  await pipeline.execute(run);
  assert.equal(run.gate_decisions[0].decision, "direct_answer");
  assert.equal(run.evidence_ledger.hypotheses.length, 0);
  assert.equal(run.status, "needs_configuration");
});
