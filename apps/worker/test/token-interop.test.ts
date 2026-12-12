import { describe, expect, it } from "vitest";
import { verifyRunToken } from "@fleqi/tool-gateway";
import { createLocalRunKeys, mintRunToken } from "../src/jobs/agent-ports.js";

/**
 * The local workflow-engine issuer lives in the worker package and the verifier
 * in the gateway. This test proves the two sides agree on the wire format
 * instead of trusting a duplicated constant. It lives here because only the
 * deployable depends on both packages.
 */

const NOW = new Date("2026-12-11T10:00:00.000Z");
const RUN = "66666666-6666-4666-8666-666666666666";
const WS = "55555555-5555-4555-8555-555555555555";

function token() {
  const keys = createLocalRunKeys();
  const minted = mintRunToken(
    {
      sub: RUN as never,
      workspace_id: WS as never,
      agent: "buyer_brain",
      tool_allowlist: ["read_usage_summary"],
      write_scopes: [],
      jti: "jti-1",
      exp: Math.floor(NOW.getTime() / 1000) + 3600
    },
    keys
  );
  return { keys, minted };
}

describe("run token interop", () => {
  it("verifies a token minted by the worker's local issuer", () => {
    const { keys, minted } = token();
    const verified = verifyRunToken(minted, { [keys.kid]: keys.publicKey }, NOW);
    if (!verified.ok) throw new Error(`verify failed: ${verified.reason}`);
    expect(verified.ok).toBe(true);
    expect(verified.claims.agent).toBe("buyer_brain");
  });

  it("rejects tampered claims and an expired token", () => {
    const { keys, minted } = token();
    const tampered = { ...minted, claims: { ...minted.claims, agent: "critic" as const } };
    expect(verifyRunToken(tampered, { [keys.kid]: keys.publicKey }, NOW).ok).toBe(false);
    const later = new Date(NOW.getTime() + 2 * 3600 * 1000);
    expect(verifyRunToken(minted, { [keys.kid]: keys.publicKey }, later).ok).toBe(false);
  });
});
