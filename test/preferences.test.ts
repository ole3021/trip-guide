import assert from "node:assert/strict";
import test from "node:test";
import type { JsonValue, StorageApi } from "@intloom/loom-sdk";
import { learn, manage, planPreferences, targetQueries } from "../src/preferences.ts";

function fixture(initial?: JsonValue) {
  let stored = initial;
  let reads = 0;
  const storage: StorageApi = {
    async get(key, options) {
      reads++;
      assert.equal(key, "preferences");
      assert.equal(options?.scope, "loom");
      return stored;
    },
    async set(key, value, options) {
      assert.equal(key, "preferences");
      assert.equal(options?.scope, "loom");
      stored = structuredClone(value);
    },
    async delete() {
      throw Error("unexpected delete");
    },
    async list() {
      throw Error("unexpected list");
    },
  };
  const ctx = { storage, startedAt: "2027-01-01T00:00:00.000Z", runId: "initial" };
  const save = async (...words: string[]) => {
    await learn(words, await planPreferences(words, ctx), ctx);
  };
  const topics = async (...words: string[]) => (await planPreferences(words, ctx)).topics;
  const show = async () =>
    (await manage("show", ctx)).preferences.map(({ key, basis }) => [key, basis]);
  return { ctx, save, topics, show, stored: () => JSON.stringify(stored), reads: () => reads };
}

test("learning starts off, ignores corrupt Stores and never echoes an invalid command", async () => {
  const cases: (JsonValue | undefined)[] = [
    undefined,
    { version: 1, enabled: true, records: [{ key: "SECRET" }] },
    { version: 2, enabled: true },
  ];
  for (const initial of cases) {
    const f = fixture(initial);
    const input = "以后喝茶优先安静";
    await f.save(input);
    assert.deepEqual(await f.topics("去喝茶"), []);
    assert.deepEqual(await manage("show", f.ctx), { enabled: false, preferences: [] });
    assert.equal(f.stored(), JSON.stringify(initial));
    await assert.rejects(
      manage("forget SECRET", f.ctx),
      (error) => !String(error).includes("SECRET"),
    );
  }
});

test("two attributable choices in separate Runs activate a relevant hint and it expires", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  const prompt = "茶馆我更在意总价。另有私人故事 SECRET";
  await f.save(prompt, prompt);
  await f.save(prompt);
  assert.deepEqual(await f.show(), [["total", "once"]]);
  assert.deepEqual(await f.topics("杭州找茶馆"), []);
  f.ctx.runId = "second";
  await f.save("苏州找茶馆", "第二种，喜欢看总价");
  assert.deepEqual(await f.show(), [["total", "repeated"]]);
  assert.deepEqual(await f.topics("苏州想喝茶坐久一点"), []);
  const topics = await f.topics("苏州想喝茶");
  assert.deepEqual(topics, ["茶座总价 计费规则"]);
  assert.deepEqual(targetQueries(["平江路 茶馆", "苏州园林"], topics), [
    "平江路 茶馆 茶座总价 计费规则",
    "苏州园林",
  ]);
  assert.doesNotMatch(f.stored(), /SECRET|苏州|茶馆|第二种|second|initial|总价/);
  for (const current of [
    "这次不在意价格想喝茶点曲",
    "陪爸妈去茶馆歇脚",
    "喝茶，能否各点一杯？",
    "苏州园林",
    "苏州茶馆，不用比价",
  ]) {
    assert.deepEqual(await f.topics(current), []);
  }
  f.ctx.startedAt = "2027-04-02T00:00:00.000Z";
  assert.deepEqual(await f.topics("喝茶"), []);
  assert.deepEqual(await f.show(), []);
});

test("only explicit choices count, skipped or delegated planning never reads the Store", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  const before = f.reads();
  for (const input of [
    "/private 以后喝茶喜欢安静",
    "只限这次喝茶优先安静",
    "帮朋友去苏州找茶馆，他喜欢安静",
    "替别人做攻略，茶馆优先安静",
    "这次不使用历史偏好，喝茶优先安静",
  ]) {
    await f.save(input);
  }
  assert.equal(f.reads(), before);
  for (const input of [
    "以后他喝茶喜欢安静",
    "比如我喝茶喜欢安静",
    "喝茶。第二种可以",
    "去茶馆，多少钱？",
    "茶馆我想比较总价。算了，取消",
    "我不喜欢喝茶时太安静",
    "我想在茶馆喝茶，不用便宜",
    "“以后喝茶喜欢安静”",
    "酒店优先便宜，茶馆另说",
  ]) {
    await f.save(input);
  }
  await f.save("我想在茶馆比较总价", "这次不用比价");
  assert.deepEqual(await f.show(), []);
  await f.save("茶馆选哪家", "就第二种，喜欢能坐得久");
  assert.deepEqual(await f.show(), [["linger", "once"]]);
});

test("explicit intent persists, temporary exceptions do not erase and durable withdrawals take effect before delivery", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  await f.save("以后喝茶都先看总价");
  f.ctx.runId = "second";
  f.ctx.startedAt = "2028-01-02T00:00:00.000Z";
  assert.deepEqual(await f.topics("喝茶"), ["茶座总价 计费规则"]);
  await f.save("喝茶这次不比价");
  assert.deepEqual(await f.show(), [["total", "explicit"]]);
  await f.topics("去茶馆", "以后不用帮我找便宜的");
  assert.deepEqual(await f.show(), []);
});

