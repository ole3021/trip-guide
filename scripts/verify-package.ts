import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pkg, registry, checkArchive } from "./release.ts";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));

function pack(directory: string) {
  const metadata = read("dist/package.json");
  const loom = read("dist/loom.json");
  assert.deepEqual(loom.package, { name: pkg.name, version: pkg.version });
  assert.deepEqual(Object.keys(loom.entries), ["main"]);
  assert.deepEqual(loom.entries.main.entry, {
    module: "./main.js",
    export: "default",
    kind: "workflow",
  });
  assert.equal(loom.usage, "standalone");
  assert.equal(metadata.loom, "./loom.json");
  assert.equal(metadata.exports["."].import, "./main.js");
  assert.equal(metadata.license, "MIT");
  assert.equal(metadata.private, undefined);
  assert.equal(metadata.scripts, undefined);
  assert.deepEqual(metadata.dependencies, pkg.dependencies);
  assert.equal(metadata.repository.url, "git+https://github.com/ole3021/trip-guide.git");
  assert.deepEqual(readFileSync("dist/LICENSE"), readFileSync("LICENSE"));

  mkdirSync(directory, { recursive: true });
  const [archive] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "./dist", "--ignore-scripts", "--json", "--pack-destination", directory],
      { encoding: "utf8" },
    ),
  );
  assert.equal(archive.id, pkg.name + "@" + pkg.version);
  assert.match(archive.filename, /^ole3021-trip-guide-[0-9.]+\.tgz$/);
  const expected = ["loom.json"];
  for (const { path, sha256 } of loom.artifact.files) {
    const digest = createHash("sha256")
      .update(readFileSync(join("dist", path)))
      .digest("hex");
    assert.equal(digest, sha256, "Build file changed: " + path);
    expected.push(path);
  }
  assert.deepEqual(
    archive.files.map((file: { path: string }) => file.path).sort(),
    expected.sort(),
  );
  const file = resolve(directory, archive.filename);
  checkArchive(file, archive.integrity);
  console.log("Packed", archive.id, file, archive.integrity);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      "filename=" + archive.filename + "\nintegrity=" + archive.integrity + "\n",
    );
  }
  return { file, integrity: archive.integrity };
}

// Run both harnesses in the consumer so imports cannot fall back to the checkout.
function install(spec: string, integrity: string, archives?: string) {
  const cwd = mkdtempSync(join(tmpdir(), "trip-guide-install-"));
  const env = { PATH: join(cwd, "node_modules/.bin") + ":" + process.env.PATH, HOME: cwd };
  const run = (bin: string, args: string[]) =>
    execFileSync(bin, args, { cwd, env, stdio: "inherit" });
  try {
    writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
    const version = pkg.devDependencies["@intloom/cli"];
    const tools = archives
      ? ["cli", "compiler", "kernel", "loom-sdk"].map((name) =>
          resolve(archives, "intloom-" + name + "-" + version + ".tgz"),
        )
      : ["intloom@" + version, "@intloom/kernel@" + pkg.devDependencies["@intloom/kernel"]];
    run("npm", [
      "install",
      "--ignore-scripts",
      "--engine-strict",
      "--no-fund",
      "--no-audit",
      "--registry=" + registry,
      spec,
      ...tools,
    ]);
    const installed = read(join(cwd, "package-lock.json")).packages["node_modules/" + pkg.name];
    assert.equal(installed.version, pkg.version);
    assert.equal(installed.integrity, integrity);
    run(process.execPath, [
      "--input-type=module",
      "-e",
      "import assert from 'node:assert/strict'; import * as entry from '@ole3021/trip-guide'; " +
        "assert.deepEqual(Object.keys(entry), ['default']); assert.equal(entry.default.kind, 'workflow')",
    ]);
    const build = join(cwd, "node_modules", pkg.name);
    for (const file of ["discovery.mjs", "kernel.mjs", "tools.mjs"])
      copyFileSync(join("test", file), join(cwd, file));
    for (const file of ["kernel.mjs", "tools.mjs"]) run(process.execPath, [file, build]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const [, , mode, path, archives] = process.argv;
if (mode === "pack" && path) {
  const { file, integrity } = pack(path);
  install(file, integrity, archives);
} else if (mode === "install" && path && process.env.INTEGRITY) {
  install(resolve(path), process.env.INTEGRITY);
} else if (mode === "published" && process.env.INTEGRITY) {
  install(pkg.name + "@" + pkg.version, process.env.INTEGRITY);
} else {
  throw Error("Expected pack DIRECTORY [ARCHIVES], install FILE or published");
}
