"use client";

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpenText,
  Bot,
  Check,
  ChevronDown,
  CircleDashed,
  Database,
  FileKey,
  FlaskConical,
  GitBranch,
  KeyRound,
  LoaderCircle,
  Network,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type {
  Capabilities,
  GateDecision,
  LlmMetadata,
  PipelineRun,
} from "./types";
import styles from "./tcm.module.css";

const API_BASE =
  process.env.NEXT_PUBLIC_TCM_API_URL || "http://127.0.0.1:20021";

const samples = [
  "患者反复胃脘胀痛，喜温喜按，食少便溏，舌淡苔白，脉沉缓，应如何辨证并说明依据？",
  "材料记载的方剂名称是什么？请标明原始出处。",
  "现有材料分别支持脾胃虚寒与肝气犯胃，哪些观察最有鉴别价值？",
];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error?.message || `请求失败（${response.status}）`);
  }
  return payload as T;
}

function percent(value?: number) {
  return value === undefined ? "—" : `${Math.round(value * 100)}%`;
}

function ProviderPill({ mock, children }: { mock: boolean; children: React.ReactNode }) {
  return (
    <span className={mock ? styles.mockPill : styles.realPill}>
      {mock ? <FlaskConical size={12} /> : <Sparkles size={12} />}
      {children}
    </span>
  );
}

function GateCard({ gate }: { gate: GateDecision }) {
  const passes = gate.decision === "direct_answer" || gate.decision === "final";
  return (
    <article className={styles.gateCard}>
      <div className={styles.gateTopline}>
        <span>{gate.gate_id.toUpperCase()}</span>
        <b className={passes ? styles.pass : styles.open}>{gate.decision}</b>
      </div>
      <p>{gate.reason}</p>
      {(gate.estimated_uncertainty !== undefined || gate.evidence_coverage !== undefined) && (
        <div className={styles.metricRow}>
          <span>估计不确定性 <b>{percent(gate.estimated_uncertainty)}</b></span>
          <span>证据覆盖 <b>{percent(gate.evidence_coverage)}</b></span>
        </div>
      )}
    </article>
  );
}

function GraphPreview({ run }: { run: PipelineRun }) {
  const graph = run.graph?.graph;
  if (!graph) return null;
  const positions = [
    { x: 72, y: 105 },
    { x: 216, y: 48 },
    { x: 216, y: 155 },
    { x: 370, y: 75 },
    { x: 370, y: 170 },
  ];
  const byId = new Map(
    graph.nodes.map((node, index) => [node.id, positions[index] || { x: 370, y: 170 }]),
  );
  return (
    <div className={styles.graphShell}>
      <div className={styles.sectionHeading}>
        <div><Network size={18} /><span>Observational KG 邻域</span></div>
        <ProviderPill mock>Neo4j adapter</ProviderPill>
      </div>
      <svg viewBox="0 0 450 220" className={styles.graphSvg} role="img" aria-label="mock 图谱预览">
        {graph.edges.map((edge) => {
          const source = byId.get(edge.source);
          const target = byId.get(edge.target);
          if (!source || !target) return null;
          return (
            <g key={edge.id}>
              <line x1={source.x} y1={source.y} x2={target.x} y2={target.y} />
              <text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 5}>{edge.type}</text>
            </g>
          );
        })}
        {graph.nodes.map((node) => {
          const point = byId.get(node.id)!;
          return (
            <g key={node.id} className={styles.graphNode}>
              <circle cx={point.x} cy={point.y} r="28" />
              <text x={point.x} y={point.y - 2}>{node.label.slice(0, 6)}</text>
              <text x={point.x} y={point.y + 12} className={styles.nodeType}>{node.type}</text>
            </g>
          );
        })}
      </svg>
      <p className={styles.graphWarning}>{run.graph?.warning}</p>
    </div>
  );
}

