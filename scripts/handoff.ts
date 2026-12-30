import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "@intloom/loom-sdk/zod";
import { guideSchema } from "../src/contract.ts";
import { renderGuide } from "../src/deliver.ts";
import { checkGuide } from "../src/validate.ts";
import { historicalGuide, suzhou } from "../test/fixtures/suzhou.ts";

const issues = checkGuide(suzhou);
if (issues.length) throw new Error(issues.join("\n"));
const guide = historicalGuide(suzhou);
guideSchema.parse(guide);
mkdirSync(".local/handoff", { recursive: true });
writeFileSync(
  ".local/handoff/guide.schema.json",
  JSON.stringify(z.toJSONSchema(guideSchema), null, 2) + "\n",
);
writeFileSync(".local/handoff/guide.json", JSON.stringify(guide, null, 2) + "\n");
writeFileSync(".local/handoff/guide.md", renderGuide(guide));
