/** One policy for reading, generating and checking the two explicitly selected files. */
export function approvedRepairPath(
  path: unknown,
  dir: "src" | "tests",
  caseId: string,
): path is string {
  if (caseId === "mustache-indented-partial-lambda") {
    return path === (dir === "src" ? "mustache.js" : "test/partial-test.js");
  }
  if (typeof path !== "string" || path.length > 120 || !path.startsWith(`${dir}/`)) return false;
  const segments = path.split("/");
  const name = segments.pop() as string;
  return (
    /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:js|ts)$/.test(name) &&
    segments.length <= 3 &&
    segments.slice(1).every((s) => /^[A-Za-z0-9_-]+$/.test(s) && s !== "node_modules")
  );
}
