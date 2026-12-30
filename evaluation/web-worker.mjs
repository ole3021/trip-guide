// Optional host for the queue protocol. Run separately so the web provider's
// credentials never enter an advisor, simulated user, judge or Loom process.
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { publicSource, safeText, privateLabel } from "../src/public.ts";

const [directory, moduleName] = process.argv.slice(2);
if (!directory || !moduleName)
  throw Error("Expected a private queue and a trusted WebProvider module");
const { default: provider } = await import(pathToFileURL(resolve(moduleName)).href);
if (typeof provider?.search !== "function" || typeof provider?.read !== "function")
  throw Error("Expected a WebProvider");

async function request({ type, input }) {
  const signal = AbortSignal.timeout(50000);
  if (
    type === "search" &&
    typeof input.query === "string" &&
    input.query.length <= 160 &&
    safeText(input.query.normalize("NFKC")) &&
    !privateLabel.test(input.query.normalize("NFKC"))
  ) {
    const limit = Math.min(input.limit, 5);
    const hit = await provider.search({ query: input.query, limit }, signal);
    if (hit.status !== "ok") return { status: hit.status };
    return {
      status: "ok",
      results: hit.results
        .filter((h) => publicSource(h.url))
        .slice(0, limit)
        .map(({ title, url, snippet }) => ({
          title: title.slice(0, 270),
          url,
          snippet: snippet.slice(0, 300),
        })),
    };
  }
  if (type === "read" && publicSource(input.url)) {
    const maxChars = Math.min(input.maxChars, 5500);
    const page = await provider.read({ url: input.url, maxChars }, signal);
    if (page.status !== "ok") return { status: page.status };
    if (publicSource(page.url) && page.text.trim())
      return {
        status: "ok",
        url: page.url,
        text: page.text.slice(0, maxChars),
        truncated: !!page.truncated || page.text.length > maxChars,
      };
  }
  return { status: "unavailable" };
}

async function serve(file) {
  const base = join(directory, file.slice(0, -4));
  const event = JSON.parse(await readFile(base + ".req", "utf8"));
  if (event.id + ".req" !== file) throw Error("Mismatched request ID");
  const result =
    Date.now() - event.started > 58000
      ? { status: "timed_out" }
      : await request(event).catch(() => ({ status: "unavailable" }));
  await writeFile(base + ".pending", JSON.stringify(result), { flag: "wx" });
  await rename(base + ".pending", base + ".reply");
  await rename(base + ".req", base + ".done");
}
const pending = new Map();
while (true) {
  for (const name of await readdir(directory)) {
    if (!/^[\da-f-]{36}\.req$/.test(name) || pending.has(name)) continue;
    pending.set(
      name,
      serve(name).finally(() => pending.delete(name)),
    );
  }
  await wait(150);
}
