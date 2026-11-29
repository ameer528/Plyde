import { db } from "./db";

const TTL_MS = 30 * 86400000;
const FORMAT = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

function flag(v) {
  return String(v) === "true";
}

export async function checkMailbox(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (!FORMAT.test(email)) {
    return { email, status: "invalid", reason: "This is not a valid email address." };
  }
  const key = process.env.QEV_API_KEY;
  if (!key) return { email, status: "unchecked", reason: "" };

  try {
    const { data } = await db()
      .from("email_checks")
      .select("status,reason,checked_at")
      .eq("email", email)
      .maybeSingle();
    if (data && Date.now() - new Date(data.checked_at).getTime() < TTL_MS) {
      return { email, status: data.status, reason: data.reason || "", cached: true };
    }
  } catch {}

  let out;
  try {
    const res = await fetch(
      "https://api.quickemailverification.com/v1/verify?email=" +
        encodeURIComponent(email) +
        "&apikey=" +
        encodeURIComponent(key),
      { signal: AbortSignal.timeout(20000) }
    );
    if (res.status === 402 || res.status === 429) {
      return {
        email,
        status: "risky",
        reason: "The email checker is at its limit right now. Try again later.",
        limited: true,
      };
    }
    if (!res.ok) {
      return { email, status: "risky", reason: "This address could not be checked right now." };
    }
    const j = await res.json();
    const why = String(j.reason || "");
    if (j.result === "invalid") {
      out = {
        status: "invalid",
        reason:
          why === "rejected_email"
            ? "This mailbox does not exist."
            : why === "invalid_domain" || why === "no_mx_record"
            ? "This domain cannot receive email."
            : "This address is not valid.",
      };
    } else if (flag(j.disposable)) {
      out = { status: "invalid", reason: "This is a disposable address." };
    } else if (j.result === "valid" && flag(j.accept_all)) {
      out = {
        status: "risky",
        reason: "This domain accepts every address, so the mailbox cannot be confirmed.",
      };
    } else if (j.result === "valid" && String(j.safe_to_send) !== "false") {
      out = { status: "valid", reason: "" };
    } else {
      out = { status: "risky", reason: "This address could not be confirmed." };
    }
  } catch {
    return { email, status: "risky", reason: "This address could not be checked right now." };
  }

  try {
    await db()
      .from("email_checks")
      .upsert(
        { email, status: out.status, reason: out.reason, checked_at: new Date().toISOString() },
        { onConflict: "email" }
      );
  } catch {}
  return { email, ...out };
  }
