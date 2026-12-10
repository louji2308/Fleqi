import { dryRunPort, type SenderPort } from "./port.js";
import { sesPortFromEnv } from "./ses.js";

/**
 * Sender configuration from the environment.
 *
 * The default is a dry run: the exact MIME is archived and marked with a local
 * id, and no external message leaves the machine. A live SES send requires all
 * three explicit settings below, so it cannot happen by accident:
 *
 *   FLEQI_SEND_MODE=ses
 *   FLEQI_ALLOW_LIVE_SEND=1
 *   FLEQI_FROM_ADDRESS=<verified address>
 *   FLEQI_SEND_ALLOWLIST=<comma-separated verified test recipients>
 *
 * Credentials come from AWS_REGION / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
 * (and AWS_SESSION_TOKEN) in the environment, never from the repository.
 */

export type SenderConfig = {
  port: SenderPort;
  fromAddress: string;
  allowRecipients: string[] | undefined;
  live: boolean;
};

export function configureSender(env: NodeJS.ProcessEnv):
  | { ok: true; config: SenderConfig }
  | { ok: false; error: string } {
  const mode = (env["FLEQI_SEND_MODE"] ?? "dry-run").toLowerCase();
  const fromAddress = (env["FLEQI_FROM_ADDRESS"] ?? "no-reply@fleqi.local").trim();

  if (mode === "dry-run") {
    return { ok: true, config: { port: dryRunPort(), fromAddress, allowRecipients: undefined, live: false } };
  }
  if (mode !== "ses") return { ok: false, error: `Unknown FLEQI_SEND_MODE "${mode}" (use dry-run or ses).` };

  if (env["FLEQI_ALLOW_LIVE_SEND"] !== "1") {
    return {
      ok: false,
      error: "Live sending needs FLEQI_ALLOW_LIVE_SEND=1 (explicit authorisation) in addition to FLEQI_SEND_MODE=ses."
    };
  }
  const allowRecipients = (env["FLEQI_SEND_ALLOWLIST"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);
  if (allowRecipients.length === 0) {
    return { ok: false, error: "Live sending needs FLEQI_SEND_ALLOWLIST with verified test recipients." };
  }
  if (!fromAddress.includes("@") || fromAddress.endsWith("@fleqi.local")) {
    return { ok: false, error: "Live sending needs FLEQI_FROM_ADDRESS set to a verified sender address." };
  }
  const ses = sesPortFromEnv(env);
  if ("error" in ses) return { ok: false, error: ses.error };
  return { ok: true, config: { port: ses.port, fromAddress, allowRecipients, live: true } };
}
