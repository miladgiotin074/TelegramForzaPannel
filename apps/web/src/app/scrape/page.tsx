"use client";

import { FormEvent, useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { api } from "@/lib/api";

type Session = { id: string; label: string | null; phone: string | null; status: string };

export default function ScrapePage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [source, setSource] = useState("");
  const [tag, setTag] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [maxUsers, setMaxUsers] = useState(2000);
  const [onlyWithUsername, setOnlyWithUsername] = useState(true);
  const [delayMs, setDelayMs] = useState(4000);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<{ sessions: Session[] }>("/api/sessions")
      .then((r) => {
        setSessions(r.sessions);
        const active = r.sessions.find((s) => s.status === "active") || r.sessions[0];
        if (active) setSessionId(active.id);
      })
      .catch((e) => setErr(e.message));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      const res = await api<{ job: { id: string } }>("/api/jobs/scrape", {
        method: "POST",
        json: {
          source,
          sessionIds: [sessionId],
          tag: tag || undefined,
          maxUsers,
          onlyWithUsername,
          excludeBots: true,
          delayMs,
        },
      });
      setMsg(`جاب scrape ساخته شد: ${res.job.id}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    }
  }

  return (
    <AuthGate>
      <h1 className="page-title">جمع‌آوری کاربران</h1>
      <p className="page-sub">استخراج اعضا از گروه/سوپرگروه سورس با teleproto</p>
      {err ? <div className="toast">{err}</div> : null}
      {msg ? <div className="toast oktoast">{msg}</div> : null}

      <form className="card" onSubmit={onSubmit} style={{ maxWidth: 760 }}>
        <div className="field">
          <label>گروه سورس (@username یا لینک)</label>
          <input value={source} onChange={(e) => setSource(e.target.value)} required />
        </div>
        <div className="field">
          <label>سشن اجراکننده</label>
          <select value={sessionId} onChange={(e) => setSessionId(e.target.value)} required>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {(s.label || s.phone || s.id).slice(0, 40)} [{s.status}]
              </option>
            ))}
          </select>
        </div>
        <div className="grid two">
          <div className="field">
            <label>تگ ذخیره</label>
            <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="campaign-a" />
          </div>
          <div className="field">
            <label>حداکثر کاربر</label>
            <input type="number" value={maxUsers} onChange={(e) => setMaxUsers(Number(e.target.value))} />
          </div>
        </div>
        <div className="grid two">
          <div className="field">
            <label>تأخیر (ms)</label>
            <input type="number" value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} />
          </div>
          <div className="field">
            <label>فقط با یوزرنیم</label>
            <select value={onlyWithUsername ? "1" : "0"} onChange={(e) => setOnlyWithUsername(e.target.value === "1")}>
              <option value="0">خیر</option>
              <option value="1">بله</option>
            </select>
          </div>
        </div>
        <button className="btn" type="submit">شروع جمع‌آوری</button>
      </form>
    </AuthGate>
  );
}