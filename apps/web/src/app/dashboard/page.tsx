"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, Badge, LoadingBlock, PageHeader, ProgressBar, StatCard } from "@/components/ui";
import { api } from "@/lib/api";
import { faStatus, formatDate, formatNumber, shortId } from "@/lib/format";

type Dash = {
  sessions: { total: number; active: number; flood: number; byStatus: Record<string, number> };
  targets: { total: number; withUsername: number; withoutUsername: number; ready: number };
  workers: { enabled: number; hosts: string[] };
  capacity: {
    theoreticalPerDay: number;
    expectedSuccessPerDay: number;
    actionsPerHour: number;
    delayMs: number;
    dailyCap: number;
    invitesToday: number;
    dailyBudget: number;
    budgetUsedPct: number;
    etaReadyTargets: string | null;
  };
  runningJobs: number;
  recentJobs: Array<{
    job: { id: string; type: string; status: string; createdAt: string; error?: string | null };
    summary: { progressPct: number; successRatePct: number; total: number; success: number; failed: number };
  }>;
  recentLogs: Array<{ id: string; scope: string; message: string; createdAt: string; level?: string }>;
};

export default function DashboardPage() {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () =>
      api<Dash>("/api/dashboard")
        .then(setData)
        .catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);

  return (
    <AuthGate>
      <PageHeader
        title="داشبورد عملیات"
        subtitle="وضعیت زنده ظرفیت، سشن‌ها، تارگت‌ها و جاب‌ها"
        actions={
          <div className="row">
            <Link className="btn secondary" href="/scrape">جمع‌آوری جدید</Link>
            <Link className="btn" href="/invite">کمپین ادد</Link>
          </div>
        }
      />
      <Alert>{error}</Alert>
      {!data ? (
        <LoadingBlock />
      ) : (
        <>
          <div className="grid stats">
            <StatCard label="سشن فعال" value={data.sessions.active} hint={`از ${formatNumber(data.sessions.total)} سشن`} tone="ok" />
            <StatCard label="تارگت آماده" value={data.targets.ready} hint={`${formatNumber(data.targets.withUsername)} با یوزرنیم`} tone="accent" />
            <StatCard label="ظرفیت تئوری / روز" value={data.capacity.theoreticalPerDay} hint={`delay ${data.capacity.delayMs}ms · cap ${data.capacity.dailyCap}`} />
            <StatCard label="موفقیت مورد انتظار / روز" value={data.capacity.expectedSuccessPerDay} hint={`${formatNumber(data.capacity.actionsPerHour)} اکشن/ساعت`} tone="ok" />
          </div>

          <div className="grid three" style={{ marginTop: 16 }}>
            <div className="card">
              <h3>بودجه ادد امروز</h3>
              <div className="metric small">{formatNumber(data.capacity.invitesToday)} / {formatNumber(data.capacity.dailyBudget)}</div>
              <ProgressBar value={data.capacity.budgetUsedPct} />
              <div className="muted" style={{ marginTop: 8 }}>
                جاب در حال اجرا: <strong>{formatNumber(data.runningJobs)}</strong>
              </div>
            </div>
            <div className="card">
              <h3>سلامت سشن‌ها</h3>
              <div className="kv">
                {Object.entries(data.sessions.byStatus).map(([k, v]) => (
                  <div className="kv-row" key={k}>
                    <Badge status={k} />
                    <strong>{formatNumber(v)}</strong>
                  </div>
                ))}
              </div>
              {data.sessions.flood ? (
                <div className="toast" style={{ marginTop: 12 }}>
                  {formatNumber(data.sessions.flood)} سشن در وضعیت flood
                </div>
              ) : null}
            </div>
            <div className="card">
              <h3>CF Workers</h3>
              <div className="metric small accent">{formatNumber(data.workers.enabled)}</div>
              <div className="muted" style={{ marginTop: 8 }}>
                {data.workers.hosts.length
                  ? data.workers.hosts.join(" · ")
                  : "هنوز Worker ثبت نشده"}
              </div>
              <div className="muted" style={{ marginTop: 10 }}>
                ETA تارگت‌های آماده:{" "}
                <strong>
                  {data.capacity.etaReadyTargets
                    ? formatDate(data.capacity.etaReadyTargets)
                    : "-"}
                </strong>
              </div>
            </div>
          </div>

          <div className="grid two" style={{ marginTop: 16 }}>
            <div className="card">
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                <h3>جاب‌های اخیر</h3>
                <Link className="btn secondary" href="/jobs">همه جاب‌ها</Link>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>شناسه</th>
                      <th>نوع</th>
                      <th>وضعیت</th>
                      <th>پیشرفت</th>
                      <th>نتیجه</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentJobs.map(({ job, summary }) => (
                      <tr key={job.id}>
                        <td>
                          <Link href={`/jobs/${job.id}`}>{shortId(job.id)}</Link>
                        </td>
                        <td>{faStatus(job.type)}</td>
                        <td><Badge status={job.status} /></td>
                        <td style={{ minWidth: 120 }}><ProgressBar value={summary.progressPct} /></td>
                        <td>
                          {formatNumber(summary.success)}/{formatNumber(summary.total)}
                          <span className="muted"> ({summary.successRatePct}%)</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <h3>لاگ فعالیت</h3>
              <div style={{ display: "grid", gap: 10 }}>
                {data.recentLogs.map((l) => (
                  <div key={l.id}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {formatDate(l.createdAt)} · {l.scope}
                    </div>
                    <div>{l.message}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </AuthGate>
  );
}