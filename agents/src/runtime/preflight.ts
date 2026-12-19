import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTirion, sampleModels, type SampleProfile } from "../integrations/tirion/index.js";
import type { RepairDriver } from "./repair.js";

/** Only for the built-in synthetic example, never an untrusted checkout or a qualifying run. */
export function sampleDriver(
  reservationMicros: number,
  profile: SampleProfile,
  invoke = runTirion,
): RepairDriver {
  return {
    id: `sample-${profile}-${sampleModels[profile]}-v1`,
    maxMicros: reservationMicros,
    limits: {
      runMicros: reservationMicros,
      caseMicros: reservationMicros,
      providerMicros: { tirion: reservationMicros, omega: 0 },
      backupMicros: 0,
    },
    async invoke(prompt, signal) {
      const cwd = await mkdtemp(join(tmpdir(), "kab-toota-sample-"));
      try {
        const result = await invoke({
          cwd,
          prompt,
          signal,
          timeoutSeconds: 60,
          profile,
        });
        // A subscription estimate is not proof of a charge. Leave it outstanding, even on failure.
        return { result, actualMicros: null };
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
  };
}
