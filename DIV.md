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

## A —— 自适应推理、门控与可选 Debate

> 主要负责整个 TCM 模块的核心推理流程。

### 工作内容：

* 设计候选证候 / 治法等 Hypothesis 的生成、归一化与结构化表示；

* 建立 Evidence–Hypothesis Matrix，区分支持、反证、无关与缺失证据；

* 设计 Debate Gate，判断应直接回答、向用户追问、继续检索、保留意见，还是启动 Debate；

* 仅在存在两个以上有证据支持、可区分且可通过新增信息解决的候选时，设计并实现动态 Hypothesis Debate；

* 负责候选比较后的冲突分析，不把 Debate Round 1 设为冲突分析的固定前置条件；

* 设计 Confidence、Information Gain 等判断方式；

* 决定什么时候直接结束、什么时候继续检索；

* 根据 unresolved claim / conflict type 决定调用 Vector、Lexical、Graph、Both，或向用户追问，不固定第二轮必须调用 Neo4j；

* 将 RAG、Neo4j Retrieval、用户追问和可选 Debate 串成完整 Pipeline；

* 后续参与核心实验和方法改进。

#### 重点负责：**Evidence → Candidate Comparison → Action Gate → Targeted Retrieval / Clarification / Optional Debate → Stop** 整条自适应推理 Pipeline。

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

* 为 Candidate Generator / Evidence Matrix 提供 Initial Evidence，不假设后续一定进入 Debate；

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

* 根据 A 输出的结构化 conflict / unresolved claim 进行图检索，不依赖固定 Debate 轮次；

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

* Debate 被触发时展示每一轮过程；未触发时展示门控原因；

* 展示当前主要候选判断及其 Evidence；

* 展示选择 Vector / Lexical / Graph / Both、向用户追问或直接结束的原因；

* 展示 Neo4j 检索得到的局部知识图谱；

* 展示 Confidence / IG 等过程信息；

* 做好最终比赛演示页面和交互体验。

#### 重点负责：**把实验环境下的算法系统接入工程，尤其注重展示层。**

***

## E —— 实验、可靠性与系统测试

主要负责对整个系统进行系统性的实验和可靠性测试。

### 工作内容：

* 整理和维护实验数据；

* 建立统一的测试脚本；

* 比较不同方案的效果，例如：普通 LLM；Dense RAG；True BM25；Hybrid RAG；RAG + Neo4j；RAG + Optional Debate；完整 Adaptive Differential Reasoning Pipeline；

* 统计 Retrieval、回答正确率、Citation、Debate 等指标；记录每次实验的模型、参数和结果；检查最终回答是否真的能追溯到正确原文；

* 设计一些故意干扰系统的测试，比如：加入无关 Evidence；加入相互冲突的 Evidence；删除关键 Evidence；给出错误 Citation；给知识库文本加入 Prompt Injection；

* 分别测试 Retrieval Router、Debate Gate 和 Debate 在错误、冲突、信息缺失与噪声证据下是否可靠，并统计不必要 Debate 的触发率；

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

* **A：负责自适应推理、动作门控和可选 Debate**

* **B：负责 TCM RAG、PostgreSQL / Milvus 数据链路和文本检索**

* **C：负责 Neo4j 和 Observational KG**

* **D：负责 TCM 前端和产品展示**

* **E：负责实验、评测和可靠性**

* **F：负责中医专业知识、KG 审核和专业评价**

整个项目大致对应：

```text
B：TCM Hybrid Retrieval
      ↓
A：候选比较与 Action Gate
      ├──→ 直接回答 / 追问 / 保留意见
      ├──→ B：定向文本检索 ──┐
      ├──→ C：定向图检索   ──┤
      └──→ A：可选 Debate  ──┘
                   ↓
D：前端展示

E：横向负责实验与可靠性

F：横向负责中医专业正确性
```
