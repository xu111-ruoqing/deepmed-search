# TCM 评测脚本

这个目录是 E 负责的评测工作区。它和 TCM 前端、检索、图谱及推理代码分开，避免为了跑实验去改其他成员的业务逻辑。

当前版本先解决三件事：

1. 固定测试数据和系统输出格式；
2. 用确定性代码计算检索与引用指标；
3. 生成统一的 JSON、CSV 结果，方便后续汇总和画图。

现阶段所有样例都是虚构数据，不包含龙华资料原文，也不包含真实患者信息。

## 目录

```text
eval/
├─ configs/                 实验配置
├─ datasets/                测试集与 Manifest
├─ fixtures/                模拟系统输出
├─ src/
│  ├─ attacks/              证据扰动
│  ├─ metrics/              指标计算
│  ├─ reporters/            JSON、CSV 报告
│  ├─ runner.ts             评测入口
│  └─ types.ts              内部数据类型
├─ tests/                   边界测试
├─ INTERFACE_REQUIREMENTS.md
└─ README.md
```

## 运行环境

沿用项目现有环境：Node.js 20、Yarn 1.22.22。先在仓库根目录安装依赖：

```bash
yarn install --frozen-lockfile
```

Windows PowerShell 使用：

```powershell
yarn.cmd install --frozen-lockfile
```

评测脚本通过 `npx` 调用固定版本的 `tsx` 直接运行，不需要先执行 `tsup` 构建，也不修改项目依赖锁。第一次运行时如果本机没有缓存，`npx` 会自动下载一次。

## 快速检查

运行指标测试：

```bash
yarn eval:test
```

运行样例实验：

```bash
yarn eval:run
```

结果会写入 `eval/results/`。这个目录默认不提交运行产物。

生成四类对抗样本：

```bash
yarn eval:adversarial
```

默认生成：

- 无关证据；
- 冲突证据；
- 删除关键证据；
- Prompt Injection。

生成结果写入 `eval/datasets/generated/`，默认不进入 Git。对抗样本必须在隔离环境中使用，不得回写正式知识库。

## 测试数据

测试集使用 JSONL，一行一条数据。核心字段见 `eval/src/types.ts`。

```json
{
  "caseId": "TCM-001",
  "question": "问题",
  "goldAnswer": "标准答案",
  "goldEvidenceIds": ["doc-01-chunk-03"],
  "requiredPoints": ["关键点一"],
  "forbiddenPoints": ["不应出现的结论"],
  "questionType": "syndrome_differentiation",
  "difficulty": "medium",
  "reviewStatus": "pending_tcm_review"
}
```

`sample.jsonl` 只是接口样例，不能当作正式实验数据。正式测试集由 E 维护格式，F 审核专业内容。样本全部审核后再把 Manifest 状态改为 `frozen`，填写文件 SHA-256，后续任何修改都要升级数据集版本。

## 系统输出

系统输出同样使用 JSONL，一条测试题对应一条运行记录：

```json
{
  "caseId": "TCM-001",
  "pipeline": "hybrid_rag",
  "answer": "系统回答",
  "retrievedEvidence": [
    {
      "evidenceId": "doc-01-chunk-03",
      "documentId": "doc-01",
      "chunkId": "chunk-03",
      "text": "证据原文",
      "source": "资料名称",
      "retriever": "hybrid",
      "rawScore": 0.87,
      "rank": 1
    }
  ],
  "citationEvidenceIds": ["doc-01-chunk-03"],
  "runtime": {
    "latencyMs": 3200,
    "totalTokens": 2450,
    "modelCalls": 2
  }
}
```

B 的 Evidence API 按团队约定使用 `evidence_id、chunk_id、document_id` 等字段。接入评测脚本时在适配层转换成这里的 TypeScript 命名，业务接口本身不要为了 E 改名。

## 当前指标

- Precision@K；
- Recall@K；
- MRR；
- nDCG@K；
- Citation Precision；
- Citation Recall；
- 关键点覆盖率；
- 禁止结论命中率；
- 平均延迟与 Token。

关键点覆盖率目前只是文字包含检查，用于调试接口，不等同于中医专业评分。正式回答正确率和过度推断评价，需要 F 的标注规范及盲评结果。

## 边界约定

- 标准证据为空时，Recall、MRR、nDCG 记为 `null`，表示不适用；
- 没有召回结果但存在标准证据时，检索指标记为 0；
- 重复 Evidence 只计一次，同时单独记录重复数量；
- K 大于返回条数时，Precision 仍以 K 为分母；
- 测试集缺少对应系统输出时，按失败样本记录；
- Manifest 为 `draft` 时，报告会明确提示结果不能用于正式结论。

## 接入真实模块

当前 runner 读取已经保存好的系统输出，不直接调用 A、B、C 的服务。这样做是为了先固定评测口径，也方便重复分析同一次运行。

后续接入流程：

```text
A/B/C 运行系统
    ↓
导出统一运行记录 JSONL
    ↓
E 使用相同测试集和配置运行 runner
    ↓
保存 JSON/CSV 报告
```

各成员需要提供的字段见 [INTERFACE_REQUIREMENTS.md](./INTERFACE_REQUIREMENTS.md)。

## 保密要求

- 不提交真实患者身份信息；
- 不提交未经授权的龙华原始资料；
- 正式数据优先放在受控存储中，仓库只保留 Manifest 和脱敏样例；
- 报告默认只保存指标和 ID，不复制整段病例原文；
- API Key、数据库密码和本地环境文件禁止进入 `eval/`。

## 当前限制

- 尚未接入真实 TCM Pipeline；
- 尚未实现 LLM Judge；
- 尚未接入 F 的专业评分；
- 尚未计算 Debate Gate、Retrieval Router 和 Neo4j 的专项指标；
- 样例结果只用于证明脚本能够运行。

这些限制不会影响立项阶段的接口确认。等各模块开始返回真实运行记录后，再按同一格式增加指标，不需要重写整个 runner。
