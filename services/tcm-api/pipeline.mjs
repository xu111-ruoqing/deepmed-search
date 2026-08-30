import { randomUUID } from "node:crypto";
import { RUN_SCHEMA_VERSION } from "./contracts.mjs";
import { synthesizeFinalAnswer } from "./llm-client.mjs";
import { MockDeliberationProvider } from "./providers/mock-deliberation.mjs";
import { MockGraphProvider } from "./providers/mock-graph.mjs";
import { MockRetrievalProvider } from "./providers/mock-retrieval.mjs";

export const GATE_POLICY = Object.freeze({
  g0_max_uncertainty: 0.05,
  g0_min_evidence_coverage: 0.96,
  g0_min_top_rerank_score: 0.96,
  g0_requires_complete_provenance: true,
  g3_min_evidence_coverage: 0.84,
  g3_max_unresolved_count: 0,
});

function isoNow() {
  return new Date().toISOString();
}

function uniqueByEvidenceId(evidence) {
  const seen = new Set();
  return evidence.filter((item) => {
    if (!item?.evidence_id || seen.has(item.evidence_id)) return false;
    seen.add(item.evidence_id);
    return true;
  });
}

function classifyQuery(query) {
  const lookup = /(方名|药名|出处|原文|记载|名称|是什么|何方|哪一味)/.test(query);
  const clinical = /(患者|舌|脉|辨证|证候|症状|治法|诊断|处方|加减)/.test(query);
  const uncertaintySignals = /(可能|疑似|不确定|鉴别|冲突|但是|然而|缺少|未见|或)/.test(query);
  return { lookup, clinical, uncertainty_signals: uncertaintySignals };
}

export function evaluateG0({ query, evidence, forceDeliberation = false }) {
  const classification = classifyQuery(query);
  const top = evidence[0];
  const provenanceComplete = evidence.length > 0 && evidence.every(
    (item) =>
      item.provenance?.title &&
      item.provenance?.section &&
      item.provenance?.locator,
  );
  const evidenceCoverage = evidence.length >= 2 ? 0.98 : evidence.length === 1 ? 0.72 : 0;

  let estimatedUncertainty = 0.18;
  if (classification.lookup && !classification.clinical) estimatedUncertainty = 0.03;
  if (classification.clinical) estimatedUncertainty = 0.34;
  if (classification.uncertainty_signals) estimatedUncertainty += 0.2;
  if (!provenanceComplete) estimatedUncertainty += 0.25;
  estimatedUncertainty = Number(Math.min(1, estimatedUncertainty).toFixed(3));

  const checks = {
    not_forced: !forceDeliberation,
    lookup_shaped: classification.lookup && !classification.clinical,
    uncertainty_within_limit:
      estimatedUncertainty <= GATE_POLICY.g0_max_uncertainty,
    evidence_coverage_sufficient:
      evidenceCoverage >= GATE_POLICY.g0_min_evidence_coverage,
    top_rerank_score_sufficient:
      (top?.rerank_score ?? 0) >= GATE_POLICY.g0_min_top_rerank_score,
    provenance_complete:
      !GATE_POLICY.g0_requires_complete_provenance || provenanceComplete,
  };
  const direct = Object.values(checks).every(Boolean);

  return {
    gate_id: "g0-initial-evidence",
    decision: direct ? "direct_answer" : "deliberate",
    reason: direct
      ? "问题属于明确查找，证据覆盖、排序分数与 provenance 均满足严格直答条件。"
      : "对任一不确定信号保持开放：未同时满足低不确定性、完整来源与高覆盖条件，进入假设验证。",
    estimated_uncertainty: estimatedUncertainty,
    evidence_coverage: evidenceCoverage,
    thresholds: GATE_POLICY,
    checks,
  };
}

function evaluateG1(informationNeeds) {
  const openNeeds = informationNeeds.filter((item) => item.status === "open");
  return {
    gate_id: "g1-information-need",
    decision: openNeeds.length > 0 ? "targeted_retrieval" : "adjudicate",
    reason:
      openNeeds.length > 0
        ? `发现 ${openNeeds.length} 个可检索的信息需求，进入针对性补证。`
        : "独立假设未产生可验证的新信息需求，跳过针对性检索。",
    open_information_need_ids: openNeeds.map((item) => item.need_id),
  };
}

