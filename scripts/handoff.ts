import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "@intloom/loom-sdk/zod";
import { guideSchema } from "../src/contract.ts";
import { assemble, renderGuide } from "../src/deliver.ts";
import { checkGuide } from "../src/validate.ts";
import { suzhou } from "../src/suzhou.ts";

const issues = checkGuide(suzhou);
if (issues.length) throw new Error(issues.join("\n"));
const guide = assemble(suzhou, true);
guideSchema.parse(guide);
mkdirSync(".local/handoff", { recursive: true });
writeFileSync(
  ".local/handoff/guide.schema.json",
  JSON.stringify(z.toJSONSchema(guideSchema), null, 2) + "\n",
);
writeFileSync(".local/handoff/guide.json", JSON.stringify(guide, null, 2) + "\n");
writeFileSync(".local/handoff/guide.md", renderGuide(guide));
