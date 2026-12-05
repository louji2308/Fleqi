import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

type Tone = "neutral" | "sim" | "ok" | "warn" | "danger" | "info";

function toneClass(tone: Tone): string {
  return tone === "neutral" ? "fq-badge" : `fq-badge fq-badge--${tone}`;
}

export function Badge({
  tone = "neutral",
  children,
  ...rest
}: { tone?: Tone; children: ReactNode } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={toneClass(tone)} {...rest}>
      {children}
    </span>
  );
}

/**
 * Persistent "+ per-value" simulated labels (INV-29, SD-04, rendering contract).
 * Every sample-derived value renders one of these next to it.
 */
export function SimulatedBadge() {
  return (
    <span className="fq-badge fq-badge--sim" data-testid="simulated-badge">
      Simulated
    </span>
  );
}

export function SimulatedHeader({ children }: { children?: ReactNode }) {
  return (
    <div className="fq-sim-header" role="note">
      <SimulatedBadge />
      <span>
        {children ??
          "Simulated data: Kestrel and Priya are fictional, and every number comes from the versioned sample fixture. No customer data is shown."}
      </span>
    </div>
  );
}

type ButtonVariant = "default" | "primary" | "danger" | "ghost" | "link";

export function Button({
  variant = "default",
  className,
  ...rest
}: { variant?: ButtonVariant } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = [
    variant === "default" ? "fq-btn" : `fq-btn fq-btn--${variant}`,
    className ?? ""
  ]
    .join(" ")
    .trim();
  return <button type="button" className={cls} {...rest} />;
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  ...rest
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section className="fq-card" {...rest}>
      {(title || actions) && (
        <header className="fq-card__header">
          <div>
            {title && <h2 className="fq-card__title">{title}</h2>}
            {subtitle && <p className="fq-card__subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="fq-row">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Callout({
  tone = "neutral",
  children
}: {
  tone?: "neutral" | "ok" | "warn" | "danger" | "sim";
  children: ReactNode;
}) {
  const cls = tone === "neutral" ? "fq-callout" : `fq-callout fq-callout--${tone}`;
  return <div className={cls}>{children}</div>;
}

/** "Never turn missing data into zero" (rendering contract). */
export function EvidenceUnavailable({ what }: { what: string }) {
  return (
    <span className="fq-small" data-testid="evidence-unavailable">
      Evidence unavailable: {what}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="fq-state" role="status">
      <p className="fq-state__title">{title}</p>
      {hint && <p className="fq-state__hint">{hint}</p>}
    </div>
  );
}

export function LoadingState({ what }: { what: string }) {
  return (
    <div className="fq-state" role="status" aria-live="polite">
      <p className="fq-state__title">Loading {what}…</p>
    </div>
  );
}

export function ErrorState({ what, onRetry }: { what: string; onRetry?: () => void }) {
  return (
    <div className="fq-state" role="alert">
      <p className="fq-state__title">Couldn’t load {what}</p>
      {onRetry && (
        <p className="fq-state__hint">
          <Button onClick={onRetry}>Retry</Button>
        </p>
      )}
    </div>
  );
}

export function DefinitionList({ items }: { items: Array<{ term: string; detail: ReactNode }> }) {
  return (
    <dl className="fq-dl">
      {items.map((item) => (
        <div key={item.term} style={{ display: "contents" }}>
          <dt>{item.term}</dt>
          <dd>{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DataTable({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <table className="fq-table">
      <caption className="fq-visually-hidden">{caption}</caption>
      {children}
    </table>
  );
}