function evaluateG2(falsification) {
  return {
    gate_id: "g2-post-falsification",
    decision:
      falsification.unresolved_need_ids.length > 0
        ? "cross_examine"
        : "adjudicate",
    reason:
      falsification.unresolved_need_ids.length > 0
        ? "证伪后仍有未解决信息需求，需要审查 claim–evidence 一致性。"
        : "关键需求已解决，可直接进入最终裁决。",
    unresolved_information_need_ids: falsification.unresolved_need_ids,
  };
}

function evaluateG3(metrics) {
  const canStop =
    metrics.evidence_coverage >= GATE_POLICY.g3_min_evidence_coverage &&
    metrics.unresolved_count <= GATE_POLICY.g3_max_unresolved_count &&
    !metrics.critical_contradiction;
  return {
    gate_id: "g3-stopping-escalation",
    decision: canStop ? "final" : "final_with_uncertainty",
    reason: canStop
      ? "证据覆盖充分且无关键未解决冲突。"
      : "本地演示证据仍有缺口；v0.1 未接外部检索，保留不确定性后裁决，不伪造补证。",
    external_escalation_available: false,
    metrics,
    thresholds: {
      min_evidence_coverage: GATE_POLICY.g3_min_evidence_coverage,
      max_unresolved_count: GATE_POLICY.g3_max_unresolved_count,
      critical_contradiction_required_false: true,
    },
  };
}

function makeStage(stageId, title, provider) {
  return {
    stage_id: stageId,
    title,
    status: "running",
    provider_id: provider?.id ?? "pipeline",
    mock: provider?.mock ?? false,
    started_at: isoNow(),
    completed_at: null,
    summary: "",
  };
}

export class TcmPipeline {
  constructor({ secretStore, retrieval, graph, deliberation } = {}) {
    this.secretStore = secretStore;
    this.retrieval = retrieval ?? new MockRetrievalProvider();
    this.graph = graph ?? new MockGraphProvider();
    this.deliberation = deliberation ?? new MockDeliberationProvider();
  }

  createRun(requestId, input) {
    const runId = randomUUID();
    return {
      schema_version: RUN_SCHEMA_VERSION,
      run_id: runId,
      request_id: requestId,
      query: input.query,
      options: input.options,
      status: "queued",
      started_at: null,
      completed_at: null,
      providers: {
        retrieval: { id: this.retrieval.id, mock: this.retrieval.mock },
        graph: { id: this.graph.id, mock: this.graph.mock },
        deliberation: { id: this.deliberation.id, mock: this.deliberation.mock },
        final_llm: { id: "openai-compatible-runtime", mock: false },
      },
      stages: [],
      events: [],
      gate_decisions: [],
      evidence_ledger: {
        evidence: [],
        hypotheses: [],
        claims: [],
        links: [],
        contradictions: [],
        information_needs: [],
        round_metrics: [],
      },
      graph: null,
      final: null,
      error: null,
    };
  }

