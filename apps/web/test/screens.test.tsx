import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { WorkspaceProvider } from "../src/data/workspace";
import { Check3Screen } from "../src/screens/check3";
import { FindingsScreen } from "../src/screens/findings";
import { KnowledgeScreen } from "../src/screens/knowledge";
import { LeadsScreen } from "../src/screens/leads";
import { MissionsScreen } from "../src/screens/missions";
import { ResultsScreen } from "../src/screens/results";
import { SettingsScreen } from "../src/screens/settings";
import { SetupScreen } from "../src/screens/setup";
import { TodayScreen } from "../src/screens/today";
import { createHarness } from "./harness";

/**
 * Screens run against the real store through the real command layer. The
 * provider gets a harness client and the seeded read model; no fetch happens
 * and no expectation depends on a typed fixture value.
 */
function renderScreen(ui: ReactElement) {
  const harness = createHarness();
  return render(
    <WorkspaceProvider client={harness.client} initialView={harness.view}>
      {ui}
    </WorkspaceProvider>
  );
}

const screens: Array<[string, ReactElement]> = [
  ["Today", <TodayScreen />],
  ["Setup", <SetupScreen />],
  ["Knowledge", <KnowledgeScreen />],
  ["Findings", <FindingsScreen />],
  ["Missions", <MissionsScreen />],
  ["Leads", <LeadsScreen />],
  ["Check 3", <Check3Screen />],
  ["Settings", <SettingsScreen />],
  ["Results", <ResultsScreen />]
];

describe("every screen", () => {
  it.each(screens)("%s carries the persistent Simulated header", (_name, ui) => {
    renderScreen(ui);
    expect(screen.getByRole("note")).toHaveTextContent(/Simulated data/);
  });
});

describe("SC-02 Setup", () => {
  it("reads the seeded sources from the store and names the weakest against the gate", () => {
    renderScreen(<SetupScreen />);
    expect(screen.getAllByText(/Product usage events/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Weakest source/).length).toBeGreaterThan(0);
    expect(screen.getByText(/above the/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset workspace" })).toBeEnabled();
  });
});

describe("SC-03 Knowledge", () => {
  it("blocks the baseline until every fact is decided, then freezes it", async () => {
    const user = userEvent.setup();
    renderScreen(<KnowledgeScreen />);
    const freeze = screen.getByRole("button", { name: "Freeze baseline and run diagnosis" });
    expect(freeze).toBeDisabled();

    const confirms = screen.getAllByRole("button", { name: "Confirm" });
    await user.click(confirms[0]!);
    expect(freeze).toBeDisabled();
    await user.click(screen.getAllByRole("button", { name: "Confirm" })[1]!);
    expect(freeze).toBeEnabled();

    await user.click(freeze);
    expect(screen.getByText(/Baseline frozen/)).toBeInTheDocument();
  });
});

describe("SC-04 Findings", () => {
  it("shows the derived rate and opens the query receipt with numerator and denominator", async () => {
    const user = userEvent.setup();
    renderScreen(<FindingsScreen />);
    expect(screen.getByRole("button", { name: /Activation rate: 21\.0%/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Activation rate: 21\.0%/ }));
    const drawer = screen.getByRole("dialog", { name: "Query receipt" });
    expect(within(drawer).getByText("Numerator")).toBeInTheDocument();
    expect(within(drawer).getByText("168")).toBeInTheDocument();
    expect(within(drawer).getByText("800")).toBeInTheDocument();
  });
});

describe("SC-05 Missions", () => {
  it("requires a reason to decline and records the refusal state", async () => {
    const user = userEvent.setup();
    renderScreen(<MissionsScreen />);
    const decline = screen.getByRole("button", { name: "Decline" });
    expect(decline).toBeDisabled();
    await user.type(screen.getByLabelText(/record why/), "Forecast lift is below what this segment can detect.");
    expect(decline).toBeEnabled();
    await user.click(decline);
    expect(screen.getByText(/No drafts were created/)).toBeInTheDocument();
  });

  it("opens the mission activity trace as a drawer, not a tab", async () => {
    const user = userEvent.setup();
    renderScreen(<MissionsScreen />);
    expect(screen.queryByRole("tab", { name: /Agents/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mission activity" }));
    expect(screen.getByRole("dialog", { name: "Mission activity" })).toBeInTheDocument();
  });
});

describe("SC-06 Leads", () => {
  it("withholds the split until the proposed mission is confirmed", () => {
    renderScreen(<LeadsScreen />);
    expect(screen.getByText("No experiment split yet")).toBeInTheDocument();
    expect(screen.getByText(/Confirmation creates the immutable holdout/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the mission" })).toBeInTheDocument();
  });
});

describe("SC-08 Check 3", () => {
  it("binds the confirmation sheet to the exact email and cancels with Escape", async () => {
    const user = userEvent.setup();
    renderScreen(<Check3Screen />);
    await user.click(screen.getByRole("button", { name: "Confirm this exact email" }));
    const sheet = screen.getByRole("alertdialog", { name: "Confirm this exact email" });
    expect(within(sheet).getByText(/2026-12-07T09:00:00/)).toBeInTheDocument();
    expect(within(sheet).getByText((content) => /^[0-9a-f]{64}$/.test(content))).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("revokes the queued intent without sending, then authorises a separate second intent", async () => {
    const user = userEvent.setup();
    renderScreen(<Check3Screen />);
    await user.click(screen.getByRole("button", { name: "Undo this queued intent" }));
    expect(screen.getByText(/Revoked • nothing sent/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorise the second intact intent" }));
    expect(screen.getByText(/Provider accepted is not delivery/)).toBeInTheDocument();
  });
});

describe("SC-09 Settings", () => {
  it("never renders a selectable Autopilot control", () => {
    renderScreen(<SettingsScreen />);
    expect(screen.queryByText(/autopilot/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /autopilot/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /autopilot/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Autonomy cannot be raised/)).toBeInTheDocument();
  });
});

describe("SC-10 Results", () => {
  it("shows both arms, the derived interval and the separate observed count", async () => {
    const user = userEvent.setup();
    renderScreen(<ResultsScreen />);
    expect(screen.getByText("control")).toBeInTheDocument();
    expect(screen.getByText("treatment")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /95% interval: -7 → \+19/ })).toBeInTheDocument();
    expect(screen.getByText(/compatible with no gain/)).toBeInTheDocument();
    expect(screen.getByText(/never added to the/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "How we count" }));
    expect(screen.getByText(/stays in its original group/)).toBeInTheDocument();
  });
});
