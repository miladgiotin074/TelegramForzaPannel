"use client";

import { FormEvent, useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Alert, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";

export default function SettingsPage() {
  const [inviteDelay, setInviteDelay] = useState(25000);
  const [scrapeDelay, setScrapeDelay] = useState(4000);
  const [dailyCap, setDailyCap] = useState(20);
  const [hourlyCap, setHourlyCap] = useState(5);
  const [floodSleep, setFloodSleep] = useState(25);
  const [minGap, setMinGap] = useState(20000);
  const [restEvery, setRestEvery] = useState(4);
  const [restMs, setRestMs] = useState(180000);
  const [floodRatio, setFloodRatio] = useState(0.12);
  const [privacyRatio, setPrivacyRatio] = useState(0.7);
  const [requireCf, setRequireCf] = useState(true);
  const [safeMode, setSafeMode] = useState(true);
  const [separateRoles, setSeparateRoles] = useState(true);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<{ settings: Record<string, unknown> }>("/api/settings")
      .then((r) => {
        const s = r.settings || {};
        if (s.defaultInviteDelayMs) setInviteDelay(Number(s.defaultInviteDelayMs));
        if (s.defaultScrapeDelayMs) setScrapeDelay(Number(s.defaultScrapeDelayMs));
        if (s.defaultDailyInviteCap) setDailyCap(Number(s.defaultDailyInviteCap));
        if (s.defaultHourlyInviteCap) setHourlyCap(Number(s.defaultHourlyInviteCap));
        if (s.floodSleepThreshold) setFloodSleep(Number(s.floodSleepThreshold));
        if (s.minActionGapMs) setMinGap(Number(s.minActionGapMs));
        if (s.restEveryNInvites) setRestEvery(Number(s.restEveryNInvites));
        if (s.restMs) setRestMs(Number(s.restMs));
        if (s.stopOnFloodRatio) setFloodRatio(Number(s.stopOnFloodRatio));
        if (s.stopOnPrivacyRatio) setPrivacyRatio(Number(s.stopOnPrivacyRatio));
        if (typeof s.requireCfWorker === "boolean") setRequireCf(s.requireCfWorker);
        if (typeof s.safeMode === "boolean") setSafeMode(s.safeMode);
        if (typeof s.separateScrapeInviteSessions === "boolean") {
          setSeparateRoles(s.separateScrapeInviteSessions);
        }
      })
      .catch((e) => setErr(e.message));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          defaultInviteDelayMs: inviteDelay,
          defaultScrapeDelayMs: scrapeDelay,
          defaultDailyInviteCap: dailyCap,
          defaultHourlyInviteCap: hourlyCap,
          floodSleepThreshold: floodSleep,
          minActionGapMs: minGap,
          restEveryNInvites: restEvery,
          restMs,
          stopOnFloodRatio: floodRatio,
          stopOnPrivacyRatio: privacyRatio,
          requireCfWorker: requireCf,
          safeMode,
          separateScrapeInviteSessions: separateRoles,
        },
      });
      setMsg("تنظیمات ایمنی ذخیره شد");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    }
  }

  return (
    <AuthGate>
      <PageHeader
        title="تنظیمات ایمنی سشن"
        subtitle="هدف: کمترین فشار روی اکانت‌ها برای جلوگیری از flood / peer_flood / limited"
      />
      <Alert>{err}</Alert>
      <Alert type="ok">{msg}</Alert>
      <Alert type="info">
        Safe Mode روشن باشد: سیستم خودش delay و کپ را کف‌گذاری می‌کند و ادد بدون یوزرنیم را رد می‌کند.
      </Alert>

      <form className="card" onSubmit={onSubmit} style={{ maxWidth: 760 }}>
        <div className="grid two">
          <div className="field">
            <label>تأخیر ادد (ms) — پیشنهادی ≥ 25000</label>
            <input type="number" value={inviteDelay} onChange={(e) => setInviteDelay(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>تأخیر scrape (ms) — پیشنهادی ≥ 4000</label>
            <input type="number" value={scrapeDelay} onChange={(e) => setScrapeDelay(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>کپ روزانه هر سشن</label>
            <input type="number" value={dailyCap} onChange={(e) => setDailyCap(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>کپ ساعتی هر سشن</label>
            <input type="number" value={hourlyCap} onChange={(e) => setHourlyCap(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>حداقل فاصله بین اکشن‌های یک سشن (ms)</label>
            <input type="number" value={minGap} onChange={(e) => setMinGap(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>استراحت بعد از هر N ادد موفق</label>
            <input type="number" value={restEvery} onChange={(e) => setRestEvery(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>مدت استراحت (ms)</label>
            <input type="number" value={restMs} onChange={(e) => setRestMs(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>Flood sleep threshold (ثانیه)</label>
            <input type="number" value={floodSleep} onChange={(e) => setFloodSleep(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>آستانه توقف روی flood ratio</label>
            <input type="number" step="0.01" value={floodRatio} onChange={(e) => setFloodRatio(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>آستانه توقف روی privacy ratio</label>
            <input type="number" step="0.01" value={privacyRatio} onChange={(e) => setPrivacyRatio(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>Safe Mode</label>
            <select value={safeMode ? "1" : "0"} onChange={(e) => setSafeMode(e.target.value === "1")}>
              <option value="1">روشن (پیشنهادی)</option>
              <option value="0">خاموش</option>
            </select>
          </div>
          <div className="field">
            <label>جداسازی نقش scrape / invite</label>
            <select value={separateRoles ? "1" : "0"} onChange={(e) => setSeparateRoles(e.target.value === "1")}>
              <option value="1">بله</option>
              <option value="0">خیر</option>
            </select>
          </div>
          <div className="field">
            <label>اجبار Cloudflare Worker</label>
            <select value={requireCf ? "1" : "0"} onChange={(e) => setRequireCf(e.target.value === "1")}>
              <option value="1">بله</option>
              <option value="0">خیر (فقط دیباگ)</option>
            </select>
          </div>
        </div>
        <button className="btn" type="submit">ذخیره تنظیمات ایمنی</button>
      </form>
    </AuthGate>
  );
}