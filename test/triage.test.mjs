import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.mjs";

async function withServer(fn) {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await fn(async (body) => {
      const reply = await fetch(`http://127.0.0.1:${port}/api/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      return { status: reply.status, data: await reply.json() };
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

test("корректная заявка возвращает тему и черновик", async () => {
  await withServer(async (post) => {
    const { status, data } = await post(JSON.stringify({ text: "Когда будет доставка?" }));
    assert.equal(status, 200);
    assert.equal(data.status, "ready");
    assert.equal(data.topic, "delivery");
    assert.ok(data.draft.length > 0);
  });
});

for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`сбой модели ${marker} уходит на ручной разбор`, async () => {
    await withServer(async (post) => {
      const { status, data } = await post(JSON.stringify({ text: `Вопрос по цене ${marker}` }));
      assert.equal(status, 200);
      assert.deepEqual(data, MANUAL_REVIEW);
    });
  });
}

test("таймаут модели ограничен 300 мс", async () => {
  await withServer(async (post) => {
    const started = Date.now();
    const { data } = await post(JSON.stringify({ text: "Заявка [timeout]" }));
    assert.deepEqual(data, MANUAL_REVIEW);
    assert.ok(Date.now() - started < 800, "ответ не должен ждать имитатор 1200 мс");
  });
});

for (const [name, body] of [
  ["битый JSON", "{not json"],
  ["нет поля text", JSON.stringify({})],
  ["пустая строка", JSON.stringify({ text: "" })],
  ["только пробелы", JSON.stringify({ text: "   " })],
  ["text не строка", JSON.stringify({ text: 42 })],
  ["тело — null", "null"],
]) {
  test(`некорректный ввод: ${name} → 400`, async () => {
    await withServer(async (post) => {
      const { status, data } = await post(body);
      assert.equal(status, 400);
      assert.deepEqual(data, { status: "invalid_input" });
    });
  });
}
