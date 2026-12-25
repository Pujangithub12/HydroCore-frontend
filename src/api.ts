import type { CollectionMap, CollectionName, FileMeta } from "./types";

export const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export type Role = "superadmin" | "manager" | "finance" | "user";
export type User = { id: string; name: string; email: string; organization?: string; role?: Role; createdAt?: string };
export type AuthResponse = { token: string; user: User };

export const getToken = () => localStorage.getItem("token");

/** Called when the server rejects our token, so the app can return to sign-in. */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && typeof init.body === "string") headers.set("Content-Type", "application/json");

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new Error("Cannot reach the HydroCore server. Is the backend running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data as T;
}

// ---- auth
export const signup = (name: string, email: string, password: string, organization: string) =>
  call<AuthResponse>("/auth/signup", {
    method: "POST",
    body: JSON.stringify({ name, email, password, organization }),
  });

export const login = (email: string, password: string) =>
  call<AuthResponse>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });

/** Everyone with an account (for document sharing and the Users page). */
export const listUsers = () => call<User[]>("/auth/users");
/** The signed-in user, fresh from the server (picks up role changes). */
export const getMe = () => call<{ user: User }>("/auth/me").then((r) => r.user);
/** Super Admin only. */
export const setUserRole = (id: string, role: Role) =>
  call<User>(`/auth/users/${id}/role`, { method: "PUT", body: JSON.stringify({ role }) });
export const removeUser = (id: string) => call<void>(`/auth/users/${id}`, { method: "DELETE" });

// ---- records
type Row<C extends CollectionName> = CollectionMap[C];
export type NewRow<C extends CollectionName> = Omit<Row<C>, "id" | "createdAt" | "updatedAt">;

export const records = {
  list<C extends CollectionName>(c: C, filter: Record<string, string> = {}) {
    const qs = new URLSearchParams(filter).toString();
    return call<Row<C>[]>(`/records/${c}${qs ? `?${qs}` : ""}`);
  },
  create<C extends CollectionName>(c: C, data: Partial<Row<C>>) {
    return call<Row<C>>(`/records/${c}`, { method: "POST", body: JSON.stringify(data) });
  },
  update<C extends CollectionName>(c: C, id: string, data: Partial<Row<C>>) {
    return call<Row<C>>(`/records/${c}/${id}`, { method: "PUT", body: JSON.stringify(data) });
  },
  remove(c: CollectionName, id: string) {
    return call<void>(`/records/${c}/${id}`, { method: "DELETE" });
  },
};

// ---- files
export const files = {
  upload(file: File) {
    return call<FileMeta>("/files", {
      method: "POST",
      body: file,
      headers: {
        "X-Filename": encodeURIComponent(file.name),
        "Content-Type": file.type || "application/octet-stream",
      },
    });
  },
  meta(ids: string[]) {
    if (!ids.length) return Promise.resolve([] as FileMeta[]);
    return call<FileMeta[]>(`/files?ids=${ids.join(",")}`);
  },
  remove(id: string) {
    return call<void>(`/files/${id}`, { method: "DELETE" });
  },
  url(id: string, download = false) {
    return `${API_BASE}/files/${id}?token=${encodeURIComponent(getToken() || "")}${download ? "&download=1" : ""}`;
  },
};
