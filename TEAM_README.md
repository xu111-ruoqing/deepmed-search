# DeepMed TCM 团队开发指南

> 这是团队成员参与 `xu111-ruoqing/deepmed-search` 时唯一需要完整阅读的新文档。DeepMed 原有产品说明见 [README.zh-CN.md](./README.zh-CN.md)，TCM 架构和 A–F 完整分工见 [DIV.md](./DIV.md)。

## 1. 先看全局地图

DeepMed Search 是一个基于 Next.js 的医学研究平台，已有网页搜索、LLM 问答、PubMed、知识库、文档处理、异步任务和深度研究等能力。

本团队将在 DeepMed 内新增独立的 **TCM Workspace / 子页面**。TCM 可以复用登录、用户设置、页面框架和服务接入方式，但必须与 CDP 的页面、语料库、配置和运行状态隔离。

```text
DeepMed Search
├── 原有搜索、知识库和 Deep Research
├── CDP 页面及相关接口
└── TCM Workspace（本团队新增）
    ├── TCM Hybrid Retrieval
    ├── 候选比较与 Action Gate
    ├── 定向文本 / 图检索与可选 Debate
    ├── TCM 前端展示
    └── 实验评测与中医专业审核
```

当前边界：TCM 和 Neo4j 相关实现尚未正式进入本仓库。[DIV.md](./DIV.md) 是设计与分工依据，不代表其中功能已经完成。

## 2. 仓库关系与权限边界

```text
日常开发仓库（origin）
xu111-ruoqing/deepmed-search

原始上游仓库（upstream）
hint-lab/deepmed-search
```

团队成员统一克隆并推送到 `xu111-ruoqing/deepmed-search`。普通成员不需要配置 `upstream`，也不得直接向 HinT Lab 推送代码。

允许：

```bash
git push origin feature/tcm-example
```

禁止：

```bash
git push upstream main
git push upstream develop
git push upstream feature/tcm-example
```

只有项目负责人负责从 HinT Lab 拉取更新，或决定是否向 HinT Lab 提交 Pull Request。负责人如需配置上游，必须将其设置为不可推送：

```bash
git remote add upstream https://github.com/hint-lab/deepmed-search.git
git remote set-url --push upstream DISABLED
git fetch upstream
```

检查远端时，应该看到 `origin` 可推送，而 `upstream` 的推送地址为 `DISABLED`：

```bash
git remote -v
```

## 3. 分支分别做什么

| 分支 | 用途 | 开发规则 |
|---|---|---|
| `main` | 稳定版本和阶段发布 | 不直接开发，只接受审核后的 PR |
| `develop` | 团队日常集成 | 所有普通任务最终合并到这里 |
| `demo-without-gpu` | 无 GPU 演示环境和自动部署 | 不作为功能开发起点 |
| `key-configuration-support` | 早期用户配置功能原型 | 仅作历史参考，不整体合并 |
| `feature/*` | 新功能 | 从最新 `develop` 创建，PR 到 `develop` |
| `fix/*` | 普通缺陷修复 | 从最新 `develop` 创建，PR 到 `develop` |
| `docs/*` | 文档任务 | 从最新 `develop` 创建，PR 到 `develop` |
| `test/*` | 测试和评测 | 从最新 `develop` 创建，PR 到 `develop` |
| `hotfix/*` | 已发布版本紧急修复 | 从 `main` 创建，完成后同步回 `develop` |

不要预先建立长期的个人分支。正确原则是：

```text
一个明确任务 = 一个短期分支 = 一个 Pull Request
```

分支用任务命名，不用人名命名。例如：

```text
feature/tcm-evidence-api
feature/tcm-bm25-baseline
feature/tcm-reasoning-gate
feature/tcm-workspace-ui
test/tcm-retrieval-baseline
docs/tcm-data-contract
```

## 4. 第一次上手

### 4.1 公共前置条件

所有系统都需要：

- Git；
- Node.js 20.x；
- Yarn 1.22.22；
- Docker及Docker Compose。

项目使用 `yarn.lock`，团队不得混用 npm 和 Yarn 更新依赖。Windows用户建议安装Docker Desktop，启用WSL 2后端和Linux容器模式。

### 4.2 macOS / Linux / WSL 2

使用WSL 2时，请在Ubuntu等WSL终端中执行本节命令。

```bash
git clone https://github.com/xu111-ruoqing/deepmed-search.git
cd deepmed-search
git switch develop
git pull --ff-only origin develop

yarn install --frozen-lockfile
cp .env.example .env.local

docker compose up -d
yarn prisma migrate dev
yarn create:user
```

启动Web应用：

```bash
yarn dev
```

在第二个终端启动队列Worker：

