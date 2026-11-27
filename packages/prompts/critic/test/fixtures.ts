import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

/** Synthetic test fixtures only; no real account, recipient or model output. */
export function loadFixture(relative: string): unknown {
  return JSON.parse(readFileSync(join(fixtureRoot, relative), "utf8")) as unknown;
}
