import { readFileSync } from "node:fs";

/**
 * The `SONAR_TOKEN` value from dotenv text, or undefined. Other keys are ignored; one pair of
 * surrounding double quotes is removed. The value is never logged or echoed.
 */
export function parseEnvToken(text: string): string | undefined {
  let found: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?SONAR_TOKEN\s*=(.*)$/.exec(raw);
    if (!match) continue;
    let value = match[1].trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    found = value;
  }
  return found ? found : undefined;
}

/** From the environment first, else the git-ignored `.env` file. Undefined when neither has one. */
export function loadSonarToken(
  env: NodeJS.ProcessEnv = process.env,
  file = ".env",
): string | undefined {
  const direct = env.SONAR_TOKEN?.trim();
  if (direct) return direct;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  const token = parseEnvToken(text);
  return token && !/[\0\r\n]/.test(token) && token.trim() === token ? token : undefined;
}
