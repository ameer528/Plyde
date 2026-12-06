"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";

const SOL = "So11111111111111111111111111111111111111112";

const BADGE = {
  green: { text: "Lower risk", cls: "bg-emerald-400/15 text-emerald-300 border-emerald-400/40" },
  yellow: { text: "Caution", cls: "bg-amber-400/15 text-amber-300 border-amber-400/40" },
  red: { text: "High risk", cls: "bg-rose-500/15 text-rose-300 border-rose-500/40" },
};
const DOT = { ok: "bg-emerald-400", warn: "bg-amber-400", bad: "bg-rose-500" };

const usd = (n) => {
  if (n == null) return "n/a";
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + Math.round(n);
};

export default function Swap() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [ack, setAck] = useState(false);
  const [ready, setReady] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    const pool = new URLSearchParams(window.location.search).get("pool");
    if (!pool) {
      setError("No token selected. Open a token from the Feed and tap Check & swap.");
      return;
    }
    fetch(`/api/token?pool=${encodeURIComponent(pool)}`)
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) throw new Error(j.error || "Request failed");
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, []);

  const label = data?.risk.label;
  const allowed = label === "green" || (label === "yellow" && ack);

  // Start the Jupiter swap box only when the risk gate lets the person through.
  useEffect(() => {
    if (!allowed || !ready || started.current || !data) return;
    if (typeof window === "undefined" || !window.Jupiter) return;
    started.current = true;
    window.Jupiter.init({
      displayMode: "integrated",
      integratedTargetId: "jupiter-plugin",
      formProps: {
        initialInputMint: SOL,
        initialOutputMint: data.token.mint,
        fixedMint: data.token.mint,
      },
    });
  }, [allowed, ready, data]);

  const b = label ? BADGE[label] : null;
  const sm = data?.smartMoney;

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Script
        src="https://plugin.jup.ag/plugin-v1.js"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <Link href="/" className="text-sm text-slate-400">
        ← Back to feed
      </Link>
      <h1 className="mt-3 text-3xl font-bold tracking-tight">Check & swap</h1>
      <p className="mt-1 text-slate-300">Tailwatch checks the token first. Risky tokens are blocked.</p>

      {error && <p className="mt-6 rounded-lg bg-rose-500/15 p-3 text-rose-300">{error}</p>}
      {!data && !error && <p className="mt-6 text-slate-400">Scoring this token from live data…</p>}

      {data && (
        <>
          <div className="mt-6 rounded-xl border border-white/10 bg-[#141a21] p-4">
            <div className="flex items-center gap-3">
              {data.token.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={data.token.image} alt="" className="h-10 w-10 rounded-full bg-white/10" />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
                  {data.token.symbol.slice(0, 1)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold">{data.token.name}</div>
                <div className="text-xs text-slate-400">
                  {data.token.symbol} · {data.token.capType} {usd(data.token.capUsd)} · liq {usd(data.token.liquidityUsd)}
                </div>
              </div>
              <span className={"shrink-0 rounded-full border px-3 py-1 text-sm font-semibold " + b.cls}>
                {data.risk.score}/100
              </span>
            </div>
            <div className={"mt-3 rounded-lg border px-3 py-2 text-sm font-medium " + b.cls}>{b.text}</div>
            <ul className="mt-3 space-y-2 text-sm text-slate-200">
              {data.risk.factors.map((f, i) => (
                <li key={i} className="flex gap-2">
                  <span className={"mt-1.5 h-2 w-2 shrink-0 rounded-full " + DOT[f.level]} />
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
            {sm && (
              <p className="mt-3 rounded-lg bg-black/25 p-3 text-xs text-slate-300">
                Top {sm.tradersChecked} traders: {sm.profitableTraders} profitable, {sm.profitableAndStillHolding} still
                holding, {sm.netBuyers} net buyers.
              </p>
            )}
          </div>

          {label === "red" && (
            <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4">
              <p className="font-semibold text-rose-300">Swap blocked</p>
              <p className="mt-1 text-sm text-slate-200">
                Tailwatch scores this token {data.risk.score}/100, which is high risk. Tokens like this are often traps
                you cannot sell. We do not let you swap them from here.
              </p>
              <a
                href={`https://www.geckoterminal.com/solana/pools/${data.token.poolAddress}`}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block text-sm text-teal-300 underline"
              >
                View it on GeckoTerminal instead
              </a>
            </div>
          )}

          {label === "yellow" && !ack && (
            <div className="mt-4 rounded-xl border border-amber-400/40 bg-amber-400/10 p-4">
              <p className="font-semibold text-amber-300">Caution</p>
              <p className="mt-1 text-sm text-slate-200">
                This token has warning signs (see the reasons above). Only continue with money you can afford to lose.
              </p>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4" onChange={(e) => setAck(e.target.checked)} />
                <span>I understand the risks and I am using my own money.</span>
              </label>
            </div>
          )}

          {label === "green" && (
            <p className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-slate-200">
              Lower risk, but never risk-free. Only swap what you can afford to lose.
            </p>
          )}

          {allowed && (
            <div className="mt-4">
              <p className="mb-2 text-xs text-slate-400">
                Connect your Solana wallet inside the box below. On a phone, open this page inside your wallet app’s
                browser (Phantom or Solflare) for the smoothest connection. Swaps are powered by Jupiter.
              </p>
              <div id="jupiter-plugin" className="min-h-[420px] overflow-hidden rounded-xl" />
            </div>
          )}
        </>
      )}

      <footer className="mt-10 text-center text-xs text-slate-400">
        Data by{" "}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="text-teal-300 underline">
          CoinGecko API
        </a>
        . Swaps by Jupiter. Not financial advice.
      </footer>
    </main>
  );
      }
