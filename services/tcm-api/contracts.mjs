export const API_VERSION = "v1";
export const RUN_SCHEMA_VERSION = "tcm.pipeline.run.v0.1";
export const EVIDENCE_SCHEMA_VERSION = "tcm.evidence.v0.1";

export const RUN_STATUSES = new Set([
  "queued",
  "running",
  "completed",
  "failed",
  "needs_configuration",
]);

const RUN_OPTION_KEYS = new Set([
  "force_deliberation",
  "include_mock_graph",
  "max_evidence",
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function rejectExtraKeys(value, allowed, field) {
  const extra = Object.keys(value).filter((key) => !allowed.has(key));
  if (extra.length > 0) {
    throw new ContractError(
      "INVALID_REQUEST",
      `${field} 包含未定义字段: ${extra.join(", ")}`,
      { field, extra },
    );
  }
}

export class ContractError extends Error {
  constructor(code, message, details = undefined, status = 400) {
    super(message);
    this.name = "ContractError";
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

export function validateCreateRunRequest(payload) {
  if (!isPlainObject(payload)) {
    throw new ContractError("INVALID_REQUEST", "请求体必须是 JSON 对象");
  }

  rejectExtraKeys(payload, new Set(["query", "options"]), "request");

  if (typeof payload.query !== "string" || payload.query.trim().length < 2) {
    throw new ContractError("INVALID_QUERY", "query 至少需要 2 个字符");
  }
  if (payload.query.length > 6000) {
    throw new ContractError("INVALID_QUERY", "query 不能超过 6000 个字符");
  }

  const options = payload.options ?? {};
  if (!isPlainObject(options)) {
    throw new ContractError("INVALID_OPTIONS", "options 必须是对象");
  }
  rejectExtraKeys(options, RUN_OPTION_KEYS, "options");

  if (
    options.force_deliberation !== undefined &&
    typeof options.force_deliberation !== "boolean"
  ) {
    throw new ContractError(
      "INVALID_OPTIONS",
      "force_deliberation 必须是 boolean",
    );
  }
  if (
    options.include_mock_graph !== undefined &&
    typeof options.include_mock_graph !== "boolean"
  ) {
    throw new ContractError(
      "INVALID_OPTIONS",
      "include_mock_graph 必须是 boolean",
    );
  }
  if (
    options.max_evidence !== undefined &&
    (!Number.isInteger(options.max_evidence) ||
      options.max_evidence < 2 ||
      options.max_evidence > 12)
  ) {
    throw new ContractError(
      "INVALID_OPTIONS",
      "max_evidence 必须是 2 到 12 之间的整数",
    );
  }

  return {
    query: payload.query.trim(),
    options: {
      force_deliberation: options.force_deliberation ?? false,
      include_mock_graph: options.include_mock_graph ?? true,
      max_evidence: options.max_evidence ?? 6,
    },
  };
}

export function validateLlmConfigRequest(payload, { requireKey = true } = {}) {
  if (!isPlainObject(payload)) {
    throw new ContractError("INVALID_REQUEST", "配置必须是 JSON 对象");
  }
  rejectExtraKeys(
    payload,
    new Set(["provider", "api_key", "base_url", "model"]),
    "llm_config",
  );

  const provider = payload.provider ?? "openai-compatible";
  if (!["openai-compatible", "deepseek"].includes(provider)) {
    throw new ContractError(
      "INVALID_PROVIDER",
      "provider 仅支持 openai-compatible 或 deepseek",
    );
  }

  if (
    requireKey &&
    (typeof payload.api_key !== "string" || payload.api_key.trim().length < 6)
  ) {
    throw new ContractError("INVALID_API_KEY", "api_key 未填写或格式无效");
  }
  if (payload.api_key !== undefined && typeof payload.api_key !== "string") {
    throw new ContractError("INVALID_API_KEY", "api_key 必须是字符串");
  }
  if (typeof payload.model !== "string" || payload.model.trim().length < 2) {
    throw new ContractError("INVALID_MODEL", "model 未填写");
  }

  const defaultBaseUrl =
    provider === "deepseek"
      ? "https://api.deepseek.com/v1"
      : "https://api.openai.com/v1";
  const baseUrl = (payload.base_url || defaultBaseUrl).trim().replace(/\/+$/, "");

  let parsedUrl;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new ContractError("INVALID_BASE_URL", "base_url 不是有效 URL");
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "127.0.0.1" && parsedUrl.hostname !== "localhost") {
    throw new ContractError(
      "INVALID_BASE_URL",
      "远程 LLM base_url 必须使用 HTTPS",
    );
  }

  return {
    provider,
    api_key: payload.api_key?.trim(),
    base_url: baseUrl,
    model: payload.model.trim(),
  };
}

export function makeErrorEnvelope(error, requestId) {
  const known = error instanceof ContractError;
  return {
    schema_version: "tcm.error.v0.1",
    error: {
      code: known ? error.code : "INTERNAL_ERROR",
      message: known ? error.message : "服务发生未预期错误",
      details: known ? error.details : undefined,
      request_id: requestId,
    },
  };
}

export function assertRunRecord(run) {
  if (!isPlainObject(run) || run.schema_version !== RUN_SCHEMA_VERSION) {
    throw new Error("Invalid run record schema_version");
  }
  if (typeof run.run_id !== "string" || !RUN_STATUSES.has(run.status)) {
    throw new Error("Invalid run record identity or status");
  }
  return run;
}
