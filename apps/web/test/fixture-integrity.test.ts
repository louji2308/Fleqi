import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { kestrelFixture, type WorkspaceFixture } from "../src/data/fixture";

/**
 * Deterministic JSON (sorted object keys) so the manifest digest does not
 * depend on property order. The digest covers the fixture with manifest.sha256
 * blanked, because a digest cannot contain itself.
 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function fixtureDigest(fixture: WorkspaceFixture): string {
  const withoutDigest = { ...fixture, manifest: { ...fixture.manifest, sha256: "" } };
  return createHash("sha256").update(canonical(withoutDigest)).digest("hex");
}

describe("Kestrel sample fixture manifest", () => {
  it("is versioned, frozen at a clock and labelled simulated", () => {
    expect(kestrelFixture.manifest.fixtureId).toBe("SD-02-kestrel-v1");
    expect(kestrelFixture.manifest.isSimulated).toBe(true);
    expect(kestrelFixture.manifest.asOf).toMatch(/Z$/);
    expect(kestrelFixture.manifest.rngSeed.length).toBeGreaterThan(0);
  });

  it("matches its recorded digest", () => {
    expect(fixtureDigest(kestrelFixture)).toBe(kestrelFixture.manifest.sha256);
  });

  it("never carries a holdout identity or a real recipient address", () => {
    const json = JSON.stringify(kestrelFixture);
    expect(json).not.toMatch(/holdout[^"]*@/i);
    // Only reserved example domains are used for aliases.
    const addresses = json.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
    for (const address of addresses) {
      expect(address.endsWith(".example") || address.endsWith("kestrel.example")).toBe(true);
    }
  });
});
