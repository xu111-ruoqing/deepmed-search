import type { CitationMetrics } from "../types";

export function evaluateCitations(
  citationEvidenceIds: string[],
  goldEvidenceIds: string[],
): CitationMetrics {
  const citations = Array.from(new Set(citationEvidenceIds));
  const gold = new Set(goldEvidenceIds);
  const correct = citations.filter((id) => gold.has(id)).length;

  return {
    citationPrecision: citations.length === 0 ? (gold.size === 0 ? null : 0) : correct / citations.length,
    citationRecall: gold.size === 0 ? null : correct / gold.size,
    duplicateCitationCount: citationEvidenceIds.length - citations.length,
  };
}
