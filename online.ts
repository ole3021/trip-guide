import { code, outcome } from "@intloom/loom-sdk";
import { online } from "./src/publication.ts";

export default code({
  async fn(input, context) {
    const result = await online(input, context);
    return outcome<typeof result.data>(result);
  },
});
