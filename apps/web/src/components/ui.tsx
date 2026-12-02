"use client";

import { ReactNode } from "react";
import { faStatus, formatNumber } from "@/lib/format";

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "ok" | "warn" | "danger" | "accent";
}) {
  const className =
    tone === "ok"
      ? "metric ok"
      : tone === "warn"
        ? "metric warn"
        : tone === "danger"
          ? "metric danger"
          : tone === "accent"
            ? "metric accent"
            : "metric";
  return (
    <div className="card stat-card">
      <h3>{label}</h3>
      <div className={className}>{typeof value === "number" ? formatNumber(value) : value}</div>
      {hint ? <div className="muted">{hint}</div> : null}
    </div>
  );
}

export function Badge({ status }: { status: string }) {
  return <span className={`badge ${status}`}>{faStatus(status)}</span>;
}

export function EmptyState({ title, text }: { title: string; text?: string }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {text ? <p className="muted">{text}</p> : null}
    </div>
  );
}

export function Alert({
  type = "error",
  children,
}: {
  type?: "error" | "ok" | "info";
  children: ReactNode;
}) {
  if (!children) return null;
  const cls = type === "ok" ? "toast oktoast" : type === "info" ? "toast infotoast" : "toast";
  return <div className={cls}>{children}</div>;
}

export function ProgressBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="progress">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        {pct.toFixed(1)}٪
      </div>
    </div>
  );
}

export function LoadingBlock({ text = "در حال بارگذاری..." }: { text?: string }) {
  return <div className="loading-block muted">{text}</div>;
}