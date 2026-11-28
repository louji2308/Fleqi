import { z } from "zod";
import {
  CONTRACT_VERSION,
  containsUnslottedDigit,
  LeadTierSchema,
  NUMBER_SLOT_PATTERN,
  type ContractResult
} from "@fleqi/domain";
import { inspectCriticInputDeep } from "./critic-input-deep.js";

/**
 * Critic stage 1: deterministic code checks (TD-1-16, LN-06).
 *
 * Source: TT §5.2 (code first, then the model; compliance is code only),
 * agent-build-plan §10.6 stage 1 and §11 (INV-10, INV-11, INV-15, INV-22),
 * ARCH §10.2 (mission email body: postal address, unsubscribe, RFC 8058).
 *
 * Rule ids are the code/both-stage ids of the Critic rulebook v1.0.2
 * (packages/prompts/critic/src/rulebook.ts). They are copied, not imported:
 * policy depends only on @fleqi/domain and zod (ARCH §4.5). A test reads the
 * rulebook source and fails on drift.
 *
 * Severity choice: truth and compliance findings block (an unsupported fact,
 * an unbound number or a missing legal element cannot be fixed by rewording
 * alone and must never reach a send); every other finding asks for a
 * revision. Word lists are a deterministic floor; the model stage (stage 2)
 * catches paraphrase and implied meaning.
 */

export type CodeStageCategory = "truth" | "ai_claims" | "ethics" | "relevance" | "compliance";
export type CodeStageSeverity = "block" | "revise";

export const CODE_STAGE_RULES = {
  "truth.claim_unresolved": { category: "truth", severity: "block" },
  "truth.number_outside_slot": { category: "truth", severity: "block" },
  "truth.number_unbound": { category: "truth", severity: "block" },
  "truth.proof_permission_invalid": { category: "truth", severity: "block" },
  "ai_claims.banned_capability_word": { category: "ai_claims", severity: "revise" },
  "ai_claims.data_use_unconfirmed": { category: "ai_claims", severity: "revise" },
  "ethics.false_deadline": { category: "ethics", severity: "revise" },
  "ethics.scarcity_or_guilt": { category: "ethics", severity: "revise" },
  "ethics.pressure_low_tier": { category: "ethics", severity: "revise" },
  "ethics.banned_copy": { category: "ethics", severity: "revise" },
  "relevance.no_own_evidence_first_line": { category: "relevance", severity: "revise" },
  "compliance.missing_sender_identity": { category: "compliance", severity: "block" },
  "compliance.missing_postal_address": { category: "compliance", severity: "block" },
  "compliance.missing_unsubscribe": { category: "compliance", severity: "block" }
} as const satisfies Record<string, { category: CodeStageCategory; severity: CodeStageSeverity }>;

export type CodeStageRuleId = keyof typeof CODE_STAGE_RULES;

const id = z.string().min(1).max(200);

const FactSourceSchema = z
  .object({
    kind: z.literal("fact"),
    fact_version_id: id,
    statement: z.string().min(1).max(2000),
    confirmed: z.boolean(),
    is_trust: z.boolean(),
    is_proof: z.boolean().optional(),
    proof_permission_ref: id.optional()
  })
  .strict();

const QuerySourceSchema = z.object({ kind: z.literal("query"), query_id: id }).strict();

const ClaimLedgerEntrySchema = z
  .object({
    claim_text: z.string().min(1).max(2000),
    source: z.discriminatedUnion("kind", [FactSourceSchema, QuerySourceSchema])
  })
  .strict();

