import { resolve } from "node:path";

/**
 * Environment validation for the API.
 *
 * Configuration is read once, validated, and either returned or rejected with
 * every problem listed. Secrets are never part of this config: provider
 * credentials live outside the repository (see `remaining.md`) and are read by
 * the adapter that uses them.
 */

export type ApiConfig = {
  port: number;
  databasePath: string;
  origins: string[];
  secureCookies: boolean;
  heartbeatMs: number;
};

export class ConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

function url(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function readApiConfig(env: NodeJS.ProcessEnv, cwd = process.cwd()): ApiConfig {
  const problems: string[] = [];

  // Render and other hosts inject a generic PORT; FLEQI_PORT wins when both are set.
  const portRaw = env["FLEQI_PORT"] ?? env["PORT"] ?? "4000";
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push(`FLEQI_PORT must be an integer 1-65535 (got "${portRaw}")`);
  }

  const databasePath = resolve(cwd, env["FLEQI_DB_PATH"] ?? "apps/api/data/workspace.db");
  if (databasePath.trim().length === 0) problems.push("FLEQI_DB_PATH must not be empty");

  const origins = (env["FLEQI_ORIGIN"] ?? "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  for (const origin of origins) {
    if (!url(origin)) problems.push(`FLEQI_ORIGIN entry "${origin}" is not an http(s) origin`);
  }

  const secureRaw = (env["FLEQI_SECURE_COOKIES"] ?? "0").toLowerCase();
  if (!["0", "1", "false", "true"].includes(secureRaw)) {
    problems.push(`FLEQI_SECURE_COOKIES must be 0/1 or false/true (got "${secureRaw}")`);
  }

  const heartbeatRaw = env["FLEQI_SSE_HEARTBEAT_MS"] ?? "15000";
  const heartbeatMs = Number(heartbeatRaw);
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 0) {
    problems.push(`FLEQI_SSE_HEARTBEAT_MS must be a non-negative integer (got "${heartbeatRaw}")`);
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    port,
    databasePath,
    origins,
    secureCookies: secureRaw === "1" || secureRaw === "true",
    heartbeatMs
  };
}
