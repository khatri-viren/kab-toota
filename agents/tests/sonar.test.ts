import { expect, it, vi } from "vitest";
import { pollTarget } from "../src/integrations/sonar/index.js";

const target = {
  project: "sample",
  base: "1".repeat(40),
  candidate: "2".repeat(40),
  patchDigest: "3".repeat(64),
};
const receipt = { ...target, taskId: "task-1" };
const task = {
  id: receipt.taskId,
  type: "REPORT",
  componentKey: target.project,
  status: "SUCCESS",
  analysisId: "analysis-1",
};
function setup() {
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>();
  const options = {
    deadlineMs: Date.now() + 30_000,
    signal: controller.signal,
    token: "private",
    request,
  };
  return { controller, request, options };
}

it("follows the submitted task, never the latest result, and limits feedback to new metrics", async () => {
  const { request, options } = setup();
  request.mockResolvedValueOnce(Response.json({ task })).mockResolvedValueOnce(
    Response.json({
      projectStatus: {
        status: "ERROR",
        conditions: ["new_coverage", "old_debt", "new_private/URL"].map((metricKey) => ({
          metricKey,
          status: "ERROR",
        })),
      },
    }),
  );
  expect(await pollTarget(target, receipt, options)).toEqual({
    scan: { ...target, analysisId: task.analysisId, gate: "fail" },
    failedMetrics: ["new_coverage"],
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://sonarcloud.io/api/ce/task?id=task-1",
    "https://sonarcloud.io/api/qualitygates/project_status?analysisId=analysis-1",
  ]);
  expect(request.mock.calls[0][1]).toMatchObject({
    redirect: "error",
    headers: { Authorization: "Bearer private" },
  });
});

it("resumes a pending task without submission after cancellation", async () => {
  const { controller, request, options } = setup();
  request
    .mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ task: { ...task, status: "PENDING" } });
    })
    .mockResolvedValueOnce(Response.json({ task }))
    .mockResolvedValueOnce(Response.json({ projectStatus: { status: "OK" } }));
  expect(await pollTarget(target, receipt, options)).toBeNull();
  const result = await pollTarget(target, receipt, {
    ...options,
    signal: new AbortController().signal,
  });
  expect(result?.scan.gate).toBe("pass");
  expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
});

it("rejects expired, uncredentialed and incorrectly bound receipts before network access", async () => {
  const { request, options } = setup();
  for (const change of [
    { project: "other" },
    { base: "4".repeat(40) },
    { candidate: target.base },
    { patchDigest: "f".repeat(64) },
    { taskId: "../" },
  ]) {
    expect(await pollTarget(target, { ...receipt, ...change }, options)).toBeNull();
  }
  expect(await pollTarget(target, receipt, { ...options, deadlineMs: Date.now() })).toBeNull();
  expect(await pollTarget(target, receipt, { ...options, token: "" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it.each([
  { id: "other" },
  { type: "OTHER" },
  { componentKey: "other" },
  { status: "CANCELED" },
  { status: "FAILED" },
  { analysisId: undefined },
])("rejects an invalid task %j", async (change) => {
  const { request, options } = setup();
  request.mockResolvedValueOnce(Response.json({ task: { ...task, ...change } }));
  expect(await pollTarget(target, receipt, options)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each(["NONE", "WARN", "unknown", null])("blocks ambiguous gate %s", async (status) => {
  const { request, options } = setup();
  request
    .mockResolvedValueOnce(Response.json({ task }))
    .mockResolvedValueOnce(Response.json({ projectStatus: { status } }));
  expect(await pollTarget(target, receipt, options)).toBeNull();
});

it("withholds transport errors and rejects non-successful HTTP responses", async () => {
  const { request, options } = setup();
  request
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValueOnce(Response.json({ task }, { status: 403 }));
  expect(await pollTarget(target, receipt, options)).toBeNull();
  expect(await pollTarget(target, receipt, options)).toBeNull();
});
