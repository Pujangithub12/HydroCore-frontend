import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <aside className="auth-hero">
        <div className="brand big">
          <Logo /> HydroCore
        </div>
        <h2>Every licence, contract, bill and milestone of your hydropower project — in one place.</h2>
        <ul>
          <li>PPA, Survey & Generation licences for powerhouse and transmission line</li>
          <li>Forest clearances and legal documents</li>
          <li>Civil, metal and electrical contractors with running bills</li>
          <li>Certified bill tracking with 30-day payment schedule</li>
          <li>Gantt chart and progress against plan</li>
        </ul>
      </aside>
      <main className="auth-main">{children}</main>
    </div>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#0e3d7e" />
      <path d="M16 6c4 5.5 7 9.3 7 13a7 7 0 0 1-14 0c0-3.7 3-7.5 7-13z" fill="#6aabf1" />
      <path d="M17.5 13l-4 7h3l-1.5 5 4.5-7.5h-3l1-4.5z" fill="#fff" />
    </svg>
  );
}
