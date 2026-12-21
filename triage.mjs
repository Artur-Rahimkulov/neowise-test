import { classify as defaultClassify } from "./mock-ai.mjs";

export const TOPICS = new Set(["delivery", "pricing", "other"]);
export const MODEL_TIMEOUT_MS = 300;

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

export class InvalidInputError extends Error {}

// Тело запроса: JSON-объект с непустой строкой `text`.
export function parseInput(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new InvalidInputError("body is not JSON");
  }
  const text = body?.text;
  if (typeof text !== "string" || text.trim() === "") {
    throw new InvalidInputError("text must be a non-empty string");
  }
  return text;
}

// Ответ модели принимаем, только если это JSON с допустимой темой и непустым черновиком.
export function parseModelOutput(output) {
  if (typeof output !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    return null;
  }
  const { topic, draft } = parsed ?? {};
  if (!TOPICS.has(topic)) return null;
  if (typeof draft !== "string" || draft.trim() === "") return null;
  return { topic, draft: draft.trim() };
}

async function callWithTimeout(classify, text, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("model timeout"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([classify(text, { signal: controller.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function triage(text, { classify = defaultClassify, timeoutMs = MODEL_TIMEOUT_MS } = {}) {
  let output;
  try {
    output = await callWithTimeout(classify, text, timeoutMs);
  } catch {
    // Таймаут или ошибка провайдера — заявку разбирает менеджер.
    return MANUAL_REVIEW;
  }
  const result = parseModelOutput(output);
  return result ? { status: "ready", ...result } : MANUAL_REVIEW;
}