  async execute(run, notify = () => {}) {
    const emit = (type, data = {}) => {
      const event = {
        event_id: `${run.run_id}:${run.events.length + 1}`,
        type,
        at: isoNow(),
        // Event snapshots must be immutable. Stage records continue to mutate in
        // run.stages, so retaining object references would rewrite history.
        data: structuredClone(data),
      };
      run.events.push(event);
      notify(event, run);
    };
    const stage = async (stageId, title, provider, operation) => {
      const record = makeStage(stageId, title, provider);
      run.stages.push(record);
      emit("stage.started", { stage: record });
      try {
        const result = await operation();
        record.status = "completed";
        record.completed_at = isoNow();
        record.summary = result.summary;
        record.data = result.data;
        emit("stage.completed", { stage: record });
        return result.data;
      } catch (error) {
        record.status = "failed";
        record.completed_at = isoNow();
        record.summary = error instanceof Error ? error.message : "阶段执行失败";
        emit("stage.failed", { stage: record });
        throw error;
      }
    };

    run.status = "running";
    run.started_at = isoNow();
    emit("run.started", { run_id: run.run_id });

    try {
      const [broadRetrieval, graphResult] = await stage(
        "broad-recall",
        "Stage A · 多源广泛召回",
        this.retrieval,
        async () => {
          const retrievalPromise = this.retrieval.search({
            query: run.query,
            mode: "broad",
            top_k: run.options.max_evidence,
            trace_id: run.run_id,
          });
          const graphPromise = run.options.include_mock_graph
            ? this.graph.search({
                query: run.query,
                capabilities: ["entity-neighborhood", "relational"],
                trace_id: run.run_id,
              })
            : Promise.resolve(null);
          const [retrievalResult, graph] = await Promise.all([
            retrievalPromise,
            graphPromise,
          ]);
          return {
            summary: `${retrievalResult.candidates.length} 条候选证据；图接口${graph ? "已返回 mock 邻域" : "未启用"}。`,
            data: { retrieval: retrievalResult, graph },
          };
        },
      ).then((data) => [data.retrieval, data.graph]);

      run.graph = graphResult;
      const selectedEvidence = await stage(
        "evidence-routing",
        "Stage B · 证据路由与上下文预算",
        { id: "evidence-router-v0.1", mock: true },
        async () => {
          const selected = uniqueByEvidenceId(broadRetrieval.candidates)
            .sort((a, b) => (b.rerank_score ?? 0) - (a.rerank_score ?? 0))
            .slice(0, run.options.max_evidence)
            .map((item, index) => ({ ...item, rank: index + 1 }));
          return {
            summary: `去重并选择 ${selected.length} 条 evidence，保留来源与 mock 标记。`,
            data: selected,
          };
        },
      );
      run.evidence_ledger.evidence = selectedEvidence;

      const g0 = evaluateG0({
        query: run.query,
        evidence: selectedEvidence,
        forceDeliberation: run.options.force_deliberation,
      });
      run.gate_decisions.push(g0);
      emit("gate.decided", { gate: g0 });

      if (g0.decision !== "direct_answer") {
        const hypotheses = await stage(
          "r1-independent-hypotheses",
          "R1 · 独立假设生成",
          this.deliberation,
          async () => {
            const result = await this.deliberation.generateIndependentHypotheses({
              query: run.query,
              evidence: selectedEvidence,
              trace_id: run.run_id,
            });
            return {
              summary: `${result.length} 个互不可见的 mock 候选假设。`,
              data: result,
            };
          },
        );
        run.evidence_ledger.hypotheses = hypotheses;

        const informationNeeds = await stage(
          "disagreement-extraction",
          "差异抽取 · 生成可检索信息需求",
          this.deliberation,
          async () => {
            const result = await this.deliberation.extractInformationNeeds({
              hypotheses,
              evidence: selectedEvidence,
              trace_id: run.run_id,
            });
            return {
              summary: `从候选差异生成 ${result.length} 个结构化 information need。`,
              data: result,
            };
          },
        );
        run.evidence_ledger.information_needs = informationNeeds;
        const g1 = evaluateG1(informationNeeds);
        run.gate_decisions.push(g1);
        emit("gate.decided", { gate: g1 });

        if (g1.decision === "targeted_retrieval") {
          const targeted = await stage(
            "targeted-retrieval",
            "定向补证 · Capability Routing",
            this.retrieval,
            async () => {
              const targetedQuery = informationNeeds
                .map((item) => item.question)
                .join("；");
              const [retrievalResult, targetedGraph] = await Promise.all([
                this.retrieval.search({
                  query: targetedQuery,
                  mode: "targeted",
                  top_k: 3,
                  trace_id: run.run_id,
                }),
                run.options.include_mock_graph
                  ? this.graph.search({
                      query: targetedQuery,
                      information_need_id: informationNeeds[0]?.need_id,
                      capabilities: ["relational", "entity-neighborhood"],
                      trace_id: run.run_id,
                    })
                  : Promise.resolve(null),
              ]);
              if (targetedGraph) run.graph = targetedGraph;
              return {
                summary: `按 information need 批量召回 ${retrievalResult.candidates.length} 条 mock 证据。`,
                data: retrievalResult.candidates,
              };
            },
          );
          run.evidence_ledger.evidence = uniqueByEvidenceId([
            ...run.evidence_ledger.evidence,
            ...targeted,
          ]);

          const falsification = await stage(
            "r2-falsification",
            "R2 · 主动证伪与假设修正",
            this.deliberation,
            async () => {
              const result = await this.deliberation.falsify({
                hypotheses,
                targeted_evidence: targeted,
                information_needs: informationNeeds,
                trace_id: run.run_id,
              });
              return {
                summary: `${result.resolved_need_ids.length} 个需求已解决，${result.unresolved_need_ids.length} 个仍开放。`,
                data: result,
              };
            },
          );
          run.evidence_ledger.hypotheses = falsification.hypotheses;
          const g2 = evaluateG2(falsification);
          run.gate_decisions.push(g2);
          emit("gate.decided", { gate: g2 });

          if (g2.decision === "cross_examine") {
            const adjudication = await stage(
              "r3-cross-examination",
              "R3 · Claim–Evidence 交叉审查",
              this.deliberation,
              async () => {
                const result = await this.deliberation.crossExamine({
                  hypotheses: falsification.hypotheses,
                  evidence: run.evidence_ledger.evidence,
                  information_needs: informationNeeds,
                  trace_id: run.run_id,
                });
                return {
                  summary: `${result.claims.length} 个 claim 完成证据一致性审查。`,
                  data: result,
                };
              },
            );
            run.evidence_ledger.claims = adjudication.claims;
            run.evidence_ledger.links = adjudication.links;
            run.evidence_ledger.contradictions = adjudication.contradictions;
            run.evidence_ledger.information_needs = adjudication.information_needs;
            run.evidence_ledger.round_metrics.push({
              round: "r3",
              ...adjudication.metrics,
            });
            const g3 = evaluateG3(adjudication.metrics);
            run.gate_decisions.push(g3);
            emit("gate.decided", { gate: g3 });
          }
        }
      }

      const llmConfig = await this.secretStore.load();
      if (!llmConfig) {
        run.status = "needs_configuration";
        run.completed_at = isoNow();
        run.error = {
          code: "LLM_NOT_CONFIGURED",
          message: "mock pipeline 已运行到最终裁决前；请在开发密钥入口配置真实 LLM。",
        };
        emit("run.needs_configuration", { error: run.error });
        return run;
      }

      const final = await stage(
        "final-synthesis",
        "最终裁决 · 真实 LLM",
        { id: `${llmConfig.provider}:${llmConfig.model}`, mock: false },
        async () => {
          const result = await synthesizeFinalAnswer(llmConfig, {
            query: run.query,
            evidence_ledger: run.evidence_ledger,
            gate_decisions: run.gate_decisions,
            constraints: {
              mock_evidence: true,
              require_evidence_id_citations: true,
              preserve_uncertainty: true,
            },
          });
          return {
            summary: `由 ${result.model} 基于 Evidence Ledger 完成裁决。`,
            data: result,
          };
        },
      );
      const validEvidenceIds = new Set(
        run.evidence_ledger.evidence.map((item) => item.evidence_id),
      );
      run.final = {
        answer: final.answer,
        cited_evidence_ids: final.cited_evidence_ids.filter((id) =>
          validEvidenceIds.has(id),
        ),
        uncertainty_note: final.uncertainty_note,
        model: final.model,
        usage: final.usage,
        mock: false,
      };
      run.status = "completed";
      run.completed_at = isoNow();
      emit("run.completed", { run_id: run.run_id });
      return run;
    } catch (error) {
      run.status = "failed";
      run.completed_at = isoNow();
      run.error = {
        code: error?.code ?? "PIPELINE_FAILED",
        message: error instanceof Error ? error.message : "Pipeline 执行失败",
        details: error?.details,
      };
      emit("run.failed", { error: run.error });
      return run;
    }
  }
}
