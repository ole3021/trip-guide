import { createHash, randomBytes } from "node:crypto";
import { basename, dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { CodeContext, FileApi, LoomInput } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
import { guideSchema, type Guide } from "./contract.ts";
import { isPublishable } from "./publication-check.ts";

const visibility = "任何获得链接的人都能查看整份指南和备选，已缓存的副本无法远程收回。";
const shared = { scope: "loom" } as const;
const configKey = "online";
const reference = z.uuid();
const secret = z.string().regex(/^[a-f0-9]{64}$/);
const origin = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    value === url.origin &&
    (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))
  );
});
const endpoint = z.strictObject({
  origin,
  timeZone: z
    .string()
    .refine((name) => {
      if (!/^(UTC|[A-Za-z_]+\/[A-Za-z_+\d/-]+)$/.test(name)) return false;
      try {
        new Intl.DateTimeFormat("en", { timeZone: name });
        return true;
      } catch {
        return false;
      }
    })
    .exactOptional(),
});
const settings = endpoint.extend({ enabledAt: z.iso.datetime() });
type Endpoint = z.infer<typeof endpoint>;
const receipt = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  schemaVersion: z.literal(3),
  url: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
const active = receipt.extend({ managementToken: secret });
const record = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("pending"), endpoint, version: secret, key: secret }),
  z.strictObject({ state: z.literal("published"), endpoint, version: secret, receipt: active }),
  z.strictObject({ state: z.literal("deleted") }),
]);
type PublicationRecord = z.infer<typeof record>;
type Context = Pick<CodeContext, "runId" | "signal" | "storage" | "startedAt"> & {
  fs: Pick<FileApi, "read" | "stat">;
};

// Only this projection can enter a Run result, including when HTTP or storage fails.
export const publicationSchema = z.strictObject({
  status: z.enum(["published", "deleted", "failed"]),
  reference: z.string(),
  url: z.string().optional(),
  expiresAt: z.string().optional(),
});
type Publication = z.infer<typeof publicationSchema>;
type Result = { summary: string; data: Publication };

class Problem extends Error {}
class Rejected extends Problem {}

function approved(content: string): Guide {
  let input;
  try {
    input = JSON.parse(content);
  } catch {
    throw new Problem("请提供完整的 guide.json。");
  }
  if (Buffer.byteLength(JSON.stringify(input)) > 512 * 1024)
    throw new Problem("在线指南不能超过 512 KiB。");
  if (!isPublishable(input))
    throw new Problem("隐私或在线容量检查未通过，未发布。请检查姓名和联系方式。");
  // The public v3 projection excludes source excerpts, private notes, direct answers and
  // booking evidence. Reject additional or transformed fields, including in nested objects.
  const parsed = guideSchema.safeParse(input);
  if (!parsed.success || !isDeepStrictEqual(parsed.data, input))
    throw new Problem("指南内容或隐私检查未通过，请检查本地文件后重新生成。");
  const { version, ...data } = input;
  if (createHash("sha256").update(JSON.stringify(data)).digest("hex") !== version)
    throw new Problem("指南版本与内容不符，请使用生成的原文件。");
  return input;
}

type Request = {
  method: "POST" | "PUT" | "DELETE";
  endpoint: Endpoint;
  body?: string;
  key?: string;
  current?: z.infer<typeof active>;
};

