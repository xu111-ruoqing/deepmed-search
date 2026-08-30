export class MockGraphProvider {
  constructor() {
    this.id = "mock-observational-neo4j-v0.1";
    this.mock = true;
  }

  async search(request) {
    const nodes = [
      { id: "case-demo", label: "演示病例", type: "Case" },
      { id: "symptom-warm", label: "喜温喜按", type: "Symptom" },
      { id: "tongue-pale", label: "舌淡苔白", type: "Tongue" },
      { id: "syndrome-cold", label: "脾胃虚寒", type: "SyndromeCandidate" },
      { id: "need-diff", label: "情志相关性？", type: "InformationNeed" },
    ];
    const edges = [
      {
        id: "edge-observed-1",
        source: "case-demo",
        target: "symptom-warm",
        type: "OBSERVED",
      },
      {
        id: "edge-observed-2",
        source: "case-demo",
        target: "tongue-pale",
        type: "OBSERVED",
      },
      {
        id: "edge-mentioned-3",
        source: "case-demo",
        target: "syndrome-cold",
        type: "MENTIONED_CANDIDATE",
      },
      {
        id: "edge-unresolved-4",
        source: "case-demo",
        target: "need-diff",
        type: "UNRESOLVED",
      },
    ];

    return {
      schema_version: "tcm.graph.response.v0.1",
      provider_id: this.id,
      mock: true,
      query: {
        information_need_id: request.information_need_id ?? null,
        capabilities: request.capabilities ?? ["relational", "entity-neighborhood"],
        max_hops: 2,
      },
      graph: { nodes, edges },
      linked_evidence_ids: ["ev-demo-spleen-yang-01", "ev-demo-liver-stomach-02"],
      provenance: {
        locator: "mock://neo4j/tcm-demo",
        trace_id: request.trace_id,
      },
      warning: "图结构为 Observational KG 接口演示，不含正式 Neo4j 数据。",
    };
  }
}
