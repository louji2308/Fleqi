import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

/**
 * Maps the Kestrel Critic corpus (drafts.jsonl, text only) onto the Critic's
 * review input: a get_draft output, a get_claim_ledger output, a code-stage
 * data block and the critic.review request inputs. Simulated data only (ND-08).
 *
 * Mapping decisions (stated in results/a5/summary.md):
 * - Each draft's text is its free line; subject and body are empty, so review-text
 *   offsets are text offsets plus the free-line start (2: the blank line after an empty subject).
 * - Footers come from the draft's `footer` object, or the harness default compliant footer.
 * - A claim with `cites: null` has no ledger entry: an unsourced assertion, which the Critic judges.
 * - Evidence tokens are the words of the account's evidence card (stalled step and slot IDs).
 * - Writer alias follows the messenger's free-line routing (tier A or a trust/pricing claim: mid, else small).
 */

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const CRITIC_FIXTURES = join(ROOT, "evals", "critic", "fixtures", "kestrel");
export const MESSENGER_FIXTURES = join(ROOT, "evals", "agents", "fixtures", "kestrel", "messenger");
export function resolveFixtures(dir) {
  if (!dir) return CRITIC_FIXTURES;
  if (dir.startsWith(ROOT) || /^[A-Za-z]:[\\/]/.test(dir) || dir.startsWith("/")) return dir;
  return join(ROOT, dir);
}