async function send(request: Request, signal: AbortSignal) {
  const { method, endpoint, key, current, body } = request;
  const url = endpoint.origin + "/api/trips" + (current ? "/" + current.id : "");
  const headers = {
    ...(body && { "Content-Type": "application/json" }),
    ...(key && { "Idempotency-Key": key }),
    ...(current && { Authorization: "Bearer " + current.managementToken }),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let delay = 1200;
    try {
      const response = await fetch(url, {
        method,
        headers,
        ...(body && { body }),
        redirect: "error",
        credentials: "omit",
        signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      });
      if (method === "DELETE" && response.status === 204) return;
      if (method !== "DELETE" && (response.status === 200 || response.status === 201)) {
        const result = await response.json();
        const info = current
          ? { ...receipt.parse(result), managementToken: current.managementToken }
          : active.parse(result);
        if (
          info.url !== endpoint.origin + "/t/" + info.id ||
          (current &&
            (current.id !== info.id ||
              current.createdAt !== info.createdAt ||
              Date.parse(info.expiresAt) > Date.parse(current.expiresAt))) ||
          Date.parse(info.expiresAt) <= Date.parse(info.createdAt)
        )
          throw new Problem("服务回执不一致，请核对配置。");
        return info;
      }
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410)
        throw new Problem("链接暂不可用或已过期。请稍后重试，过期后可从本地文件重新发布。");
      if (response.status === 422) throw new Rejected("请检查行程日期、目的地时区与指南内容。");
      if (response.status !== 429 && response.status < 500)
        throw new Problem("服务未接受请求，请检查配置和指南。");
      const after = response.headers.get("Retry-After");
      if (after) {
        if (!/^\d+$/.test(after) || Number(after) > 2) break;
        delay = Math.max(delay, Number(after) * 1000);
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Problem) throw error;
    }
    if (!attempt) await wait(delay, undefined, { signal });
  }
  throw new Problem("无法确认服务处理结果，请稍后重试同一操作。");
}

function present(ref: string, item: PublicationRecord): Result {
  if (item.state === "deleted")
    return {
      summary: "在线指南已删除。已缓存的副本仍可能可读。",
      data: { reference: ref, status: "deleted" },
    };
  if (item.state === "pending") throw new Problem("发布尚未确认，请用同一份文件重试 publish。");
  const { url, expiresAt } = item.receipt;
  const expired = Date.parse(expiresAt) <= Date.now();
  return {
    summary:
      (expired ? "本机记录的链接已过期，仍可用 publish 发布有效的本地行程。" : visibility) +
      " 链接 " +
      url +
      " 有效期至 " +
      expiresAt +
      "。管理编号 " +
      ref,
    data: { reference: ref, status: "published", url, expiresAt },
  };
}

type Operation = "publish" | "update" | "delete" | "show";
async function operate(
  ctx: Context,
  action: Operation,
  ref: string,
  file?: string,
  expectedVersion?: string,
): Promise<Result> {
  const key = "online-" + reference.parse(ref);
  try {
    const saved = record.optional().parse(await ctx.storage.get(key, shared));
    if (action === "show") {
      if (!saved) throw new Problem("本机没有该指南的发布记录。");
      return present(ref, saved);
    }
    if (action === "delete") {
      if (saved?.state !== "published") throw new Problem("找不到可删除的发布记录。");
      await send(
        { method: "DELETE", endpoint: saved.endpoint, current: saved.receipt },
        ctx.signal,
      );
      await ctx.storage.set(key, { state: "deleted" }, shared);
      return present(ref, { state: "deleted" });
    }
    const config = settings.optional().parse(await ctx.storage.get(configKey, shared));
    if (!config || config.enabledAt > ctx.startedAt) throw new Problem("请先启用在线发布。");
    if (!file) throw new Problem("请提供 guide.json。");
    const stat = await ctx.fs.stat({ path: file, followSymlinks: false });
    if (!stat || stat.type !== "file" || stat.size > 2 * 1024 * 1024)
      throw new Problem("请选择不超过 2 MiB 的本地指南文件。");
    const guide = approved(await ctx.fs.read({ path: file }));
    if (expectedVersion && expectedVersion !== guide.version)
      throw new Problem("本地文件已变化，未自动发布。");
    const expired =
      saved?.state === "published" && Date.parse(saved.receipt.expiresAt) <= Date.now();
    const current = saved?.state === "published" && !expired ? saved : undefined;
    if (expectedVersion && (expired || saved?.state === "deleted"))
      throw new Problem("原链接已过期或删除，未自动重新发布。");
    if (action === "update" && !current) throw new Problem("原链接无效或已过期，请使用 publish。");
    const pending = saved?.state === "pending" ? saved : undefined;
    const destination = current?.endpoint ??
      pending?.endpoint ?? {
        origin: config.origin,
        ...(config.timeZone && { timeZone: config.timeZone }),
      };
    if (destination.origin !== config.origin) throw new Problem("服务地址已更换，请先启用原地址。");
    if (current && action === "publish") {
      if (current.version === guide.version) return present(ref, current);
      throw new Problem("已有在线版本，请用 update 更新原链接。");
    }
    if (pending && pending.version !== guide.version)
      throw new Problem("上次发布结果待确认，请先用原文件重试。");
    const body = JSON.stringify({ guide, timeZone: destination.timeZone });
    if (Buffer.byteLength(body) > 512 * 1024) throw new Problem("在线指南不能超过 512 KiB。");
    let result;
    if (current) {
      result = await send(
        { endpoint: destination, method: "PUT", current: current.receipt, body },
        ctx.signal,
      );
    } else {
      // Persist before POST. A lost HTTP response or failed receipt write can then be
      // recovered by replaying this key, including across a Kernel restart.
      const nonce = pending?.key ?? randomBytes(32).toString("hex");
      if (!pending)
        await ctx.storage.set(
          key,
          {
            state: "pending",
            endpoint: destination,
            version: guide.version,
            key: nonce,
          },
          shared,
        );
      try {
        result = await send(
          { endpoint: destination, method: "POST", key: nonce, body },
          ctx.signal,
        );
      } catch (error) {
        if (error instanceof Rejected) await ctx.storage.delete(key, shared);
        throw error;
      }
    }
    if (!result) throw new Problem("缺少发布回执，请稍后重试。");
    const next = {
      state: "published" as const,
      endpoint: destination,
      version: guide.version,
      receipt: result,
    };
    await ctx.storage.set(key, next, shared);
    return present(ref, next);
  } catch (error) {
    ctx.signal.throwIfAborted();
    return {
      summary: error instanceof Problem ? error.message : "未能确认发布记录，请稍后重试同一操作。",
      data: { reference: ref, status: "failed" },
    };
  }
}

