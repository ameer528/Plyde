import { db, owner } from "../../../db.js";

export async function GET(request) {
  const email = owner(request);
  if (!email) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { data } = await db().from("autopilot_queue")
    .select("id,to_email,subject,body").eq("owner_email", email).eq("status", "review")
    .order("created_at").limit(20);
  return Response.json({ items: data || [] });
}

export async function POST(request) {
  const email = owner(request);
  if (!email) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { items } = await request.json().catch(() => ({}));
  if (!Array.isArray(items) || !items.length) return Response.json({ error: "No items" }, { status: 400 });

  const { data: st } = await db().from("autopilot_settings")
    .select("reviewed_count,killed").eq("owner_email", email).maybeSingle();
  if (st?.killed) return Response.json({ error: "Autopilot is stopped" }, { status: 403 });
  let reviewed = st?.reviewed_count ?? 0;

  const rows = [];
  for (const it of items.slice(0, 100)) {
    const to = String(it.to || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || !it.subject || !it.body) continue;
    const { data: sup } = await db().from("suppression").select("email").eq("email", to).maybeSingle();
    if (sup) continue;
    const { data: dup } = await db().from("autopilot_queue").select("id")
      .eq("owner_email", email).eq("to_email", to).limit(1);
    if (dup?.length) continue;
    rows.push({
      owner_email: email, prospect_id: it.prospectId || null, to_email: to,
      subject: String(it.subject).slice(0, 200), body: String(it.body).slice(0, 5000),
      status: reviewed < 10 ? "review" : "approved",
    });
  }
  if (rows.length) {
    const { error } = await db().from("autopilot_queue").insert(rows);
    if (error) return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json({ ok: true, queued: rows.length });
}

export async function PATCH(request) {
  const email = owner(request);
  if (!email) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id, decision } = await request.json().catch(() => ({}));
  if (!id || !["approve", "skip"].includes(decision))
    return Response.json({ error: "Bad request" }, { status: 400 });
  const status = decision === "approve" ? "approved" : "skipped";
  const { data } = await db().from("autopilot_queue").update({ status })
    .eq("id", id).eq("owner_email", email).eq("status", "review").select("id");
  if (data?.length && decision === "approve") {
    const { data: st } = await db().from("autopilot_settings")
      .select("reviewed_count").eq("owner_email", email).maybeSingle();
    await db().from("autopilot_settings").upsert(
      { owner_email: email, reviewed_count: (st?.reviewed_count ?? 0) + 1 }, { onConflict: "owner_email" });
  }
  return Response.json({ ok: true });
  }
