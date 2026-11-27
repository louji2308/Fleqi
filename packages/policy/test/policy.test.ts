import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateContract, type ContractError } from "@fleqi/domain";
import {
  APPROVED_REVIEW_FIELDS,
  buildRefusalReceipt,
  canonicalJson,
  computeBindingHash,
  findSecretLeaks,
  inspectReviewerInput,
  MaskedReadinessReceiptSchema,
  PROHIBITED_REVIEW_KEYS,
  RefusalReceiptSchema,
  REVIEWER_VISIBLE_FIELDS,
  reviewerBoundPayload,
  validateReadinessReceipt,
  verifyBindingHash,
  type ApprovedReviewPayload
} from "../src/index.js";

const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function readJson(relative: string): unknown {
  return JSON.parse(readFileSync(join(fixtureRoot, relative), "utf8")) as unknown;
}

function issuePaths(error: ContractError): string[] {
  return (error.issues ?? []).map((issue) => issue.path);
}

function payloadFromFixture(relative: string): ApprovedReviewPayload {
  const raw = readJson(relative) as Record<string, unknown>;
  const { binding_hash: _ignored, ...rest } = raw;
  return rest as unknown as ApprovedReviewPayload;
}

describe("binding hash (TD-1-07)", () => {
  it("hashes the approved fields deterministically regardless of key order", () => {
    const payload = payloadFromFixture("binding/valid.review-payload.json");
    const reordered = {
      policy_ref: payload.policy_ref,
      evidence_refs: payload.evidence_refs,
      claim_refs: payload.claim_refs,
      footer: payload.footer,
      body: payload.body,
      subject: payload.subject,
      recipient_alias: payload.recipient_alias,
      mission_id: payload.mission_id,
      draft_id: payload.draft_id
    } as ApprovedReviewPayload;

    expect(computeBindingHash(payload)).toBe(computeBindingHash(reordered));
    expect(computeBindingHash(payload)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("accepts the matching hash and refuses a mutated approved field", () => {
    const payload = payloadFromFixture("binding/valid.review-payload.json");
    const hash = computeBindingHash(payload);

    const accepted = verifyBindingHash(payload, hash);
    expect(accepted.ok).toBe(true);

    const mutated = payloadFromFixture("binding/invalid.review-payload-mutated.json");
    const rejected = verifyBindingHash(mutated, hash);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("E_STALE_DATA");
      expect(rejected.error.retryable).toBe(false);
      expect(issuePaths(rejected.error)).toContain("binding_hash");
    }
  });

  it("keeps prohibited fields out of the approved field list", () => {
    for (const key of PROHIBITED_REVIEW_KEYS) {
      expect(APPROVED_REVIEW_FIELDS as readonly string[]).not.toContain(key);
    }
    expect(REVIEWER_VISIBLE_FIELDS).toEqual([...APPROVED_REVIEW_FIELDS]);
  });
});

describe("restricted reviewer input (TD-1-07)", () => {
  it("accepts the valid reviewer payload and rejects prohibited keys by name", () => {
    const accepted = inspectReviewerInput(readJson("review/valid.reviewer-input.json"));
    expect(accepted.ok).toBe(true);

    const rejected = inspectReviewerInput(readJson("review/invalid.reviewer-prohibited-input.json"));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("E_POLICY_BLOCK");
      expect(issuePaths(rejected.error)).toContain("writer_reasoning");
      expect(issuePaths(rejected.error)).toContain("draft_history");
    }
  });

  it("rejects an unknown key that is not on the approved list", () => {
    const raw = readJson("review/valid.reviewer-input.json") as Record<string, unknown>;
    const result = inspectReviewerInput({ ...raw, internal_note: "not allowed" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("E_VALIDATION");
    }
  });

  it("binds the reviewer payload with a hash over the approved fields", () => {
    const payload = payloadFromFixture("binding/valid.review-payload.json");
    const bound = reviewerBoundPayload(payload);
    expect(bound.binding_hash).toBe(computeBindingHash(payload));
  });
});

describe("refusal and masked readiness receipts (TD-1-07)", () => {
  it("turns a typed error into a redacted refusal receipt", () => {
    const payload = payloadFromFixture("binding/valid.review-payload.json");
    const error: ContractError = {
      code: "E_STALE_DATA",
      what_failed: "binding hash mismatch",
      retryable: false,
      what_was_protected: "the approved content",
      action: "refresh_data",
      reference_id: payload.draft_id
    };
    const receipt = buildRefusalReceipt(error, "2026-01-01T00:00:00.000Z", computeBindingHash(payload));
    const parsed = validateContract(RefusalReceiptSchema, receipt);
    expect(parsed.ok).toBe(true);
    expect(receipt.redacted).toBe(true);
    expect(receipt.kind).toBe("policy");
  });

  it("parses the masked readiness fixture and refuses a receipt that leaks a secret", () => {
    const accepted = validateReadinessReceipt(readJson("receipt/valid.readiness-masked.json"));
    expect(accepted.ok).toBe(true);
    expect(MaskedReadinessReceiptSchema).toBeDefined();

    const rejected = validateReadinessReceipt(readJson("receipt/invalid.readiness-leaks-secret.json"));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("E_POLICY_BLOCK");
      const paths = issuePaths(rejected.error);
      expect(paths).toContain("checks[0].masked_ref");
      expect(paths).toContain("checks[1].masked_ref");
    }
  });

  it("finds secret-shaped values at any depth", () => {
    const leaks = findSecretLeaks({
      nested: { list: ["Bearer abcdefghijklmnop", "plain"] },
      email: "someone@example.com"
    });
    expect(leaks.map((leak) => leak.name)).toContain("bearer_token");
    expect(leaks.map((leak) => leak.name)).toContain("email_address");
  });

  it("serialises canonical JSON with sorted keys", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
});