export default function TcmWorkspace() {
  const [query, setQuery] = useState(samples[0]);
  const [health, setHealth] = useState<"checking" | "online" | "offline">("checking");
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [llm, setLlm] = useState<LlmMetadata>({ configured: false });
  const [showKeyPanel, setShowKeyPanel] = useState(false);
  const [keyForm, setKeyForm] = useState({
    provider: "openai-compatible",
    base_url: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    api_key: "",
  });
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMessage, setKeyMessage] = useState("");
  const [run, setRun] = useState<PipelineRun | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [error, setError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadSystem = useCallback(async () => {
    try {
      const [caps, config] = await Promise.all([
        api<Capabilities>("/api/v1/capabilities"),
        api<LlmMetadata>("/api/v1/dev/llm-config"),
      ]);
      setCapabilities(caps);
      setLlm(config);
      setHealth("online");
      if (config.configured) {
        setKeyForm((current) => ({
          ...current,
          provider: config.provider || current.provider,
          base_url: config.base_url || current.base_url,
          model: config.model || current.model,
          api_key: "",
        }));
      }
    } catch {
      setHealth("offline");
    }
  }, []);

  useEffect(() => {
    loadSystem();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadSystem]);

  const refreshRun = useCallback(async (runId: string) => {
    const latest = await api<PipelineRun>(`/api/v1/runs/${runId}`);
    setRun(latest);
    if (["completed", "failed", "needs_configuration"].includes(latest.status)) {
      setRunBusy(false);
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
      if (latest.status === "needs_configuration") setShowKeyPanel(true);
    }
  }, []);

  const startRun = async () => {
    if (query.trim().length < 2 || runBusy) return;
    setError("");
    setRun(null);
    setRunBusy(true);
    try {
      const accepted = await api<{ run_id: string }>("/api/v1/runs", {
        method: "POST",
        headers: { "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({
          query,
          options: { include_mock_graph: true, max_evidence: 6 },
        }),
      });
      await refreshRun(accepted.run_id);
      pollRef.current = setInterval(() => {
        refreshRun(accepted.run_id).catch((cause) => setError(cause.message));
      }, 450);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法启动 pipeline");
      setRunBusy(false);
    }
  };

  const saveKey = async (event: FormEvent) => {
    event.preventDefault();
    setKeyBusy(true);
    setKeyMessage("");
    try {
      const metadata = await api<LlmMetadata>("/api/v1/dev/llm-config", {
        method: "PUT",
        body: JSON.stringify(keyForm),
      });
      setLlm(metadata);
      setKeyForm((current) => ({ ...current, api_key: "" }));
      setKeyMessage("已加密保存到 TCM 独立运行目录。可执行连接测试。 ");
      await loadSystem();
    } catch (cause) {
      setKeyMessage(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setKeyBusy(false);
    }
  };

  const testKey = async () => {
    setKeyBusy(true);
    setKeyMessage("");
    try {
      const result = await api<{ latency_ms: number; model: string; response_preview: string }>(
        "/api/v1/dev/llm-config/test",
        {
          method: "POST",
          body: keyForm.api_key ? JSON.stringify(keyForm) : undefined,
        },
      );
      setKeyMessage(`连接成功 · ${result.model} · ${result.latency_ms} ms · ${result.response_preview}`);
    } catch (cause) {
      setKeyMessage(cause instanceof Error ? cause.message : "连接测试失败");
    } finally {
      setKeyBusy(false);
    }
  };

  const statusText = health === "online" ? "API 在线" : health === "offline" ? "API 离线" : "检查服务";
  const currentStage = run?.stages.find((stage) => stage.status === "running");

  return (
    <div className={styles.workspace}>
      <div className={styles.ambientOne} />
      <div className={styles.ambientTwo} />
      <header className={styles.hero}>
        <div className={styles.brandMark}><span>岐</span></div>
        <div className={styles.heroCopy}>
          <div className={styles.eyebrow}>DEEPMED · TCM EVIDENCE WORKSPACE</div>
          <h1>岐智溯源</h1>
          <p>基于知识图谱与自适应证据推理的中医药可信智能检索平台</p>
        </div>
        <div className={styles.heroActions}>
          <span className={`${styles.health} ${styles[health]}`}>
            <span />{statusText}
          </span>
          <button className={styles.keyButton} onClick={() => setShowKeyPanel(true)}>
            <KeyRound size={16} />
            {llm.configured ? `${llm.model} · ${llm.key_hint}` : "配置开发 Key"}
          </button>
        </div>
      </header>

      <div className={styles.modeBanner}>
        <ShieldCheck size={17} />
        <span><b>Pipeline v0.1 演示边界</b>：RAG、Neo4j 与 MAD 为正式契约下的 mock provider；最终裁决调用真实 LLM。所有证据均标记 mock。</span>
        <div className={styles.providerStrip}>
          <ProviderPill mock>Hybrid RAG</ProviderPill>
          <ProviderPill mock>Neo4j</ProviderPill>
          <ProviderPill mock>Functional MAD</ProviderPill>
          <ProviderPill mock={false}>Final LLM</ProviderPill>
        </div>
      </div>

      <main className={styles.mainGrid}>
        <section className={styles.queryPanel}>
          <div className={styles.panelLabel}><Search size={16} />临床问题 / 医案检索</div>
          <textarea value={query} onChange={(event) => setQuery(event.target.value)} maxLength={6000} />
          <div className={styles.sampleRow}>
            <span>演示问题</span>
            {samples.map((sample, index) => (
              <button key={sample} onClick={() => setQuery(sample)}>{index + 1}</button>
            ))}
          </div>
          <div className={styles.runRow}>
            <div className={styles.g0Note}>
              <CircleDashed size={16} />
              G0 仅接受 ≤5% 不确定性；任一缺口都会进入开放验证
            </div>
            <button className={styles.runButton} onClick={startRun} disabled={runBusy || health !== "online"}>
              {runBusy ? <LoaderCircle className={styles.spin} size={18} /> : <Play size={17} fill="currentColor" />}
              {runBusy ? currentStage?.title || "证据链运行中" : "启动证据推理"}
            </button>
          </div>
          {error && <div className={styles.inlineError}><AlertTriangle size={16} />{error}</div>}
        </section>

        <aside className={styles.systemPanel}>
          <div className={styles.panelLabel}><Activity size={16} />运行能力</div>
          <div className={styles.capabilityList}>
            {capabilities ? Object.entries(capabilities.providers).map(([name, provider]) => (
              <div key={name}>
                <span>{provider.available ? <Check size={14} /> : <X size={14} />}{name.replaceAll("_", " ")}</span>
                <ProviderPill mock={provider.mock}>{provider.available ? "ready" : "off"}</ProviderPill>
              </div>
            )) : <div className={styles.skeletonLine} />}
          </div>
        </aside>

        <section className={styles.pipelinePanel}>
          <div className={styles.sectionHeading}>
            <div><GitBranch size={18} /><span>Evidence-Driven Pipeline</span></div>
            {run && <code>{run.run_id.slice(0, 8)}</code>}
          </div>
          {!run ? (
            <div className={styles.emptyState}>
              <Bot size={34} />
              <b>等待一次运行</b>
              <span>阶段、门控与 provider 状态将在这里逐步展开。</span>
            </div>
          ) : (
            <div className={styles.timeline}>
              {run.stages.map((stage, index) => (
                <div className={styles.stage} key={`${stage.stage_id}-${index}`}>
                  <span className={stage.status === "completed" ? styles.stageDone : stage.status === "failed" ? styles.stageFailed : styles.stageRunning}>
                    {stage.status === "completed" ? <Check size={13} /> : stage.status === "failed" ? <X size={13} /> : <LoaderCircle size={13} className={styles.spin} />}
                  </span>
                  <div>
                    <div><b>{stage.title}</b><ProviderPill mock={stage.mock}>{stage.provider_id}</ProviderPill></div>
                    <p>{stage.summary || "执行中…"}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.gatesPanel}>
          <div className={styles.sectionHeading}>
            <div><Target size={18} /><span>Adaptive Gates</span></div>
            <span className={styles.smallMuted}>uncertainty first</span>
          </div>
          {run?.gate_decisions.length ? (
            <div className={styles.gateGrid}>{run.gate_decisions.map((gate) => <GateCard key={gate.gate_id} gate={gate} />)}</div>
          ) : (
            <div className={styles.compactEmpty}>门控判断尚未产生</div>
          )}
        </section>

        <section className={styles.ledgerPanel}>
          <div className={styles.sectionHeading}>
            <div><Database size={18} /><span>Shared Evidence Ledger</span></div>
            <span className={styles.smallMuted}>{run?.evidence_ledger.evidence.length || 0} evidence</span>
          </div>
          {!run?.evidence_ledger.evidence.length ? (
            <div className={styles.compactEmpty}>运行后显示统一 evidence、hypothesis 与 information need</div>
          ) : (
            <div className={styles.ledgerGrid}>
              <div className={styles.evidenceColumn}>
                <h3><BookOpenText size={15} />证据池</h3>
                {run.evidence_ledger.evidence.slice(0, 6).map((item) => (
                  <article className={styles.evidenceCard} key={item.evidence_id}>
                    <div><code>{item.evidence_id}</code><span>{Math.round(item.rerank_score * 100)}</span></div>
                    <p>{item.content}</p>
                    <footer>{item.provenance.title} · {item.provenance.section}<ProviderPill mock>mock</ProviderPill></footer>
                  </article>
                ))}
              </div>
              <div className={styles.reasoningColumn}>
                <h3><Bot size={15} />候选假设</h3>
                {run.evidence_ledger.hypotheses.map((item) => (
                  <article className={styles.hypothesisCard} key={item.hypothesis_id}>
                    <div><b>{item.hypothesis}</b><span>{percent(item.confidence)}</span></div>
                    <p>{item.revision_reason || item.uncertainties[0]}</p>
                    <small>{item.agent_id} · {item.role}</small>
                  </article>
                ))}
                <h3><Target size={15} />待验证信息</h3>
                {run.evidence_ledger.information_needs.map((need) => (
                  <article className={styles.needCard} key={need.need_id}>
                    <span className={need.status === "resolved" ? styles.resolved : styles.pending}>{need.status}</span>
                    <p>{need.question}</p>
                    <small>{need.preferred_capabilities.join(" + ")}</small>
                  </article>
                ))}
              </div>
            </div>
          )}
        </section>

        {run && <GraphPreview run={run} />}

        <section className={styles.answerPanel}>
          <div className={styles.sectionHeading}>
            <div><Sparkles size={18} /><span>最终证据裁决</span></div>
            {run?.final && <ProviderPill mock={false}>{run.final.model}</ProviderPill>}
          </div>
          {run?.final ? (
            <div className={styles.answerBody}>
              <p>{run.final.answer}</p>
              <div className={styles.citations}>
                {run.final.cited_evidence_ids.map((id) => <code key={id}>{id}</code>)}
              </div>
              <div className={styles.uncertainty}><AlertTriangle size={15} />{run.final.uncertainty_note}</div>
            </div>
          ) : run?.status === "needs_configuration" ? (
            <button className={styles.configureCallout} onClick={() => setShowKeyPanel(true)}>
              <FileKey size={24} />
              <span><b>证据链已到达最终裁决前</b><small>{run.error?.message}</small></span>
              <ArrowRight size={18} />
            </button>
          ) : (
            <div className={styles.compactEmpty}>最终回答只由真实 LLM 基于 Ledger 生成，不提供 mock 答案</div>
          )}
        </section>
      </main>

      {showKeyPanel && (
        <div className={styles.overlay} onMouseDown={() => setShowKeyPanel(false)}>
          <aside className={styles.keyPanel} onMouseDown={(event) => event.stopPropagation()}>
            <button aria-label="关闭开发密钥面板" className={styles.closeButton} onClick={() => setShowKeyPanel(false)}><X size={18} /></button>
            <div className={styles.keyHeader}><div><KeyRound size={22} /></div><span><b>TCM 开发密钥</b><small>临时入口 · 与 DeepMed 用户配置完全隔离</small></span></div>
            <div className={styles.securityNote}><ShieldCheck size={16} />API Key 使用 AES-256-GCM 加密，前端无法读取已保存明文。</div>
            <form onSubmit={saveKey} className={styles.keyForm}>
              <label>Provider<select value={keyForm.provider} onChange={(event) => setKeyForm({ ...keyForm, provider: event.target.value, base_url: event.target.value === "deepseek" ? "https://api.deepseek.com/v1" : keyForm.base_url })}><option value="openai-compatible">OpenAI Compatible</option><option value="deepseek">DeepSeek</option></select><ChevronDown size={15} /></label>
              <label>Base URL<input value={keyForm.base_url} onChange={(event) => setKeyForm({ ...keyForm, base_url: event.target.value })} /></label>
              <label>Model<input value={keyForm.model} onChange={(event) => setKeyForm({ ...keyForm, model: event.target.value })} placeholder="gpt-4o-mini / deepseek-chat" /></label>
              <label>API Key<input type="password" value={keyForm.api_key} onChange={(event) => setKeyForm({ ...keyForm, api_key: event.target.value })} placeholder={llm.configured ? `已保存 ${llm.key_hint}；留空可测试现有配置` : "sk-..."} /></label>
              {keyMessage && <div className={styles.keyMessage}>{keyMessage}</div>}
              <div className={styles.keyActions}>
                <button type="button" onClick={testKey} disabled={keyBusy || (!keyForm.api_key && !llm.configured)}><RefreshCw size={15} className={keyBusy ? styles.spin : ""} />测试连接</button>
                <button type="submit" disabled={keyBusy || !keyForm.api_key}><KeyRound size={15} />加密保存</button>
              </div>
            </form>
            <p className={styles.devWarning}>该入口将在正式接入 DeepMed 登录与用户 LLMConfig 后删除；当前服务默认仅绑定 127.0.0.1。</p>
          </aside>
        </div>
      )}
    </div>
  );
}