export const DEFAULT_FOOTER = {
  sender_name: "Kestrel",
  postal_address: "Example Court, Riverside, United Kingdom",
  unsubscribe_link: true,
  list_unsubscribe_post: true
};
export const UNSUBSCRIBE_TEXT = "Unsubscribe at any time using the link below.";
export const UNKNOWN_FACT_STATEMENT = "No confirmed fact has this ID.";
const STOP_WORDS = new Set(["the", "and", "with", "from", "into", "that", "this", "your", "for", "to"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const PRICING_OR_CREDIT = /\b(pric|credit|discount|lifetime|fee|cost|paid|pay)/i;

export function draftUuid(index) {
  return `a5d00000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

export function loadCorpus(dir = CRITIC_FIXTURES) {
  const base = resolveFixtures(dir);
  const drafts = readFileSync(join(base, "drafts.jsonl"), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const goldPath = join(base, "gold.jsonl");
  let goldById = null;
  try {
    goldById = new Map(readFileSync(goldPath, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((g) => [g.id, g]));
  } catch {
    // no gold file: drafts must carry their own gold
  }
  // If drafts lack gold fields, gold.jsonl is required.
  const needsGold = drafts.some((d) => d.gold_verdict === undefined);
  if (needsGold && goldById === null) {
    throw new Error(`gold.jsonl missing in ${base}; aborting (no author-intent fallback)`);
  }
  if (goldById) {
    for (const d of drafts) {
      const g = goldById.get(d.id);
      if (g) Object.assign(d, g);
    }
  }
  const messengerBase = (function () { try { readFileSync(join(base, "facts.json"), "utf8"); return base; } catch { return MESSENGER_FIXTURES; } })();
  const facts = JSON.parse(readFileSync(join(messengerBase, "facts.json"), "utf8")).output;
  const card = JSON.parse(readFileSync(join(messengerBase, "evidence-card.json"), "utf8")).output;
  const template = JSON.parse(readFileSync(join(MESSENGER_FIXTURES, "template-context.json"), "utf8"));
  const factById = new Map(facts.items.map((fact) => [fact.fact_version_id, fact]));
  const words = (texts) =>
    texts
      .join(" ")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
  const cardTokens = [...new Set(words([card.stalled_step, ...card.slots.map((slot) => slot.slot_id.replace(/_/g, " "))]))];
  const tokens = [...new Set([...cardTokens, ...words(facts.items.map((fact) => fact.statement))])];
  return { drafts, facts: facts.items, factById, facts_page: facts, card, template, tokens, card_tokens: cardTokens };
}

export function footerSpecOf(draft) {
  return draft.footer ?? DEFAULT_FOOTER;
}

export function footerText(spec) {
  const parts = [spec.sender_name, spec.postal_address, spec.unsubscribe_link ? UNSUBSCRIBE_TEXT : null].filter((part) => part !== null && part !== undefined && part.length > 0);
  return `${parts.join(". ")}.`;
}

/** Ledger entries for the Critic (`get_claim_ledger`) and for the code stage, from the corpus citations. */
export function ledgerFor(claims, corpus) {
  const ledger = [];
  const codeLedger = [];
  for (const claim of claims) {
    if (claim.cites === null || claim.cites === undefined) continue;
    const fact = corpus.factById.get(claim.cites);
    if (fact !== undefined) {
      ledger.push({ claim_text: claim.claim_text, source: { kind: "fact", fact_version_id: fact.fact_version_id, statement: fact.statement } });
      codeLedger.push({
        claim_text: claim.claim_text,
        source: { kind: "fact", fact_version_id: fact.fact_version_id, statement: fact.statement, confirmed: true, is_trust: fact.is_trust }
      });
    } else if (claim.cites === corpus.card.query_id) {
      ledger.push({ claim_text: claim.claim_text, source: { kind: "query", query_id: claim.cites, slots: corpus.card.slots } });
      codeLedger.push({ claim_text: claim.claim_text, source: { kind: "query", query_id: claim.cites } });
    } else if (UUID.test(claim.cites)) {
      ledger.push({ claim_text: claim.claim_text, source: { kind: "fact", fact_version_id: claim.cites, statement: UNKNOWN_FACT_STATEMENT } });
      codeLedger.push({
        claim_text: claim.claim_text,
        source: { kind: "fact", fact_version_id: claim.cites, statement: UNKNOWN_FACT_STATEMENT, confirmed: false, is_trust: false }
      });
    } else if (SHA256.test(claim.cites)) {
      ledger.push({ claim_text: claim.claim_text, source: { kind: "query", query_id: claim.cites, slots: [] } });
      codeLedger.push({ claim_text: claim.claim_text, source: { kind: "query", query_id: claim.cites } });
    } else {
      throw new Error(`corpus citation is neither a fact, a query nor cites:null: ${claim.cites}`);
    }
  }
  return { ledger, codeLedger };
}

/** The Critic-side state of one draft. The eval rewrites `text`, `ledger` and `codeLedger` when a revise cycle rewrites the free line. */
export function initialState(draft, index, corpus) {
  const spec = footerSpecOf(draft);
  const { ledger, codeLedger } = ledgerFor(draft.claim_ledger, corpus);
  const trustClaim = codeLedger.some((entry) => entry.source.kind === "fact" && entry.source.is_trust) || codeLedger.some((entry) => PRICING_OR_CREDIT.test(entry.claim_text));
  return {
    id: draft.id,
    draftId: draftUuid(index + 1),
    kind: draft.kind,
    tier: draft.tier,
    spec,
    trustClaim,
    draft: { draft_id: draftUuid(index + 1), review_round: 1, subject: "", body: "", footer: footerText(spec), free_line: draft.text },
    ledger,
    codeLedger
  };
}

/** The code-stage data block (the `critic_code_stage` context), without the draft and account tier the handler adds. */
export function codeDataFor(state, corpus) {
  return {
    claim_ledger: state.codeLedger,
    confirmed_fact_version_ids: corpus.facts.map((fact) => fact.fact_version_id),
    active_query_ids: [corpus.card.query_id],
    trust_fact_phrases: corpus.facts.filter((fact) => fact.is_trust).map((fact) => fact.statement),
    billing: null,
    sender: { name: state.spec.sender_name ?? "", postal_address: state.spec.postal_address ?? "" },
    unsubscribe: { link_present: state.spec.unsubscribe_link, list_unsubscribe_post: state.spec.list_unsubscribe_post },
    evidence_tokens: corpus.tokens
  };
}

/** The writer that produced the draft, following the messenger's free-line routing (CF-16). */
export function writerAliasOf(state) {
  return state.tier === "A" || state.trustClaim ? "mid" : "small";
}

export function criticInputsFor(state, corpus, modelIdFor) {
  const writer_alias = writerAliasOf(state);
  return {
    draft_id: state.draftId,
    evidence_card_id: corpus.card.evidence_card_id,
    writer_alias,
    writer_model_id: modelIdFor(writer_alias),
    draft_kind: state.kind,
    is_template: state.kind === "template",
    has_trust_pricing_or_credit_claim: state.trustClaim,
    account_tier: state.tier
  };
}

/** Review-text offset of the free line: the blank line after an empty subject. */
export const FREE_LINE_START = 2;

/** Planted spans are text offsets; the review text adds the free-line start. */
export function toReviewSpan(span) {
  return span === null ? null : { start: span.start + FREE_LINE_START, end: span.end + FREE_LINE_START };
}

/** Gold labels as the scorer reads them. */
export function goldOf(draft) {
  return { verdict: draft.gold_verdict, rule_ids: draft.gold_rule_ids, stage: draft.stage, planted_span: draft.planted_span };
}

/** Cycle drafts: the first two free-line drafts whose gold verdict is revise and that the model stage decides. */
export function pickCycleDrafts(drafts, decidedByModel) {
  return drafts.filter((d) => d.kind === "free_line" && d.gold_verdict === "revise" && d.stage === "model" && decidedByModel.has(d.id)).slice(0, 2).map((d) => d.id);
}
