// Offline Omega workflow adapter.
//
// Runs caller steps one after another through a real Omega graph workflow
// (`defineWorkflow` + `toolStep`, executed by `AgentWorkflowRunner`). Each caller
// step becomes one tool node whose tool calls the caller's closure. No model is
// involved. Journal, replay/skip decisions and handoffs belong to the caller: a
// step skips by returning early and shares state by closing over it.
//
// Offline guarantees: no tool journal (`journal: false`), no env-configured
// tracing (`autoTracing: false`, in-memory sink), no node cache, no checkpoint
// store, retries disabled per node (`retry.maxAttempts: 1`).
//
// Limits: Omega masks a tool's thrown error, so the original error is captured
// here and rethrown as is. Step IDs must be unique and non-empty.

import {
  AgentWorkflowRunner,
  defineWorkflow,
  InMemoryTraceSink,
  OmegaRuntime,
  ToolRegistry,
  toolStep,
  tool,
} from "@future-agi/omega-core";

export interface OmegaStep {
  readonly id: string;
  readonly run: () => Promise<void>;
}

const TOOL_NAME = "kab_toota_run_step";

/**
 * Run `steps` in order, each exactly once, stopping at the first error.
 * Never retries. Rejects with the failing step's own error.
 */
export async function runSteps(steps: readonly OmegaStep[]): Promise<void> {
  if (steps.length === 0) return;

  const seen = new Set<string>();
  for (const step of steps) {
    if (step.id.length === 0) throw new Error("omega: step id must not be empty");
    if (seen.has(step.id)) throw new Error(`omega: duplicate step id "${step.id}"`);
    seen.add(step.id);
  }

  // The tool's error reaches the runner masked, so keep the original here.
  let failure: { readonly error: unknown } | undefined;

  const stepTool = tool({
    name: TOOL_NAME,
    description: "Runs one caller-supplied step closure.",
    inputSchema: { index: "number" },
    mutating: true,
    execute: async (input: { index: number }) => {
      const step = steps[input.index];
      if (step === undefined) throw new Error(`omega: no step at index ${input.index}`);
      try {
        await step.run();
      } catch (error) {
        failure = { error };
        throw error;
      }
      return { id: step.id };
    },
  });

  const workflow = defineWorkflow({
    id: "kab-toota-run-steps",
    name: "kab-toota run steps",
    steps: steps.map((step, index) =>
      toolStep(`step:${step.id}`, stepTool, {
        arguments: { index },
        retry: { maxAttempts: 1 },
      }),
    ),
  });

  const runtime = new OmegaRuntime({
    tools: new ToolRegistry({ validateInput: true }).register(stepTool),
    trace: new InMemoryTraceSink(),
    autoTracing: false,
  });
  const runner = new AgentWorkflowRunner({ runtime, journal: false });

  const output = await runner.run(workflow.workflow, { input: {} });
  if (failure !== undefined) throw failure.error;
  if (output.status !== "succeeded") {
    throw new Error(`omega: workflow ended with status "${output.status}"`);
  }
}
