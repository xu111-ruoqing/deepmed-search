import type { Evidence, RankingMetrics } from "../types";

function uniqueEvidence(evidence: Evidence[]): Evidence[] {
  const seen = new Set<string>();
  return evidence.filter((item) => {
    if (seen.has(item.evidenceId)) return false;
    seen.add(item.evidenceId);
    return true;
  });
}

function validK(k: number): number {
  if (!Number.isInteger(k) || k <= 0) {
    throw new Error(`K 必须是正整数，收到: ${k}`);
  }
  return k;
}

function dcg(relevance: number[]): number {
  return relevance.reduce((total, value, index) => {
    return total + value / Math.log2(index + 2);
  }, 0);
}

export function evaluateRanking(
  retrievedEvidence: Evidence[],
  goldEvidenceIds: string[],
  kValues: number[],
): RankingMetrics {
  const uniqueRetrieved = uniqueEvidence(retrievedEvidence);
  const duplicateEvidenceCount = retrievedEvidence.length - uniqueRetrieved.length;
  const gold = new Set(goldEvidenceIds);
  const rankedIds = uniqueRetrieved.map((item) => item.evidenceId);
  const precisionAtK: Record<string, number> = {};
  const recallAtK: Record<string, number | null> = {};
  const ndcgAtK: Record<string, number | null> = {};

  for (const rawK of kValues) {
    const k = validK(rawK);
    const topIds = rankedIds.slice(0, k);
    const hits = topIds.filter((id) => gold.has(id)).length;
    precisionAtK[String(k)] = hits / k;
    recallAtK[String(k)] = gold.size === 0 ? null : hits / gold.size;

    if (gold.size === 0) {
      ndcgAtK[String(k)] = null;
    } else {
      const actual = dcg(topIds.map((id) => (gold.has(id) ? 1 : 0)));
      const ideal = dcg(Array.from({ length: Math.min(k, gold.size) }, () => 1));
      ndcgAtK[String(k)] = ideal === 0 ? 0 : actual / ideal;
    }
  }

  const firstRelevantIndex = rankedIds.findIndex((id) => gold.has(id));
  const mrr = gold.size === 0 ? null : firstRelevantIndex < 0 ? 0 : 1 / (firstRelevantIndex + 1);

  return {
    precisionAtK,
    recallAtK,
    ndcgAtK,
    mrr,
    duplicateEvidenceCount,
  };
}
