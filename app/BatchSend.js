"use client";

import { useState, useRef, useEffect } from "react";
import { post } from "./ui";
import ReplyHelper from "./ReplyHelper";

const BATCH_MAX = 20;
const GAP_MIN = 45;
const GAP_MAX = 120;

function loadDraft(site) {
  try {
    return JSON.parse(localStorage.getItem("plyde_draft_" + site) || "null");
  } catch {
    return null;
  }
}

function savedName() {
  try {
    return localStorage.getItem("plyde_name") || "";
  } catch {
    return "";
  }
}

function fillName(text, name) {
  return name ? String(text).replace(/\[Your name\]/gi, name) : text;
}

function prepare(card, sentLog) {
  const email = card.drafts && card.drafts.email;
  if (!email) return null;
  const saved = loadDraft(card.site) || {};
  const myName = savedName();
  const found = card.emails && card.emails[0] ? card.emails[0].email : "";
  const to = String(saved.to !== undefined ? saved.to : found).trim();
  const subject =
    saved.subject !== undefined ? saved.subject : fillName(email.subject, myName);
  const body = saved.body !== undefined ? saved.body : fillName(email.body, myName);
  let state = "ready";
  let why = "Ready to send";
  const already = sentLog.some(
    (x) =>
      x.site === card.site ||
      (to && String(x.to || "").toLowerCase() === to.toLowerCase())
  );
  if (already) {
    state = "sent";
    why = "Already emailed";
  } else if (!to.includes("@")) {
    state = "no-email";
    why = "No email address found";
  } else if (/\[[^\]]+\]/.test(subject + " " + body)) {
    state = "edit";
    why = "Replace the [placeholders] in the card first";
  }
  return { site: card.site, to, subject, body, state, why, fit: card.fit_score || 0 };
}

