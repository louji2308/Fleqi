import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useCommands, useWorkspace } from "./data/workspace";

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

function clockLabel(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.replace("T", " ").replace(".000Z", " UTC");
  return `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function AppShell() {
  const workspace = useWorkspace();
  const { signOut } = useCommands();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const activeIndex = Math.max(
    0,
    NAV.findIndex((item) => item.to === pathname)
  );
  const screenNumber = String(activeIndex + 1).padStart(2, "0");
  const workspaceKind = workspace.mode === "sample" ? "SAMPLE WORKSPACE" : "LIVE WORKSPACE";

  return (
    <div className="fq-shell">
      <aside className="fq-nav" aria-label="Workspace">
        <Link to="/" className="fq-nav__brand" aria-label="Fleqi home">
          fleqi.
        </Link>
        <p className="fq-nav__meta">
          {workspace.workspace.name.toUpperCase()} / {workspaceKind} / {screenNumber} OF 10
        </p>
        <p className="fq-nav__meta">WORKSPACE · REV {workspace.revision}</p>
        <p className="fq-nav__meta">
          {workspace.mode === "sample" ? "FROZEN AS-OF" : "DATA AS-OF"} {clockLabel(workspace.workspace.asOf)}
        </p>

        <nav aria-label="Screens">
          <ul className="fq-nav__links">
            {NAV.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  activeOptions={{ exact: item.to === "/" }}
                  className="fq-nav__link"
                  activeProps={{ className: "fq-nav__link is-active" }}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="fq-nav__foot">
          <span>{workspace.mode === "sample" ? "ASK MODE / SIMULATED" : "ASK MODE / LIVE"}</span>
          <span>EVIDENCE IN MOTION</span>
          <button type="button" className="fq-btn fq-btn--link" onClick={() => void signOut()}>
            SIGN OUT
          </button>
        </div>
      </aside>

      <main className="fq-main">
        <div className="fq-main__inner">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
