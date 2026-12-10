import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * One-command local run: build the server packages, then start API, worker and
 * SPA together with prefixed output. Ctrl+C stops all three.
 *
 *   pnpm dev
 *
 * The database defaults to apps/api/data/workspace.db (WAL). Provider
 * credentials, when an adapter needs them, live outside the repo and are read
 * from the environment or `remaining.md`'s documented locations.
 */

const root = resolve(import.meta.dirname, "..");
const env = { ...process.env };
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

/** Windows needs cmd.exe to run pnpm.cmd; avoids spawn's shell deprecation warning. */
function pnpmInvocation(args) {
  if (process.platform !== "win32") return { command: pnpm, args };
  return { command: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", pnpm, ...args] };
}

const buildCall = pnpmInvocation([
  "exec",
  "turbo",
  "run",
  "build",
  "--filter=@fleqi/api",
  "--filter=@fleqi/worker"
]);
const build = spawnSync(buildCall.command, buildCall.args, {
  cwd: root,
  stdio: "inherit",
  env
});
if (build.status !== 0) {
  console.error("[dev] build failed; not starting");
  process.exit(build.status ?? 1);
}

const children = [];
let stopping = false;

function start(name, command, args) {
  const child = spawn(command, args, {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const prefix = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += String(chunk);
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) console.log(prefix + line);
    });
  }
  child.on("exit", (code) => {
    if (stopping) return;
    console.log(`${prefix}exited with code ${code}`);
    if (name === "api" || name === "web") stop(code ?? 1);
  });
  children.push({ name, child });
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { child } of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGTERM");
    }
  }
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

console.log("[dev] starting api :4000, worker, web :5173");
start("api", process.execPath, ["apps/api/dist/server.js"]);
start("worker", process.execPath, ["apps/worker/dist/jobs/main.js"]);
const web = pnpmInvocation(["--filter", "@fleqi/web", "dev"]);
start("web", web.command, web.args);
