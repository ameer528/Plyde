"use client";
import { useEffect, useState } from "react";
import { post } from "../ui.js";

export default function AutopilotPage() {
  const [s, setS] = useState(null);
  const [items, setItems] = useState([]);
  const [msg, setMsg] = useState("");

  async function load() {
    const a = await fetch("/api/autopilot").then(r => r.json()).catch(() => null);
    const q = await fetch("/api/autopilot/queue").then(r => r.json()).catch(() => ({ items: [] }));
    setS(a); setItems(q.items || []);
  }
  useEffect(() => { load(); }, []);

  async function act(action, extra = {}) {
    const r = await post("/api/autopilot", { action, ...extra });
    setMsg(r.ok ? "" : (r.json?.error || "Something went wrong"));
    load();
  }
  async function review(id, decision) {
    await fetch("/api/autopilot/queue", { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, decision }) });
    load();
  }

  if (!s) return <main className="narrow"><p className="lead">Loading…</p></main>;
  return (
    <main className="narrow">
      <h1 className="h1s">Autopilot</h1>
      <p className="lead">
        {s.enabled ? "Running." : s.killed ? "Stopped." : "Off."}
        {s.pausedReason ? ` ${s.pausedReason}.` : ""} Sent in the last 24h: {s.sentLast24h} of {s.dailyCap}.
      </p>
      {s.needReview > 0 && <p className="note">You approve your first 10 emails. {s.needReview} to go.</p>}
      {msg && <p className="msg error">{msg}</p>}
      <div className="ctas">
        {!s.enabled && <button className="btn solid" onClick={() => act("enable")}>Turn on Autopilot</button>}
        {s.enabled && <button className="btn" onClick={() => act("pause")}>Pause</button>}
        <button className="btn" onClick={() => { if (confirm("Stop everything and remove Gmail access from Plyde's servers?")) act("kill"); }}>Stop everything</button>
      </div>
      {items.map(it => (
        <div className="paper" key={it.id}>
          <p className="note-s">To: {it.to_email}</p>
          <p><b>{it.subject}</b></p>
          <p style={{ whiteSpace: "pre-wrap" }}>{it.body}</p>
          <div className="ctas">
            <button className="btn solid" onClick={() => review(it.id, "approve")}>Approve</button>
            <button className="btn" onClick={() => review(it.id, "skip")}>Skip</button>
          </div>
        </div>
      ))}
    </main>
  );
          }
