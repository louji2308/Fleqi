import { createHash } from "node:crypto";

/**
 * Deterministic identifiers and hashing.
 *
 * Receipts and query ids are content-addressed so they are stable across
 * restarts and can be replayed by a judge. UUIDs are derived from a SHA-256 of
 * the same content, so a receipt id is auditable rather than random.
 */

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** Deterministic RFC-4122-shaped id (version 4 / variant 8) from a digest. */
export function uuidFromHex(hex: string): string {
  const h = hex.length >= 32 ? hex : sha256Hex(hex);
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    `4${h.slice(13, 16)}`,
    `8${h.slice(17, 20)}`,
    h.slice(20, 32)
  ].join("-");
}

/** Stable JSON: object keys sorted, arrays preserved. Used for hashing only. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
  return `{${entries.join(",")}}`;
}

export function contentId(prefix: string, value: unknown): string {
  return `${prefix}_${sha256Hex(canonicalJson(value)).slice(0, 24)}`;
}
