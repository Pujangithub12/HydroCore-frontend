import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Construction,
  FileBadge,
  FileSpreadsheet,
  FolderKanban,
  GanttChartSquare,
  HardHat,
  LayoutDashboard,
  Scale,
  Trees,
} from "lucide-react";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import { Logo } from "./pages/AuthLayout";
import { getMe, records, setUnauthorizedHandler, type AuthResponse, type User } from "./api";
import { AppContext, type AppCtx } from "./context";
import type { Project } from "./types";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import Licenses from "./pages/Licenses";
import Forest from "./pages/Forest";
import Contractors from "./pages/Contractors";
import Progress from "./pages/Progress";
import RunningBillPage from "./pages/RunningBill";
import InventoryPage from "./pages/Inventory";
import ConstructionActivitiesPage from "./pages/ConstructionActivities";
import Documents from "./pages/Documents";
import Notifications from "./components/Notifications";
import ConfirmDialog from "./components/ConfirmDialog";
import ProfileMenu from "./components/ProfileMenu";
import UsersPage from "./pages/Users";

function loadUser(): User | null {
  try {
    const raw = localStorage.getItem("user");
    return raw && localStorage.getItem("token") ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

const NAV = [
  { route: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { route: "projects", label: "Projects", icon: FolderKanban },
  { route: "licenses", label: "Licences & PPA", icon: FileBadge },
  { route: "forest", label: "Forest Documents", icon: Trees },
  { route: "contractors", label: "Contractors", icon: HardHat },
  { route: "runningbill", label: "Running Bill", icon: FileSpreadsheet },
  { route: "inventory", label: "Inventory", icon: Boxes },
  { route: "construction", label: "Construction Activities", icon: Construction },
  { route: "progress", label: "Work Progress", icon: GanttChartSquare },
  { route: "documents", label: "Legal & Design Docs", icon: Scale },
] as const;
/** Pages not in the top bar: Users opens from the profile menu. */
const ROUTES = [...NAV.map((n) => n.route), "users"] as const;
type Route = (typeof ROUTES)[number];

const currentRoute = (): Route => {
  const r = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  // old links keep working; the Running Bills & Payments page was taken out, its links open the Running Bill
  const renamed: Record<string, Route> = { headworks: "construction", bills: "runningbill" };
  return renamed[r] ?? ROUTES.find((n) => n === r) ?? "dashboard";
};

export default function App() {
  const [user, setUser] = useState<User | null>(loadUser);
  const [mode, setMode] = useState<"login" | "signup">("login");

  const handleAuth = ({ token, user }: AuthResponse) => {
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(user));
    setUser(user);
  };

  const handleLogout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setUser(null);
    setMode("login");
  }, []);

  useEffect(() => setUnauthorizedHandler(handleLogout), [handleLogout]);

  // Refresh the saved user from the server so role changes take effect without signing out.
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return;
    getMe()
      .then((u) => {
        localStorage.setItem("user", JSON.stringify(u));
        setUser(u);
      })
      .catch(() => {});
  }, [signedIn]);

  if (user) return <Shell user={user} onLogout={handleLogout} />;

  return mode === "login" ? (
    <Login onSuccess={handleAuth} onSwitch={() => setMode("signup")} />
  ) : (
    <Signup onSuccess={handleAuth} onSwitch={() => setMode("login")} />
  );
}

function Shell({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [route, setRoute] = useState<Route>(currentRoute);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectIdState] = useState(() => localStorage.getItem("projectId") || "");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    const onHash = () => setRoute(currentRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const reloadProjects = useCallback(async () => {
    try {
      setProjects(await records.list("projects"));
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load projects");
    }
  }, []);

  useEffect(() => {
    records
      .list("projects")
      .then(setProjects)
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Failed to load projects"));
  }, []);

  const setProjectId = useCallback((id: string) => {
    localStorage.setItem("projectId", id);
    setProjectIdState(id);
  }, []);

  const project = projects.find((p) => p.id === projectId) ?? projects[0] ?? null;

  const ctx: AppCtx = useMemo(
    () => ({
      user,
      projects,
      project,
      setProjectId,
      reloadProjects,
      navigate: (r: string) => {
        window.location.hash = `#/${r}`;
      },
    }),
    [user, projects, project, setProjectId, reloadProjects],
  );

  const Page = {
    dashboard: Dashboard,
    projects: Projects,
    licenses: Licenses,
    forest: Forest,
    contractors: Contractors,
    runningbill: RunningBillPage,
    inventory: InventoryPage,
    construction: ConstructionActivitiesPage,
    progress: Progress,
    documents: Documents,
    users: UsersPage,
  }[route];

  return (
    <AppContext.Provider value={ctx}>
      <div className="shell">
        <div className="app-header">
          <header className="topbar">
            <a className="brand" href="#/dashboard">
              <Logo /> HydroCore
            </a>
            <label className="project-picker">
              <span className="muted">Project</span>
              <select value={project?.id ?? ""} onChange={(e) => setProjectId(e.target.value)} disabled={!projects.length}>
                {!projects.length && <option value="">No projects yet</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.capacityMW ? ` (${p.capacityMW} MW)` : ""}
                  </option>
                ))}
              </select>
            </label>
            <a className="btn small ghost" href="#/projects">
              + New project
            </a>
            <div className="topbar-right">
              <Notifications />
              <ProfileMenu user={user} onLogout={onLogout} />
            </div>
          </header>
          <nav className="topnav" aria-label="Pages">
            {NAV.map((n) => (
              <a key={n.route} href={`#/${n.route}`} className={route === n.route ? "active" : ""} aria-current={route === n.route ? "page" : undefined}>
                <n.icon size={16} strokeWidth={2} aria-hidden="true" />
                {n.label}
              </a>
            ))}
          </nav>
        </div>
        <div className="main">
          {loadError && <p className="form-error page-error">{loadError}</p>}
          <main className="content">
            {/* key remounts the page when the project changes so its data reloads */}
            <Page key={project?.id ?? "none"} />
          </main>
        </div>
      </div>
      <ConfirmDialog />
    </AppContext.Provider>
  );
}