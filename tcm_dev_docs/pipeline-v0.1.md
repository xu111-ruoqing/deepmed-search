# 岐智溯源 Pipeline v0.1

> 状态：TCM 独立功能分支的可运行演示底座。不得合并到 DeepMed `main`；后续团队交付应合入 TCM 长期分支，并通过版本化契约替换 provider。

## 1. v0.1 目标与边界

本版本提供：

- `http://localhost:20020/tcm` 独立页面，不出现在 DeepMed 导航中，也不要求登录；
- `http://127.0.0.1:20021` TCM Pipeline API；
- Evidence-Driven MAD 显式状态机；
- G0/G1/G2/G3 自适应门控；
- 可替换的 Retrieval、Graph、Deliberation、LLM provider 边界；
- 不接入正式 RAG、Neo4j、KG 时仍可展示的 mock Evidence Ledger 和图谱；
- 真实 OpenAI-compatible / DeepSeek LLM 最终裁决；
- TCM 独立的临时 API Key 加密存储。

本版本不提供：正式医学知识库、正式 Neo4j 数据、可用于实验结论的检索分数、真实 MAD agent、外部 PubMed/Web 升级、生产鉴权或临床建议。

## 2. 状态机

```text
Query
  ↓
Stage A · Broad Recall（mock hybrid retrieval + mock graph adapter）
  ↓
Stage B · Evidence Routing（去重、rerank shape、context budget）
  ↓
G0 · Initial Evidence Gate
  ├─ 极低不确定性 + 高覆盖 + 完整来源 → Real LLM Final
  └─ 任一不确定因素 → R1 Independent Hypotheses（mock）
                              ↓
                        Disagreement → InformationNeed
                              ↓
                        G1 · 是否需要补证
                              ↓
                        Targeted Retrieval（mock）
                              ↓
                        R2 Falsification（mock）
                              ↓
                        G2 · 是否需要交叉审查
                              ↓
                        R3 Cross-Examination（mock）
                              ↓
                        G3 · Stop / Escalate / Uncertain Final
                              ↓
                        Real LLM Final
```

第四轮外部 evidence acquisition 在 v0.1 中明确标记为 unavailable。系统不得伪造外部补证；证据不足时使用 `final_with_uncertainty`。

## 3. G0：小的不确定性容忍区间

G0 的“小阈值”定义为**最大可接受不确定性很小**，不是降低直答所需置信度：

| 条件 | v0.1 |
|---|---:|
| 最大估计不确定性 | `0.05` |
| 最低 evidence coverage | `0.96` |
| 最低 top rerank score | `0.96` |
| provenance | title、section、locator 全部存在 |
| 问题类型 | 明确查找型，且不含临床辨证结构 |

只有全部条件同时满足才能跳过 MAD。临床描述、候选冲突、缺失观察、来源不全、显式不确定措辞，任一出现都进入开放验证。请求也可用 `force_deliberation: true` 强制绕过直答。

## 4. API v1

### 运行接口

- `POST /api/v1/runs`：创建异步 run；支持 `Idempotency-Key`。
- `GET /api/v1/runs/{run_id}`：获取完整运行状态。
- `GET /api/v1/runs/{run_id}/events`：SSE 事件流。
- `GET /api/v1/capabilities`：provider、gate 和 endpoint 能力发现。
- `GET /api/v1/health`：服务健康检查。

创建 run：

```json
{
  "query": "患者胃脘胀痛……应如何辨证？",
  "options": {
    "force_deliberation": false,
    "include_mock_graph": true,
    "max_evidence": 6
  }
}
```

运行记录使用 `tcm.pipeline.run.v0.1`，包含：

- `run_id / request_id / status / started_at / completed_at`；
- provider ID 及 `mock` 标记；
- stages 和事件；
- G0–G3 gate decisions；
- Evidence Ledger；
- graph result；
- final answer、citation、uncertainty 和真实模型信息；
- 结构化错误。

### 临时 LLM 配置

- `GET /api/v1/dev/llm-config`：只返回脱敏 metadata；
- `PUT /api/v1/dev/llm-config`：加密保存；
- `DELETE /api/v1/dev/llm-config`：删除临时配置；
- `POST /api/v1/dev/llm-config/test`：发起最小真实模型调用。

