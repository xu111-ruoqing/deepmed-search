import { EVIDENCE_SCHEMA_VERSION } from "../contracts.mjs";

const DEMO_CORPUS = [
  {
    id: "demo-spleen-yang-01",
    title: "中医内科学·脾胃病演示摘录",
    section: "胃痛 / 脾胃虚寒证",
    text: "演示语料：胃脘隐痛、喜温喜按、空腹痛甚、得食痛减，兼见神疲乏力、食少便溏、舌淡苔白、脉虚弱，可作为脾胃虚寒候选的支持性观察。",
    tags: ["胃脘", "喜温", "喜按", "食少", "便溏", "舌淡", "脉虚", "脾胃虚寒"],
  },
  {
    id: "demo-liver-stomach-02",
    title: "中医内科学·胃痛鉴别演示摘录",
    section: "胃痛 / 肝气犯胃证",
    text: "演示语料：胃脘胀痛、痛连两胁、遇烦恼则加重，伴嗳气、善太息，通常更支持肝气犯胃；若这些鉴别观察缺失，则该候选仍需补证。",
    tags: ["胃脘", "胀痛", "两胁", "嗳气", "情志", "肝气犯胃", "鉴别"],
  },
  {
    id: "demo-stomach-yin-03",
    title: "中医诊断学·胃阴不足演示摘录",
    section: "虚实寒热鉴别",
    text: "演示语料：胃脘隐隐灼痛、口燥咽干、饥不欲食、舌红少津、脉细数，可作为胃阴不足的鉴别观察；舌淡苔白与喜温通常不支持这一方向。",
    tags: ["胃痛", "灼痛", "口燥", "舌红", "少津", "胃阴不足", "鉴别"],
  },
  {
    id: "demo-formula-04",
    title: "方剂学·温中健脾演示摘录",
    section: "理中类方 / 使用边界",
    text: "演示语料：温中健脾类方的选择必须建立在证候、兼证与禁忌核对基础上；仅凭单个症状或相似方名不能直接形成处方结论。",
    tags: ["方剂", "温中", "健脾", "处方", "禁忌", "理中"],
  },
  {
    id: "demo-provenance-05",
    title: "龙华医案数据规范·演示页",
    section: "来源与可追溯性",
    text: "演示语料：事实性结论必须保留文档、段落与稳定 chunk 标识；来源不完整时应继续检索或保留不确定性。",
    tags: ["出处", "来源", "原文", "证据", "引用", "追溯"],
  },
];

function tokenize(text) {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .split(/\s+/)
        .filter(Boolean),
    ),
  );
}

function lexicalScore(query, item) {
  const directHits = item.tags.filter((tag) => query.includes(tag)).length;
  const queryTokens = tokenize(query);
  const tokenHits = queryTokens.filter((token) => item.text.includes(token)).length;
  return Math.min(1, 0.34 + directHits * 0.11 + tokenHits * 0.025);
}

function toEvidence(item, index, score, mode, traceId) {
  const retrievalScore = Number(Math.min(0.98, score).toFixed(3));
  const rerankScore = Number(
    Math.min(0.985, retrievalScore + (index === 0 ? 0.055 : 0.025)).toFixed(3),
  );
  return {
    schema_version: EVIDENCE_SCHEMA_VERSION,
    evidence_id: `ev-${item.id}`,
    chunk_id: `chunk-${item.id}`,
    document_id: `doc-${item.id.split("-").slice(0, -1).join("-")}`,
    source_id: item.title,
    source_type: "docs",
    content: item.text,
    structured_payload: null,
    retriever: mode === "targeted" ? "mock-hybrid-targeted" : "mock-hybrid",
    retrieval_score: retrievalScore,
    rerank_score: rerankScore,
    rank: index + 1,
    provenance: {
      title: item.title,
      section: item.section,
      locator: `mock://${item.id}`,
      trace_id: traceId,
    },
    freshness: null,
    quality: Number((0.78 + Math.max(0, 0.1 - index * 0.02)).toFixed(2)),
    mock: true,
  };
}

export class MockRetrievalProvider {
  constructor() {
    this.id = "mock-tcm-hybrid-v0.1";
    this.mock = true;
  }

  async search(request) {
    const isLookup = /(方名|药名|出处|原文|记载|名称|是什么|何方|哪一味)/.test(
      request.query,
    );
    const ranked = DEMO_CORPUS.map((item) => {
      let score = lexicalScore(request.query, item);
      if (
        isLookup &&
        item.tags.some((tag) => ["方剂", "出处", "来源", "原文"].includes(tag))
      ) {
        score = Math.max(score, 0.94);
      }
      return { item, score };
    })
      .sort((a, b) => b.score - a.score)
      .slice(0, request.top_k ?? 6);

    return {
      schema_version: "tcm.retrieval.response.v0.1",
      provider_id: this.id,
      mock: true,
      mode: request.mode ?? "broad",
      query: request.query,
      candidates: ranked.map(({ item, score }, index) =>
        toEvidence(item, index, score, request.mode ?? "broad", request.trace_id),
      ),
      diagnostics: {
        dense_candidate_count: ranked.length,
        lexical_candidate_count: ranked.length,
        fusion: "mock-rrf-compatible-shape",
        reranker: "mock-tcm-reranker",
        warning: "当前为演示语料与 mock 分数，不能用于医学判断或正式评测。",
      },
    };
  }
}
