import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { checkArchive, lookup, needsUpload, pkg, verifyPublished } from "../scripts/release.ts";

const metadata = (name: string, version: string) => ({
  name,
  version,
  dist: { integrity: "tested" },
});

test("a normal merge with an existing npm version skips the upload", async () => {
  assert.equal(
    await needsUpload(async (name, version) => {
      assert.equal(name, pkg.name);
      assert.equal(version, pkg.version);
      return metadata(name, version);
    }),
    false,
  );
});

test("publishing waits for the launcher, the toolchain and all exact runtime versions", async () => {
  const required = {
    intloom: "0.9.0",
    "@intloom/cli": "0.9.0",
    "@intloom/compiler": "0.9.0",
    "@intloom/kernel": "0.9.0",
    ...pkg.dependencies,
  };
  for (const [missing, pin] of Object.entries(required)) {
    const pending = needsUpload(async (name, version) => {
      if (name === pkg.name || name === missing) return;
      return metadata(name, version);
    });
    await assert.rejects(pending, (error: Error) => error.message.includes(missing + "@" + pin));
  }
  for (const existing of [undefined, "0.0.0-stage", "0.0.0"]) {
    const checked: Record<string, string> = {};
    assert.equal(
      await needsUpload(async (name, version) => {
        if (name === pkg.name)
          return version === "latest" && existing ? metadata(name, existing) : undefined;
        checked[name] = version;
        return metadata(name, version);
      }),
      true,
    );
    assert.deepEqual(checked, required);
  }
});

test("registry errors and downgrades stop publication", async () => {
  await assert.rejects(
    needsUpload(async (name, version) =>
      version === "latest" ? metadata(name, "999.0.0") : undefined,
    ),
    /older version/,
  );
  for (const status of [401, 403, 429, 503]) {
    await assert.rejects(
      needsUpload((name, version) =>
        lookup(name, version, async () => new Response(null, { status })),
      ),
      /returned HTTP/,
    );
  }
  assert.equal(
    await lookup(pkg.name, pkg.version, async () => new Response(null, { status: 404 })),
    undefined,
  );
  await assert.rejects(
    lookup(pkg.name, pkg.version, async () =>
      Response.json(metadata("other-package", pkg.version)),
    ),
  );
});

test("the same archive must reach the upload job and both registry references", async () => {
  const file = fileURLToPath(new URL("../package.json", import.meta.url));
  const hash = "sha512-" + createHash("sha512").update(readFileSync(file)).digest("base64");
  checkArchive(file, hash);
  assert.throws(() => checkArchive(file, hash + "changed"), /differs/);
  const read = async () => metadata(pkg.name, pkg.version);
  await verifyPublished(read, "tested", 1);
  await assert.rejects(verifyPublished(read, "changed", 1), /Unexpected bytes/);
  await assert.rejects(
    verifyPublished(async () => undefined, "tested", 1),
    /not visible/,
  );
  await assert.rejects(
    verifyPublished(
      async (name, version) => metadata(name, version === "latest" ? "0.0.0" : pkg.version),
      "tested",
      1,
    ),
    /not visible/,
  );
});
