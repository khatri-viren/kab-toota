import { constants } from "node:fs";
import { chmod, mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { atomicWrite, sha256 } from "./files.js";
import { digest, type EvidenceStore, ExecutionEvidence } from "./types.js";

export async function createEvidenceStore(dir: string): Promise<EvidenceStore> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
  return {
    async put(evidence) {
      const bytes = Buffer.from(JSON.stringify(ExecutionEvidence.parse(evidence)));
      const ref = sha256(bytes);
      await atomicWrite(join(dir, ref), bytes);
      return ref;
    },

    async get(ref) {
      if (!digest.safeParse(ref).success) throw new Error("Malformed evidence reference");
      const file = await open(join(dir, ref), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const bytes = await file.readFile();
        if (sha256(bytes) !== ref) throw new Error(`Evidence ${ref} does not match its digest`);
        return ExecutionEvidence.parse(JSON.parse(bytes.toString()));
      } finally {
        await file.close();
      }
    },
  };
}
