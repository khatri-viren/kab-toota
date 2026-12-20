/**
 * Trusted SonarCloud `TargetScanner`: analyses exactly the verified candidate tree in a pinned,
 * isolated `sonar-scanner-cli` container, at most once per submission key.
 *
 * New code is the patch only. The project's New Code definition must be "Previous version": a
 * baseline analysis of `base` (version `base-<base12>`, run once per project and base) precedes the
 * candidate analysis (version `patch-<candidate12>`). Inside the container the tree becomes a Git
 * repository whose first commit is the base tree dated 2001-01-01 and whose second is the candidate
 * dated now, so blame separates old lines from the patch.
 *
 * Durability: `<stateDir>/scans/<key>/intent.json` is written before any upload and `receipt.json`
 * after it. An intent without a receipt is an uncertain upload and is never repeated. The token
 * reaches only the Docker client's environment and the read-only Compute Engine request; it is never
 * logged, persisted, placed in argv or in an error. Errors carry fixed messages only.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmod, lstat, mkdir, open, readFile, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { id } from "../../../../contracts/index.js";
import { Docker, type Limits } from "../../execution/docker.js";
import { atomicWrite } from "../../execution/files.js";
import {
  type Receipt,
  receipt,
  type SubmissionContext,
  SubmissionDenied,
  submissionKey,
  type Target,
  type TargetScanner,
  target,
} from "./index.js";

/** `sonarsource/sonar-scanner-cli`, pulled once; the Docker client runs it by image ID only. */
export const SCANNER_IMAGE =
  "sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84";
/** The SonarCloud project that analyses this repository. It never receives target bytes. */
export const PRODUCT_PROJECT = "khatri-viren_kab-toota";

const HOST = "https://sonarcloud.io";
/** 2001-01-01T00:00:00Z, in Git's internal date format. */
const BASE_DATE = "978307200 +0000";
const SCAN_TIMEOUT_MS = 10 * 60_000;
const WAIT_TIMEOUT_MS = 10 * 60_000;
const POLL_MS = 2000;
const MAX_TREE_BYTES = 64 * 1024 * 1024;
const LIMITS: Limits = {
  cpus: 2,
  memoryBytes: 2 * 1024 ** 3,
  pids: 1024,
  workBytes: 16 * 1024 ** 2,
  tmpBytes: 512 * 1024 ** 2,
  outputBytes: 64 * 1024,
  archiveBytes: MAX_TREE_BYTES,
};

export type TreeKind = "base" | "candidate";

export interface SonarScannerOptions {
  /** The approved analysis project, never the product project. */
  project: string;
  organization: string;
  /** Analysis token. Used only for the upload and for reading Compute Engine task status. */
  token: string;
  /** Private directory for intents, receipts, temporary inputs and the optional cache. */
  stateDir: string;
  /**
   * Trusted writer of the exact tree to scan as a tar: `base` is `expected.base` alone, `candidate`
   * is the verified candidate's bytes.
   */
  tree: (expected: Target, which: TreeKind, destinationTar: string) => Promise<void>;
  /** Docker client command. Default `docker`. */
  docker?: string;
  /** Digest-pinned scanner image. Default `SCANNER_IMAGE`. */
  image?: string;
  /** Mount `<stateDir>/sonar-cache` as `SONAR_USER_HOME` for scanner downloads. Default true. */
  cache?: boolean;
  /** Clock for the candidate commit date and records. */
  now?: () => Date;
  /** Replaces `fetch` for offline tests. */
  request?: typeof fetch;
}

const projectKey = target.shape.project;
const organization = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,254}$/);
const KEY = /^[a-f0-9]{64}$/;

const baselineReceipt = z.strictObject({
  project: projectKey,
  base: z.string().regex(/^[a-f0-9]{40}$/),
  version: z.string(),
  taskId: id,
});
type BaselineReceipt = z.infer<typeof baselineReceipt>;

const taskStatus = z.object({
  task: z.object({
    id,
    componentKey: z.string(),
    status: z.enum(["PENDING", "IN_PROGRESS", "SUCCESS", "FAILED", "CANCELED"]),
  }),
});

/** Fixed-message failure; never carries scanner output, paths or credentials. */
export class SonarScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SonarScanError";
  }
}

const UNCERTAIN = "Target scan outcome is uncertain; inspect the scan state before any retry";

function baselineKey(project: string, base: string): string {
  return createHash("sha256")
    .update(JSON.stringify(["kab-toota-baseline-v1", project, base]))
    .digest("hex");
}

