"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, PageHeader, StatCard } from "@/components/ui";
import { api } from "@/lib/api";
import { calculateInviteThroughput } from "@/lib/calc";
import { formatDate, formatNumber } from "@/lib/format";

type Session = {
  id: string;
  label: string | null;
  phone: string | null;
  status: string;
  dailyInviteCap: number;
  invitesToday: number;
};

export default function InvitePage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState(`campaign-${new Date().toISOString().slice(5, 10)}`);
  const [destination, setDestination] = useState("");
  const [tag, setTag] = useState("");
  const [limit, setLimit] = useState(500);
  const [delayMs, setDelayMs] = useState(25000);
  const [dailyCap, setDailyCap] = useState(20);
  const [hourlyCap, setHourlyCap] = useState(5);
  const [onlyWithUsername, setOnlyWithUsername] = useState(true);
  const [safeMode, setSafeMode] = useState(true);
  const [preview, setPreview] = useState<{ total: number; usable: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [createdJobId, setCreatedJobId] = useState("");
  const [planResult, setPlanResult] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<{ sessions: Session[] }>("/api/sessions")
      .then((r) => {
        const usable = r.sessions.filter((s) => ["active", "pending"].includes(s.status));
        setSessions(usable);
        setSelected(usable.filter((s) => s.status === "active").map((s) => s.id));
      })
      .catch((e) => setErr(e.message));
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (tag) qs.set("tag", tag);
    if (onlyWithUsername) qs.set("onlyWithUsername", "true");
    qs.set("statuses", "new,ready");
    qs.set("limit", String(limit));
    api<{ total: number; usable: number }>(`/api/targets/preview?${qs}`)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [tag, onlyWithUsername, limit]);

  const livePlan = useMemo(() => {
    return calculateInviteThroughput({
      sessionCount: selected.length,
      dailyCapPerSession: dailyCap,
      delayMs,
      successRate: 0.35,
    });
  }, [selected.length, dailyCap, delayMs]);

  const targetCount = preview?.usable || limit;

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectAllActive() {
    setSelected(sessions.filter((s) => s.status === "active").map((s) => s.id));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setPlanResult(null);
    setCreatedJobId("");
    if (!selected.length) {
      setErr("حداقل یک سشن انتخاب کنید");
      return;
    }
    setLoading(true);
    try {
      const res = await api<{
        campaign: { id: string };
        job: { id: string };
        targetCount: number;
        plan: Record<string, unknown>;
      }>("/api/campaigns/invite", {
        method: "POST",
        json: {
          name,
          destination,
          sessionIds: selected,
          delayMs,
          dailyCapPerSession: dailyCap,
          hourlyCapPerSession: hourlyCap,
          safeMode,
          stopOnFloodRatio: 0.12,
          stopOnPrivacyRatio: 0.7,
          targetFilter: {
            tag: tag || undefined,
            onlyWithUsername,
            limit,
          },
        },
      });
      setPlanResult(res.plan);
      setCreatedJobId(res.job.id);
      setMsg(`کمپین ساخته شد · ${formatNumber(res.targetCount)} تارگت · جاب ${res.job.id.slice(0, 8)}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthGate>
      <PageHeader
        title="ادد به گروه"
        subtitle="ساخت کمپین با پیش‌نمایش تارگت، محاسبه ETA و تقسیم بار روی سشن‌ها"
      />
      <Alert>{err}</Alert>
      <Alert type="ok">{msg}</Alert>
      {createdJobId ? (
        <Alert type="info">
          برای مانیتورینگ برو به{" "}
          <Link href={`/jobs/${createdJobId}`}>جزئیات جاب</Link>
        </Alert>
      ) : null}

      <div className="grid two">
        <form className="card" onSubmit={onSubmit}>
          <div className="field">
            <label>نام کمپین</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label>گروه مقصد (@username / لینک)</label>
            <input value={destination} onChange={(e) => setDestination(e.target.value)} required />
          </div>
          <div className="grid two">
            <div className="field">
              <label>تگ تارگت</label>
              <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="اختیاری" />
            </div>
            <div className="field">
              <label>سقف تعداد</label>
              <input type="number" value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
            </div>
          </div>
          <div className="grid two">
            <div className="field">
              <label>تأخیر بین ادد (ms) ≥ 25000</label>
              <input type="number" min={8000} value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>کپ روزانه هر سشن</label>
              <input type="number" min={1} max={30} value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} />
            </div>
          </div>
          <div className="grid two">
            <div className="field">
              <label>کپ ساعتی هر سشن</label>
              <input type="number" min={1} max={10} value={hourlyCap} onChange={(e) => setHourlyCap(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Safe Mode</label>
              <select value={safeMode ? "1" : "0"} onChange={(e) => setSafeMode(e.target.value === "1")}>
                <option value="1">روشن (حفظ سشن)</option>
                <option value="0">خاموش</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>فقط یوزرنیم‌دار (برای سلامت سشن اجباری پیشنهاد می‌شود)</label>
            <select value={onlyWithUsername ? "1" : "0"} onChange={(e) => setOnlyWithUsername(e.target.value === "1")}>
              <option value="1">بله</option>
              <option value="0">خیر</option>
            </select>
          </div>

          <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>سشن‌های اجراکننده ({selected.length})</h3>
            <button type="button" className="btn secondary" onClick={selectAllActive}>انتخاب فعال‌ها</button>
          </div>
          <div className="checkbox-list">
            {sessions.map((s) => (
              <label key={s.id} className="checkbox-item">
                <span>
                  <input type="checkbox" checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />{" "}
                  {s.label || s.phone || s.id.slice(0, 8)} [{s.status}]
                </span>
                <span className="muted">{s.invitesToday}/{s.dailyInviteCap}</span>
              </label>
            ))}
          </div>
          <button className="btn" type="submit" disabled={!selected.length || loading} style={{ marginTop: 14 }}>
            {loading ? "در حال ساخت..." : "شروع کمپین"}
          </button>
        </form>

        <div className="card">
          <h3>پیش‌نمایش زنده</h3>
          <div className="grid two">
            <StatCard label="تارگت قابل استفاده" value={preview?.usable ?? 0} tone="accent" hint={`کل مطابق فیلتر: ${formatNumber(preview?.total || 0)}`} />
            <StatCard label="سشن انتخاب‌شده" value={selected.length} />
          </div>
          <div style={{ height: 12 }} />
          <div className="grid two">
            <div>
              <div className="muted">اکشن تئوری / روز</div>
              <div className="metric small accent">{formatNumber(livePlan.theoreticalPerDay)}</div>
            </div>
            <div>
              <div className="muted">موفقیت مورد انتظار / روز</div>
              <div className="metric small ok">{formatNumber(livePlan.expectedSuccessPerDay)}</div>
            </div>
            <div>
              <div className="muted">اکشن / ساعت</div>
              <div className="metric small">{formatNumber(livePlan.actionsPerHour)}</div>
            </div>
            <div>
              <div className="muted">سشن پیشنهادی</div>
              <div className="metric small">{formatNumber(livePlan.recommendedSessionsForTarget(targetCount))}</div>
            </div>
          </div>
          <div style={{ height: 12 }} />
          <div className="muted">
            ETA برای {formatNumber(targetCount)} تارگت:{" "}
            <strong>{livePlan.etaIso(targetCount) ? formatDate(livePlan.etaIso(targetCount)) : "-"}</strong>
          </div>
          {planResult ? (
            <div style={{ marginTop: 16 }}>
              <h3>نتیجه ساخت</h3>
              <pre style={{ whiteSpace: "pre-wrap", color: "var(--muted)" }}>
                {JSON.stringify(planResult, null, 2)}
              </pre>
            </div>
          ) : null}
        </div>
      </div>
    </AuthGate>
  );
}