import { createHashHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { AppShell } from "./app-shell";
import { ApprovalsScreen } from "./screens/approvals";
import { Check3Screen } from "./screens/check3";
import { FindingsScreen } from "./screens/findings";
import { KnowledgeScreen } from "./screens/knowledge";
import { LeadsScreen } from "./screens/leads";
import { MissionsScreen } from "./screens/missions";
import { ResultsScreen } from "./screens/results";
import { SettingsScreen } from "./screens/settings";
import { SetupScreen } from "./screens/setup";
import { TodayScreen } from "./screens/today";

const rootRoute = createRootRoute({ component: AppShell });

const routes = [
  createRoute({ getParentRoute: () => rootRoute, path: "/", component: TodayScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/setup", component: SetupScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/knowledge", component: KnowledgeScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/findings", component: FindingsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/missions", component: MissionsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/leads", component: LeadsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/approvals", component: ApprovalsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/check3", component: Check3Screen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsScreen }),
  createRoute({ getParentRoute: () => rootRoute, path: "/results", component: ResultsScreen })
];

const routeTree = rootRoute.addChildren(routes);

export const router = createRouter({ routeTree, history: createHashHistory() });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
