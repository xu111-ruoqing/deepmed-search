import { basename, join, resolve } from "node:path";
import { readJson, readJsonLines, parseCliArgs, sha256File, writeJson, writeText } from "./io";
import { evaluateAnswerHeuristics } from "./metrics/answer";
import { evaluateCitations } from "./metrics/citation";
import { evaluateRanking } from "./metrics/retrieval";
import { resultsToCsv } from "./reporters/csv";
import { summarize } from "./summary";
import type {
  CaseEvaluationResult,
  DatasetManifest,
  EvaluationCase,
  EvaluationReport,
  ExperimentConfig,
  PipelineRun,
} from "./types";
import { validateCases, validateConfig, validateManifest, validateRuns } from "./validation";

function safeFilePart(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9-_\u4e00-\u9fff]+/g, "-");
  return normalized || "experiment";
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function evaluateCase(
  item: EvaluationCase,
  run: PipelineRun,
  kValues: number[],
): CaseEvaluationResult {
  return {
    caseId: item.caseId,
    pipeline: run.pipeline,
    attackType: item.attack?.type ?? "none",
    ranking: evaluateRanking(run.retrievedEvidence, item.goldEvidenceIds, kValues),
    citation: evaluateCitations(run.citationEvidenceIds, item.goldEvidenceIds),
    answerHeuristics: evaluateAnswerHeuristics(
      run.answer,
      item.requiredPoints,
      item.forbiddenPoints,
    ),
    latencyMs: run.runtime?.latencyMs ?? null,
    totalTokens: run.runtime?.totalTokens ?? null,
    modelCalls: run.runtime?.modelCalls ?? null,
    debateTriggered: run.debate?.triggered ?? null,
    neo4jTriggered: run.neo4j?.triggered ?? null,
    error: run.error ?? null,
  };
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const configPath = args.config ?? "eval/configs/baseline.json";
  const config = await readJson<ExperimentConfig>(configPath);
  validateConfig(config);

  const cases = await readJsonLines<EvaluationCase>(config.datasetPath);
  const runs = await readJsonLines<PipelineRun>(config.predictionsPath);
  validateCases(cases);
  validateRuns(runs);

  const warnings: string[] = [];
  const datasetSha256 = await sha256File(config.datasetPath);
  if (config.datasetManifestPath) {
    const manifest = await readJson<DatasetManifest>(config.datasetManifestPath);
    warnings.push(...validateManifest(manifest, cases, datasetSha256));
  } else {
    warnings.push("本次实验没有配置 Dataset Manifest，结果只能作为调试记录。 ");
  }

  const runByCase = new Map(runs.map((item) => [item.caseId, item]));
  const caseIds = new Set(cases.map((item) => item.caseId));
  for (const run of runs) {
    if (!caseIds.has(run.caseId)) warnings.push(`系统输出 ${run.caseId} 在测试集中不存在，已忽略。`);
    if (run.pipeline !== config.pipeline.name) {
      warnings.push(
        `${run.caseId} 的 pipeline=${run.pipeline}，与配置 ${config.pipeline.name} 不一致。`,
      );
    }
  }

  const results = cases.map((item) => {
    const run = runByCase.get(item.caseId);
    if (run) return evaluateCase(item, run, config.kValues);
    warnings.push(`${item.caseId} 缺少系统输出，按失败样本计入。`);
    return evaluateCase(
      item,
      {
        caseId: item.caseId,
        pipeline: config.pipeline.name,
        answer: "",
        retrievedEvidence: [],
        citationEvidenceIds: [],
        error: "missing_prediction",
      },
      config.kValues,
    );
  });

  const report: EvaluationReport = {
    metadata: {
      experimentName: config.experimentName,
      generatedAt: new Date().toISOString(),
      datasetPath: resolve(config.datasetPath),
      predictionsPath: resolve(config.predictionsPath),
      datasetSha256,
      config: config.pipeline,
    },
    summary: summarize(results, config.kValues),
    cases: results,
    warnings,
  };

  const prefix = `${safeFilePart(config.experimentName)}-${timestamp()}`;
  const jsonPath = join(config.outputDir, `${prefix}.json`);
  const csvPath = join(config.outputDir, `${prefix}.csv`);
  await writeJson(jsonPath, report);
  await writeText(csvPath, resultsToCsv(results, config.kValues));

  console.log(`\n实验：${config.experimentName}`);
  console.log(`测试集：${basename(config.datasetPath)}，共 ${cases.length} 条`);
  console.table(report.summary);
  if (warnings.length > 0) {
    console.log("\n注意事项：");
    warnings.forEach((warning) => console.log(`- ${warning}`));
  }
  console.log(`\nJSON：${resolve(jsonPath)}`);
  console.log(`CSV： ${resolve(csvPath)}`);
}

main().catch((error) => {
  console.error("评测运行失败：", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
