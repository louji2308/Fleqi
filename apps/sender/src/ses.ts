import { createHash, createHmac } from "node:crypto";
import type { Delivery, OutboundMessage, SenderPort } from "./port.js";

/**
 * Amazon SES v2 sender over HTTPS with SigV4, using node:crypto only.
 *
 * Credentials come from the environment (or the documented external file),
 * never from the repository. Constructing the port performs no network call;
 * `send` is the only external action and callers gate it behind explicit
 * authorisation (`FLEQI_SEND_MODE=ses` plus an allow-listed recipient).
 */

export type SesConfig = {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
};

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const hmac = (key: Buffer | string, value: string) => createHmac("sha256", key).update(value).digest();

function signingKey(secret: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), "aws4_request");
}

export function sesPort(config: SesConfig): SenderPort {
  const host = `email.${config.region}.amazonaws.com`;
  const path = "/v2/email/outbound-emails";

  return {
    provider: "ses-v2",
    async send(message: OutboundMessage): Promise<Delivery> {
      const body = JSON.stringify({
        FromEmailAddress: message.from,
        Destination: { ToAddresses: [message.to] },
        Content: { Raw: { Data: Buffer.from(message.mime, "utf8").toString("base64") } }
      });
      const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
      const dateStamp = amzDate.slice(0, 8);
      const payloadHash = sha256(body);

      const headers: Record<string, string> = {
        "content-type": "application/json",
        host,
        "x-amz-date": amzDate,
        ...(config.sessionToken ? { "x-amz-security-token": config.sessionToken } : {})
      };
      const signedHeaders = Object.keys(headers).sort().join(";");
      const canonicalHeaders = Object.keys(headers)
        .sort()
        .map((name) => `${name}:${headers[name]!.trim()}\n`)
        .join("");
      const canonicalRequest = [
        "POST",
        path,
        "",
        canonicalHeaders,
        signedHeaders,
        payloadHash
      ].join("\n");
      const scope = `${dateStamp}/${config.region}/ses/aws4_request`;
      const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
      const signature = hmac(signingKey(config.secretAccessKey, dateStamp, config.region, "ses"), stringToSign).toString("hex");

      const response = await fetch(`https://${host}${path}`, {
        method: "POST",
        headers: {
          ...headers,
          authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
        },
        body
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`SES refused the message (${response.status}): ${text.slice(0, 500)}`);
      }
      const payload = JSON.parse(text) as { MessageId?: string };
      if (!payload.MessageId) throw new Error("SES accepted the request without a MessageId.");
      return { provider: "ses-v2", providerMessageId: payload.MessageId };
    }
  };
}

/** Build the SES port from the environment, or explain what is missing. */
export function sesPortFromEnv(env: NodeJS.ProcessEnv): { port: SenderPort } | { error: string } {
  const region = env["AWS_REGION"] ?? env["AWS_DEFAULT_REGION"] ?? "";
  const accessKeyId = env["AWS_ACCESS_KEY_ID"] ?? "";
  const secretAccessKey = env["AWS_SECRET_ACCESS_KEY"] ?? "";
  const missing = [
    ...(region ? [] : ["AWS_REGION"]),
    ...(accessKeyId ? [] : ["AWS_ACCESS_KEY_ID"]),
    ...(secretAccessKey ? [] : ["AWS_SECRET_ACCESS_KEY"])
  ];
  if (missing.length > 0) return { error: `SES is not configured: missing ${missing.join(", ")}` };
  return {
    port: sesPort({
      region,
      accessKeyId,
      secretAccessKey,
      sessionToken: env["AWS_SESSION_TOKEN"]
    })
  };
}
