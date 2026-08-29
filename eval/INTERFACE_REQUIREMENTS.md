# TCM 评测数据接口需求（V0.1）

这份文档只规定 E 做实验时需要保存的数据，不替 A、B、C、D 设计业务实现。当前仓库已有的字段直接复用，尚未实现的字段允许先为空，但字段含义应尽早统一。

## 一、公共运行信息

每道测试题至少需要一条运行记录：

| 字段 | 必需 | 说明 |
|---|---:|---|
| `case_id` | 是 | 与固定测试集一致 |
| `run_id` | 是 | 单次运行唯一编号 |
| `pipeline` | 是 | LLM、Dense、BM25、Hybrid、Graph、Optional Debate 或完整流程 |
| `git_commit` | 是 | 代码版本 |
| `dataset_version` | 是 | 数据集版本 |
| `model` | 是 | 模型及版本 |
| `temperature` | 是 | 生成参数 |
| `started_at` | 是 | 开始时间 |
| `latency_ms` | 是 | 总耗时 |
| `total_tokens` | 否 | 无法取得时说明原因 |
| `error` | 否 | 失败时保存错误类型，不保存密钥和隐私数据 |

## 二、B：检索与 Evidence

B 的 Evidence API 至少返回：

| 字段 | 必需 | 说明 |
|---|---:|---|
| `evidence_id` | 是 | 稳定且唯一，不能用数组下标代替 |
| `chunk_id` | 是 | PostgreSQL Chunk ID |
| `document_id` | 是 | 文档 ID |
| `text` | 是 | Evidence 正文；正式报告不重复保存全文 |
| `source` | 是 | 文件名或资料来源 |
| `retriever` | 是 | dense、bm25、hybrid、graph |
| `raw_score` | 是 | 当前检索器原始分数 |
| `rank` | 是 | 当前阶段排序 |
| `provenance` | 是 | 页码、章节或字符位置等回溯信息 |
| `stage` | 是 | dense、bm25、fusion、rerank、final |

每次检索还应保存：

- 查询文本与规范化后的查询；
- Top-K、Candidate K；
- Embedding 模型；
- Chunk Size 与 Overlap；
- BM25 分词器、词典版本；
- 融合方式和权重；
- Rerank 模型；
- 各阶段耗时和失败回退情况。

E 需要分别取得 Dense、BM25、Fusion、Rerank 的排序，不能只保存最终 Top-K。

## 三、A：候选比较、门控与可选 Debate

| 字段 | 必需 | 说明 |
|---|---:|---|
| `hypotheses` | 是 | 结构化候选及稳定 ID |
| `evidence_matrix` | 是 | Evidence 对候选的支持、反证、无关或缺失状态 |
| `selected_action` | 是 | answer、clarify、retrieve、debate、abstain |
| `action_reason` | 是 | 选择该动作的原因 |
| `confidence` | 是 | 定义、范围和计算版本必须固定 |
| `information_gain` | 否 | 尚未实现时允许为空 |
| `unresolved_claims` | 否 | 需要继续寻找的信息 |
| `stop_reason` | 是 | 直接回答或停止的原因 |

Debate 被触发时，另存：

- 触发原因；
- 候选 ID；
- 每轮正反方内容；
- 每轮使用的 Evidence ID；
- 轮数；
- Debate 前后候选及置信度；
- 最终判断。

未触发 Debate 也要保存 Gate 的判断结果，以便 E 统计不必要 Debate 触发率和漏触发率。

## 四、C：Neo4j 与图检索

| 字段 | 必需 | 说明 |
|---|---:|---|
| `triggered` | 是 | 是否调用图检索 |
| `trigger_reason` | 是 | 对应哪个 conflict 或 unresolved claim |
| `query` | 是 | Cypher 或结构化查询条件 |
| `node_ids` | 是 | 返回节点 ID |
| `relation_ids` | 是 | 返回关系 ID |
| `path_ids` | 否 | 返回路径 ID |
| `evidence_ids` | 是 | 图结果对应的原文 Evidence |
| `latency_ms` | 是 | 图检索耗时 |

图谱节点和关系必须能够回到原文。E 不使用无法追溯来源的推理型边作为标准证据。

## 五、D：展示和导出

D 的页面需要展示过程，但 E 更关心可导出的结构化记录。建议提供一次运行的 JSON 导出，至少包含：

- 用户问题和 `case_id`；
- 最终回答及 Citation；
- 检索结果和排序；
- 候选及 Evidence Matrix；
- Action Gate 的选择和原因；
- Debate 过程或未触发原因；
- Neo4j 调用情况；
- Confidence、IG、耗时和 Token；
- 模型及配置版本。

页面展示字段和实验导出字段应来自同一份运行状态，避免前端看到的内容与 E 收到的记录不一致。

## 六、F：专业标注

F 和 E 共同维护：

- 标准答案；
- 关键知识点；
- 标准 Evidence ID；
- 允许的同义表达；
- 明确支持、部分支持、不支持、过度推断四级规则；
- 专家盲评表；
- 争议样本的复核记录。

F 负责专业判断，E 负责数据格式、匿名编号、统计和版本管理。

## 七、版本和保密

- 正式测试集冻结后记录 Manifest 和 SHA-256；
- 任何改动必须升级数据集版本；
- 真实病例先完成授权和去标识化；
- Git 中只放脱敏样例、字段说明和 Manifest；
- 运行日志不得包含 API Key、密码、真实姓名、联系方式和就诊标识；
- 如需共享正式结果，优先共享指标、case ID 和错误类型，不直接复制病例全文。
