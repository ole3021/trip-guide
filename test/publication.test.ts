import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import type { JsonValue, StorageApi } from "@intloom/loom-sdk";
import { assemble, deliver } from "../src/deliver.ts";
import { automatic, online } from "../src/publication.ts";
import { suzhou } from "../src/suzhou.ts";

const origin = "https://guides.example.org";
const path = (ref: string) => "/work/trip-guide-" + ref + "/guide.json";
const guide = assemble(suzhou, true);
const token = "c".repeat(64);
const time = (offset = 0) => new Date(Date.now() + offset).toISOString();

function receipt(id = "a".repeat(32)) {
  return {
    id,
    schemaVersion: 3,
    url: origin + "/t/" + id,
    createdAt: time(-10000),
    updatedAt: time(-9000),
    expiresAt: time(86400000),
    managementToken: token,
  };
}

function setup() {
  const data = new Map<string, JsonValue>();
  const files = new Map<string, string>();
  const storage: StorageApi = {
    async get(key, scope) {
      assert.equal(scope?.scope, "loom");
      return structuredClone(data.get(key));
    },
    async set(key, value, scope) {
      assert.equal(scope?.scope, "loom");
      data.set(key, structuredClone(value));
    },
    async delete(key, scope) {
      assert.equal(scope?.scope, "loom");
      data.delete(key);
    },
    async list() {
      throw new Error("Must not enumerate private records");
    },
  };
  const ctx = {
    storage,
    runId: randomUUID(),
    startedAt: time(),
    signal: new AbortController().signal,
    fs: {
      async read({ path }: { path: string }) {
        return files.get(path)!;
      },
      async stat({ path }: { path: string }) {
        const content = files.get(path);
        return content ? { type: "file" as const, size: Buffer.byteLength(content) } : null;
      },
      async write({ path, content }: { path: string; content: string }) {
        files.set(path, content);
      },
    },
  };
  const file = path(ctx.runId);
  files.set(file, JSON.stringify(guide));
  const manage = (prompt: string, file?: string) =>
    online({ prompt, ...(file && { files: [file] }) }, ctx);
  const enable = () => manage("enable " + origin + " Asia/Shanghai");
  return { ctx, data, files, file, manage, enable };
}

function edit(changes: object) {
  const { version, ...original } = guide;
  const data = { ...original, ...changes };
  return JSON.stringify({
    ...data,
    version: createHash("sha256").update(JSON.stringify(data)).digest("hex"),
  });
}

test("automatic sharing is configured locally and never sends private material or the offline sample", async (t) => {
  const { ctx, manage, enable, file, files } = setup();
  const requests = t.mock.method(globalThis, "fetch", async () => Response.json(receipt()));
  assert.equal(await automatic(ctx, [], file, guide.version), undefined);
  for (const endpoint of [
    "http://example.com",
    "https://u:p@host",
    origin + "/x",
    origin + "?a",
    origin + " Earth/Foo",
  ]) {
    await assert.rejects(manage("enable " + endpoint), /HTTPS/);
  }
  const configured = await enable();
  assert.match(configured.summary, /任何获得链接/);
  assert.equal(await automatic(ctx, ["/private 苏州"], file, guide.version), undefined);
  assert.equal(
    await automatic({ ...ctx, startedAt: time(-10000) }, [], file, guide.version),
    undefined,
  );
  const result = await deliver(suzhou, ctx, true);
  assert.equal(result.data.status, "saved");
  for (const content of [
    "{",
    JSON.stringify({ ...guide, title: "errant edit" }),
    edit({ notes: ["private attachment"] }),
    edit({ intro: "姓名：陈明" }),
    edit({ intro: "手机：１３９００００００００" }),
    edit({ intro: "我的邮箱 someone@example.org" }),
    edit({ intro: "Guest name: Alice Example" }),
    edit({ intro: "入住人李某" }),
    edit({ intro: "旅客：陈明" }),
    edit({ intro: "乘客：陈明" }),
    edit({ intro: "Passenger: Alice" }),
    edit({ intro: "WeChat: example123" }),
    edit({ intro: "护照 AB1234567" }),
    edit({ intro: "Booking reference ABCD" }),
    edit({ intro: "word".repeat(150000) }),
    edit({
      sources: guide.sources.map((row) => ({
        ...row,
        url: origin + "/" + encodeURIComponent("姓名张三"),
      })),
    }),
  ]) {
    files.set(file, content);
    const rejected = await manage("publish", file);
    assert.equal("status" in rejected.data && rejected.data.status, "failed");
  }
  assert.equal(requests.mock.callCount(), 0);
});

