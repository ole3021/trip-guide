import { writeFileSync, readFileSync, existsSync, renameSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
const { publicSource, safeText, privateLabel } = await import(
  pathToFileURL(resolve("src/public.ts")).href
);
export function liveWeb(dir, queue) {
  const catalogue = new Map(),
    log = [],
    pages = [],
    research = [];
  let count = 0;
  async function ask(type, input, signal) {
    if (count >= 20) return { status: "budget_exhausted" };
    if (type === "read" && (!catalogue.has(input.url) || !publicSource(input.url)))
      return { status: "unavailable" };
    if (
      type === "search" &&
      (typeof input.query !== "string" ||
        !safeText(input.query.normalize("NFKC")) ||
        privateLabel.test(input.query.normalize("NFKC")) ||
        input.query.length > 160)
    )
      return { status: "unavailable" };
    const id = randomUUID(),
      base = join(queue, id),
      started = Date.now();
    count++;
    const event = { id, started, type, input };
    writeFileSync(base + ".tmp", JSON.stringify(event));
    renameSync(base + ".tmp", base + ".req");
    let result = { status: "timed_out" };
    try {
      while (!signal.aborted && Date.now() - started < 58000) {
        if (existsSync(base + ".reply")) {
          result = JSON.parse(readFileSync(base + ".reply", "utf8"));
          break;
        }
        await wait(200);
      }
      if (result.status === "ok" && type === "search") {
        for (const hit of result.results)
          if (!catalogue.has(hit.url)) catalogue.set(hit.url, "p" + (catalogue.size + 1));
      }
      return result;
    } finally {
      log.push({ ...event, elapsed: Date.now() - started, result });
      writeFileSync(join(dir, "web.json"), JSON.stringify(log, null, 2));
      console.log(
        "WEB",
        type,
        count,
        input.query ?? input.url,
        result.status,
        result.results?.length ?? result.text?.length,
      );
    }
  }
  const provider = {
    name: "live-public-web",
    search: (input, sig) => ask("search", input, sig),
    read: (input, sig) => ask("read", input, sig),
  };
  return {
    provider,
    log,
    state: () => ({ remaining: 20 - count, research, pages }),
    async use(action) {
      let queries = action.search,
        ids = action.read;
      const signal = AbortSignal.timeout(540000);
      if (queries)
        for (const query of [].concat(queries).slice(0, 8)) {
          const hit = await provider.search({ query, limit: 5 }, signal);
          research.push({
            query,
            status: hit.status,
            results: hit.results
              ?.filter((h) => publicSource(h.url))
              .map((h) => ({
                id: catalogue.get(h.url),
                title: h.title,
                url: h.url,
                snippet: h.snippet.slice(0, 145),
              })),
          });
        }
      if (ids)
        for (const id of [].concat(ids).slice(0, 8)) {
          const url = [...catalogue].find(([k, v]) => v === id && publicSource(k))?.[0];
          if (!url) {
            pages.push({ id, status: "unknown" });
            continue;
          }
          const result = await provider.read({ url, maxChars: 5500 }, signal);
          pages.push({ id, ...result });
        }
    },
  };
}
