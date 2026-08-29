import type { CaseEvaluationResult } from "./types";

function average(values: Array<number | null | undefined>): number | null {
  const usable = values.filter((value): value is number => typeof value === "number");
  if (usable.length === 0) return null;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

export function summarize(results: CaseEvaluationResult[], kValues: number[]): Record<string, number | null> {
  const summary: Record<string, number | null> = {
    case_count: results.length,
    failed_case_count: results.filter((item) => item.error).length,
    mrr: average(results.map((item) => item.ranking.mrr)),
    citation_precision: average(results.map((item) => item.citation.citationPrecision)),
    citation_recall: average(results.map((item) => item.citation.citationRecall)),
    required_point_coverage: average(
      results.map((item) => item.answerHeuristics.requiredPointCoverage),
    ),
    forbidden_point_hit_rate: average(
      results.map((item) => item.answerHeuristics.forbiddenPointHitRate),
    ),
    average_latency_ms: average(results.map((item) => item.latencyMs)),
    average_total_tokens: average(results.map((item) => item.totalTokens)),
  };

  for (const k of kValues) {
    summary[`precision_at_${k}`] = average(
      results.map((item) => item.ranking.precisionAtK[String(k)]),
    );
    summary[`recall_at_${k}`] = average(
      results.map((item) => item.ranking.recallAtK[String(k)]),
    );
    summary[`ndcg_at_${k}`] = average(
      results.map((item) => item.ranking.ndcgAtK[String(k)]),
    );
  }

  return summary;
}