test("pending key survives failure, replay, update and early deletion keep credentials local", async (t) => {
  const { ctx, data, manage, enable, file, files } = setup();
  await enable();
  const response = receipt();
  const calls: Request[] = [];
  const queue = [
    new Response(token, { status: 429, headers: { "Retry-After": "60" } }),
    Response.json(response, { status: 201 }),
    Response.json({ ...response, managementToken: undefined, updatedAt: time() }),
    new Response(null, { status: 204 }),
  ];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    // Inspect the actual fetch arguments. Bun loses credentials on Request construction.
    assert.equal(options.credentials, "omit");
    calls.push(new Request(url, options));
    return queue.shift()!;
  });
  const failed = await automatic(ctx, [], file, guide.version);
  assert.equal(failed?.data.status, "failed");
  assert.doesNotMatch(JSON.stringify(failed), new RegExp(token));
  const published = await manage("publish", file);
  assert.deepEqual(published.data, {
    status: "published",
    reference: ctx.runId,
    url: response.url,
    expiresAt: response.expiresAt,
  });
  assert.deepEqual((await manage("publish", file)).data, published.data);
  const key = calls[0]!.headers.get("idempotency-key")!;
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(key, calls[1]!.headers.get("idempotency-key"));
  assert.equal(calls[1]!.headers.has("authorization"), false);
  assert.equal(calls[1]!.redirect, "error");
  assert.equal(calls[1]!.url, origin + "/api/trips");
  assert.equal(await calls[1]!.text(), JSON.stringify({ guide, timeZone: "Asia/Shanghai" }));
  assert.doesNotMatch(JSON.stringify(published), new RegExp(token + "|" + key));
  assert.equal(JSON.stringify([...data.values()]).includes(key), false);
  files.set(file, edit({ title: "新的一天" }));
  await manage("enable https://other.example.org");
  const update = "update " + ctx.runId;
  assert.match((await manage(update, file)).summary, /地址已更换/);
  await enable();
  const changed = await manage(update, file);
  assert.deepEqual(changed.data, published.data);
  assert.equal(calls[2]!.method, "PUT");
  assert.equal((await calls[2]!.json()).guide.title, "新的一天");
  await manage("disable");
  assert.equal(await automatic(ctx, [], file, guide.version), undefined);
  assert.deepEqual((await manage("show " + ctx.runId)).data, published.data);
  const removed = await manage("delete " + ctx.runId);
  assert.deepEqual(removed.data, { status: "deleted", reference: ctx.runId });
  assert.equal(calls[3]!.method, "DELETE");
  for (const req of calls.slice(2)) {
    assert.equal(req.url, origin + "/api/trips/" + response.id);
    assert.equal(req.headers.get("authorization"), "Bearer " + token);
    assert.equal(req.headers.has("idempotency-key"), false);
  }
  assert.equal(JSON.stringify([...data.values()]).includes(token), false);
  assert.equal(calls.length, 4);
});

test("receipt write failure, expiry and untrusted service replies", async (t) => {
  const { ctx, file, enable, manage } = setup();
  await enable();
  const set = ctx.storage.set;
  let count = 0;
  ctx.storage.set = async (key, value, options) => {
    if (++count === 2) throw new Error("disk full " + token);
    await set(key, value, options);
  };
  const past = { ...receipt(), expiresAt: time(-1) };
  const next = receipt("b".repeat(32));
  const queue = [past, past, { ...next, url: "https://other.example.org/" + token }, next];
  const keys: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    keys.push(new Request(url, options).headers.get("idempotency-key")!);
    return Response.json(queue.shift());
  });
  const failed = await manage("publish", file);
  assert.doesNotMatch(failed.summary, new RegExp(token));
  assert.match(failed.summary, /重试/);
  assert.match((await manage("publish", file)).summary, new RegExp(past.url));
  assert.match((await manage("publish", file)).summary, /回执不一致/);
  assert.match((await manage("publish", file)).summary, new RegExp(next.url));
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[1], keys[2]);
  assert.equal(keys[2], keys[3]);
});

test("storage unavailable cannot trigger an upload", async (t) => {
  const { ctx, file, enable } = setup();
  await enable();
  const requests = t.mock.method(globalThis, "fetch", async () => Response.json(receipt()));
  ctx.storage.set = async () => {
    throw new Error("private " + token);
  };
  const result = await automatic(ctx, [], file, guide.version);
  assert.equal(result?.data.status, "failed");
  assert.doesNotMatch(JSON.stringify(result), new RegExp(token));
  assert.equal(requests.mock.callCount(), 0);
});

test("an explicit rejection permits corrected guides while ambiguous writes keep their key", async (t) => {
  const { file, files, enable, manage } = setup();
  await enable();
  const keys: string[] = [];
  const responses = [
    Response.json({ error: "TRIP_EXPIRED" }, { status: 422 }),
    Response.json(receipt()),
  ];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    keys.push(new Request(url, options).headers.get("Idempotency-Key")!);
    return responses.shift();
  });
  assert.match((await manage("publish", file)).summary, /日期/);
  files.set(file, edit({ title: "另一份指南" }));
  assert.match((await manage("publish", file)).summary, /任何获得链接/);
  assert.notEqual(keys[0], keys[1]);
});