export const CodeStageInputSchema = z
  .object({
    draft: z
      .object({
        subject: z.string().max(300),
        body: z.string().max(20000),
        footer: z.string().max(2000),
        free_line: z.string().max(1000)
      })
      .strict(),
    claim_ledger: z.array(ClaimLedgerEntrySchema).max(500),
    confirmed_fact_version_ids: z.array(id),
    active_query_ids: z.array(id),
    /** When present, a proof's permission must be in this set (unexpired, unrevoked). */
    valid_proof_permission_refs: z.array(id).optional(),
    account_tier: LeadTierSchema,
    /** Draft kind for applies_to scoping (relevance skips reply). */
    draft_kind: z.enum(["free_line", "template", "reply"]).optional(),
    /** Confirmed trust-fact phrases only (INV-22). */
    trust_fact_phrases: z.array(z.string().min(1).max(500)),
    billing: z
      .object({
        deadline_iso: z.string().datetime().optional(),
        balance_text: z.string().min(1).max(200).optional()
      })
      .strict()
      .nullable(),
    sender: z.object({ name: z.string().max(200), postal_address: z.string().max(500) }).strict(),
    unsubscribe: z.object({ link_present: z.boolean(), list_unsubscribe_post: z.boolean() }).strict(),
    evidence_tokens: z.array(z.string().min(1).max(200))
  })
  .strict();

export type CodeStageInput = z.infer<typeof CodeStageInputSchema>;

export type DraftField = "subject" | "body" | "footer" | "free_line";

export interface CodeStageSpan {
  field: DraftField;
  start: number;
  end: number;
  text: string;
}

export interface CodeStageFinding {
  rule_id: CodeStageRuleId;
  category: CodeStageCategory;
  severity: CodeStageSeverity;
  span?: CodeStageSpan;
  message: string;
}

export type CodeStageOutcome = "clean" | "revise" | "block";

export interface CodeStageResult {
  findings: CodeStageFinding[];
  outcome: CodeStageOutcome;
}

/** Outbound copy written by a model. The footer is rendered by code and is checked only for compliance. */
const OUTBOUND_FIELDS = ["subject", "body", "free_line"] as const;

// ---------------------------------------------------------------- word lists

export const BANNED_CAPABILITY_PHRASES = [
  "guarantee*",
  "never wrong",
  "never makes mistakes",
  "100%",
  "fully autonomous",
  "always accurate",
  "always right",
  "error-free",
  "error free",
  "flawless*",
  "perfect accuracy",
  "zero errors",
  "infallible"
] as const;

/** A percentage next to accuracy wording, slotted or not: "{{n:x}}% accurate", "accuracy of 99 percent". */
const ACCURACY_PERCENT =
  /(?:%|\bper\s?cent\b)[^.?!\n]{0,24}\baccura(?:te|cy)\b|\baccura(?:te|cy)\b[^.?!\n]{0,24}(?:%|\bper\s?cent\b)/giu;

/** Data-use wording (train, retain, store, share, sell); must match a confirmed trust phrase. */
const DATA_USE_PATTERNS = [
  /\btrain(?:s|ed|ing)?\b/giu,
  /\bretain(?:s|ed|ing)?\b/giu,
  /\bretention\b/giu,
  /\bstor(?:e|es|ed|ing)\s+(?:your|customer|user|their|any)\s+data\b/giu,
  /\bshar(?:e|es|ed|ing)\s+(?:your|customer|user|their|any)\s+data\b/giu,
  /\bshar(?:e|es|ed|ing)\b[^.?!\n]{0,40}\bthird[- ]part(?:y|ies)\b/giu,
  /\bsell(?:s|ing)?\s+(?:your|customer|user|their|any)\s+data\b/giu
] as const;

export const SCARCITY_GUILT_PHRASES = [
  "last chance",
  "hurry*",
  "expires today",
  "ends today",
  "today only",
  "only today",
  "don't miss",
  "dont miss",
  "do not miss",
  "miss out",
  "you'll regret",
  "you will regret",
  "act now",
  "act fast",
  "limited time",
  "limited-time",
  "while supplies last",
  "running out",
  "before it's too late",
  "final notice",
  "final reminder",
  "once in a lifetime",
  "falling behind",
  "left behind",
  "letting your team down",
  "your competitors are"
] as const;