test("administrative edits invalidate a pending Run, disabled memory stays dormant", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  await f.save("以后听评弹优先有字幕的");
  assert.deepEqual(await f.topics("听不懂苏州话，想听评弹"), ["演出导赏 字幕"]);
  assert.deepEqual(await f.topics("去茶馆"), []);
  await manage("disable", f.ctx);
  assert.deepEqual(await f.topics("听评弹"), []);
  await manage("enable", f.ctx);
  const words = ["以后茶馆喜欢安静"];
  const plan = await planPreferences(words, f.ctx);
  await manage("replace synopsis menu", f.ctx);
  assert.deepEqual(await f.show(), [["menu", "explicit"]]);
  await manage("clear", f.ctx);
  await learn(words, plan, f.ctx);
  assert.deepEqual(await f.show(), []);
});

test("an unavailable Store leaves planning usable", async () => {
  const f = fixture();
  f.ctx.storage.get = async () => {
    throw Error("disk unavailable");
  };
  assert.deepEqual(await f.topics("喝茶"), []);
});

test("the speaker, time scope and object of a choice all matter", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  const reads = f.reads();
  for (const input of [
    "姐姐说以后喝茶优先安静",
    "替妹妹规划一下杭州喝茶的去处",
    "我想喝茶，这次别保存偏好。",
    "给同事做一份慢游安排",
  ])
    await f.save(input);
  assert.equal(f.reads(), reads);
  for (const input of [
    "午饭以后喝茶，找个安静的地方",
    "我喜欢安静的酒店，想喝茶",
    "想了解茶馆是否可以点曲",
    "这次想去安静的茶馆",
    "茶馆比较安静，喝茶也行",
    "我想在茶馆总共坐一小时。",
  ])
    await f.save(input);
  assert.deepEqual(await f.show(), []);
  await f.save("以后喝茶都想选安静的座位。");
  assert.deepEqual(await f.show(), [["quiet", "explicit"]]);
  await f.topics("以后喝茶我还是喜欢安静，不用考虑价格");
  assert.deepEqual(await f.show(), [["quiet", "explicit"]]);
  assert.deepEqual(await f.topics("苏州想找茶馆"), ["茶座环境 安静座位"]);
  assert.deepEqual(await f.topics("想找热闹的茶馆"), []);
});

test("a Run returning from clarification must not overwrite a later choice", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  const old = { ...f.ctx };
  f.ctx.runId = "newer";
  f.ctx.startedAt = "2027-01-02T00:00:00.000Z";
  await f.save("以后喝茶优先看茶单");
  const words = ["去喝茶", "以后喝茶优先安静"];
  const plan = await planPreferences(words, old);
  assert.deepEqual(plan.topics, []);
  await learn(words, plan, old);
  assert.deepEqual(await f.show(), [["menu", "explicit"]]);
});

test("pace, local food and guided exhibits stay in their own contexts", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  await f.save("以后我的旅行都喜欢慢节奏。每次看展喜欢导览。每次吃饭喜欢当地小吃。");
  assert.deepEqual(await f.topics("西安美食"), ["地方菜 当地小吃"]);
  assert.deepEqual(await f.topics("苏州博物馆"), ["展览讲解 导览方式"]);
  const pace = await f.topics("周末旅行");
  assert.deepEqual(pace, ["少排项目 多留空档"]);
  assert.deepEqual(targetQueries(["苏州周末活动"], pace), ["苏州周末活动"]);
  assert.deepEqual(await f.topics("这次行程安排紧凑，多去几个地方"), []);
});

test("an applicable choice informs the writer without adding advice to a public query", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  await f.save("以后我去茶馆都想先了解茶单，按杯还是按壶点、单价怎么算。");
  const plan = await planPreferences(["去平江路喝茶"], f.ctx);
  assert.match(plan.tips.join(" "), /按杯或按壶/);
  assert.deepEqual(await f.topics("去平江路喝茶，不用追问。"), plan.topics);
  assert.deepEqual(targetQueries(["平江路 茶馆"], plan.topics), ["平江路 茶馆 茶单 份量 单价"]);
  assert.deepEqual((await planPreferences(["去平江路喝茶，只想安静坐一会"], f.ctx)).tips, []);
  assert.deepEqual((await planPreferences(["去平江路喝茶", "这次忽略历史"], f.ctx, plan)).tips, []);
});

test("a negative about an unrelated choice leaves applicable preferences intact", async () => {
  const f = fixture();
  await manage("enable", f.ctx);
  await f.save("以后我的旅行都喜欢慢节奏。每次看展喜欢导览。每次吃饭喜欢当地小吃。");
  const plan = "周末去美术馆，再去吃饭。";
  const topics = await f.topics(plan);
  assert.equal(topics.length, 3);
  for (const text of ["不要安排住宿", "不想坐地铁", "交通自行解决"]) {
    assert.deepEqual(await f.topics(plan + text), topics);
  }
  assert.deepEqual(
    await f.topics(plan + "不要导览"),
    topics.filter((topic) => !topic.includes("导览")),
  );
  assert.deepEqual(await f.topics("/private " + plan), []);
});
