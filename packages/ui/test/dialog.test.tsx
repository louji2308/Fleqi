import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmSheet, Drawer } from "../src/dialog";
import { MetricValue, SimulatedHeader } from "../src/index";

function DrawerHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open receipt
      </button>
      <Drawer open={open} title="Query receipt" onClose={() => setOpen(false)}>
        <p>Query ID q-activation-v1</p>
        <button type="button">Copy query ID</button>
      </Drawer>
    </>
  );
}

function SheetHost({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open sheet
      </button>
      <ConfirmSheet
        open={open}
        title="Confirm this exact email"
        confirmLabel="Confirm send"
        destructive
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
        onCancel={() => setOpen(false)}
      >
        <p>Recipient: founder@example.test</p>
      </ConfirmSheet>
    </>
  );
}

describe("Drawer", () => {
  it("moves focus in, closes with Escape and restores focus to the opener", async () => {
    const user = userEvent.setup();
    render(<DrawerHost />);
    const opener = screen.getByRole("button", { name: "Open receipt" });

    await user.click(opener);
    expect(screen.getByRole("dialog", { name: "Query receipt" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe("ConfirmSheet", () => {
  it("traps focus and orders Cancel before the destructive action", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<SheetHost onConfirm={onConfirm} />);
    const opener = screen.getByRole("button", { name: "Open sheet" });

    await user.click(opener);
    const sheet = screen.getByRole("alertdialog", { name: "Confirm this exact email" });
    const buttons = within(sheet).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Cancel", "Confirm send"]);
    expect(buttons[0]).toHaveFocus();

    // Shift+Tab from the first control wraps to the last.
    await user.tab({ shift: true });
    expect(buttons[1]).toHaveFocus();

    // Tab from the last control wraps back to the first.
    await user.tab();
    expect(buttons[0]).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe("simulated labelling", () => {
  it("shows the persistent header plus a badge next to every sample value", () => {
    render(
      <>
        <SimulatedHeader />
        <MetricValue label="Eligible trials" value="800" simulated />
      </>
    );
    expect(screen.getByRole("note")).toHaveTextContent(/Simulated data/);
    expect(screen.getAllByTestId("simulated-badge")).toHaveLength(2);
  });

  it("makes the metric value keyboard-focusable and opens its receipt", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<MetricValue label="Activated" value="168" simulated onOpenReceipt={onOpen} />);
    const value = screen.getByRole("button", { name: /Activated: 168.*Open query receipt/ });
    value.focus();
    expect(value).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Open query receipt" })).toBeInTheDocument();
  });
});
