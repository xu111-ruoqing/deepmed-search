# DeepMed TCM 分工清单

> 本项目是 DeepMed 产品内新建的独立 **TCM Workspace / 子页面**，不是在 CDP 模块上直接改造。TCM 与 CDP 在页面、语料库、业务流程和推理状态上相互隔离，但同属 DeepMed，优先复用一致的产品基础设施、数据契约和可验证的检索技术路线。

## 0. 与 DeepMed / CDP 的技术关系

### 产品级复用

* 复用 DeepMed 的登录、用户配置、页面框架和服务接入方式；

* 延续 `PostgreSQL + Milvus` 的存储分工：PostgreSQL 保存知识库、文档、Chunk 正文、元数据和稳定 ID，Milvus 保存向量并执行 Dense Retrieval；

* 延续统一的 `document_id / chunk_id / source / provenance` 契约，以及“Milvus 返回 ID、PostgreSQL 精确回表”的方式；

* TCM 使用独立的知识库、Milvus collection / namespace、配置和 API，不与 CDP 语料及运行状态混用。

### 检索路线继承与调整

CDP 当前验证过的检索主线是：

```text
BGE-M3 Query Embedding
        ↓
Milvus Dense Retrieval
        ↓
PostgreSQL Chunk / Metadata Resolution
        ↓
Cross-Encoder Reranking
        ↓
Evidence
```

TCM 继承以上主线，但不能直接把现有 DeepMed 中名为 BM25 的启发式词频评分当作正式 BM25。TCM 需要针对中文医案、方名、药名、舌脉和证候术语实现并评测真正的 Lexical Retrieval，再与 Dense Retrieval 融合。目标主线为：

```text
TCM Query Normalization
        ↓
Dense Retrieval + True BM25 / Lexical Retrieval
        ↓
Rank Fusion
        ↓
TCM Reranker
        ↓
PostgreSQL Resolution + Provenance
        ↓
Evidence Pool
```

Embedding、分词器、索引和融合参数以 TCM 评测结果确定，不因 CDP 使用过某个参数就直接照搬。

## A —— 自适应证据推理、门控与功能型 MAD

> 主要负责整个 TCM 模块的核心推理流程。

### 工作内容：

* 设计候选证候 / 治法等 Hypothesis 的生成、归一化与结构化表示；

* 建立 Evidence–Hypothesis Matrix，区分支持、反证、无关与缺失证据；

* 将 Debate 设计为核心推理机制，而不是两个固定身份 Agent 的自由对话：R1 独立提出可证伪假设，R2 针对新增证据进行反证与修正，R3 对仍未解决的关键主张进行交叉质询；

* 各轮 Agent 不预设“常见病 / 罕见病”等身份立场，角色由候选假设、证据覆盖和当前 information need 动态形成；

* 建立共享 Evidence Ledger、Hypothesis Ledger 和 Information Need Ledger，禁止各轮凭记忆转述证据；

* 在 R1 后显式提取分歧，输出 `claim、支持证据、反证、缺失信息、可消解该分歧的检索请求`，再决定下一步动作；

* 设计 G0–G3 Gate。G0 仅允许几乎无不确定性的事实查找直接旁路；当前基线为 `uncertainty <= 0.05、coverage >= 0.96、top rerank >= 0.96、provenance 完整`，任何未满足项都应保持开放并进入后续推理；

* 设计 Evidence Gain（EG）、Uncertainty Reduction（UR）、Disagreement Reduction（DR）及 Evidence Coverage，不用单一 Retrieval Score 代替推理置信度；

* 决定什么时候直接结束、什么时候继续检索；

* 根据 information need / unresolved claim 决定调用 Vector、Lexical、Graph、Both，或向用户追问；KG 未接入时必须通过同一正式接口返回显式 mock 结果，不改变 Pipeline 契约；

* 将 RAG、Neo4j Retrieval、用户追问和 MAD 串成可中止、可追踪、可回放的状态机；

* 后续参与核心实验和方法改进。

