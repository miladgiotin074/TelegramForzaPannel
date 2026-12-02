"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, Badge, EmptyState, LoadingBlock, PageHeader, ProgressBar } from "@/components/ui";
import { api, getToken } from "@/lib/api";
import { faStatus, formatDate, formatNumber, shortId } from "@/lib/format";

type JobRow = {
  id: string;
  type: string;
  status: string;
  error: string | null;
  createdAt: string;
  campaign?: { name: string; destination: string } | null;
  summary: {
    total: number;
    processed: number;
    success: number;
    failed: number;
    pending: number;
    progressPct: number;
    successRatePct: number;
  };
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function JobsPage() {
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    const qs = new URLSearchParams();
    if (type) qs.set("type", type);
    if (status) qs.set("status", status);
    const res = await api<{ jobs: JobRow[] }>(`/api/jobs?${qs}`);
    setJobs(res.jobs);
    setLoading(false);
  }

  useEffect(() => {
    load().catch((e) => {
      setErr(e.message);
      setLoading(false);
    });
    const t = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [type, status]);

  const totals = useMemo(() => {
    return jobs.reduce(
      (acc, j) => {
        acc.success += j.summary.success;
        acc.failed += j.summary.failed;
        acc.pending += j.summary.pending;
        return acc;
      },
      { success: 0, failed: 0, pending: 0 },
    );
  }, [jobs]);

  async function act(id: string, action: "pause" | "resume" | "cancel") {
    await api(`/api/jobs/${id}/${action}`, { method: "POST" });
    await load();
  }

  async function exportCsv(id: string) {
    try {
      const token = getToken();
      const res = await fetch(`${API_URL}/api/jobs/${id}/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `job-${id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "export failed");
    }
  }

  return (
    <AuthGate>
      <PageHeader
        title="جاب‌ها"
        subtitle="مانیتور زنده scrape / invite با فیلتر، جزئیات و خروجی CSV"
      />
      <Alert>{err}</Alert>

      <div className="grid three" style={{ marginBottom: 16 }}>
        <div className="card"><h3>موفق در لیست</h3><div className="metric small ok">{formatNumber(totals.success)}</div></div>
        <div className="card"><h3>ناموفق/پرایوسی</h3><div className="metric small danger">{formatNumber(totals.failed)}</div></div>
        <div className="card"><h3>باقیمانده</h3><div className="metric small accent">{formatNumber(totals.pending)}</div></div>
      </div>

      <div className="card">
        <div className="filters">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">همه انواع</option>
            <option value="scrape">جمع‌آوری</option>
            <option value="invite">ادد</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">همه وضعیت‌ها</option>
            <option value="queued">صف</option>
            <option value="running">در حال اجرا</option>
            <option value="paused">توقف</option>
            <option value="completed">تمام‌شده</option>
            <option value="failed">ناموفق</option>
            <option value="cancelled">لغو</option>
          </select>
        </div>

        {loading ? <LoadingBlock /> : null}
        {!loading && !jobs.length ? (
          <EmptyState title="جابی نیست" text="از بخش جمع‌آوری یا ادد، جاب جدید بسازید." />
        ) : null}

        {jobs.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>شناسه</th>
                  <th>نوع</th>
                  <th>کمپین/مقصد</th>
                  <th>وضعیت</th>
                  <th>پیشرفت</th>
                  <th>موفق / کل</th>
                  <th>زمان</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td><Link href={`/jobs/${j.id}`}>{shortId(j.id)}</Link></td>
                    <td>{faStatus(j.type)}</td>
                    <td>
                      {j.campaign?.name || "-"}
                      <div className="muted">{j.campaign?.destination || ""}</div>
                    </td>
                    <td><Badge status={j.status} /></td>
                    <td style={{ minWidth: 130 }}><ProgressBar value={j.summary.progressPct} /></td>
                    <td>
                      {formatNumber(j.summary.success)}/{formatNumber(j.summary.total)}
                      <div className="muted">{j.summary.successRatePct}%</div>
                    </td>
                    <td className="muted">{formatDate(j.createdAt)}</td>
                    <td className="row">
                      <Link className="btn secondary" href={`/jobs/${j.id}`}>جزئیات</Link>
                      <button className="btn secondary" onClick={() => act(j.id, "pause")}>توقف</button>
                      <button className="btn secondary" onClick={() => act(j.id, "resume")}>ادامه</button>
                      <button className="btn secondary" onClick={() => exportCsv(j.id)}>CSV</button>
                      <button className="btn danger" onClick={() => act(j.id, "cancel")}>لغو</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </AuthGate>
  );
}