export async function automatic(
  ctx: Context,
  words: readonly string[],
  file: string,
  version: string,
): Promise<Result | undefined> {
  if (words.some((word) => /^\s*\/private\b/iu.test(word))) return;
  try {
    const cfg = settings.optional().parse(await ctx.storage.get(configKey, shared));
    if (!cfg || cfg.enabledAt > ctx.startedAt) return;
    return await operate(ctx, "publish", ctx.runId, file, version);
  } catch {
    ctx.signal.throwIfAborted();
    return {
      summary: "在线配置不可用，未自动发布。",
      data: { status: "failed", reference: ctx.runId },
    };
  }
}

export async function online(input: LoomInput, ctx: Context) {
  const parts = (input.prompt?.trim() || "show").split(/\s+/);
  const [action, param, zone] = parts;
  const files = input.files ?? [];
  if (input.folders?.length || files.length > 1) throw new Error("最多接受一份 guide.json。");
  if (action === "enable" && param && parts.length <= 3 && !files.length) {
    const target = endpoint.safeParse({
      origin: param.replace(/\/$/, ""),
      ...(zone && { timeZone: zone }),
    });
    if (!target.success) throw new Error("请使用 HTTPS 服务地址和可选的 IANA 时区。");
    await ctx.storage.set(configKey, { ...target.data, enabledAt: ctx.startedAt }, shared);
  } else if (action === "disable" && parts.length === 1 && !files.length) {
    await ctx.storage.delete(configKey, shared);
  } else if (
    (action === "publish" || action === "update") &&
    parts.length <= 2 &&
    files.length === 1
  ) {
    const file = files[0]!;
    const ref =
      param ??
      (action === "publish" ? basename(dirname(file)).match(/^trip-guide-(.+)$/)?.[1] : undefined);
    if (!ref || !reference.safeParse(ref).success) throw new Error("请指定首次交付的运行编号。");
    return operate(ctx, action, ref, file);
  } else if (
    (action === "show" || action === "delete") &&
    param &&
    parts.length === 2 &&
    !files.length
  ) {
    if (!reference.safeParse(param).success) throw new Error("请指定首次交付的运行编号。");
    return operate(ctx, action, param);
  } else if (action !== "show" || parts.length !== 1 || files.length) {
    throw new Error("可用命令有 show、enable、disable、publish、update、delete。");
  }
  const cfg = settings.optional().parse(await ctx.storage.get(configKey, shared));
  return cfg
    ? {
        summary:
          "已启用自动发布到 " + cfg.origin + "。" + visibility + " 输入 /private 可跳过一次。",
        data: { enabled: true, ...cfg },
      }
    : { summary: "已停用自动发布，保留已有链接和管理记录。", data: { enabled: false } };
}
