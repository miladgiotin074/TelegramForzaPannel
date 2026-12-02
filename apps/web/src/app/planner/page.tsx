"use client";

import { useMemo, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { PageHeader, StatCard } from "@/components/ui";
import { calculateInviteThroughput } from "@/lib/calc";
import { formatDate, formatNumber } from "@/lib/format";

export default function PlannerPage() {
  const [sessions, setSessions] = useState(20);
  const [delayMs, setDelayMs] = useState(8000);
  const [dailyCap, setDailyCap] = useState(40);
  const [targets, setTargets] = useState(5000);
  const [successRate, setSuccessRate] = useState(0.35);
  const [hoursPerDay, setHoursPerDay] = useState(16);

  const plan = useMemo(
    () =>
      calculateInviteThroughput({
        sessionCount: sessions,
        delayMs,
        dailyCapPerSession: dailyCap,
        successRate,
        hoursPerDay,
      }),
    [sessions, delayMs, dailyCap, successRate, hoursPerDay],
  );

  const hours = plan.actionsPerHour > 0 ? Number((targets / plan.actionsPerHour).toFixed(2)) : null;
  const daysByCap =
    plan.expectedSuccessPerDay > 0
      ? Number((targets / plan.expectedSuccessPerDay).toFixed(2))
      : null;

  return (
    <AuthGate>
      <PageHeader
        title="محاسبه‌گر ظرفیت"
        subtitle="برآورد اکشن روزانه، ETA، بودجه سشن و زمان تخلیه صف قبل از اجرای کمپین"
      />

      <div className="grid two">
        <div className="card">
          <div className="field">
            <label>تعداد سشن فعال</label>
            <input type="number" value={sessions} onChange={(e) => setSessions(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>تأخیر بین ادد (ms)</label>
            <input type="number" value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>کپ روزانه هر سشن</label>
            <input type="number" value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>ساعات کاری مفید در روز</label>
            <input type="number" value={hoursPerDay} onChange={(e) => setHoursPerDay(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>تعداد تارگت</label>
            <input type="number" value={targets} onChange={(e) => setTargets(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>نرخ موفقیت تخمینی (0 تا 1)</label>
            <input
              type="number"
              step="0.01"
              min={0.01}
              max={1}
              value={successRate}
              onChange={(e) => setSuccessRate(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="card">
          <div className="grid two">
            <StatCard label="اکشن تئوری / روز" value={plan.theoreticalPerDay} tone="accent" />
            <StatCard label="موفقیت مورد انتظار / روز" value={plan.expectedSuccessPerDay} tone="ok" />
            <StatCard label="شکست مورد انتظار / روز" value={plan.expectedFailsPerDay} tone="warn" />
            <StatCard label="اکشن / ساعت" value={plan.actionsPerHour} />
          </div>
          <div style={{ height: 16 }} />
          <div className="kv">
            <div className="kv-row">
              <span>زمان تخلیه صف (اکشن/ساعت)</span>
              <strong>{hours ?? "-"} ساعت</strong>
            </div>
            <div className="kv-row">
              <span>زمان بر اساس موفقیت روزانه</span>
              <strong>{daysByCap ?? "-"} روز</strong>
            </div>
            <div className="kv-row">
              <span>سشن پیشنهادی</span>
              <strong>{formatNumber(plan.recommendedSessionsForTarget(targets))}</strong>
            </div>
            <div className="kv-row">
              <span>ETA تقریبی</span>
              <strong>{plan.etaIso(targets) ? formatDate(plan.etaIso(targets)) : "-"}</strong>
            </div>
          </div>
          <p className="muted" style={{ marginTop: 14 }}>
            فرمول: min(sessions × dailyCap, sessions × floor(hoursPerDay × 3600000 / delayMs))
            سپس expectedSuccess = theoretical × successRate
          </p>
        </div>
      </div>
    </AuthGate>
  );
}