const UNSAFE_NAME = /(^|\/)(\.git|sonar-project\.properties|\.sonar|\.scannerwork)(\/|$)/;

/**
 * Accepts only what `git archive` emits for a plain tree: regular files, directories and the global
 * pax header. Links, devices, per-file pax headers, absolute or `..` paths, Git metadata and
 * scanner configuration are refused, so the scanner can neither follow a link out of the tree nor
 * take settings from target bytes.
 */
export async function checkTreeTar(path: string, maxBytes = MAX_TREE_BYTES): Promise<void> {
  const info = await lstat(path);
  if (!info.isFile() || info.size > maxBytes || info.size % 512 !== 0) {
    throw new SonarScanError("Scan tree is not a plain archive");
  }
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(512);
    let entries = 0;
    for (let offset = 0; ; ) {
      const { bytesRead } = await file.read(header, 0, 512, offset);
      if (bytesRead !== 512) throw new SonarScanError("Scan tree is not a plain archive");
      if (header.every((byte) => byte === 0)) {
        if (entries === 0) throw new SonarScanError("Scan tree is empty");
        return;
      }
      const field = (start: number, length: number) =>
        header.toString("latin1", start, start + length).replace(/\0[\s\S]*$/, "");
      const size = Number.parseInt(field(124, 12).trim() || "0", 8);
      const type = String.fromCharCode(header[156]);
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new SonarScanError("Scan tree is not a plain archive");
      }
      const prefix = field(345, 155);
      const name = (prefix ? `${prefix}/` : "") + field(0, 100);
      if (type !== "g") {
        const plain = name.replace(/\/$/, "");
        const segments = plain.split("/");
        if (
          !["0", "\0", "5"].includes(type) ||
          plain === "" ||
          name.startsWith("/") ||
          /[\0\\\n\r]/.test(name) ||
          segments.some((s) => s === "" || s === "." || s === "..") ||
          UNSAFE_NAME.test(plain)
        ) {
          throw new SonarScanError("Scan tree has an unsafe entry");
        }
        entries += 1;
      }
      offset += 512 + Math.ceil(size / 512) * 512;
      if (offset > info.size) throw new SonarScanError("Scan tree is not a plain archive");
    }
  } finally {
    await file.close();
  }
}

// Every value arrives as a positional argument; nothing from the tree is interpolated.
const SCRIPT = `set -eu
marker=$2; mode=$3; key=$4; org=$5; version=$6; revision=$7; when=$8
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 GIT_ATTR_NOSYSTEM=1
g() {
  git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.autocrlf=false \\
    -c core.attributesFile=/dev/null -c gc.auto=0 -c commit.gpgSign=false \\
    -c user.name=kab-toota -c user.email=scan@kab-toota.invalid "$@"
}
mkdir /tmp/base
cd /tmp/base
g init -q --template=
tar -xf /input/base.tar --no-same-owner
g add -A -f
GIT_AUTHOR_DATE="${BASE_DATE}" GIT_COMMITTER_DATE="${BASE_DATE}" g commit -q --no-verify -m base
if [ "$mode" = candidate ]; then
  mkdir /tmp/candidate
  tar -xf /input/candidate.tar -C /tmp/candidate --no-same-owner
  mv /tmp/base/.git /tmp/candidate/.git
  cd /tmp/candidate
  g add -A -f
  GIT_AUTHOR_DATE="$when" GIT_COMMITTER_DATE="$when" g commit -q --no-verify --allow-empty -m candidate
fi
: > /tmp/empty.properties
printf '%s ready\\n' "$1" >&2
sonar-scanner -Dsonar.host.url=${HOST} -Dsonar.organization="$org" -Dsonar.projectKey="$key" \\
  -Dsonar.projectVersion="$version" -Dsonar.scm.provider=git -Dsonar.scm.revision="$revision" \\
  -Dsonar.sources=. '-Dsonar.exclusions=node_modules/**,test/**' -Dsonar.tests=test \\
  -Dsonar.qualitygate.wait=false -Dsonar.working.directory=/tmp/.scannerwork \\
  -Dproject.settings=/tmp/empty.properties -Dsonar.scanner.skipJreProvisioning=true \\
  >/dev/null 2>&1 || exit 3
printf '%s report\\n' "$marker"
head -c 4096 /tmp/.scannerwork/report-task.txt
`;

