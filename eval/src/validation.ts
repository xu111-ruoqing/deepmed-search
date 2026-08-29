import type { DatasetManifest, EvaluationCase, ExperimentConfig, PipelineRun } from "./types";

function assertString(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} 必须是非空字符串`);
  }
}

function assertStringArray(value: unknown, field: string): asserts value is string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${field} 必须是字符串数组`);
  }
}

export function validateConfig(config: ExperimentConfig): void {
  assertString(config.experimentName, "experimentName");
  assertString(config.datasetPath, "datasetPath");
  assertString(config.predictionsPath, "predictionsPath");
  assertString(config.outputDir, "outputDir");
  if (!Array.isArray(config.kValues) || config.kValues.length === 0) {
    throw new Error("kValues 至少需要一个值");
  }
  if (config.kValues.some((k) => !Number.isInteger(k) || k <= 0)) {
    throw new Error("kValues 只能包含正整数");
  }
  assertString(config.pipeline?.name, "pipeline.name");
}

export function validateCases(cases: EvaluationCase[]): void {
  const ids = new Set<string>();
  for (const [index, item] of cases.entries()) {
    const prefix = `测试集第 ${index + 1} 条`;
    assertString(item.caseId, `${prefix}.caseId`);
    assertString(item.question, `${prefix}.question`);
    assertStringArray(item.goldEvidenceIds, `${prefix}.goldEvidenceIds`);
    assertString(item.questionType, `${prefix}.questionType`);
    if (ids.has(item.caseId)) throw new Error(`测试集存在重复 caseId: ${item.caseId}`);
    ids.add(item.caseId);
  }
}

export function validateRuns(runs: PipelineRun[]): void {
  const ids = new Set<string>();
  for (const [index, item] of runs.entries()) {
    const prefix = `系统输出第 ${index + 1} 条`;
    assertString(item.caseId, `${prefix}.caseId`);
    assertString(item.pipeline, `${prefix}.pipeline`);
    if (!Array.isArray(item.retrievedEvidence)) {
      throw new Error(`${prefix}.retrievedEvidence 必须是数组`);
    }
    assertStringArray(item.citationEvidenceIds, `${prefix}.citationEvidenceIds`);
    if (ids.has(item.caseId)) throw new Error(`系统输出存在重复 caseId: ${item.caseId}`);
    ids.add(item.caseId);
  }
}

export function validateManifest(
  manifest: DatasetManifest,
  cases: EvaluationCase[],
  datasetSha256: string,
): string[] {
  const warnings: string[] = [];
  if (manifest.caseCount !== cases.length) {
    throw new Error(`Manifest caseCount=${manifest.caseCount}，实际测试集为 ${cases.length}`);
  }
  const approvedCount = cases.filter((item) => item.reviewStatus === "approved").length;
  if (manifest.approvedCaseCount !== approvedCount) {
    throw new Error(
      `Manifest approvedCaseCount=${manifest.approvedCaseCount}，实际为 ${approvedCount}`,
    );
  }
  if (manifest.sha256 && manifest.sha256 !== datasetSha256) {
    throw new Error("测试集 SHA-256 与 Manifest 不一致，数据可能在冻结后被修改");
  }
  if (manifest.status === "frozen" && !manifest.sha256) {
    throw new Error("冻结的 Manifest 必须填写 sha256");
  }
  if (manifest.status === "draft") {
    warnings.push("当前测试集仍是 draft，只能用于调试，不能作为正式实验结果。 ");
  }
  if (manifest.containsRealPatientData) {
    warnings.push("Manifest 标记为包含真实病例信息：请确认已获授权、完成去标识化，并禁止提交原始数据。 ");
  }
  return warnings;
}
