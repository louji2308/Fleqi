import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./primitives";

/**
 * Focus helpers shared by the drawer and the confirm sheet.
 *
 * Rendering contract (workflow-and-ui-demo): all drawers close with Escape and
 * restore focus; confirm sheets trap focus and Cancel precedes the destructive
 * choice. AC-12 requires these to work with the keyboard alone.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  // No visibility filtering here: the selector already excludes disabled and
  // negative-tabindex controls, and jsdom (used by the tests) has no layout, so
  // an offsetParent check would drop every element there.
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

function useRestoreFocus(active: boolean) {
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) return;
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previous.current?.focus();
    };
  }, [active]);
}

function useEscape(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onEscape();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, onEscape]);
}

export function Drawer({
  open,
  title,
  onClose,
  children,
  footer
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useRestoreFocus(open);
  useEscape(open, onClose);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const first = panel ? focusables(panel)[0] : null;
    (first ?? panel)?.focus();
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="fq-scrim" onClick={onClose} data-testid="drawer-scrim">
      <div
        ref={panelRef}
        className="fq-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="fq-drawer__head">
          <h2 className="fq-drawer__title" id={titleId}>
            {title}
          </h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </header>
        <div className="fq-drawer__body">{children}</div>
        {footer && (
          <footer className="fq-drawer__head" style={{ borderTop: "1px solid var(--fq-border)", borderBottom: 0 }}>
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmSheet({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  destructive = false,
  confirmDisabled = false
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
  confirmDisabled?: boolean;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  useRestoreFocus(open);
  useEscape(open, onCancel);

  useEffect(() => {
    if (!open) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const list = focusables(sheet);
    const cancel = sheet.querySelector<HTMLElement>("[data-cancel]");
    (cancel ?? list[0] ?? sheet).focus();
  }, [open]);

  if (!open) return null;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const list = focusables(sheet);
    if (list.length === 0) return;
    const first = list[0]!;
    const last = list[list.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <>
      <div className="fq-scrim" onClick={onCancel} data-testid="sheet-scrim" />
      <div
        ref={sheetRef}
        className="fq-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 className="fq-sheet__title" id={titleId}>
          {title}
        </h2>
        {children}
        <div className="fq-sheet__actions">
          <Button data-cancel onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? "danger" : "primary"} onClick={onConfirm} disabled={confirmDisabled}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </>,
    document.body
  );
}
