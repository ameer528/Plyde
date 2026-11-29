import { db } from "../../../db.js";
import { decrypt } from "../../../gmail.js";

export const maxDuration = 60;

const OPT_OUT = `\n\n--\nIf you'd rather not hear from me, just reply "stop" and I won't email you again.`;

function b64url(s) {
  return Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function accessToken(rt) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: rt, grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { token: j.access_token } : { error: j.error || "token_failed" };
}

async function pause(owner, reason) {
  await db().from("autopilot_settings").update({ enabled: false, paused_reason: reason }).eq("owner_email", owner);
}

export async function GET(request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const { data: accounts } = await db().from("autopilot_settings")
    .select("owner_email,rt_enc,daily_cap").eq("enabled", true).eq("killed", false).not("rt_enc", "is", null);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const out = { sent: 0, skipped: 0, paused: 0 };

  for (const a of accounts || []) {
    const owner = a.owner_email;
    const { count } = await db().from("autopilot_queue").select("id", { count: "exact", head: true })
      .eq("owner_email", owner).eq("status", "sent").gte("sent_at", since);
    if ((count || 0) >= a.daily_cap) continue;

    const { data: next } = await db().from("autopilot_queue").select("*")
      .eq("owner_email", owner).eq("status", "approved").order("created_at").limit(1);
    const item = next?.[0];
    if (!item) continue;

    const { data: sup } = await db().from("suppression").select("email").eq("email", item.to_email).maybeSingle();
    if (sup) { await db().from("autopilot_queue").update({ status: "skipped" }).eq("id", item.id); out.skipped++; continue; }

    let rt; try { rt = decrypt(a.rt_enc); } catch { await pause(owner, "Reconnect Gmail"); out.paused++; continue; }
    const tok = await accessToken(rt);
    if (tok.error) { await pause(owner, "Gmail needs reconnecting"); out.paused++; continue; }

    // CHECK: match these arguments to how app/api/gmail/send/route.js calls credit_adjust.
    const { data: bal } = await db().rpc("credit_adjust",
      { p_email: owner, p_delta: -1, p_reason: "send", p_ref: item.id, p_bonus: 0 });
    if (bal === -1) { await pause(owner, "Out of credits"); out.paused++; continue; }

    const subj = `=?UTF-8?B?${Buffer.from(item.subject, "utf8").toString("base64")}?=`;
    const raw = b64url(
      `To: ${item.to_email}\r\nSubject: ${subj}\r\nMIME-Version: 1.0\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` +
      Buffer.from(item.body + OPT_OUT, "utf8").toString("base64"));
    const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${tok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ raw }),
    });

    if (r.ok) {
      await db().from("autopilot_queue").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", item.id);
      if (item.prospect_id) {
        await db().from("prospects").update({ status: "contacted", updated_at: new Date().toISOString() })
          .eq("id", item.prospect_id).eq("owner_email", owner);
        await db().from("activity").insert({ owner_email: owner, prospect_id: item.prospect_id, kind: "sent", channel: "email" });
      }
      out.sent++;
    } else {
      await db().rpc("credit_adjust", { p_email: owner, p_delta: 1, p_reason: "refund", p_ref: `${item.id}-refund`, p_bonus: 0 });
      await db().from("autopilot_queue").update({ status: "failed", error: `gmail ${r.status}` }).eq("id", item.id);
      if ([403, 429].includes(r.status)) { await pause(owner, "Gmail refused a send, paused to protect your account"); out.paused++; }
    }
  }
  return Response.json(out);
      }
