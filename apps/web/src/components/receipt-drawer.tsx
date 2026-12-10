import { Badge, DefinitionList, Drawer } from "@fleqi/ui";
import type { QueryReceipt } from "@fleqi/workspace/contract";

/**
 * Query-receipt drawer (rendering contract): query ID, mission/run, source and
 * as-of time, metric version, inputs and numerator/denominator where applicable.
 */
export function ReceiptDrawer({
  receipt,
  onClose
}: {
  receipt: QueryReceipt | null;
  onClose: () => void;
}) {
  return (
    <Drawer open={receipt !== null} title="Query receipt" onClose={onClose}>
      {receipt && (
        <div className="fq-stack">
          <div className="fq-row">
            {receipt.simulated && <Badge tone="sim">Simulated</Badge>}
            <Badge tone="info">Query</Badge>
          </div>
          <DefinitionList
            items={[
              { term: "Receipt", detail: <span className="fq-mono">{receipt.receiptId}</span> },
              { term: "Query ID", detail: <span className="fq-mono">{receipt.queryId}</span> },
              { term: "Subject", detail: receipt.subject },
              ...(receipt.missionId
                ? [{ term: "Mission", detail: <span className="fq-mono">{receipt.missionId}</span> }]
                : []),
              ...(receipt.runId ? [{ term: "Run", detail: <span className="fq-mono">{receipt.runId}</span> }] : []),
              { term: "Source / as-of", detail: receipt.sourceAsOf },
              { term: "Metric version", detail: receipt.metricVersion },
              ...(receipt.numerator !== undefined ? [{ term: "Numerator", detail: String(receipt.numerator) }] : []),
              ...(receipt.denominator !== undefined
                ? [{ term: "Denominator", detail: String(receipt.denominator) }]
                : []),
              {
                term: "Inputs",
                detail: (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {receipt.inputs.map((input) => (
                      <li key={input.name}>
                        <strong>{input.name}:</strong> {input.value}
                      </li>
                    ))}
                  </ul>
                )
              }
            ]}
          />
        </div>
      )}
    </Drawer>
  );
}
