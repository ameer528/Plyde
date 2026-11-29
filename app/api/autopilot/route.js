import { db, owner } from "../../db.js";
import { readSession, encrypt } from "../../gmail.js";

export async function GET(request) {
  const email = owner(request);
  if (!email) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await db().from("autopilot_settings")
    .select("enabled,killed,paused_reason,daily_cap,reviewed_count").eq("owner_email", email).maybeSingle();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db().from("autopilot_queue").select("id", { count: "exact", head: true })
    .eq("owner_email", email).eq("status", "sent").gte("sent_at", since);
  const { count: review } = await db().from("autopilot_queue").select("id", { count: "exact", head: true })
    .eq("owner_email", email).eq("status", "review");
  return Response.json({
    enabled: !!data?.enabled, killed: !!data?.killed, pausedReason: data?.paused_reason || null,
    dailyCap: data?.daily_cap ?? 20, reviewed: data?.reviewed_count ?? 0,
    needReview: Math.max(0, 10 - (data?.reviewed_count ?? 0)),
    sentLast24h: count || 0, awaitingReview: review || 0,
  });
}

export async function POST(request) {
  const email = owner(request);
  if (!email) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const action = body.action;
  const row = { owner_email: email, updated_at: new Date().toISOString() };

  if (action === "enable") {
    const s = await readSession(request);
    if (!s?.rt) return Response.json({ error: "Reconnect Gmail first" }, { status: 400 });
    row.rt_enc = encrypt(s.rt);
    row.enabled = true; row.killed = false; row.paused_reason = null;
    if (body.dailyCap) row.daily_cap = Math.min(100, Math.max(1, parseInt(body.dailyCap, 10) || 20));
  } else if (action === "pause") {
    row.enabled = false;
  } else if (action === "kill") {
    row.enabled = false; row.killed = true; row.rt_enc = null; row.paused_reason = "Stopped by you";
    await db().from("autopilot_queue").update({ status: "skipped" })
      .eq("owner_email", email).in("status", ["review", "approved"]);
  } else if (action === "cap") {
    row.daily_cap = Math.min(100, Math.max(1, parseInt(body.dailyCap, 10) || 20));
  } else {
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }
  const { error } = await db().from("autopilot_settings").upsert(row, { onConflict: "owner_email" });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
  }