```bash
yarn build:worker
node dist/index.cjs
```

### 4.3 Windows原生PowerShell

先在PowerShell中确认工具可用：

```powershell
git --version
node --version
yarn.cmd --version
docker version
docker compose version
```

克隆并准备项目：

```powershell
git clone https://github.com/xu111-ruoqing/deepmed-search.git
Set-Location deepmed-search
git switch develop
git pull --ff-only origin develop

yarn.cmd install --frozen-lockfile
Copy-Item .env.example .env.local

docker compose up -d
yarn.cmd prisma migrate dev
yarn.cmd create:user
```

当前`package.json`中的`dev`脚本使用`NODE_ENV=development ...`这种类Unix环境变量语法，且项目尚未安装`cross-env`。因此原生PowerShell不要直接运行`yarn dev`，请使用：

```powershell
# 终端1：启动Web应用
$env:NODE_ENV = "development"
yarn.cmd run next dev --turbopack
```

在第二个PowerShell窗口启动队列Worker：

```powershell
yarn.cmd build:worker
node .\dist\index.cjs
```

使用`yarn.cmd`可以避免部分Windows环境把`yarn.ps1`拦截为未授权脚本的问题。

### 4.4 编译和运行生产版本

macOS / Linux / WSL 2：

```bash
yarn build
yarn build:worker

# 终端1
yarn start

# 终端2
node dist/index.cjs
```

Windows PowerShell：

```powershell
yarn.cmd build
yarn.cmd build:worker

# 终端1
yarn.cmd start

# 终端2
node .\dist\index.cjs
```

### 4.5 配置与验收

根据`.env.example`配置本地PostgreSQL、Redis、MinIO、Milvus、认证和加密参数。LLM及搜索服务的个人API Key应在登录后的`/settings/*`页面配置。

禁止提交：

- `.env`、`.env.local`；
- API Key、数据库密码、SSH密钥；
- 真实患者身份信息或未经授权的数据；
- 本地日志、模型权重、向量库和大体积运行产物。

验收：

```bash
git status --short --branch
git remote -v
```

应确认当前是`develop`，`origin`指向`xu111-ruoqing/deepmed-search`，并能访问`http://localhost:3000`。更完整的产品配置与部署说明见 [README.zh-CN.md](./README.zh-CN.md) 和 [docs/README.md](./docs/README.md)。

## 5. 新人先看哪些代码

| 路径 | 主要内容 |
|---|---|
| `src/app/` | Next.js页面和API路由 |
| `src/actions/` | 服务端Action和业务入口 |
| `src/components/` | 通用界面组件 |
| `src/lib/deep-research/` | 深度研究Agent、工具和评测代码 |
| `src/lib/milvus/` | 向量数据库访问 |
| `src/lib/search/` | 搜索配置与检索相关逻辑 |
| `src/lib/llm-provider/` | LLM提供商和用户模型配置 |
| `src/lib/bullmq/`、`src/worker/` | 异步队列与Worker |
| `prisma/schema.prisma` | PostgreSQL数据模型 |
| `test/` | 当前测试代码 |
| `.github/workflows/` | 自动化工作流；目前主要用于演示部署 |

按分工继续阅读：

| 角色 | 优先阅读 |
|---|---|
| A 推理与门控 | `src/lib/deep-research/`、`src/app/research/`、`DIV.md`中的A部分 |
| B RAG与检索 | `src/lib/milvus/`、`src/lib/search/`、`prisma/schema.prisma`、B部分 |
| C 知识图谱 | C与F部分；当前仓库尚无Neo4j实现，需要先确定Schema和接口 |
| D 前端 | `src/app/`、`src/components/`、`src/i18n/`、D部分 |
| E 实验评测 | `test/`、`src/lib/deep-research/evals/`、E部分 |
| F 中医审核 | F部分，以及后续术语表、标注规范和金标准数据说明 |

## 6. TCM开发主线

TCM检索目标链路：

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
        ↓
Candidate Comparison + Action Gate
        ├── 直接回答 / 追问 / 保留意见
        ├── 定向文本检索
        ├── 定向图检索
        └── 必要时启动 Debate
