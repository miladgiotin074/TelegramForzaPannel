"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, Badge, EmptyState, LoadingBlock, PageHeader, StatCard } from "@/components/ui";
import { api, getToken } from "@/lib/api";
import { formatNumber } from "@/lib/format";

type Target = {
  id: string;
  tgUserId: string;
  username: string | null;
  firstName: string | null;
  tag: string | null;
  status: string;
  sourceGroup?: { title: string | null; username: string | null } | null;
};

type Stats = {
  total: number;
  withUsername: number;
  withoutUsername: number;
  bots: number;
  humans: number;
  byTag: Array<{ tag: string; count: number }>;
  byStatus?: Record<string, number>;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function TargetsPage() {
  const [items, setItems] = useState<Target[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<Stats | null>(null);
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
  const [onlyWithUsername, setOnlyWithUsername] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);

  async function load(nextPage = page) {
    const qs = new URLSearchParams();
    if (search) qs.set("search", search);
    if (tag) qs.set("tag", tag);
    if (status) qs.set("status", status);
    if (onlyWithUsername) qs.set("onlyWithUsername", "true");
    qs.set("page", String(nextPage));
    qs.set("pageSize", "50");
    const [list, st] = await Promise.all([
      api<{ items: Target[]; total: number; pages: number }>(`/api/targets?${qs}`),
      api<Stats>("/api/targets/stats"),
    ]);
    setItems(list.items);
    setTotal(list.total);
    setPages(list.pages || 1);
    setPage(nextPage);
    setStats(st);
    setLoading(false);
  }

  useEffect(() => {
    load(1).catch((e) => {
      setErr(e.message);
      setLoading(false);
    });
  }, []);

  async function exportCsv() {
    try {
      const qs = new URLSearchParams();
      if (tag) qs.set("tag", tag);
      if (status) qs.set("status", status);
      if (onlyWithUsername) qs.set("onlyWithUsername", "true");
      const token = getToken();
      const res = await fetch(`${API_URL}/api/targets/export?${qs}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const blob = new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "targets.csv";
      a.click();
      URL.revokeObjectURL(url);
      setMsg("خروجی CSV آماده شد");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "export failed");
    }
  }

  async function deleteByTag() {
    if (!tag) {
      setErr("برای حذف گروهی، تگ را مشخص کنید");
      return;
    }
    if (!confirm(`همه تارگت‌های تگ "${tag}" حذف شوند؟`)) return;
    const res = await api<{ deleted: number }>("/api/targets", {
      method: "DELETE",
      json: { tag },
    });
    setMsg(`${res.deleted} مورد حذف شد`);
    await load(1);
  }

  return (
    <AuthGate>
      <PageHeader
        title="کاربران هدف"
        subtitle="مخزن تارگت‌ها با فیلتر، صفحه‌بندی، خروجی CSV و حذف گروهی"
        actions={
          <div className="row">
            <button className="btn secondary" onClick={exportCsv}>خروجی CSV</button>
            <button className="btn danger" onClick={deleteByTag}>حذف با تگ</button>
          </div>
        }
      />
      <Alert>{err}</Alert>
      <Alert type="ok">{msg}</Alert>

      {stats ? (
        <div className="grid stats" style={{ marginBottom: 16 }}>
          <StatCard label="کل" value={stats.total} />
          <StatCard label="با یوزرنیم" value={stats.withUsername} tone="accent" />
          <StatCard label="بدون یوزرنیم" value={stats.withoutUsername} />
          <StatCard label="انسان / بات" value={`${formatNumber(stats.humans)} / ${formatNumber(stats.bots)}`} />
        </div>
      ) : null}

      <div className="card">
        <div className="filters">
          <input placeholder="جستجو" value={search} onChange={(e) => setSearch(e.target.value)} />
          <input placeholder="تگ" value={tag} onChange={(e) => setTag(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">همه وضعیت‌ها</option>
            <option value="ready">ready</option>
            <option value="new">new</option>
            <option value="invited">invited</option>
            <option value="privacy_blocked">privacy_blocked</option>
          </select>
          <select
            value={onlyWithUsername ? "1" : "0"}
            onChange={(e) => setOnlyWithUsername(e.target.value === "1")}
          >
            <option value="0">همه یوزرها</option>
            <option value="1">فقط یوزرنیم‌دار</option>
          </select>
          <button className="btn" onClick={() => load(1).catch((e) => setErr(e.message))}>اعمال فیلتر</button>
          <span className="muted">{formatNumber(total)} مورد</span>
        </div>

        {stats?.byTag?.length ? (
          <div className="row" style={{ marginBottom: 12 }}>
            {stats.byTag.slice(0, 8).map((t) => (
              <button
                key={t.tag}
                className="btn secondary"
                onClick={() => {
                  setTag(t.tag === "untagged" ? "" : t.tag);
                  setTimeout(() => load(1), 0);
                }}
              >
                {t.tag}: {formatNumber(t.count)}
              </button>
            ))}
          </div>
        ) : null}

        {loading ? <LoadingBlock /> : null}
        {!loading && !items.length ? <EmptyState title="تارگتی نیست" text="ابتدا از بخش جمع‌آوری کاربر بگیرید." /> : null}

        {items.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>TG ID</th>
                    <th>یوزرنیم</th>
                    <th>نام</th>
                    <th>تگ</th>
                    <th>سورس</th>
                    <th>وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((t) => (
                    <tr key={t.id}>
                      <td>{t.tgUserId}</td>
                      <td>{t.username ? `@${t.username}` : "-"}</td>
                      <td>{t.firstName || "-"}</td>
                      <td>{t.tag || "-"}</td>
                      <td>{t.sourceGroup?.username || t.sourceGroup?.title || "-"}</td>
                      <td><Badge status={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 12, justifyContent: "space-between" }}>
              <button className="btn secondary" disabled={page <= 1} onClick={() => load(page - 1)}>قبلی</button>
              <span className="muted">صفحه {formatNumber(page)} از {formatNumber(pages)}</span>
              <button className="btn secondary" disabled={page >= pages} onClick={() => load(page + 1)}>بعدی</button>
            </div>
          </>
        ) : null}
      </div>
    </AuthGate>
  );
}