// Browser and Loom checks share these records. Messages are for people. Tool
// consumers can use the stable rule and object IDs without parsing Chinese.
export type Facts = Record<string, string | number | boolean>;
export type Finding = {
  rule: string;
  objects: string[];
  reason: string;
  facts: Facts;
};

export function finding(
  rule: string,
  reason: string,
  objects: string[],
  facts: Facts = {},
): Finding {
  return { rule, objects, reason, facts };
}

export function reporter(issues: Finding[]) {
  return (...args: Parameters<typeof finding>) => issues.push(finding(...args));
}

export function reasons(issues: Finding[]) {
  return [...new Set(issues.map((issue) => issue.reason))];
}

export function indexById<T extends { id: string }>(rows: T[], label: string, issues: Finding[]) {
  const map = new Map<string, T>();
  for (const item of rows) {
    if (map.has(item.id))
      issues.push(finding("duplicate_id", label + " ID 重复", [item.id], { collection: label }));
    map.set(item.id, item);
  }
  return map;
}
