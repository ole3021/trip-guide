import { code } from "@intloom/loom-sdk";
import { deliver } from "./src/deliver.ts";
import { suzhou } from "./src/suzhou.ts";

export default code({
  fn(_, context) {
    return deliver(suzhou, context, true);
  },
});
