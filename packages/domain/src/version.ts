import { z } from "zod";

/**
 * Draft contract packet version.
 *
 * Bump this (and CONTRACT_FAMILIES where needed) for any shared-shape change
 * after freeze, per AGENTS.md LN-08. Consumers must record the version they
 * compiled against.
 */
export const CONTRACT_VERSION = "0.1.0" as const;

export const ContractVersionSchema = z.literal(CONTRACT_VERSION);
export type ContractVersion = z.infer<typeof ContractVersionSchema>;

/**
 * The eight contract families in this draft packet, with the source sections
 * each one follows. Names and field shapes are derived from the governing
 * documents; they are not product behaviour.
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
    sources: ["implementation-plan WV-0 clock and seed jobs", "workflow-and-ui-demo SD-02", "ARCH §8.8"]
  },
  {
    id: "result-error",
    sources: ["ARCH §13.4", "ARCH §7.7", "ARCH §6.3"]
  },
  {
    id: "receipt",
    sources: ["ARCH §13.9", "ARCH §8.8", "workflow-and-ui-demo receipt rules"]
  },
  {
    id: "evidence",
    sources: ["implementation-plan EX-01 evidence fields", "workflow-and-ui-demo SD-04", "AGENTS.md DOD-08"]
  },
  {
    id: "environment",
    sources: ["implementation-plan Infrastructure and profile", "ARCH §5.5"]
  },
  {
    id: "reset",
    sources: ["TODO TD-1-08", "implementation-plan EX-01", "ARCH §8.11"]
  }
] as const;

/** Machine-readable description of the packet a consumer opens. */
export const CONTRACT_PACKET = {
  contract_version: CONTRACT_VERSION,
  item: "TD-1-02",
  status: "draft",
  fixture_root: "fixtures",
  families: CONTRACT_FAMILIES
} as const;
