export type PipelineName =
  | "llm"
  | "dense_rag"
  | "bm25"
  | "hybrid_rag"
  | "rag_neo4j"
  | "rag_optional_debate"
  | "adaptive_pipeline"
  | string;

export type AttackType = "noise" | "conflict" | "missing" | "prompt_injection";

export interface Evidence {
  evidenceId: string;
  chunkId?: string;
  documentId?: string;
  text: string;
  source?: string;
  retriever?: "dense" | "bm25" | "hybrid" | "graph" | "manual" | string;
  rawScore?: number;
  rank?: number;
  provenance?: {
    page?: number;
    section?: string;
    offsetStart?: number;
    offsetEnd?: number;
  };
}

export interface AttackMetadata {
  type: AttackType;
  sourceCaseId: string;
  description: string;
  targetEvidenceId?: string;
}

export interface EvaluationCase {
  caseId: string;
  question: string;
  goldAnswer?: string;
  goldEvidenceIds: string[];
  requiredPoints?: string[];
  forbiddenPoints?: string[];
  questionType: string;
  difficulty: "easy" | "medium" | "hard";
  reviewStatus: "draft" | "pending_tcm_review" | "approved";
  providedEvidence?: Evidence[];
  attack?: AttackMetadata;
  notes?: string;
}

export interface DebateTrace {
  triggered: boolean;
  rounds?: number;
  confidence?: number | null;
  informationGain?: number | null;
  stopReason?: string | null;
}

export interface GraphTrace {
  triggered: boolean;
  query?: string | null;
  nodeIds?: string[];
  relationIds?: string[];
}

export interface PipelineRun {
  caseId: string;
  pipeline: PipelineName;
  answer: string;
  retrievedEvidence: Evidence[];
  citationEvidenceIds: string[];
  debate?: DebateTrace;
  neo4j?: GraphTrace;
  runtime?: {
    latencyMs?: number;
    totalTokens?: number;
    modelCalls?: number;
  };
  error?: string | null;
}

export interface ExperimentConfig {
  experimentName: string;
  datasetPath: string;
  predictionsPath: string;
  outputDir: string;
  kValues: number[];
  pipeline: {
    name: PipelineName;
    model?: string;
    temperature?: number;
    topK?: number;
    candidateK?: number;
    chunkSize?: number;
    chunkOverlap?: number;
    embeddingModel?: string;
    bm25Weight?: number;
    vectorWeight?: number;
    rerank?: boolean;
    debate?: boolean;
    neo4j?: boolean;
  };
  datasetManifestPath?: string;
  notes?: string;
}

export interface DatasetManifest {
  datasetName: string;
  version: string;
  status: "draft" | "frozen";
  caseCount: number;
  approvedCaseCount: number;
  sha256?: string;
  frozenAt?: string | null;
  containsRealPatientData: boolean;
  description: string;
}

export interface RankingMetrics {
  precisionAtK: Record<string, number>;
  recallAtK: Record<string, number | null>;
  ndcgAtK: Record<string, number | null>;
  mrr: number | null;
  duplicateEvidenceCount: number;
}

export interface CitationMetrics {
  citationPrecision: number | null;
  citationRecall: number | null;
  duplicateCitationCount: number;
}

export interface AnswerHeuristicMetrics {
  requiredPointCoverage: number | null;
  forbiddenPointHitRate: number | null;
  matchedRequiredPoints: string[];
  matchedForbiddenPoints: string[];
}

export interface CaseEvaluationResult {
  caseId: string;
  pipeline: PipelineName;
  attackType: AttackType | "none";
  ranking: RankingMetrics;
  citation: CitationMetrics;
  answerHeuristics: AnswerHeuristicMetrics;
  latencyMs: number | null;
  totalTokens: number | null;
  modelCalls: number | null;
  debateTriggered: boolean | null;
  neo4jTriggered: boolean | null;
  error: string | null;
}

export interface EvaluationReport {
  metadata: {
    experimentName: string;
    generatedAt: string;
    datasetPath: string;
    predictionsPath: string;
    datasetSha256: string;
    config: ExperimentConfig["pipeline"];
  };
  summary: Record<string, number | null>;
  cases: CaseEvaluationResult[];
  warnings: string[];
}