#### 重点负责：**Broad Recall → R1 独立假设 → 分歧提取 → 定向补证 → R2 反证修正 → R3 交叉质询 → Gate / Stop** 整条自适应证据推理 Pipeline。

***

## B —— TCM RAG、统一检索底座与 Evidence API

> 主要负责龙华资料的 TCM 知识库、第一阶段检索和后续定向文本检索。工程架构与 DeepMed / CDP 保持一致，领域检索策略按 TCM 数据重新验证。

### 工作内容：

* 整理、清洗龙华原始文本，建立 TCM 独立知识库、collection / namespace 和版本信息；

* 将文档、Chunk 正文、结构化元数据和稳定 ID 写入 PostgreSQL；将向量及检索必要字段写入 Milvus，并实现 ID / 数量一致性校验；

* 设计合理的 Chunk 切分方式（尤其注意保护语义）；

* 以 CDP 的 BGE-M3 Dense 路线作为优先基线，但通过中文 TCM 评测决定最终 Embedding 模型；

* 建立真正的中文 BM25 / Lexical Retrieval，包括中文分词、医药词典、同义词与精确术语处理；不得用简单词覆盖率评分冒充 BM25；

* 分别召回 Dense 与 Lexical 候选，再使用 RRF 或经过验证的分数归一化策略融合；不得只在 Dense Top-K 内补算词频后称为 Hybrid Retrieval；

* 建立 TCM Reranker 基线，并调整 Candidate K、Final K、Chunk Size、Embedding、分词和融合参数；

* 分开报告 Dense、BM25、Hybrid、Rerank 各阶段的 Recall@K、MRR、nDCG、延迟和失败回退；

* 为 R1 独立假设和 Evidence–Hypothesis Matrix 提供 Initial Evidence；除满足严格 G0 的确定性事实查找外，不假设初始召回已经足够；

* 接收 A 输出的结构化 retrieval request，支持针对 unresolved claim 的定向 Dense / Lexical / Hybrid 检索；

* 输出统一 Evidence API，至少包含 `evidence_id、chunk_id、document_id、text、source、retriever、raw_score、rank、provenance`；检索分数只表示检索相关性，不直接作为 Hypothesis Confidence。

#### 重点负责：**龙华原文 → PostgreSQL / Milvus → Dense + True BM25 → Fusion / Rerank → Traceable Evidence**

***

## C —— Neo4j 与知识图谱

> 主要负责中医 Observational Knowledge Graph 的自动构建和图检索。

### 工作内容：

* 学习并部署 Neo4j；

* 与 F 一起确定知识图谱中有哪些节点和关系；

* 从龙华原文中自动抽取病例、症状、舌象、脉象、证候、治法、方剂等实体；

* 自动抽取原文明确存在的事实关系；

* 做实体去重、合并和名称规范化工具；

* 尽量自动检测错误或低置信关系，将疑难项交给 F 审核；

* 将整理后的内容写入 Neo4j；

* 根据 A 输出的结构化 information need / unresolved claim 进行图检索，不依赖固定轮次编号；

* 把检索到的病例、节点、关系和对应原文整理成新的 Evidence。

### 注意：Neo4j **只记录原文明确事实**，不允许在当前阶段建立节点间的推理关系。即：**link 中不允许出现类似 SUPPORT、CONCLUDE 这类直接替推理 pipeline 下结论的关系**。

#### 重点负责：**原文 → 自动抽取 → Observational KG → Neo4j Retrieval**

***

## D —— TCM 前端与功能展示

> 主要负责 DeepMed 中新增的独立 TCM 页面。

### 工作内容：

* 在原 DeepMed 中新增 TCM 子页面；

* 设计中医模块的整体交互；

* 接入后端 Pipeline；

* 展示用户输入、最终回答和引用来源；

* 展示 R1 独立假设、分歧提取、R2 反证修正和 R3 交叉质询；若严格 G0 旁路，则展示全部满足的旁路条件；

* 展示当前主要候选判断及其 Evidence；

* 展示选择 Vector / Lexical / Graph / Both、向用户追问或直接结束的原因；

