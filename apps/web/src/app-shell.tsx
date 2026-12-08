import { Link, Outlet } from "@tanstack/react-router";
import { useWorkspace } from "./data/workspace";

const NAV = [
  { to: "/", label: "Today" },
  { to: "/setup", label: "Setup" },
  { to: "/knowledge", label: "Knowledge" },
  { to: "/findings", label: "Findings" },
  { to: "/missions", label: "Mission" },
  { to: "/leads", label: "Leads" },
  { to: "/approvals", label: "Draft review" },
  { to: "/check3", label: "Approve email" },
  { to: "/settings", label: "Settings" },
  { to: "/results", label: "Results" }
] as const;

export function AppShell() {
  const workspace = useWorkspace();
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <aside
        style={{
          width: 210,
          flexShrink: 0,
          borderRight: "1px solid var(--fq-border)",
          background: "var(--fq-paper)",
          padding: "18px 14px"
        }}
      >
        <div style={{ fontWeight: 800, fontSize: 18 }}>Fleqi</div>
        <div className="fq-small" style={{ marginBottom: 16 }}>
          Kestrel • sample workspace • rev {workspace.revision}
        </div>
        <nav aria-label="Screens" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: item.to === "/" }}
              style={{ padding: "7px 9px", borderRadius: 6, fontSize: 14, textDecoration: "none", color: "inherit" }}
              activeProps={{ style: { background: "var(--fq-accent-soft)", color: "var(--fq-accent)", fontWeight: 700 } }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main style={{ flex: 1, minWidth: 0, padding: "24px 28px", maxWidth: 1120 }}>
        <Outlet />
      </main>
    </div>
  );
}