服务默认仅监听 `127.0.0.1`，CORS 默认只允许 `localhost:20020` 和 `127.0.0.1:20020`。

## 5. Provider 交付契约

团队成员不得修改页面来适配自己的返回值，应实现下列 adapter 形状。

### B：Retrieval Provider

输入至少包含：

```text
query, mode(broad|targeted), top_k, trace_id
```

输出 `tcm.retrieval.response.v0.1`，每条 Evidence 至少包含：

```text
evidence_id, chunk_id, document_id,
source_id, source_type, content,
retriever, retrieval_score, rerank_score, rank,
provenance{title, section, locator, trace_id},
freshness, quality, mock
```

正式实现需要保留 Dense、BM25、Fusion、Rerank 的各阶段结果；不能把最终 rank 反推为前序分数。

### C：Graph Provider

输入包含 `query / information_need_id / capabilities / trace_id`。输出必须包含稳定 node/edge ID、关系类型、linked evidence IDs 和 provenance。Neo4j 只能提供 Observational KG 事实，不得输出 `SUPPORT`、`CONCLUDE` 等代替 pipeline 裁决的推理边。

### A：Deliberation Provider

接口按功能拆分：

1. `generateIndependentHypotheses`；
2. `extractInformationNeeds`；
3. `falsify`；
4. `crossExamine`。

每个 hypothesis、claim、information need 都要有稳定 ID。agent 不得只返回聊天文本；必须显式引用 evidence ID，并给出 assumptions、uncertainties 和 revised_from。

## 6. 临时内容生命周期

### 后续删除

| 内容 | 当前作用 | 删除条件 |
|---|---|---|
| `/tcm` Key 配置抽屉 | 无登录开发阶段配置真实 LLM | 接入正式登录和用户配置后 |
| `.runtime/tcm-secrets.json` | TCM 临时加密 Key | 切换到正式 per-user secret store 后 |
| `.runtime/tcm-master.key` | 临时独立 AES key | 临时 secret store 删除后 |
| `MockRetrievalProvider` | 无语料时展示 Evidence API | B 的正式 API 达到契约并通过测试后 |
| `MockGraphProvider` | 无 KG 时展示局部图和 adapter | C 的 Neo4j API 达到契约并通过测试后 |
| `MockDeliberationProvider` | 验证状态机与前端流程 | 真实 functional MAD 达到契约并通过评测后 |

### 后续修改

| 内容 | v0.1 | 正式版本 |
|---|---|---|
| `/tcm` URL | 直接访问，不在导航中 | 保留 URL，加入正式产品入口 |
| 鉴权 | middleware 不匹配 `/tcm` | 纳入 DeepMed 登录和权限控制 |
| Key | TCM 独立临时文件 | DeepMed per-user LLMConfig 或正式 TCM secret scope |
| Run store | 进程内存，重启清空 | PostgreSQL/事件存储，并制定病例数据保留策略 |
| API 部署 | `127.0.0.1:20021` | 内网 service + gateway/auth |
| CORS | 固定本地白名单 | 按部署域名和网关策略配置 |
| 外部检索 | unavailable | 白名单、预算、时效与 provenance gate 后接入 |

### 长期保留

- `/api/v1` 版本化；
- provider adapter 和 capability discovery；
- stable ID、trace ID、provenance；
- Evidence Ledger；
- mock/real 标记；
- G0–G3 决策记录；
- 不确定性与停止原因；
- 前端与实验导出共用同一 run state。

## 7. 本地运行

安装仓库依赖后：

```bash
yarn dev:tcm
```

也可以分别启动：

```bash
yarn dev:tcm:api
yarn dev:tcm:web
```

验证后端：

```bash
yarn test:tcm
curl http://127.0.0.1:20021/api/v1/health
```

页面地址：`http://localhost:20020/tcm`。

## 8. 安全与数据注意事项

- v0.1 页面不是生产认证边界，只允许本机使用；
- API Key 不回传明文、不写日志、不进入 Git；
- `.runtime/` 已加入 `.gitignore`；
- run 目前只在内存保存，服务重启即清空；
- mock 证据必须保留 `mock: true` 和演示警告；
- 不提交真实患者身份信息或未经授权的原始资料；
- 最终回答必须保留 citation 和 uncertainty，不以多数投票替代证据一致性。