* 展示 Neo4j 检索得到的局部知识图谱；

* 展示 Gate、EG / UR / DR、Evidence Coverage 与未解决项，不把单个相关性分数包装成置信度；

* 做好最终比赛演示页面和交互体验。

#### 重点负责：**把实验环境下的算法系统接入工程，尤其注重展示层。**

***

## E —— 实验、可靠性与系统测试

主要负责对整个系统进行系统性的实验和可靠性测试。

### 工作内容：

* 整理和维护实验数据；

* 建立统一的测试脚本；

* 比较不同方案的效果，例如：普通 LLM；Dense RAG；True BM25；Hybrid RAG；Broad Recall + 单次生成；Vanilla MAD；Targeted MAD；完整 Adaptive Evidence Reasoning Pipeline；

* 统计 Retrieval、回答正确率、Citation、EG / UR / DR、Evidence Coverage、平均轮次和成本等指标；记录每次实验的模型、参数和结果；检查最终回答是否真的能追溯到正确原文；

* 设计一些故意干扰系统的测试，比如：加入无关 Evidence；加入相互冲突的 Evidence；删除关键 Evidence；给出错误 Citation；给知识库文本加入 Prompt Injection；

* 分别测试 Retrieval Router、G0–G3 Gate 和 MAD 在错误、冲突、信息缺失与噪声证据下是否可靠；重点统计 G0 误旁路率、无效补证率、争议收敛率及未解决问题是否被如实保留；

* 后期负责整理实验表格、结果和对比数据。

#### 重点负责：**证明我们的系统到底有没有效果，以及在复杂情况下是否可靠。**

***

## 中医药成员 F —— 中医专业知识与审核

> 主要负责整个项目中需要中医专业知识判断的部分。

### 知识图谱部分

* 帮助 C 一起确定 TCM-KG 应该有哪些节点和关系；

* 判断症状、病机、证候、治法、方剂等类别是否划分正确；

* 判断不同名称是否属于同一个中医概念（ merge 多词同义）；

* 帮助处理同义词、近义词、上下位概念；

* 审核自动抽取中不确定或容易出错的实体和关系；

* 防止模型把原文中的“共同出现”错误理解为“因果/支持关系”。

> 不需要人工逐条建立整个 KG，主要处理自动化流程无法可靠决定的内容。

### Debate 部分

* 帮助判断哪些候选证候之间属于合理的辨证争议；

* 判断哪些症状、舌象、脉象真正具有鉴别价值；

* 帮助检查 Debate 的推理有没有明显违反中医逻辑；

* 判断模型有没有出现过度推断。

### 数据与评价部分

* 从现有龙华病例和 QA 中整理一批高质量测试数据；

* 对病例中的关键症状、证候、病机、治法、方药等进行专业确认；

* 帮助区分：原文明确支持；部分支持；原文不支持；模型过度推断；

* 参与最终系统输出的专业评价和盲评。

#### 重点负责：**保证知识图谱和最终推理在中医专业上是可信的。**

***

# 开发示意

* **A：负责自适应证据推理、G0–G3 门控和功能型 MAD**

* **B：负责 TCM RAG、PostgreSQL / Milvus 数据链路和文本检索**

* **C：负责 Neo4j 和 Observational KG**

* **D：负责 TCM 前端和产品展示**

* **E：负责实验、评测和可靠性**

* **F：负责中医专业知识、KG 审核和专业评价**

整个项目大致对应：

```text
B：TCM Hybrid Broad Recall
      ↓
A：G0（仅极低不确定性事实查找可旁路）
      ↓
A：R1 独立假设 → 分歧 / Information Need 提取
      ├──→ B：定向文本检索 ──┐
      ├──→ C：定向图检索   ──┤
      └──→ 用户追问         ──┘
                   ↓
A：R2 反证修正 → R3 交叉质询 → G1–G3 / Stop
                   ↓
D：前端展示共享账本、门控依据、来源与未解决项

E：横向负责实验与可靠性

F：横向负责中医专业正确性
```
