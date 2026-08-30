export interface ProviderCapability {
  id?: string;
  available: boolean;
  mock: boolean;
  model?: string | null;
}

export interface Capabilities {
  schema_version: string;
  providers: Record<string, ProviderCapability>;
  gates: Record<string, number | boolean>;
}

export interface LlmMetadata {
  configured: boolean;
  provider?: string;
  base_url?: string;
  model?: string;
  key_hint?: string;
  updated_at?: string;
}

export interface EvidenceItem {
  evidence_id: string;
  chunk_id: string;
  document_id: string;
  source_id: string;
  source_type: string;
  content: string;
  retriever: string;
  retrieval_score: number;
  rerank_score: number;
  rank: number;
  provenance: {
    title: string;
    section: string;
    locator: string;
  };
  quality: number;
  mock: boolean;
}

export interface HypothesisState {
  hypothesis_id: string;
  agent_id: string;
  role: string;
  hypothesis: string;
  confidence: number;
  supporting_evidence: string[];
  contradicting_evidence: string[];
  assumptions: string[];
  uncertainties: string[];
  revision_reason?: string;
  mock: boolean;
}

export interface InformationNeed {
  need_id: string;
  question: string;
  preferred_capabilities: string[];
  criticality: number;
  falsification_intent: string;
  status: "open" | "resolved" | "abandoned";
  mock: boolean;
}

export interface PipelineStage {
  stage_id: string;
  title: string;
  status: "running" | "completed" | "failed";
  provider_id: string;
  mock: boolean;
  summary: string;
}

export interface GateDecision {
  gate_id: string;
  decision: string;
  reason: string;
  estimated_uncertainty?: number;
  evidence_coverage?: number;
  checks?: Record<string, boolean>;
  metrics?: Record<string, number | boolean>;
}

export interface GraphResult {
  mock: boolean;
  warning: string;
  graph: {
    nodes: Array<{ id: string; label: string; type: string }>;
    edges: Array<{ id: string; source: string; target: string; type: string }>;
  };
}

export interface PipelineRun {
  schema_version: string;
  run_id: string;
  query: string;
  status: "queued" | "running" | "completed" | "failed" | "needs_configuration";
  providers: Record<string, { id: string; mock: boolean }>;
  stages: PipelineStage[];
  gate_decisions: GateDecision[];
  evidence_ledger: {
    evidence: EvidenceItem[];
    hypotheses: HypothesisState[];
    claims: Array<{ claim_id: string; text: string; status: string }>;
    contradictions: Array<{
      contradiction_id: string;
      severity: string;
      resolved: boolean;
      reason: string;
    }>;
    information_needs: InformationNeed[];
    round_metrics: Array<Record<string, number | boolean | string>>;
  };
  graph: GraphResult | null;
  final: {
    answer: string;
    cited_evidence_ids: string[];
    uncertainty_note: string;
    model: string;
    mock: false;
  } | null;
  error: { code: string; message: string } | null;
}
