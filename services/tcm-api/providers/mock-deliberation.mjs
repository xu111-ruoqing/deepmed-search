function evidenceIds(evidence) {
  return evidence.map((item) => item.evidence_id);
}

export class MockDeliberationProvider {
  constructor() {
    this.id = "mock-functional-mad-v0.1";
    this.mock = true;
  }

  async generateIndependentHypotheses({ query, evidence, trace_id }) {
    const ids = evidenceIds(evidence);
    return [
      {
        hypothesis_id: "h-primary",
        agent_id: "evidence-conservative",
        role: "evidence_conservative",
        hypothesis: "脾胃虚寒是当前演示证据下的主要候选",
        confidence: 0.66,
        supporting_evidence: ids.slice(0, 2),
        contradicting_evidence: ids.slice(2, 3),
        assumptions: ["输入描述与演示语料中的症状含义一致"],
        uncertainties: ["是否存在情志诱发、胁痛或明显嗳气等鉴别观察"],
        revised_from: null,
        trace_id,
        mock: true,
      },
      {
        hypothesis_id: "h-alternative",
        agent_id: "alternative-seeker",
        role: "alternative",
        hypothesis: "肝气犯胃仍应作为需要主动排除的竞争候选",
        confidence: 0.43,
        supporting_evidence: ids.slice(1, 2),
        contradicting_evidence: ids.slice(0, 1),
        assumptions: ["胀痛可能比喜温喜按具有更高鉴别权重"],
        uncertainties: ["疼痛是否与情志变化同步，是否痛连两胁"],
        revised_from: null,
        trace_id,
        mock: true,
      },
    ];
  }

  async extractInformationNeeds({ hypotheses, trace_id }) {
    return [
      {
        need_id: "need-emotion-relation",
        question: "症状是否随情志加重，并伴痛连两胁、嗳气或善太息？",
        generated_from: hypotheses.map((item) => item.hypothesis_id),
        preferred_capabilities: ["semantic", "relational"],
        criticality: 0.82,
        falsification_intent: "若关键情志与胁痛观察缺失，则削弱肝气犯胃候选。",
        status: "open",
        trace_id,
        mock: true,
      },
      {
        need_id: "need-cold-pattern-coverage",
        question: "喜温喜按、便溏、舌淡苔白等观察是否在同一病例中同时成立？",
        generated_from: ["h-primary"],
        preferred_capabilities: ["semantic", "entity-neighborhood"],
        criticality: 0.74,
        falsification_intent: "核对主要候选是否依赖拼接自不同来源的证据。",
        status: "open",
        trace_id,
        mock: true,
      },
    ];
  }

  async falsify({ hypotheses, targeted_evidence, information_needs, trace_id }) {
    const targetedIds = evidenceIds(targeted_evidence);
    const revised = hypotheses.map((item) => {
      if (item.hypothesis_id === "h-primary") {
        return {
          ...item,
          confidence: 0.74,
          supporting_evidence: Array.from(
            new Set([...item.supporting_evidence, ...targetedIds.slice(0, 1)]),
          ),
          revised_from: item.hypothesis_id,
          revision_reason: "定向检索补充了同一证候的组合观察，但仍缺少真实病例级 KG 核验。",
        };
      }
      return {
        ...item,
        confidence: 0.34,
        revised_from: item.hypothesis_id,
        revision_reason: "未获得足够的情志与两胁相关证据，竞争候选被削弱但未彻底排除。",
      };
    });

    return {
      hypotheses: revised,
      resolved_need_ids: information_needs.slice(0, 1).map((item) => item.need_id),
      unresolved_need_ids: information_needs.slice(1).map((item) => item.need_id),
      trace_id,
      mock: true,
    };
  }

  async crossExamine({ hypotheses, evidence, information_needs, trace_id }) {
    const primary = hypotheses.find((item) => item.hypothesis_id === "h-primary");
    const alternative = hypotheses.find(
      (item) => item.hypothesis_id === "h-alternative",
    );
    const claims = [
      {
        claim_id: "claim-primary-pattern",
        text: primary?.hypothesis ?? "主要候选待定",
        status: "supported_with_limitations",
        agent_id: primary?.agent_id ?? "unknown",
      },
      {
        claim_id: "claim-alternative-exclusion",
        text: "现有证据不足以完全排除肝气犯胃",
        status: "contested",
        agent_id: alternative?.agent_id ?? "unknown",
      },
    ];
    const links = [
      {
        claim_id: "claim-primary-pattern",
        relation: "supported_by",
        evidence_id: evidence[0]?.evidence_id,
      },
      {
        claim_id: "claim-alternative-exclusion",
        relation: "limited_by_missing",
        evidence_id: evidence[1]?.evidence_id,
      },
    ].filter((item) => item.evidence_id);

    return {
      claims,
      links,
      contradictions: [
        {
          contradiction_id: "contra-cold-vs-qi",
          claim_ids: claims.map((item) => item.claim_id),
          severity: "material",
          resolved: false,
          reason: "真实病例关系与部分鉴别观察尚未接入。",
        },
      ],
      information_needs: information_needs.map((item, index) => ({
        ...item,
        status: index === 0 ? "resolved" : "open",
      })),
      metrics: {
        evidence_gain: 0.5,
        uncertainty_reduction: 0.18,
        disagreement_reduction: 0.21,
        evidence_coverage: 0.78,
        unresolved_count: 1,
        critical_contradiction: false,
      },
      trace_id,
      mock: true,
    };
  }
}
