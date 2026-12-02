"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, Badge, EmptyState, LoadingBlock, PageHeader, StatCard } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";

type Session = {
  id: string;
  label: string | null;
  phone: string | null;
  username: string | null;
  status: string;
  role?: string;
  dailyInviteCap: number;
  hourlyInviteCap?: number;
  invitesToday: number;
  invitesThisHour?: number;
  consecutiveErrors?: number;
  lastError: string | null;
  lastHealthAt: string | null;
  floodUntil: string | null;
  cooldownUntil?: string | null;
  worker?: { host: string } | null;
};

export default function SessionsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [label, setLabel] = useState("");
  const [phone, setPhone] = useState("");
  const [sessionString, setSessionString] = useState("");
  const [bulk, setBulk] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    const res = await api<{ sessions: Session[] }>("/api/sessions");
    setSessions(res.sessions);
    setLoading(false);
  }

  useEffect(() => {
    load().catch((e) => {
      setErr(e.message);
      setLoading(false);
    });
  }, []);

  const filtered = useMemo(
    () => (statusFilter ? sessions.filter((s) => s.status === statusFilter) : sessions),
    [sessions, statusFilter],
  );

  const stats = useMemo(() => {
    const active = sessions.filter((s) => s.status === "active").length;
    const flood = sessions.filter((s) => s.status === "flood").length;
    const today = sessions.reduce((a, s) => a + (s.invitesToday || 0), 0);
    return { active, flood, today, total: sessions.length };
  }, [sessions]);

  async function importOne(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      await api("/api/sessions/import", {
        method: "POST",
        json: { label, phone, sessionString },
      });
      setSessionString("");
      setMsg("سشن ایمپورت شد و health در صف قرار گرفت");
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    }
  }

  async function importBulk() {
    setErr("");
    setMsg("");
    try {
      const lines = bulk
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const sessionsPayload = lines.map((line, i) => {
        const [maybePhone, ...rest] = line.split("|");
        if (rest.length) {
          return { phone: maybePhone, sessionString: rest.join("|").trim(), label: maybePhone };
        }
        return { sessionString: line, label: `bulk-${i + 1}` };
      });
      const res = await api<{ count: number }>("/api/sessions/import-bulk", {
        method: "POST",
        json: { sessions: sessionsPayload },
      });
      setBulk("");
      setMsg(`${res.count} سشن ایمپورت شد`);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    }
  }

  async function updateCap(id: string, dailyInviteCap: number) {
    await api(`/api/sessions/${id}`, {
      method: "PATCH",
      json: { dailyInviteCap },
    });
    await load();
  }

  return (
    <AuthGate>
      <PageHeader
        title="مدیریت سشن‌ها"
        subtitle="ایمپورت، سلامت‌سنجی، فیلتر وضعیت و تنظیم کپ روزانه"
        actions={
          <button
            className="btn secondary"
            onClick={() =>
              api("/api/sessions/health-all", { method: "POST" }).then(() => setMsg("health-all در صف رفت"))
            }
          >
            Health همه
          </button>
        }
      />
      <Alert>{err}</Alert>
      <Alert type="ok">{msg}</Alert>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <StatCard label="کل سشن" value={stats.total} />
        <StatCard label="فعال" value={stats.active} tone="ok" />
        <StatCard label="Flood" value={stats.flood} tone="warn" />
        <StatCard label="ادد امروز" value={stats.today} tone="accent" />
      </div>

      <div className="grid two">
        <form className="card" onSubmit={importOne}>
          <h3>ایمپورت تکی</h3>
          <div className="field">
            <label>برچسب</label>
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="field">
            <label>شماره</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="field">
            <label>Session String</label>
            <textarea rows={5} value={sessionString} onChange={(e) => setSessionString(e.target.value)} />
          </div>
          <button className="btn" type="submit">ایمپورت</button>
        </form>

        <div className="card">
          <h3>ایمپورت دسته‌ای</h3>
          <p className="muted">هر خط یک سشن. فرمت: `session` یا `phone|session`</p>
          <div className="field">
            <textarea rows={10} value={bulk} onChange={(e) => setBulk(e.target.value)} />
          </div>
          <button className="btn" onClick={importBulk}>ایمپورت گروهی</button>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="filters">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">همه وضعیت‌ها</option>
            <option value="active">active</option>
            <option value="pending">pending</option>
            <option value="flood">flood</option>
            <option value="limited">limited</option>
            <option value="frozen">frozen</option>
            <option value="dead">dead</option>
            <option value="offline">offline</option>
          </select>
          <span className="muted">{formatNumber(filtered.length)} مورد</span>
        </div>

        {loading ? <LoadingBlock /> : null}
        {!loading && !filtered.length ? <EmptyState title="سشنی نیست" /> : null}

        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>برچسب</th>
                  <th>شماره/یوزر</th>
                  <th>وضعیت</th>
                  <th>نقش</th>
                  <th>روز / ساعت</th>
                  <th>Worker</th>
                  <th>Health</th>
                  <th>خطا</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td>{s.label || "-"}</td>
                    <td>
                      {s.phone || "-"}
                      <div className="muted">{s.username ? `@${s.username}` : ""}</div>
                    </td>
                    <td>
                      <Badge status={s.status} />
                      {s.floodUntil ? <div className="muted">flood تا {formatDate(s.floodUntil)}</div> : null}
                      {s.cooldownUntil ? <div className="muted">cooldown تا {formatDate(s.cooldownUntil)}</div> : null}
                    </td>
                    <td>
                      <select
                        value={s.role || "both"}
                        onChange={(e) =>
                          api(`/api/sessions/${s.id}`, {
                            method: "PATCH",
                            json: { role: e.target.value },
                          }).then(load)
                        }
                      >
                        <option value="both">both</option>
                        <option value="invite">invite</option>
                        <option value="scrape">scrape</option>
                      </select>
                    </td>
                    <td>
                      <div className="row">
                        <span>{s.invitesToday}/</span>
                        <input
                          style={{ width: 64 }}
                          type="number"
                          defaultValue={s.dailyInviteCap}
                          title="daily cap"
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val && val !== s.dailyInviteCap) updateCap(s.id, val);
                          }}
                        />
                      </div>
                      <div className="muted">
                        ساعتی {s.invitesThisHour || 0}/{s.hourlyInviteCap || 5}
                      </div>
                    </td>
                    <td>{s.worker?.host || "-"}</td>
                    <td className="muted">{formatDate(s.lastHealthAt)}</td>
                    <td className="muted">{s.lastError || "-"}</td>
                    <td className="row">
                      <button
                        className="btn secondary"
                        onClick={() => api(`/api/sessions/${s.id}/health`, { method: "POST" }).then(() => setMsg("health queued"))}
                      >
                        Health
                      </button>
                      <button
                        className="btn danger"
                        onClick={async () => {
                          if (!confirm("حذف شود؟")) return;
                          await api(`/api/sessions/${s.id}`, { method: "DELETE" });
                          await load();
                        }}
                      >
                        حذف
                      </button>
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