```

核心原则：

- TCM使用独立知识库、Milvus collection或namespace、配置和API；
- Milvus返回稳定ID，PostgreSQL精确回表；
- 简单词频或词覆盖率不得称为正式BM25；
- Dense和Lexical必须分别召回，再做融合与Rerank；
- 检索分数表示相关性，不等于Hypothesis Confidence；
- Debate是可选动作，不是固定流程；
- Neo4j只记录原文明确事实，不建立替系统下结论的关系；
- 最终回答和每条Evidence必须能够追溯到来源。

完整技术要求见 [DIV.md](./DIV.md)。

## 7. A–F分工和交付摘要

| 角色 | 核心职责 | 主要交付物 |
|---|---|---|
| A | 候选生成、Evidence Matrix、Action Gate、可选Debate | 结构化候选、门控逻辑、停止条件、接口说明、测试案例 |
| B | TCM数据、Dense/BM25、Fusion/Rerank、Evidence API | 数据版本、入库与校验脚本、检索实现、指标报告、可追溯Evidence |
| C | Observational KG与Neo4j检索 | 图Schema、抽取和归一化程序、图检索接口、质量报告 |
| D | TCM独立页面和过程展示 | 页面、引用、候选、门控、Debate和局部图展示、演示材料 |
| E | 实验、消融和可靠性 | 固定Manifest、统一脚本、基线和消融结果、噪声与注入测试 |
| F | 中医知识和专业审核 | 术语表、Schema审核、金标准数据、评价规范和盲评结果 |

每个人必须阅读 [DIV.md](./DIV.md) 中自己的完整职责，并阅读直接上下游角色的接口要求。

建议先完成一个公共脚手架任务并合并到 `develop`，再让A–F并行开发：

```text
feature/tcm-workspace-scaffold
```

该任务至少确定TCM目录边界、共享类型、Evidence API、资源命名、测试数据格式，以及TCM与CDP的隔离方式。

## 8. 日常开发流程

### 8.1 领取一个明确任务

任务必须写清：目标、范围、输入输出、负责人和验收条件。不要以“完成整个A模块”作为单个任务。

### 8.2 从最新develop创建分支

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/tcm-example
```

### 8.3 提交自己的修改

```bash
git status
git add path/to/changed-file
git commit -m "feat: add TCM example"
git push -u origin feature/tcm-example
```

不要习惯性使用 `git add .`。提交前逐项确认没有密钥、隐私数据和无关运行产物。

推荐提交前缀：

```text
feat:     新功能
fix:      缺陷修复
docs:     文档
test:     测试或评测
refactor: 不改变行为的重构
chore:    依赖和工程维护
```

### 8.4 创建Pull Request

普通任务统一设置：

```text
base: develop
compare: 你的任务分支
```

PR必须包含：

- 关联任务或Issue；
- 修改目标和范围；
- 关键文件；
- 验证步骤及结果；
- 数据库、环境变量、API和部署影响；
- 界面修改的截图或录屏；
- 实验修改的Manifest、参数和结果；
- 已知限制和回滚方式。

### 8.5 合并后清理

```bash
git switch develop
git pull --ff-only origin develop
git branch -d feature/tcm-example
```

远端任务分支在PR合并后删除，不将任务分支长期保留为个人工作区。

## 9. 统一交付与验收标准

一个任务只有同时满足以下条件才算完成：

- 改动与任务范围一致，没有顺手重构无关代码；
- 核心行为有可重复的验证步骤；
- `yarn build`通过，或明确记录无法运行的原因；
- 运行了与修改直接相关的检查；
- `git diff --check`通过；
- 新增或改变接口时同步更新文档；
- 不包含凭证、隐私数据和不应入库的大文件；
- 结果区分“已验证、未验证、失败或受阻”；
- 至少一名相关成员完成代码或专业审核；
- 通过PR进入 `develop`，不直接推送共享分支。

当前仓库尚无统一的 `test` 命令，自动化工作流主要面向 `demo-without-gpu` 部署。因此提交者不能只写“CI会检查”，必须在PR中列出自己实际运行的验证。

不同角色还需满足：

- A：门控选择和停止条件有测试案例，Debate不被固定触发；
- B：报告Dense、BM25、Hybrid、Rerank各阶段指标，并验证ID回表；
- C：实体和关系可回到原文，不创建推理型边；
- D：展示回答、引用和决策原因，并说明未触发Debate的情况；
- E：冻结样本Manifest，使用相同样本比较方案；
- F：保留审核依据，区分明确支持、部分支持、不支持和过度推断。

## 10. 遇到问题时怎么办

先在任务或PR中写清：

```text
现象：发生了什么
证据：日志、截图、输入输出或复现步骤
已尝试：做过哪些检查
边界：哪些已经确认，哪些尚未确认
需要：希望哪位角色提供什么信息
```

不要用猜测替代证据，不要把本地冒烟检查写成正式实验结果，也不要为了绕过冲突强制推送共享分支。

## 11. 最短阅读路线

所有成员：

```text
README.zh-CN.md
        ↓
TEAM_README.md（完整阅读）
        ↓
DIV.md（自己的部分＋直接上下游部分）
        ↓
根据任务查阅现有专题文档和代码
```

项目负责人、架构负责人和评测负责人应完整阅读 [DIV.md](./DIV.md)。
