import { z } from "zod";

/**
 * Draft contract packet version.
 *
 * Bump this (and CONTRACT_FAMILIES where needed) for any shared-shape change
 * after freeze, per AGENTS.md LN-08. Consumers must record the version they
 * compiled against.
 */
export const CONTRACT_VERSION = "0.2.0" as const;

export const ContractVersionSchema = z.literal(CONTRACT_VERSION);
export type ContractVersion = z.infer<typeof ContractVersionSchema>;

/**
 * The contract families in this packet (eight from v0.1.1, five agent-layer
 * families added in v0.2.0), with the source sections
 * each one follows. This array is the single machine-readable source list;
 * `fixtures/packet.json` and README-CONTRACTS.md reference it instead of
 * copying the sections.
 */
export const CONTRACT_FAMILIES = [
  {
    id: "event",
    sources: ["ARCH Â§12.6", "ARCH Â§13.2", "TT Â§8"]
  },
  {
    id: "run-tool-grant",
    sources: ["ARCH Â§6.1", "ARCH Â§6.3", "ARCH Â§6.4", "ARCH Â§8.4", "ARCH Â§16.6"]
  },
  {
    id: "seed",
    sources: ["ARCH Â§8.8", "implementation-plan WV-0", "workflow-and-ui-demo SD-02"]
  },
  {
    id: "result-error",
    sources: ["ARCH Â§6.3", "ARCH Â§7.7", "ARCH Â§13.4"]
  },
  {
    id: "receipt",
    sources: ["ARCH Â§8.8", "ARCH Â§13.9", "workflow-and-ui-demo receipt rules"]
  },
  {
    id: "evidence",
    sources: ["implementation-plan EX-01", "workflow-and-ui-demo SD-04", "AGENTS.md DOD-08"]
  },
  {
    id: "environment",
    sources: ["ARCH Â§5.5", "implementation-plan Infrastructure and profile"]
  },
  {
    id: "reset",
    sources: ["ARCH Â§8.11", "implementation-plan EX-01", "TODO TD-1-08"]
  },
  {
    id: "tools",
    sources: ["ARCH A4.3", "ARCH A6.3", "ARCH A6.4", "ARCH A8.4", "ARCH A16.6", "OF A3", "agent-build-plan A7"]
  },
  {
    id: "llm",
    sources: ["ARCH A6.7", "ARCH A8.7", "agent-build-plan A7", "agent-build-plan A16"]
  },
  {
    id: "verdict",
    sources: ["ARCH A6.7", "ARCH A8.7", "agent-build-plan A10.6", "INV-15"]
  },
  {
    id: "slots",
    sources: ["ARCH A6.6", "INV-11", "AD-25"]
  },
  {
    id: "agent-enums",
    sources: ["OF A7", "OF A4", "agent-build-plan A7"]
  }
] as const;

/** Machine-readable description of the packet a consumer opens. */
export const CONTRACT_PACKET = {
  contract_version: CONTRACT_VERSION,
  item: "TD-1-02",
  status: "draft",
  fixture_root: "fixtures",
  sources_of_truth: "packages/domain/src/version.ts#CONTRACT_FAMILIES",
  families: CONTRACT_FAMILIES
} as const;
