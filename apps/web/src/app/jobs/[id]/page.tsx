"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, Badge, EmptyState, LoadingBlock, PageHeader, ProgressBar, StatCard } from "@/components/ui";
import { api, getToken } from "@/lib/api";
import { faStatus, formatDate, formatNumber } from "@/lib/format";

type Detail = {
  job: {
    id: string;
    type: string;
    status: string;
    error: string | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    progress: Record<string, unknown> | null;
    payload: Record<string, unknown>;
    campaign?: { name: string; destination: string } | null;
  };
  summary: {
    total: number;
    processed: number;
    pending: number;
    success: number;
    failed: number;
    skipped: number;
    progressPct: number;
    successRatePct: number;
  };
  counts: Record<string, number>;
  items: Array<{
    id: string;
    status: string;
    error: string | null;
    attempts: number;
    updatedAt: string;
    targetUser?: { tgUserId: string; username: string | null; firstName: string | null } | null;
    session?: { label: string | null; phone: string | null; status: string } | null;
  }>;
  itemsTotal: number;
  eta: {
    remaining: number;
    actionsPerHour: number;
    etaHours: number | null;
    etaAt: string | null;
  };
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [data, setData] = useState<Detail | null>(null);
  const [itemStatus, setItemStatus] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    const qs = new URLSearchParams();
    if (itemStatus) qs.set("itemStatus", itemStatus);
    const res = await api<Detail>(`/api/jobs/${id}?${qs}`);
    setData(res);
  }

  useEffect(() => {
    load().catch((e) => setErr(e.message));
    const t = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [id, itemStatus]);

  async function act(action: "pause" | "resume" | "cancel") {
    await api(`/api/jobs/${id}/${action}`, { method: "POST" });
    await load();
  }

  async function exportCsv() {
    const token = getToken();
    const res = await fetch(`${API_URL}/api/jobs/${id}/export`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const text = await res.text();
    const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `job-${id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AuthGate>
      <PageHeader
        title={`جزئیات جاب ${id.slice(0, 8)}`}
        subtitle="شکست/موفقیت آیتم‌ها، ETA باقیمانده و کنترل اجرا"
        actions={
          <div className="row">
            <Link className="btn secondary" href="/jobs">بازگشت</Link>
            <button className="btn secondary" onClick={() => act("pause")}>توقف</button>
            <button className="btn secondary" onClick={() => act("resume")}>ادامه</button>
            <button className="btn secondary" onClick={exportCsv}>خروجی CSV</button>
            <button className="btn danger" onClick={() => act("cancel")}>لغو</button>
          </div>
        }
      />
      <Alert>{err}</Alert>
      {!data ? <LoadingBlock /> : (
        <>
          <div className="grid stats">
            <StatCard label="وضعیت" value={faStatus(data.job.status)} tone="accent" />
            <StatCard label="موفق" value={data.summary.success} tone="ok" />
            <StatCard label="ناموفق" value={data.summary.failed} tone="danger" />
            <StatCard label="باقیمانده" value={data.summary.pending} />
          </div>

          <div className="detail-grid" style={{ marginTop: 16 }}>
            <div className="card">
              <h3>پیشرفت</h3>
              <ProgressBar value={data.summary.progressPct} />
              <div className="kv" style={{ marginTop: 12 }}>
                <div className="kv-row"><span>نوع</span><strong>{faStatus(data.job.type)}</strong></div>
                <div className="kv-row"><span>کمپین</span><strong>{data.job.campaign?.name || "-"}</strong></div>
                <div className="kv-row"><span>مقصد</span><strong>{data.job.campaign?.destination || String(data.job.payload.destination || "-")}</strong></div>
                <div className="kv-row"><span>شروع</span><strong>{formatDate(data.job.startedAt)}</strong></div>
                <div className="kv-row"><span>پایان</span><strong>{formatDate(data.job.finishedAt)}</strong></div>
                <div className="kv-row"><span>نرخ موفقیت</span><strong>{data.summary.successRatePct}%</strong></div>
              </div>
              {data.job.error ? <div className="toast" style={{ marginTop: 12 }}>{data.job.error}</div> : null}
            </div>

            <div className="card">
              <h3>ETA و توزیع وضعیت</h3>
              <div className="metric small">{data.eta.etaHours ?? "-"} ساعت</div>
              <div className="muted">زمان تقریبی اتمام: {formatDate(data.eta.etaAt)}</div>
              <div className="muted">{formatNumber(data.eta.actionsPerHour)} اکشن/ساعت</div>
              <div className="kv" style={{ marginTop: 14 }}>
                {Object.entries(data.counts).map(([k, v]) => (
                  <div className="kv-row" key={k}>
                    <Badge status={k} />
                    <strong>{formatNumber(v)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="filters">
              <select value={itemStatus} onChange={(e) => setItemStatus(e.target.value)}>
                <option value="">همه آیتم‌ها</option>
                <option value="pending">pending</option>
                <option value="success">success</option>
                <option value="privacy">privacy</option>
                <option value="failed">failed</option>
                <option value="flood">flood</option>
                <option value="already">already</option>
                <option value="skipped">skipped</option>
              </select>
              <span className="muted">{formatNumber(data.itemsTotal)} مورد</span>
            </div>
            {!data.items.length ? (
              <EmptyState title="آیتمی برای نمایش نیست" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>کاربر</th>
                      <th>سشن</th>
                      <th>وضعیت</th>
                      <th>تلاش</th>
                      <th>خطا</th>
                      <th>زمان</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.targetUser?.username ? `@${item.targetUser.username}` : item.targetUser?.tgUserId || "-"}
                          <div className="muted">{item.targetUser?.firstName || ""}</div>
                        </td>
                        <td>
                          {item.session?.label || item.session?.phone || "-"}
                          {item.session?.status ? <div><Badge status={item.session.status} /></div> : null}
                        </td>
                        <td><Badge status={item.status} /></td>
                        <td>{item.attempts}</td>
                        <td className="muted">{item.error || "-"}</td>
                        <td className="muted">{formatDate(item.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </AuthGate>
  );
}