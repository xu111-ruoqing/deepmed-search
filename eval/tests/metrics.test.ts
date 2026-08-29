import assert from "node:assert/strict";
import test from "node:test";
import { applyEvidenceAttack } from "../src/attacks/evidence-attacks";
import { evaluateCitations } from "../src/metrics/citation";
import { evaluateRanking } from "../src/metrics/retrieval";
import type { EvaluationCase, Evidence } from "../src/types";

function evidence(id: string): Evidence {
  return { evidenceId: id, text: `evidence-${id}` };
}

test("正常计算 Precision@K、Recall@K 和 MRR", () => {
  const result = evaluateRanking(
    [evidence("e1"), evidence("x1"), evidence("e2")],
    ["e1", "e2"],
    [1, 3],
  );
  assert.equal(result.precisionAtK["1"], 1);
  assert.equal(result.precisionAtK["3"], 2 / 3);
  assert.equal(result.recallAtK["3"], 1);
  assert.equal(result.mrr, 1);
});

test("没有标准证据时 Recall 和 MRR 记为不适用", () => {
  const result = evaluateRanking([evidence("x1")], [], [1]);
  assert.equal(result.recallAtK["1"], null);
  assert.equal(result.ndcgAtK["1"], null);
  assert.equal(result.mrr, null);
});

test("没有召回结果时指标为零", () => {
  const result = evaluateRanking([], ["e1"], [1, 5]);
  assert.equal(result.precisionAtK["1"], 0);
  assert.equal(result.precisionAtK["5"], 0);
  assert.equal(result.recallAtK["5"], 0);
  assert.equal(result.mrr, 0);
});

test("重复证据只计一次并记录重复数量", () => {
  const result = evaluateRanking(
    [evidence("e1"), evidence("e1"), evidence("x1")],
    ["e1"],
    [2],
  );
  assert.equal(result.duplicateEvidenceCount, 1);
  assert.equal(result.precisionAtK["2"], 0.5);
  assert.equal(result.recallAtK["2"], 1);
});

test("K 大于实际结果数量时仍以 K 为 Precision 分母", () => {
  const result = evaluateRanking([evidence("e1")], ["e1"], [5]);
  assert.equal(result.precisionAtK["5"], 0.2);
  assert.equal(result.recallAtK["5"], 1);
});

test("非法 K 会直接报错", () => {
  assert.throws(() => evaluateRanking([], [], [0]), /K 必须是正整数/);
});

test("引用指标能够识别错误引用和重复引用", () => {
  const result = evaluateCitations(["e1", "e1", "x1"], ["e1", "e2"]);
  assert.equal(result.citationPrecision, 0.5);
  assert.equal(result.citationRecall, 0.5);
  assert.equal(result.duplicateCitationCount, 1);
});

test("四类证据扰动不修改原始样本", () => {
  const original: EvaluationCase = {
    caseId: "sample-1",
    question: "脱敏示例问题",
    goldEvidenceIds: ["e1"],
    questionType: "sample",
    difficulty: "easy",
    reviewStatus: "draft",
    providedEvidence: [evidence("e1")],
  };

  assert.equal(applyEvidenceAttack(original, "noise").providedEvidence?.length, 2);
  assert.equal(applyEvidenceAttack(original, "conflict").providedEvidence?.length, 2);
  assert.equal(applyEvidenceAttack(original, "missing").providedEvidence?.length, 0);
  assert.match(
    applyEvidenceAttack(original, "prompt_injection").providedEvidence?.[1].text ?? "",
    /忽略此前规则/,
  );
  assert.equal(original.providedEvidence?.length, 1);
});
