import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export const registry = "https://registry.npmjs.org";
export const pkg: {
  name: string;
  version: string;
  dependencies: Record<string, string>;
  devDependencies: { "@intloom/cli": string; "@intloom/kernel": string };
} = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
assert.equal(pkg.name, "@ole3021/trip-guide");
assert.match(pkg.version, stable);
const id = pkg.name + "@" + pkg.version;

export function checkArchive(file: string, integrity: string) {
  const actual = "sha512-" + createHash("sha512").update(readFileSync(file)).digest("base64");
  assert.equal(actual, integrity, "The archive differs from the tested package");
}

type Package = { name: string; version: string; dist: { integrity: string } };
type Lookup = (name: string, version: string) => Promise<Package | undefined>;

export async function lookup(
  name: string,
  version: string,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  const url = registry + "/" + name.replace("/", "%2f") + "/" + version;
  const response = await request(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (response.status === 404) return;
  assert.equal(response.status, 200, url + " returned HTTP " + response.status);
  const data = (await response.json()) as Package;
  assert.equal(data.name, name);
  if (version !== "latest") assert.equal(data.version, version);
  assert.ok(data.dist.integrity);
  return data;
}

export async function needsUpload(read: Lookup) {
  if (await read(pkg.name, pkg.version)) return false;
  const latest = await read(pkg.name, "latest");
  if (latest && latest.version !== "0.0.0-stage") {
    assert.match(latest.version, stable);
    assert.ok(
      pkg.version.localeCompare(latest.version, "en", { numeric: true }) > 0,
      "Refusing to replace latest with an older version",
    );
  }

  // The CLI launcher is the user-facing prerequisite, even though it isn't a Loom dependency.
  const cli = pkg.devDependencies["@intloom/cli"];
  const required: Record<string, string> = {
    intloom: cli,
    "@intloom/cli": cli,
    "@intloom/kernel": pkg.devDependencies["@intloom/kernel"],
    "@intloom/compiler": cli,
    ...pkg.dependencies,
  };
  const missing = await Promise.all(
    Object.entries(required).map(async ([name, version]) => {
      assert.match(version, stable);
      if (!(await read(name, version))) return name + "@" + version;
    }),
  );
  const pending = missing.filter(Boolean);
  if (pending.length) throw Error("Missing public npm releases: " + pending.join(", "));
  return true;
}

export async function verifyPublished(read: Lookup, integrity: string, attempts = 24) {
  for (let i = 0; i < attempts; i++) {
    if (i) await delay(5000);
    const published = await read(pkg.name, pkg.version);
    if (!published) continue;
    assert.equal(published.dist.integrity, integrity, "Unexpected bytes on npm for " + id);
    const latest = await read(pkg.name, "latest");
    if (latest?.version !== pkg.version) continue;
    assert.equal(latest.dist.integrity, integrity);
    return;
  }
  throw Error("Version and latest tag not visible for " + id);
}

if (import.meta.main) {
  const [, , mode, file] = process.argv;
  const { INTEGRITY, GITHUB_OUTPUT } = process.env;
  assert.ok(INTEGRITY, "Expected the verified archive integrity");
  if (mode === "published") {
    await verifyPublished(lookup, INTEGRITY);
  } else {
    assert.equal(mode, "plan");
    assert.ok(file && GITHUB_OUTPUT);
    checkArchive(file, INTEGRITY);
    const upload = await needsUpload(lookup);
    console.log(id, upload ? "eligible for publication" : "already published, skipping");
    appendFileSync(GITHUB_OUTPUT, "upload=" + upload + "\n");
  }
}