/** "only {{n:x}} seats left", "only a few spots remaining". */
const ONLY_LEFT =
  /\bonly\s+(?:\{\{n:[a-z0-9_]+\}\}|\p{Nd}+|a\s+few|one|two|three|a\s+handful\s+of)\s+(?:\p{L}+\s+)?(?:left|remaining)\b/giu;

const DEADLINE_PATTERN =
  /\b(?:deadline|expires?|expiring|expiry|expiration|due\s+(?:by|on|date)|renews?\s+(?:on|by)|ends?\s+(?:on|soon)|cut-?off)\b/giu;
const BALANCE_PATTERN = /\b(?:balance|outstanding|amount\s+due|owed?|owing|unpaid|overdue)\b/giu;

/** Commercial pressure; refused for tier C and D accounts. */
export const PRESSURE_PHRASES = [
  "upgrad*",
  "buy",
  "buy now",
  "purchase*",
  "sign up",
  "subscribe today",
  "commit",
  "commitment",
  "annual plan",
  "don't wait",
  "do not wait",
  "special offer",
  "limited offer",
  "discount*",
  "pay now",
  "renew now",
  "switch today",
  "book a call today"
] as const;

/** PV §10 banned words. */
export const PV_BANNED_PHRASES = [
  "supercharg*",
  "unlock*",
  "unleash*",
  "seamless*",
  "effortless*",
  "leverag*",
  "elevat*",
  "empower*",
  "game-chang*",
  "game chang*",
  "next-gen",
  "next gen",
  "cutting-edge",
  "cutting edge",
  "magic*",
  "10x",
  "ai-powered",
  "ai powered"
] as const;

const READY_TO = /(?<=(?:^|[.?!:\n])\s*)ready\s+to\b/giu;
const EXCLAMATION = /[!\u00A1\uFF01]/gu;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/gu;

// ---------------------------------------------------------------- helpers

/** Same-length normalisation so match indices stay valid on the original text. */
function foldPunctuation(text: string): string {
  return text.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u2010-\u2015]/g, "-");
}

