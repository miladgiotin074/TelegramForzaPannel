"use client";

import { FormEvent, useEffect, useState } from "react";
import { AuthGate } from "@/components/AuthGate";
import { api } from "@/lib/api";

type Worker = {
  id: string;
  host: string;
  label: string | null;
  enabled: boolean;
  weight: number;
  lastOkAt: string | null;
  lastError: string | null;
  _count?: { sessions: number };
};

export default function WorkersPage() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [host, setHost] = useState("");
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    const res = await api<{ workers: Worker[] }>("/api/workers");
    setWorkers(res.workers);
  }

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api("/api/workers", {
        method: "POST",
        json: { host: host.replace(/^https?:\/\//, "").replace(/\/$/, ""), token, enabled: true },
      });
      setHost("");
      setToken("");
      setMsg("Worker ذخیره شد");
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "failed");
    }
  }

  return (
    <AuthGate>
      <h1 className="page-title">Cloudflare Workers</h1>
      <p className="page-sub">تونل خروجی MTProto — تمام اتصال‌های teleproto از این مسیر می‌روند</p>
      {err ? <div className="toast">{err}</div> : null}
      {msg ? <div className="toast oktoast">{msg}</div> : null}

      <form className="card" onSubmit={onSubmit} style={{ maxWidth: 720 }}>
        <h3>افزودن Worker</h3>
        <div className="field">
          <label>Hostname (بدون https)</label>
          <input placeholder="tg-tunnel.account.workers.dev" value={host} onChange={(e) => setHost(e.target.value)} />
        </div>
        <div className="field">
          <label>Token اختیاری</label>
          <input value={token} onChange={(e) => setToken(e.target.value)} />
        </div>
        <button className="btn" type="submit">ذخیره</button>
      </form>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Host</th>
                <th>Weight</th>
                <th>Sessions</th>
                <th>Last OK</th>
                <th>Error</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => (
                <tr key={w.id}>
                  <td>{w.host}</td>
                  <td>{w.weight}</td>
                  <td>{w._count?.sessions ?? 0}</td>
                  <td>{w.lastOkAt ? new Date(w.lastOkAt).toLocaleString() : "-"}</td>
                  <td className="muted">{w.lastError || "-"}</td>
                  <td className="row">
                    <button
                      className="btn secondary"
                      onClick={async () => {
                        const res = await api<{ ok: boolean; error?: string }>(`/api/workers/${w.id}/test`, { method: "POST" });
                        setMsg(res.ok ? `OK: ${w.host}` : `Fail: ${res.error}`);
                        await load();
                      }}
                    >
                      تست
                    </button>
                    <button
                      className="btn danger"
                      onClick={async () => {
                        await api(`/api/workers/${w.id}`, { method: "DELETE" });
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
      </div>
    </AuthGate>
  );
}