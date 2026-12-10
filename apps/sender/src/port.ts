import { sha256Hex } from "@fleqi/workspace";

/**
 * Delivery port. The sender builds and archives the message; a port only
 * performs the transport. That keeps the dry-run, SES and future SMTP
 * implementations interchangeable and testable without a network.
 */

export type Delivery = { provider: string; providerMessageId: string };

export type OutboundMessage = { mime: string; from: string; to: string };

export interface SenderPort {
  readonly provider: string;
  send(message: OutboundMessage): Promise<Delivery>;
}

/** Default port: no external effect, a deterministic local id. */
export function dryRunPort(): SenderPort {
  return {
    provider: "dry-run",
    async send(message) {
      return {
        provider: "dry-run",
        providerMessageId: `dry-${sha256Hex(message.mime).slice(0, 16)}`
      };
    }
  };
}
