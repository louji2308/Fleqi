import { createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { RunTokenClaimsSchema, type RunTokenClaims } from "@fleqi/domain";
import type { RunToken } from "@fleqi/worker";
import { stable } from "./errors.js";

/**
 * EdDSA/Ed25519 run tokens (ARCH 6.3). The gateway receives public keys only,
 * resolved by `kid`; private keys stay with the Workflow Engine signing seam
 * and are never read from or written to the repository. `signRunToken` is
 * exported for that seam and for local contract fixtures only.
 */
export type TokenPublicKey = string | KeyObject;
export type TokenKeys = Readonly<Record<string, TokenPublicKey>>;

const b64url = (input: Buffer | string): string => Buffer.from(input).toString("base64url");
const signedData = (kid: string, body: string): Buffer => Buffer.from(`${kid}.${body}`, "utf8");

/** Mint a token whose `kid` names the injected Ed25519 key. Local/probe use only. */
export function signRunToken(claims: RunTokenClaims, privateKey: KeyObject | string): RunToken {
  const body = b64url(stable(claims));
  const signature = sign(null, signedData(claims.kid, body), privateKey).toString("base64url");
  return { value: `${claims.kid}.${body}.${signature}`, claims };
}

export type VerifyResult = { ok: true; claims: RunTokenClaims } | { ok: false; reason: string };

/**
 * Verify signature, key id, claim shape, expiry and agreement with the decoded
 * claims carried beside the token. The returned claims come from the signed
 * body, never from the caller-supplied `claims` field.
 */
export function verifyRunToken(token: RunToken, keys: TokenKeys, now: Date): VerifyResult {
  const parts = token.value.split(".");
  if (parts.length !== 3) return { ok: false, reason: "token is not kid.body.signature" };
  const [kid, body, signature] = parts as [string, string, string];
  const rawKey = keys[kid];
  if (rawKey === undefined) return { ok: false, reason: "unknown key id" };

  let publicKey: KeyObject;
  let supplied: Buffer;
  try {
    publicKey = typeof rawKey === "string" ? createPublicKey(rawKey) : rawKey;
    supplied = Buffer.from(signature, "base64url");
  } catch {
    return { ok: false, reason: "malformed key or signature" };
  }
  if (!verify(null, signedData(kid, body), publicKey, supplied)) return { ok: false, reason: "bad signature" };

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed claim body" };
  }
  const parsed = RunTokenClaimsSchema.safeParse(decoded);
  if (!parsed.success) return { ok: false, reason: "claims do not match the frozen schema" };
  if (parsed.data.kid !== kid) return { ok: false, reason: "signed key id disagrees with claims" };
  if (parsed.data.exp <= Math.floor(now.getTime() / 1000)) return { ok: false, reason: "token expired" };
  if (stable(parsed.data) !== stable(token.claims)) return { ok: false, reason: "decoded claims disagree with the token body" };
  return { ok: true, claims: parsed.data };
}