async function privateDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  await chmod(path, 0o700);
}

async function readJson(path: string): Promise<unknown | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new SonarScanError("Scan state is unreadable");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new SonarScanError("Scan state is corrupt");
  }
}

async function present(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new SonarScanError("Scan state is unreadable");
  }
}

export function createSonarScanner(options: SonarScannerOptions): TargetScanner {
  if (typeof options !== "object" || options === null) {
    throw new SonarScanError("Scanner options are required");
  }
  const parsedProject = projectKey.safeParse(options.project);
  const parsedOrg = organization.safeParse(options.organization);
  const { stateDir, token, tree } = options;
  if (
    !parsedProject.success ||
    parsedProject.data === PRODUCT_PROJECT ||
    parsedProject.data.startsWith(`${PRODUCT_PROJECT}:`) ||
    !parsedOrg.success ||
    typeof token !== "string" ||
    token.trim() === "" ||
    /[\0\r\n]/.test(token) ||
    typeof stateDir !== "string" ||
    !isAbsolute(stateDir) ||
    /[\0,]/.test(stateDir) ||
    typeof tree !== "function"
  ) {
    throw new SonarScanError("No approved scanner configuration");
  }
  const project = parsedProject.data;
  const org = parsedOrg.data;
  const image = options.image ?? SCANNER_IMAGE;
  if (!/^[a-z0-9][a-z0-9./_-]*@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new SonarScanError("The scanner image must be pinned by digest");
  }
  const now = options.now ?? (() => new Date());
  const request = options.request ?? fetch;
  const scans = join(stateDir, "scans");
  let busy = false;

  function own(expected: Target, key?: string): Target {
    const parsed = target.safeParse(expected);
    if (
      !parsed.success ||
      parsed.data.project !== project ||
      parsed.data.base === parsed.data.candidate ||
      (key !== undefined && (!KEY.test(key) || key !== submissionKey(parsed.data)))
    ) {
      throw new SubmissionDenied();
    }
    return parsed.data;
  }

  let docker: Promise<{ client: Docker; imageId: string }> | undefined;
  const connect = () => {
    docker ??= (async () => {
      const client = await Docker.connect(
        options.docker ?? "docker",
        join(stateDir, "docker-config"),
      );
      return { client, imageId: await client.imageId(image) };
    })().catch((error: unknown) => {
      docker = undefined;
      throw error;
    });
    return docker;
  };

  /** Waits until the Compute Engine task finished successfully. Read only. */
  async function waitForTask(taskId: string, context: SubmissionContext): Promise<boolean> {
    const deadline = Math.min(context.deadlineMs, Date.now() + WAIT_TIMEOUT_MS);
    const stop = AbortSignal.any([
      context.signal,
      AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    ]);
    try {
      while (!stop.aborted) {
        const response = await request(`${HOST}/api/ce/task?id=${encodeURIComponent(taskId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          redirect: "error",
          signal: stop,
        });
        if (!response.ok) return false;
        const { task } = taskStatus.parse(await response.json());
        if (task.id !== taskId || task.componentKey !== project) return false;
        if (task.status === "SUCCESS") return true;
        if (task.status === "FAILED" || task.status === "CANCELED") return false;
        await sleep(POLL_MS, undefined, { signal: stop });
      }
    } catch {
      // Status text and service errors never cross this boundary.
    }
    return false;
  }

  /**
   * Prepares inputs, records intent, runs one analysis and records its receipt. Anything thrown
   * before the intent is saved means nothing was sent.
   */
  async function analyse(
    dir: string,
    kind: TreeKind,
    expected: Target,
    version: string,
    revision: string,
    context: SubmissionContext,
  ): Promise<string> {
    const input = join(dir, "input");
    await rm(input, { recursive: true, force: true });
    await mkdir(input, { recursive: true });
    // The container user reads the inputs; the private state directory above them stays closed.
    await chmod(input, 0o755);
    let intentSaved = false;
    try {
      const trees: TreeKind[] = kind === "base" ? ["base"] : ["base", "candidate"];
      for (const which of trees) {
        const file = join(input, `${which}.tar`);
        await tree(expected, which, file);
        await checkTreeTar(file);
        await chmod(file, 0o444);
      }
      const { client, imageId } = await connect();
      const remaining = context.deadlineMs - Date.now();
      context.signal.throwIfAborted();
      if (remaining < 60_000) throw new SubmissionDenied();
      const cache = join(stateDir, "sonar-cache");
      if (options.cache !== false) await privateDir(cache);
      const marker = randomBytes(16).toString("hex");
      const when = `${Math.floor(now().getTime() / 1000)} +0000`;

      await atomicWrite(
        join(dir, "intent.json"),
        JSON.stringify({ schemaVersion: 1, kind, version, startedAt: now().toISOString() }),
      );
      intentSaved = true;

      const result = await client.run({
        image: imageId,
        runId: "kab-toota-scan",
        caseId: version,
        limits: LIMITS,
        mount: { source: input, target: "/input" },
        ...(options.cache === false ? {} : { cache: { source: cache, target: "/cache" as const } }),
        network: true,
        // /work is the container's private, per-run tmpfs, like its /tmp.
        env: { SONAR_USER_HOME: options.cache === false ? "/work/.sonar" : "/cache" },
        secretEnv: { SONAR_TOKEN: token },
        script: SCRIPT,
        args: [marker, kind, project, org, version, revision, when],
        timeoutMs: Math.min(SCAN_TIMEOUT_MS, remaining),
        signal: context.signal,
      });
      if (result.exitCode !== 0 || result.outputTruncated) throw new SonarScanError(UNCERTAIN);
      const at = result.output.lastIndexOf(`${marker} report\n`);
      if (at < 0) throw new SonarScanError(UNCERTAIN);
      const report = result.output.slice(at + marker.length + 8);
      const match = /^ceTaskId=(.+)$/m.exec(report);
      const taskId = id.safeParse(match?.[1]?.trim());
      if (!taskId.success) throw new SonarScanError(UNCERTAIN);
      return taskId.data;
    } catch (error) {
      if (!intentSaved) {
        if (context.signal.aborted) throw error;
        throw new SubmissionDenied();
      }
      if (error instanceof SonarScanError) throw error;
      throw new SonarScanError(UNCERTAIN);
    } finally {
      await rm(input, { recursive: true, force: true });
    }
  }

  async function baseline(expected: Target, context: SubmissionContext): Promise<void> {
    const dir = join(scans, baselineKey(expected.project, expected.base));
    await privateDir(dir);
    const path = join(dir, "receipt.json");
    let saved = await readJson(path);
    if (saved === null) {
      // An earlier baseline upload may have happened. Never repeat it.
      if (await present(join(dir, "intent.json"))) throw new SubmissionDenied();
      const version = `base-${expected.base.slice(0, 12)}`;
      const taskId = await analyse(dir, "base", expected, version, expected.base, context);
      const record: BaselineReceipt = {
        project: expected.project,
        base: expected.base,
        version,
        taskId,
      };
      await atomicWrite(path, JSON.stringify(record));
      saved = record;
    }
    const checked = baselineReceipt.safeParse(saved);
    if (
      !checked.success ||
      checked.data.project !== expected.project ||
      checked.data.base !== expected.base
    ) {
      throw new SubmissionDenied();
    }
    if (!(await waitForTask(checked.data.taskId, context))) throw new SubmissionDenied();
  }

  return {
    async lookup(raw, key) {
      own(raw, key);
      const saved = await readJson(join(scans, key, "receipt.json"));
      if (saved === null) return null;
      const checked = receipt.safeParse(saved);
      if (!checked.success) throw new SonarScanError("Scan state is corrupt");
      // `createTargetSubmission` reports a receipt for other bytes as a conflict, never as absence.
      return checked.data;
    },

    async submit(raw, key, context) {
      const expected = own(raw, key);
      if (busy) throw new SubmissionDenied();
      busy = true;
      try {
        const dir = join(scans, key);
        await privateDir(dir);
        const path = join(dir, "receipt.json");
        const saved = await readJson(path);
        if (saved !== null) return receipt.parse(saved);
        if (await present(join(dir, "intent.json"))) throw new SonarScanError(UNCERTAIN);
        try {
          await baseline(expected, context);
        } catch (error) {
          // Only the baseline was (perhaps) sent; the candidate certainly was not.
          if (context.signal.aborted) throw error;
          throw new SubmissionDenied();
        }
        const version = `patch-${expected.candidate.slice(0, 12)}`;
        const taskId = await analyse(
          dir,
          "candidate",
          expected,
          version,
          expected.candidate,
          context,
        );
        const result: Receipt = { ...expected, taskId };
        await atomicWrite(path, JSON.stringify(result));
        return result;
      } finally {
        busy = false;
      }
    },
  };
}
