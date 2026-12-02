"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, setToken } from "@/lib/api";
import { formatNumber } from "@/lib/format";

const links = [
  { href: "/dashboard", label: "داشبورد" },
  { href: "/sessions", label: "سشن‌ها" },
  { href: "/workers", label: "CF Workers" },
  { href: "/targets", label: "کاربران هدف" },
  { href: "/scrape", label: "جمع‌آوری" },
  { href: "/invite", label: "ادد به گروه" },
  { href: "/jobs", label: "جاب‌ها" },
  { href: "/planner", label: "محاسبه‌گر ظرفیت" },
  { href: "/settings", label: "تنظیمات" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [meta, setMeta] = useState({ active: 0, running: 0, targets: 0 });

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    let alive = true;
    const pull = () => {
      api<{
        sessions: { active: number };
        targets: { total: number };
        runningJobs?: number;
      }>("/api/dashboard")
        .then((d) => {
          if (!alive) return;
          setMeta({
            active: d.sessions.active,
            running: d.runningJobs || 0,
            targets: d.targets.total,
          });
        })
        .catch(() => {});
    };
    pull();
    const t = setInterval(pull, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div className="shell">
      {open ? <div className="backdrop" onClick={() => setOpen(false)} /> : null}
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="brand">
          FORZA <span>PANEL</span>
        </div>
        <nav className="nav">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={pathname.startsWith(l.href) ? "active" : ""}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="side-meta">
          <div className="pill"><span>سشن فعال</span><strong className="ok">{formatNumber(meta.active)}</strong></div>
          <div className="pill"><span>جاب در حال اجرا</span><strong className="accent">{formatNumber(meta.running)}</strong></div>
          <div className="pill"><span>تارگت</span><strong>{formatNumber(meta.targets)}</strong></div>
          <button
            className="btn secondary"
            onClick={() => {
              setToken(null);
              router.push("/login");
            }}
          >
            خروج
          </button>
        </div>
      </aside>
      <div>
        <div className="mobile-top">
          <strong>FORZA</strong>
          <button className="btn secondary" onClick={() => setOpen(true)}>منو</button>
        </div>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}