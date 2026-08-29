import type { AnswerHeuristicMetrics } from "../types";

function normalize(text: string): string {
  return text.toLocaleLowerCase("zh-CN").replace(/\s+/g, "");
}

function matchedPoints(answer: string, points: string[]): string[] {
  const normalizedAnswer = normalize(answer);
  return points.filter((point) => normalizedAnswer.includes(normalize(point)));
}

export function evaluateAnswerHeuristics(
  answer: string,
  requiredPoints: string[] = [],
  forbiddenPoints: string[] = [],
): AnswerHeuristicMetrics {
  const matchedRequiredPoints = matchedPoints(answer, requiredPoints);
  const matchedForbiddenPoints = matchedPoints(answer, forbiddenPoints);

  return {
    requiredPointCoverage:
      requiredPoints.length === 0 ? null : matchedRequiredPoints.length / requiredPoints.length,
    forbiddenPointHitRate:
      forbiddenPoints.length === 0 ? null : matchedForbiddenPoints.length / forbiddenPoints.length,
    matchedRequiredPoints,
    matchedForbiddenPoints,
  };
}
