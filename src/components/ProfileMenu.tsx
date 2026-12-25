import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Users } from "lucide-react";
import type { User } from "../api";
import { ROLE_LABEL } from "../utils";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Signed-in user in the top bar: avatar, name and role, with a menu to sign out. */
export default function ProfileMenu({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const role = user.role ?? "user";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="profile" ref={ref}>
      <button className="profile-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="profile-avatar">{initials(user.name)}</span>
        <span className="profile-text">
          <strong>{user.name}</strong>
          <span>{ROLE_LABEL[role]}</span>
        </span>
        <ChevronDown size={16} className={`profile-chev ${open ? "up" : ""}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="profile-menu" role="menu">
          <div className="profile-card">
            <span className="profile-avatar big">{initials(user.name)}</span>
            <div>
              <strong>{user.name}</strong>
              <span className="muted small">{user.email}</span>
              {user.organization && <span className="muted small">{user.organization}</span>}
              <span className={`role-pill role-${role}`}>{ROLE_LABEL[role]}</span>
            </div>
          </div>
          {(role === "superadmin" || role === "manager") && (
            <a className="profile-item" href="#/users" role="menuitem" onClick={() => setOpen(false)}>
              <Users size={16} aria-hidden="true" />
              Users
            </a>
          )}
          <button className="profile-item danger" role="menuitem" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
