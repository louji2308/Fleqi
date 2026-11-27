import type { EvidenceMode } from "@fleqi/domain";

/**
 * Mode labels (TD-1-09, LN-07).
 *
 * Exact strings from workflow-and-ui-demo SD-04: "Simulated data", "Live call",
 * "Recorded fallback" and "Static fallback". A simulated number also carries the
 * shorter "Simulated" badge. The demo must keep these at normal playback size
 * and must never present a recorded run as a live call.
 */

export const MODE_LABELS: Record<EvidenceMode, string> = {
  simulated: "Simulated data",
  live: "Live call",
  recorded_fallback: "Recorded fallback",
  static_fallback: "Static fallback"
};

/** Badge shown beside each sample-derived number (SD-04). */
export const SIMULATED_VALUE_BADGE = "Simulated";

/** Wording for a time-advanced outcome (SD-04). */
export const SIMULATED_WINDOW_LABEL = "Simulated outcome window";

/** A captured live call shown in a video (SD-04). */
export const RECORDED_RUN_LABEL = "Recorded run";

export function labelForMode(mode: EvidenceMode): string {
  return MODE_LABELS[mode];
}

/** True when a value must also carry the short "Simulated" badge. */
export function needsSimulatedBadge(mode: EvidenceMode): boolean {
  return mode === "simulated";
}
