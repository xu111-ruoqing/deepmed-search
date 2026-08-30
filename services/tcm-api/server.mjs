import http from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  ContractError,
  makeErrorEnvelope,
  validateCreateRunRequest,
  validateLlmConfigRequest,
} from "./contracts.mjs";
import { testLlmConfig } from "./llm-client.mjs";
import { TcmPipeline, GATE_POLICY } from "./pipeline.mjs";
import { TcmSecretStore } from "./secret-store.mjs";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 20021;
const TERMINAL_STATUSES = new Set([
  "completed",
  "failed",
  "needs_configuration",
]);

function allowedOrigins() {
  return new Set(
    (process.env.TCM_ALLOWED_ORIGINS ||
      "http://localhost:20020,http://127.0.0.1:20020")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (origin && allowedOrigins().has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "content-type,idempotency-key,x-request-id",
  );
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJson(req, { optional = false } = {}) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) {
      throw new ContractError("PAYLOAD_TOO_LARGE", "请求体不能超过 64 KiB", undefined, 413);
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0 && optional) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ContractError("INVALID_JSON", "请求体不是有效 JSON");
  }
}

function publicRun(run) {
  return run;
}

export function createTcmApi() {
  const runs = new Map();
  const idempotency = new Map();
  const subscribers = new Map();
  const secretStore = new TcmSecretStore();
  const pipeline = new TcmPipeline({ secretStore });

  const publish = (event, run) => {
    const clients = subscribers.get(run.run_id);
    if (!clients) return;
    const payload = `id: ${event.event_id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    clients.forEach((client) => client.write(payload));
    if (TERMINAL_STATUSES.has(run.status)) {
      clients.forEach((client) => client.end());
      subscribers.delete(run.run_id);
    }
  };

  const handler = async (req, res) => {
    setCors(req, res);
    const requestId = req.headers["x-request-id"]?.toString() || randomUUID();
    res.setHeader("x-request-id", requestId);

    try {
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (req.method === "GET" && path === "/api/v1/health") {
        json(res, 200, {
          status: "ok",
          service: "tcm-pipeline-api",
          version: "0.1.0",
          now: new Date().toISOString(),
        });
        return;
      }

      if (req.method === "GET" && path === "/api/v1/capabilities") {
        const llm = await secretStore.getMetadata();
        json(res, 200, {
          schema_version: "tcm.capabilities.v0.1",
          api_version: "v1",
          providers: {
            retrieval: { id: pipeline.retrieval.id, available: true, mock: true },
            graph: { id: pipeline.graph.id, available: true, mock: true },
            deliberation: {
              id: pipeline.deliberation.id,
              available: true,
              mock: true,
            },
            final_llm: {
              id: "openai-compatible-runtime",
              available: llm.configured,
              mock: false,
              model: llm.model ?? null,
            },
            external_retrieval: { available: false, mock: false },
          },
          gates: GATE_POLICY,
          endpoints: {
            create_run: "/api/v1/runs",
            get_run: "/api/v1/runs/{run_id}",
            run_events: "/api/v1/runs/{run_id}/events",
            llm_config: "/api/v1/dev/llm-config",
          },
        });
        return;
      }

      if (path === "/api/v1/dev/llm-config") {
        if (req.method === "GET") {
          json(res, 200, await secretStore.getMetadata());
          return;
        }
        if (req.method === "PUT") {
          const config = validateLlmConfigRequest(await readJson(req));
          json(res, 200, await secretStore.save(config));
          return;
        }
        if (req.method === "DELETE") {
          json(res, 200, await secretStore.clear());
          return;
        }
      }

      if (req.method === "POST" && path === "/api/v1/dev/llm-config/test") {
        const payload = await readJson(req, { optional: true });
        const config = payload
          ? validateLlmConfigRequest(payload)
          : await secretStore.load();
        if (!config) {
          throw new ContractError(
            "LLM_NOT_CONFIGURED",
            "请先保存 LLM 配置，或在测试请求中提供完整配置",
            undefined,
            428,
          );
        }
        json(res, 200, await testLlmConfig(config));
        return;
      }

      if (req.method === "POST" && path === "/api/v1/runs") {
        const key = req.headers["idempotency-key"]?.toString();
        if (key && idempotency.has(key)) {
          const priorRun = runs.get(idempotency.get(key));
          json(res, 200, {
            run_id: priorRun.run_id,
            status: priorRun.status,
            replayed: true,
          });
          return;
        }
        const input = validateCreateRunRequest(await readJson(req));
        const run = pipeline.createRun(requestId, input);
        runs.set(run.run_id, run);
        if (key) idempotency.set(key, run.run_id);
        json(res, 202, {
          schema_version: "tcm.run-accepted.v0.1",
          run_id: run.run_id,
          status: run.status,
          links: {
            self: `/api/v1/runs/${run.run_id}`,
            events: `/api/v1/runs/${run.run_id}/events`,
          },
        });
        setImmediate(() => {
          pipeline.execute(run, publish).catch((error) => {
            console.error("[tcm-api] unhandled pipeline error", error);
          });
        });
        return;
      }

      const eventMatch = path.match(/^\/api\/v1\/runs\/([^/]+)\/events$/);
      if (req.method === "GET" && eventMatch) {
        const run = runs.get(eventMatch[1]);
        if (!run) {
          throw new ContractError("RUN_NOT_FOUND", "未找到该 run", undefined, 404);
        }
        res.statusCode = 200;
        res.setHeader("content-type", "text/event-stream; charset=utf-8");
        res.setHeader("cache-control", "no-cache, no-transform");
        res.setHeader("connection", "keep-alive");
        res.flushHeaders?.();
        run.events.forEach((event) => {
          res.write(
            `id: ${event.event_id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
          );
        });
        if (TERMINAL_STATUSES.has(run.status)) {
          res.end();
          return;
        }
        const clients = subscribers.get(run.run_id) ?? new Set();
        clients.add(res);
        subscribers.set(run.run_id, clients);
        const heartbeat = setInterval(() => res.write(": heartbeat\n\n"), 15_000);
        req.on("close", () => {
          clearInterval(heartbeat);
          clients.delete(res);
          if (clients.size === 0) subscribers.delete(run.run_id);
        });
        return;
      }

      const runMatch = path.match(/^\/api\/v1\/runs\/([^/]+)$/);
      if (req.method === "GET" && runMatch) {
        const run = runs.get(runMatch[1]);
        if (!run) {
          throw new ContractError("RUN_NOT_FOUND", "未找到该 run", undefined, 404);
        }
        json(res, 200, publicRun(run));
        return;
      }

      throw new ContractError("NOT_FOUND", "接口不存在", { path }, 404);
    } catch (error) {
      const status = error instanceof ContractError ? error.status : 500;
      if (status >= 500) console.error("[tcm-api]", error);
      json(res, status, makeErrorEnvelope(error, requestId));
    }
  };

  return {
    handler,
    runs,
    pipeline,
    secretStore,
    createServer: () => http.createServer(handler),
  };
}

export function startServer({
  host = process.env.TCM_API_HOST || DEFAULT_HOST,
  port = Number(process.env.TCM_API_PORT || DEFAULT_PORT),
} = {}) {
  const api = createTcmApi();
  const server = api.createServer();
  server.listen(port, host, () => {
    console.log(`[tcm-api] listening on http://${host}:${port}`);
    console.log("[tcm-api] retrieval/graph/deliberation=mock, final-llm=real");
  });
  return { ...api, server };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server } = startServer();
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
