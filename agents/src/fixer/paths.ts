/** Syntax only. The trusted caller must still approve the exact pair for this case. */
export function validRepairPath(path: unknown): path is string {
  if (typeof path !== "string" || path.length > 120) return false;
  const segments = path.split("/");
  const name = segments.pop() ?? "";
  return (
    segments.length <= 3 &&
    /^[A-Za-z0-9_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*\.(?:js|ts)$/.test(name) &&
    segments.every(
      (s) => /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(s) && s.toLowerCase() !== "node_modules",
    )
  );
}

/** Shared by the CLI, file loader, source writer and verifier. */
export function validRepairPaths(paths: unknown): paths is { source: string; test: string } {
  if (!paths || typeof paths !== "object") return false;
  const { source, test } = paths as { source?: unknown; test?: unknown };
  return validRepairPath(source) && validRepairPath(test) && source !== test;
}
