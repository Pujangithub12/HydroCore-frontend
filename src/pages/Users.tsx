import { useEffect, useState } from "react";
import { listUsers, removeUser, setUserRole, type Role, type User } from "../api";
import { askConfirm } from "../confirm";
import { useApp } from "../context";
import { fmtDate, ROLE_INFO, ROLE_LABEL, ROLES } from "../utils";
import { Empty, PageHeader } from "../components/ui";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** All accounts, with a count per role. Only a Super Admin can change roles or remove people. */
export default function Users() {
  const { user: me } = useApp();
  const isAdmin = me.role === "superadmin";
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "">("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    listUsers()
      .then(setUsers)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (me.role !== "superadmin" && me.role !== "manager") {
    return <Empty>Only a Super Admin or Manager can see the user list.</Empty>;
  }

  const roleOf = (u: User): Role => u.role ?? "user";
  const count = (r: Role) => users.filter((u) => roleOf(u) === r).length;
  const admins = count("superadmin");
  const list = users.filter(
    (u) =>
      (!roleFilter || roleOf(u) === roleFilter) &&
      `${u.name} ${u.email} ${u.organization ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );

  const changeRole = async (u: User, role: Role) => {
    if (
      u.id === me.id &&
      role !== "superadmin" &&
      !(await askConfirm({
        title: "Remove your own Super Admin role?",
        message: "You will no longer be able to manage users.",
        confirmLabel: "Change my role",
        danger: true,
      }))
    )
      return;
    setBusy(u.id);
    setError("");
    try {
      const updated = await setUserRole(u.id, role);
      setUsers((list) => list.map((x) => (x.id === u.id ? updated : x)));
      if (u.id === me.id) window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the role");
    } finally {
      setBusy("");
    }
  };

  const remove = async (u: User) => {
    const ok = await askConfirm({
      title: `Remove ${u.name}?`,
      message: `${u.email} will no longer be able to sign in. Documents they uploaded will be handed to you.`,
      confirmLabel: "Remove user",
      danger: true,
    });
    if (!ok) return;
    setBusy(u.id);
    setError("");
    try {
      await removeUser(u.id);
      setUsers((list) => list.filter((x) => x.id !== u.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the user");
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <PageHeader
        title="Users"
        subtitle={isAdmin ? "Everyone with a HydroCore account, and what they can do" : "Everyone with a HydroCore account (only a Super Admin can change roles)"}
        actions={<input className="search" placeholder="Search name or email…" value={q} onChange={(e) => setQ(e.target.value)} />}
      />

      <div className="user-stats">
        <button className={`user-stat total ${roleFilter === "" ? "on" : ""}`} onClick={() => setRoleFilter("")}>
          <span className="user-stat-num">{users.length}</span>
          <span className="user-stat-label">Total users</span>
        </button>
        {ROLES.map((r) => (
          <button
            key={r}
            className={`user-stat role-${r} ${roleFilter === r ? "on" : ""}`}
            onClick={() => setRoleFilter(roleFilter === r ? "" : r)}
            title={ROLE_INFO[r]}
          >
            <span className="user-stat-num">{count(r)}</span>
            <span className="user-stat-label">{ROLE_LABEL[r]}</span>
          </button>
        ))}
      </div>

      {error && <p className="form-error">{error}</p>}

      <div className="table-wrap">
        <table className="users-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Organisation</th>
              <th>Joined</th>
              <th>Role</th>
              {isAdmin && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={6} className="muted">
                  Loading…
                </td>
              </tr>
            )}
            {!loading && !list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No users match.
                </td>
              </tr>
            )}
            {list.map((u) => {
              const role = roleOf(u);
              const lastAdmin = role === "superadmin" && admins <= 1;
              return (
                <tr key={u.id}>
                  <td>
                    <span className="user-cell">
                      <span className={`user-avatar role-${role}`}>{initials(u.name)}</span>
                      <strong>{u.name}</strong>
                      {u.id === me.id && <span className="muted small">(you)</span>}
                    </span>
                  </td>
                  <td>{u.email}</td>
                  <td>{u.organization || "—"}</td>
                  <td className="nowrap">{fmtDate(u.createdAt?.slice(0, 10))}</td>
                  <td>
                    {isAdmin ? (
                      <select
                        className={`role-select role-${role}`}
                        value={role}
                        disabled={busy === u.id}
                        onChange={(e) => changeRole(u, e.target.value as Role)}
                        aria-label={`Role for ${u.name}`}
                        title={lastAdmin ? "The only Super Admin cannot be changed — make someone else Super Admin first" : ROLE_INFO[role]}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r} disabled={lastAdmin && r !== "superadmin"}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={`role-pill role-${role}`}>{ROLE_LABEL[role]}</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="num">
                      {u.id !== me.id && !lastAdmin && (
                        <button className="btn small danger-ghost" disabled={busy === u.id} onClick={() => remove(u)}>
                          Remove
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="role-guide">
        {ROLES.map((r) => (
          <div key={r}>
            <span className={`role-pill role-${r}`}>{ROLE_LABEL[r]}</span>
            <span className="muted small">{ROLE_INFO[r]}</span>
          </div>
        ))}
      </div>
    </>
  );
}
