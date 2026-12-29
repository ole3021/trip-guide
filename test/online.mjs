import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

const fileOf = (outcome) => outcome.files.find((file) => file.path.endsWith(".json")).path;
const jsonOf = async (outcome) => JSON.parse(await readFile(fileOf(outcome), "utf8"));

// The normal Kernel suite injects an outage on its own loopback server. A real local
// Worker exercises the full publish/read/update/delete cycle with the same two Runs.
export async function onlineCheck(run, cli, port) {
  const worker = process.env.TRIP_GUIDE_TEST_ORIGIN;
  const origin = worker || "http://127.0.0.1:" + port;
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const manage = async (prompt, file) => {
    const result = await run("online", "--prompt", prompt, ...(file ? ["--file", file] : []));
    const outcome = result.result.outcome;
    assert.equal(outcome.status.reason, "completed");
    assert.deepEqual(outcome.files, []);
    assert.doesNotMatch(JSON.stringify(outcome), /managementToken|idempotency-key|Bearer /i);
    return outcome.value;
  };
  const enabled = await manage("enable " + origin + " Asia/Shanghai");
  assert.equal(enabled.data.enabled, true);
  assert.match(enabled.summary, /任何获得链接/);
  return async (saved, updated) => {
    const info = saved.value.data.publication;
    assert.equal(info.reference, saved.runId);
    assert.equal(saved.files.length, 2);
    assert.doesNotMatch(JSON.stringify(saved), /managementToken|idempotency-key|Bearer /i);
    if (!worker) {
      assert.equal(info.status, "failed");
      assert.match(saved.value.summary, /本地指南已保留/);
      assert.match((await manage("show " + saved.runId)).summary, /未确认/);
    } else {
      assert.equal(info.status, "published", JSON.stringify(saved.value));
      assert.match(saved.value.summary, /任何获得链接/);
      const url = new URL(info.url);
      assert.equal(url.origin, origin);
      assert.match(url.pathname, /^\/t\/[a-f0-9]{32}$/);
      const api = origin + "/api/trips/" + url.pathname.slice(3);
      const readBack = async (expected) => {
        const response = await fetch(api);
        assert.equal(response.status, 200);
        const packet = await response.json();
        assert.equal(packet.expiresAt, info.expiresAt);
        assert.equal(packet.timeZone, "Asia/Shanghai");
        assert.deepEqual(packet.guide, await jsonOf(expected));
        assert.doesNotMatch(JSON.stringify(packet), /managementToken|tokenHash|idempotency-key/i);
      };
      await readBack(saved);
      assert.equal((await fetch(info.url)).status, 200);
      await cli("kernel", "stop");
      assert.deepEqual((await manage("show " + saved.runId)).data, info);
      assert.deepEqual((await manage("publish", fileOf(saved))).data, info);
      await wait(1100);
      const changed = await manage("update " + saved.runId, fileOf(updated));
      assert.deepEqual(changed.data, info, changed.summary);
      await readBack(updated);
      await wait(1100);
      const deleted = await manage("delete " + saved.runId);
      assert.equal(deleted.data.status, "deleted");
      assert.ok([404, 410].includes((await fetch(api)).status));
      console.log(
        "Verified automatic publication, restart, update, readback and removal on local Worker.",
      );
    }
    assert.equal((await manage("disable")).data.enabled, false);
  };
}
