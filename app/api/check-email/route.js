import { NextResponse } from "next/server";
import { owner } from "../../db";
import { checkMailbox } from "../../emailcheck";
import { checkLimit } from "../../usage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request) {
  if (!owner(request)) {
    return NextResponse.json({ error: "Connect Gmail first." }, { status: 401 });
  }
  let b;
  try {
    b = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const list = Array.isArray(b.emails)
    ? b.emails.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 25)
    : [];
  if (!list.length) return NextResponse.json({ results: [], best: null, limited: false });

  const lim = await checkLimit(request, "checkmail", 0, 5000);
  if (!lim.allowed) {
    return NextResponse.json({ error: "Too many checks today." }, { status: 429 });
  }

  const results = [];
  let best = null;

  if (b.mode === "each") {
    for (let i = 0; i < list.length; i += 4) {
      const chunk = await Promise.all(list.slice(i, i + 4).map((e) => checkMailbox(e)));
      results.push(...chunk);
    }
  } else {
    for (const e of list.slice(0, 3)) {
      const r = await checkMailbox(e);
      results.push(r);
      if (r.status === "valid" || r.status === "unchecked") {
        best = r.email;
        break;
      }
    }
  }

  return NextResponse.json({
    results,
    best,
    limited: results.some((r) => r.limited),
  });
}