export default function BatchSend({ cards, sentLog, gmail, onSent }) {
  const [picked, setPicked] = useState({});
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState([]);
  const [countdown, setCountdown] = useState(0);
  const [credits, setCredits] = useState(null);
  const [checks, setChecks] = useState({});
  const [, setTick] = useState(0);
  const stopRef = useRef(false);

  useEffect(() => {
    fetch("/api/credits?balanceOnly=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && typeof j.balance === "number") setCredits(j.balance);
      })
      .catch(() => {});
  }, []);

  const base = cards
    .map((c) => prepare(c, sentLog))
    .filter(Boolean)
    .filter((r) => r.state !== "no-email");

  const pending = base
    .filter((r) => r.state === "ready")
    .map((r) => r.to.toLowerCase())
    .filter((e) => checks[e] === undefined)
    .slice(0, 20);
  const pendingKey = pending.join("|");

  useEffect(() => {
    if (!pending.length) return;
    let cancelled = false;
    function markUnchecked() {
      setChecks((prev) => {
        const next = { ...prev };
        pending.forEach((e) => {
          if (next[e] === undefined) next[e] = "unchecked";
        });
        return next;
      });
    }
    fetch("/api/check-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emails: pending, mode: "each" }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled) return;
        setChecks((prev) => {
          const next = { ...prev };
          if (j && Array.isArray(j.results)) {
            j.results.forEach((x) => {
              next[String(x.email).toLowerCase()] = x.status;
            });
          }
          pending.forEach((e) => {
            if (next[e] === undefined) next[e] = "unchecked";
          });
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) markUnchecked();
      });
    return () => {
      cancelled = true;
    };
  }, [pendingKey]);

  const rows = base
    .map((r) => {
      if (r.state !== "ready") return r;
      const st = checks[r.to.toLowerCase()];
      if (st === "invalid") return null;
      if (st === "risky") {
        return { ...r, state: "risky", why: "Can't confirm this address, so it is skipped" };
      }
      if (st === undefined) {
        return { ...r, state: "checking", why: "Checking this address..." };
      }
      return r;
    })
    .filter(Boolean)
    .sort((a, b) => b.fit - a.fit);
  const ready = rows.filter((r) => r.state === "ready");
  const chosen = ready.filter((r) => picked[r.site]);

  if (rows.length === 0) return null;

  const cap = credits === null ? BATCH_MAX : Math.max(0, Math.min(BATCH_MAX, credits));

  function add(line) {
    setLines((p) => [...p, line]);
  }

  function toggle(site) {
    setPicked((p) => {
      const next = { ...p };
      if (next[site]) {
        delete next[site];
      } else if (Object.keys(next).filter((k) => next[k]).length < BATCH_MAX) {
        next[site] = true;
      }
      return next;
    });
  }

  function selectFirst() {
    const next = {};
    ready.slice(0, BATCH_MAX).forEach((r) => {
      next[r.site] = true;
    });
    setPicked(next);
  }

  async function run(source) {
    if (cap === 0) {
      add("You are out of credits. Open Credits to top up.");
      return;
    }
    const list = source.slice(0, cap);
    if (!list.length) return;
    if (!gmail.connected) {
      add("Connect Gmail first.");
      return;
    }
    const left = source.length - list.length;
    const ok = window.confirm(
      `Send ${list.length} email${list.length > 1 ? "s" : ""} from ${gmail.email || "your Gmail"}? This uses ${list.length} credit${list.length > 1 ? "s" : ""}.\n\nThey go out one at a time, about 1 to 2 minutes apart. Keep this page open and your screen on until it finishes.` +
        (left > 0 ? `\n\n${left} more will wait for the next batch.` : "")
    );
    if (!ok) return;

    stopRef.current = false;
    setRunning(true);
    setLines([]);
    let lock = null;
    try {
      if (navigator.wakeLock) lock = await navigator.wakeLock.request("screen");
    } catch {}

    let sent = 0;
    for (let i = 0; i < list.length; i++) {
      if (stopRef.current) {
        add("Stopped. The rest were not sent.");
        break;
      }
      const r = list[i];
      const res = await post("/api/gmail/send", {
        to: r.to,
        subject: r.subject,
        body: r.body,
        approved: true,
      });
      if (res.ok) {
        sent++;
        onSent(r.site, r.to, r.subject);
        add(`Sent to ${r.to}`);
        if (res.json && typeof res.json.creditsLeft === "number") {
          setCredits(res.json.creditsLeft);
        }
      } else {
        const err = (res.json && res.json.error) || "Could not send.";
        add(`Skipped ${r.to}: ${err}`);
        if (res.json && res.json.credits) {
          add("Stopped. You are out of credits.");
          setCredits(0);
          break;
        }
        if (res.json && res.json.reconnect) {
          if (gmail.refresh) gmail.refresh();
          add("Stopped. Reconnect Gmail and try again.");
          break;
        }
        if (/daily limit/i.test(err)) {
          add("Stopped. Come back tomorrow for the rest.");
          break;
        }
      }
      if (i < list.length - 1) {
        const wait = GAP_MIN + Math.floor(Math.random() * (GAP_MAX - GAP_MIN));
        for (let s = wait; s > 0; s--) {
          if (stopRef.current) break;
          setCountdown(s);
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        setCountdown(0);
      }
    }

    add(`Finished. ${sent} sent.`);
    try {
      if (lock) await lock.release();
    } catch {}
    setPicked({});
    setRunning(false);
  }

  const line = { margin: "6px 0", fontSize: "14px" };
  const rowStyle = {
    borderTop: "1px solid rgba(128,128,128,0.35)",
    padding: "12px 0",
  };

  return (
    <div style={{ marginTop: "40px" }}>
      <h2>Send a batch</h2>
      <p className="sub">
        Send everything that is ready in one tap, or tick the emails you want, up to {BATCH_MAX} at
        a time. Plyde sends them one by one, about 1 to 2 minutes apart, so your Gmail is not
        flagged. Keep this page open while it runs.
      </p>
      <p className="note-s">
        Credits:{" "}
        <b>{credits === null ? "..." : credits}</b> (1 credit per email).{" "}
        <a href="/credits">View history</a>
      </p>

      <div className="actions" style={{ marginBottom: "12px" }}>
        <button
          className="btn solid"
          disabled={running || ready.length === 0 || cap === 0}
          onClick={() => run(ready)}
        >
          {running ? "Sending..." : `Send all ready (${Math.min(cap, ready.length)})`}
        </button>
        <button className="btn" disabled={running} onClick={selectFirst}>
          Select first {Math.min(BATCH_MAX, ready.length)} ready
        </button>
        <button className="btn" disabled={running} onClick={() => setTick((n) => n + 1)}>
          Refresh list
        </button>
      </div>
      {credits === 0 && (
        <p className="msg">You are out of credits. Open Credits to top up.</p>
      )}

      {rows.map((r) => (
        <div key={r.site} style={rowStyle}>
          <label style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
            <input
              type="checkbox"
              disabled={running || r.state !== "ready"}
              checked={!!picked[r.site]}
              onChange={() => toggle(r.site)}
              style={{ marginTop: "4px" }}
            />
            <span>
              <b>{r.site}</b>
              <br />
              <span className="note-s">
                {r.to} · {r.why}
              </span>
            </span>
          </label>
          {r.state === "ready" && (
            <details style={{ marginLeft: "28px" }}>
              <summary className="note-s">Preview</summary>
              <p style={{ ...line, fontWeight: 600 }}>{r.subject}</p>
              <p style={{ ...line, whiteSpace: "pre-wrap" }}>{r.body}</p>
            </details>
          )}
        </div>
      ))}

      <div className="actions" style={{ marginTop: "16px" }}>
        <button
          className="btn"
          disabled={running || chosen.length === 0 || cap === 0}
          onClick={() => run(chosen)}
        >
          {running ? "Sending..." : `Send ticked (${chosen.length})`}
        </button>
        {running && (
          <button className="btn" onClick={() => (stopRef.current = true)}>
            Stop
          </button>
        )}
      </div>

      {running && countdown > 0 && (
        <p className="note-s">Next email in {countdown}s. Keep this page open.</p>
      )}
      {lines.map((l, i) => (
        <p key={i} className="note-s" style={{ margin: "4px 0" }}>
          {l}
        </p>
      ))}
      <p className="note-s">
        Every address is checked before it can be sent, and addresses that don't exist are hidden.
        An opt-out line is added to every email.
      </p>

      <ReplyHelper sentLog={sentLog} />
    </div>
  );
              }
