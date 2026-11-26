import { z } from "zod";

/**
 * Draft contract packet version.
 *
 * Bump this (and CONTRACT_FAMILIES where needed) for any shared-shape change
 * after freeze, per AGENTS.md LN-08. Consumers must record the version they
 * compiled against.
 */
export const CONTRACT_VERSION = "0.1.1" as const;

export const ContractVersionSchema = z.literal(CONTRACT_VERSION);
export type ContractVersion = z.infer<typeof ContractVersionSchema>;

/**
 * The eight contract families in this draft packet, with the source sections
 * each one follows. This array is the single machine-readable source list;
 * `fixtures/packet.json` and README-CONTRACTS.md reference it instead of
 * copying the sections.
 */
export const CONTRACT_FAMILIES = [
  {
    id: "event",
    sources: ["ARCH §12.6", "ARCH §13.2", "TT §8"]
  },
  {
    id: "run-tool-grant",
    sources: ["ARCH §6.1", "ARCH §6.3", "ARCH §6.4", "ARCH §8.4", "ARCH §16.6"]
  },
  {
    id: "seed",
    sources: ["ARCH §8.8", "implementation-plan WV-0", "workflow-and-ui-demo SD-02"]
  },
  {
    id: "result-error",
    sources: ["ARCH §6.3", "ARCH §7.7", "ARCH §13.4"]
  },
  {
    id: "receipt",
    sources: ["ARCH §8.8", "ARCH §13.9", "workflow-and-ui-demo receipt rules"]
  },
  {
    id: "evidence",
    sources: ["implementation-plan EX-01", "workflow-and-ui-demo SD-04", "AGENTS.md DOD-08"]
  },
  {
    id: "environment",
    sources: ["ARCH §5.5", "implementation-plan Infrastructure and profile"]
  },
  {
    id: "reset",
    sources: ["ARCH §8.11", "implementation-plan EX-01", "TODO TD-1-08"]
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
