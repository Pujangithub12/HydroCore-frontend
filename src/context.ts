import { createContext, useContext } from "react";
import type { User } from "./api";
import type { Project } from "./types";

export interface AppCtx {
  user: User;
  projects: Project[];
  project: Project | null;
  setProjectId: (id: string) => void;
  reloadProjects: () => Promise<void>;
  navigate: (route: string) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppContext");
  return ctx;
};
