import { ContractError } from "./contracts.mjs";

function stripJsonFence(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

function extractContent(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new Error("LLM response did not contain choices[0].message.content");
  }
  return content.trim();
}

export async function callChatCompletion(config, messages, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeout_ms ?? 45_000,
  );
  const endpoint = `${config.base_url}/chat/completions`;
  const body = {
    model: config.model,
    messages,
    temperature: options.temperature ?? 0.15,
    max_tokens: options.max_tokens ?? 900,
  };
  if (options.json) body.response_format = { type: "json_object" };

  try {
    let response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.api_key}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok && options.json && response.status === 400) {
      delete body.response_format;
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.api_key}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      const errorText = (await response.text()).slice(0, 500);
      throw new ContractError(
        "LLM_REQUEST_FAILED",
        `LLM 请求失败（HTTP ${response.status}）`,
        { provider: config.provider, response: errorText },
        502,
      );
    }

    const payload = await response.json();
    return {
      content: extractContent(payload),
      usage: payload.usage ?? null,
      model: payload.model ?? config.model,
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new ContractError(
        "LLM_TIMEOUT",
        "LLM 请求超时",
        { timeout_ms: options.timeout_ms ?? 45_000 },
        504,
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function testLlmConfig(config) {
  const startedAt = Date.now();
  const result = await callChatCompletion(
    config,
    [
      {
        role: "system",
        content: "你是连通性测试助手。只回复 TCM_OK，不要补充其他文字。",
      },
      { role: "user", content: "测试连接" },
    ],
    { temperature: 0, max_tokens: 12, timeout_ms: 25_000 },
  );
  return {
    ok: result.content.includes("TCM_OK") || result.content.length > 0,
    latency_ms: Date.now() - startedAt,
    model: result.model,
    response_preview: result.content.slice(0, 60),
  };
}

export async function synthesizeFinalAnswer(config, context) {
  const result = await callChatCompletion(
    config,
    [
      {
        role: "system",
        content:
          "你是岐智溯源的最终证据裁决器。只能依据给定 Evidence Ledger 回答；引用必须写成 [evidence_id]。明确区分已证实、可能和缺失，不得把演示证据表述为临床建议。输出 JSON，字段为 answer、cited_evidence_ids、uncertainty_note。",
      },
      {
        role: "user",
        content: JSON.stringify(context),
      },
    ],
    { temperature: 0.1, max_tokens: 1000, json: true },
  );

  try {
    const parsed = JSON.parse(stripJsonFence(result.content));
    return {
      answer:
        typeof parsed.answer === "string" ? parsed.answer : result.content,
      cited_evidence_ids: Array.isArray(parsed.cited_evidence_ids)
        ? parsed.cited_evidence_ids.filter((id) => typeof id === "string")
        : [],
      uncertainty_note:
        typeof parsed.uncertainty_note === "string"
          ? parsed.uncertainty_note
          : "模型未提供结构化不确定性说明。",
      usage: result.usage,
      model: result.model,
    };
  } catch {
    return {
      answer: result.content,
      cited_evidence_ids: [],
      uncertainty_note: "模型返回了非结构化结果，引用需人工复核。",
      usage: result.usage,
      model: result.model,
    };
  }
}