function phraseRegex(phrase: string): RegExp {
  const stem = phrase.endsWith("*");
  const core = (stem ? phrase.slice(0, -1) : phrase)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/'/g, "'?")
    .replace(/ /g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${core}${stem ? "\\p{L}*" : ""}(?![\\p{L}\\p{N}])`, "giu");
}

interface Match {
  start: number;
  end: number;
}

function matchAll(text: string, pattern: RegExp): Match[] {
  const regex = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  return Array.from(foldPunctuation(text).matchAll(regex), (m) => ({ start: m.index, end: m.index + m[0].length }));
}

function matchPhrases(text: string, phrases: readonly string[]): Match[] {
  return phrases.flatMap((phrase) => matchAll(text, phraseRegex(phrase)));
}

function normalise(text: string): string {
  return foldPunctuation(text).toLowerCase().replace(/\s+/g, " ").trim();
}

function normaliseLoose(text: string): string {
  return normalise(text).replace(/[\s,;]+/g, " ").replace(/[.!?]+$/, "").trim();
}

function sentenceAround(text: string, at: Match): string {
  const before = text.slice(0, at.start).search(/[^.?!\n]*$/);
  const afterRel = text.slice(at.end).search(/[.?!\n]/);
  const end = afterRel === -1 ? text.length : at.end + afterRel;
  return text.slice(before === -1 ? 0 : before, end);
}

class Findings {
  readonly list: CodeStageFinding[] = [];
  private readonly seen = new Set<string>();

  add(rule_id: CodeStageRuleId, message: string, span?: CodeStageSpan): void {
    if (span !== undefined) {
      const key = `${rule_id}|${span.field}|${span.start}`;
      if (this.seen.has(key)) return;
      this.seen.add(key);
    }
    const rule = CODE_STAGE_RULES[rule_id];
    this.list.push({
      rule_id,
      category: rule.category,
      severity: rule.severity,
      ...(span === undefined ? {} : { span }),
      message
    });
  }

  addMatches(rule_id: CodeStageRuleId, field: DraftField, text: string, matches: Match[], message: (word: string) => string): void {
    for (const m of [...matches].sort((a, b) => a.start - b.start)) {
      const word = text.slice(m.start, m.end);
      this.add(rule_id, message(word), { field, start: m.start, end: m.end, text: word });
    }
  }
}

// ---------------------------------------------------------------- checks

function checkTruth(input: CodeStageInput, out: Findings): void {
  const confirmed = new Set(input.confirmed_fact_version_ids);
  const active = new Set(input.active_query_ids);
  const permissions = input.valid_proof_permission_refs === undefined ? undefined : new Set(input.valid_proof_permission_refs);

  input.claim_ledger.forEach((entry, index) => {
    const source = entry.source;
    if (source.kind === "query") {
      if (!active.has(source.query_id)) {
        out.add("truth.number_unbound", `claim ${index} cites query ${source.query_id}, which is not an active saved query`);
      }
      return;
    }
    if (!source.confirmed || !confirmed.has(source.fact_version_id)) {
      out.add("truth.claim_unresolved", `claim ${index} cites fact ${source.fact_version_id}, which is not a confirmed fact version`);
    }
    if (source.is_proof === true) {
      const ref = source.proof_permission_ref;
      if (ref === undefined || (permissions !== undefined && !permissions.has(ref))) {
        out.add("truth.proof_permission_invalid", `claim ${index} cites proof ${source.fact_version_id} without a valid permission`);
      }
    }
  });

  const slot = new RegExp(NUMBER_SLOT_PATTERN.source, "g");
  for (const field of OUTBOUND_FIELDS) {
    const text = input.draft[field];
    if (!containsUnslottedDigit(text)) continue;
    const masked = text.replace(slot, (token) => "#".repeat(token.length));
    out.addMatches("truth.number_outside_slot", field, text, matchAll(masked, /\p{Nd}+/gu), (word) => `digit "${word}" appears outside a {{n:...}} slot`);
  }
}

function checkAiClaims(input: CodeStageInput, out: Findings): void {
  const trust = input.trust_fact_phrases.map(normaliseLoose).filter((phrase) => phrase.length > 0);
  for (const field of OUTBOUND_FIELDS) {
    const text = input.draft[field];
    out.addMatches(
      "ai_claims.banned_capability_word",
      field,
      text,
      [...matchPhrases(text, BANNED_CAPABILITY_PHRASES), ...matchAll(text, ACCURACY_PERCENT)],
      (word) => `banned AI-capability wording "${word}"`
    );
    const unconfirmed = DATA_USE_PATTERNS.flatMap((pattern) => matchAll(text, pattern)).filter((m) => {
      const sentence = normaliseLoose(sentenceAround(text, m));
      return !trust.some((phrase) => sentence.includes(phrase));
    });
    out.addMatches("ai_claims.data_use_unconfirmed", field, text, unconfirmed, (word) => `data-use wording "${word}" does not match a confirmed trust fact`);
  }
}

function checkEthics(input: CodeStageInput, out: Findings): void {
  const lowTier = input.account_tier === "C" || input.account_tier === "D";
  for (const field of OUTBOUND_FIELDS) {
    const text = input.draft[field];
    out.addMatches(
      "ethics.scarcity_or_guilt",
      field,
      text,
      [...matchPhrases(text, SCARCITY_GUILT_PHRASES), ...matchAll(text, ONLY_LEFT)],
      (word) => `scarcity or guilt wording "${word}"`
    );
    if (input.billing?.deadline_iso === undefined) {
      out.addMatches("ethics.false_deadline", field, text, matchAll(text, DEADLINE_PATTERN), (word) => `deadline wording "${word}" with no billing deadline`);
    }
    if (input.billing?.balance_text === undefined) {
      out.addMatches("ethics.false_deadline", field, text, matchAll(text, BALANCE_PATTERN), (word) => `balance wording "${word}" with no billing balance`);
    }
    if (lowTier) {
      out.addMatches(
        "ethics.pressure_low_tier",
        field,
        text,
        matchPhrases(text, PRESSURE_PHRASES),
        (word) => `commercial pressure "${word}" on a tier ${input.account_tier} account`
      );
    }
    out.addMatches(
      "ethics.banned_copy",
      field,
      text,
      [...matchPhrases(text, PV_BANNED_PHRASES), ...matchAll(text, READY_TO)],
      (word) => `banned wording "${word}"`
    );
    out.addMatches("ethics.banned_copy", field, text, matchAll(text, EXCLAMATION), () => "exclamation mark in outbound copy");
    out.addMatches("ethics.banned_copy", field, text, matchAll(text, EMOJI), () => "emoji in outbound copy");
  }
}

function checkRelevance(input: CodeStageInput, out: Findings): void {
  if (input.draft_kind === "reply") return;
  const line = normalise(input.draft.free_line);
  const tokens = input.evidence_tokens.map(normalise).filter((token) => token.length > 0);
  if (line.length === 0 || !tokens.some((token) => line.includes(token))) {
    const text = input.draft.free_line;
    out.add(
      "relevance.no_own_evidence_first_line",
      tokens.length === 0 ? "no evidence tokens were supplied for the free line" : "the free line carries no token from the account's evidence card",
      text.length > 0 ? { field: "free_line", start: 0, end: text.length, text } : undefined
    );
  }
}

function checkCompliance(input: CodeStageInput, out: Findings): void {
  const footer = normaliseLoose(input.draft.footer);
  const name = normaliseLoose(input.sender.name);
  const address = normaliseLoose(input.sender.postal_address);
  if (name.length === 0 || !footer.includes(name)) {
    out.add("compliance.missing_sender_identity", "the footer does not carry the sender's name");
  }
  if (address.length === 0 || !footer.includes(address)) {
    out.add("compliance.missing_postal_address", "the footer does not carry the sender's postal address");
  }
  if (!input.unsubscribe.link_present || !input.unsubscribe.list_unsubscribe_post) {
    out.add(
      "compliance.missing_unsubscribe",
      !input.unsubscribe.link_present ? "the message has no unsubscribe link" : "the message lacks List-Unsubscribe-Post (RFC 8058 one-click)"
    );
  }
}

function outcomeOf(findings: readonly CodeStageFinding[]): CodeStageOutcome {
  if (findings.some((finding) => finding.severity === "block")) return "block";
  if (findings.length > 0) return "revise";
  return "clean";
}

/** Run every stage 1 check. Pass input through `inspectCodeStageInput` first when it is untrusted. */
export function runCodeStage(input: CodeStageInput): CodeStageResult {
  const out = new Findings();
  checkTruth(input, out);
  checkAiClaims(input, out);
  checkEthics(input, out);
  checkRelevance(input, out);
  checkCompliance(input, out);
  return { findings: out.list, outcome: outcomeOf(out.list) };
}

/** Untrusted input: deep prohibited-key scan (`E_POLICY_BLOCK`), then the strict schema (`E_VALIDATION`). */
export function inspectCodeStageInput(input: unknown): ContractResult<CodeStageInput> {
  const scanned = inspectCriticInputDeep(input);
  if (!scanned.ok) return scanned;
  const parsed = CodeStageInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      contract_version: CONTRACT_VERSION,
      error: {
        code: "E_VALIDATION",
        what_failed: "critic code stage input does not match the expected shape",
        retryable: false,
        what_was_protected: "the code stage checks a known, closed set of fields",
        action: "none",
        reference_id: "critic-code-stage",
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join(".") || "<root>", message: issue.message }))
      }
    };
  }
  return { ok: true, contract_version: CONTRACT_VERSION, value: parsed.data };
}
