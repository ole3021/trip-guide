import { code, outcome } from "@intloom/loom-sdk";
import { manage, preferenceTopics } from "./src/preferences.ts";

export default code({
  async fn(input, context) {
    if (input.files?.length || input.folders?.length) throw new Error("偏好管理只接受文字命令。");
    const data = await manage(input.prompt ?? "", context);
    const meanings = { explicit: "长期明示", once: "一次选择，尚未启用", repeated: "多次选择" };
    return outcome({
      summary:
        "偏好学习与使用已" +
        (data.enabled ? "开启" : "停用") +
        "。启用后会在本机积累选择，并把相关主题提供给规划模型。可用 /private 跳过一次。",
      items: [
        ...data.preferences.map(({ key, basis, updated }) => ({
          label: key,
          text: meanings[basis] + " · " + updated.slice(0, 10),
        })),
        { label: "主题", text: preferenceTopics },
        {
          label: "管理",
          text: "show · enable · disable · forget KEY · replace KEY NEW_KEY · clear",
        },
      ],
      data,
    });
  },
});
