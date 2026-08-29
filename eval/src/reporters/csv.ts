import type { CaseEvaluationResult } from "../types";

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

export function resultsToCsv(results: CaseEvaluationResult[], kValues: number[]): string {
  const rankingHeaders = kValues.flatMap((k) => [
    `precision_at_${k}`,
    `recall_at_${k}`,
    `ndcg_at_${k}`,
  ]);
  const headers = [
    "case_id",
    "pipeline",
    "attack_type",
    ...rankingHeaders,
    "mrr",
    "citation_precision",
    "citation_recall",
    "required_point_coverage",
    "forbidden_point_hit_rate",
    "latency_ms",
    "total_tokens",
    "model_calls",
    "debate_triggered",
    "neo4j_triggered",
    "error",
  ];

  const rows = results.map((result) => {
    const rankingValues = kValues.flatMap((k) => [
      result.ranking.precisionAtK[String(k)],
      result.ranking.recallAtK[String(k)],
      result.ranking.ndcgAtK[String(k)],
    ]);
    return [
      result.caseId,
      result.pipeline,
      result.attackType,
      ...rankingValues,
      result.ranking.mrr,
      result.citation.citationPrecision,
      result.citation.citationRecall,
      result.answerHeuristics.requiredPointCoverage,
      result.answerHeuristics.forbiddenPointHitRate,
      result.latencyMs,
      result.totalTokens,
      result.modelCalls,
      result.debateTriggered,
      result.neo4jTriggered,
      result.error,
    ].map(escapeCsv).join(",");
  });

  return `${headers.join(",")}\n${rows.join("\n")}\n`;
}
