import type { Guide } from "./contract.ts";
import { credential, privateData, privateLabel } from "./public.ts";

// This preflight is shared with the H5 Worker. Both callers still enforce request size,
// the complete reader schema and the original digest. A failed check never rewrites a fact.
export function isPublishable(guide: Guide): boolean {
  function check(key: string, value: unknown, depth: number): boolean {
    if (depth > 16) return false;
    if (Array.isArray(value)) {
      if (["groups", "pool", "alternatives", "selected"].includes(key) && value.length > 128)
        return false;
      if (["activities", "places", "arrangements"].includes(key) && value.length > 512)
        return false;
      return value.every((item) => check("", item, depth + 1));
    }
    if (value && typeof value === "object")
      return Object.entries(value).every(([name, item]) => check(name, item, depth + 1));
    if (typeof value !== "string") return true;
    if (value.length > 4096) return false;
    // The digest and literal coordinate conversion method are separately constrained.
    if (key === "version" || (key === "method" && value === "gcoord@1.0.8")) return true;
    const text = (key === "url" ? decodeURIComponent(value) : value).normalize("NFKC");
    if (privateLabel.test(text) || credential.test(text)) return false;
    // Numeric article and map IDs can resemble phone numbers. The reader checks URLs.
    return key === "url" || !privateData.test(text);
  }
  try {
    return guide?.schemaVersion === 3 && check("", guide, 0);
  } catch {
    return false;
  }
}
