// Server-side only. Looks up ONE token's pool, scores it, and returns the result.
import { scoreRisk } from "../../../lib/risk";
import { getSmartMoney } from "../../../lib/cg";

export const maxDuration = 30;

const BASE = "https://pro-api.coingecko.com/api/v3";

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

export async function GET(request) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return Response.json({ error: "Server is missing COINGECKO_API_KEY." }, { status: 500 });
  const headers = { "x-cg-pro-api-key": key, accept: "application/json" };

  const pool = new URL(request.url).searchParams.get("pool") || "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pool)) {
    return Response.json({ error: "That is not a valid Solana pool address." }, { status: 400 });
  }

  try {
    const res = await fetch(`${BASE}/onchain/networks/solana/pools/${pool}?include=base_token,dex`, {
      headers,
      next: { revalidate: 60 },
    });
    if (!res.ok) return Response.json({ error: `CoinGecko returned ${res.status}` }, { status: 502 });
    const json = await res.json();

    const a = json.data?.attributes || {};
    const tokenId = json.data?.relationships?.base_token?.data?.id;
    const token = (json.included || []).find((i) => i.type === "token" && i.id === tokenId)?.attributes || {};
    if (!token.address) return Response.json({ error: "Could not find this token." }, { status: 404 });

    const poolObj = {
      priceUsd: num(a.base_token_price_usd),
      fdvUsd: num(a.fdv_usd),
      marketCapUsd: num(a.market_cap_usd),
      liquidityUsd: num(a.reserve_in_usd),
      volume24h: num(a.volume_usd?.h24),
      change24h: num(a.price_change_percentage?.h24),
      createdAt: a.pool_created_at || null,
    };

    let info = null;
    try {
      const r = await fetch(`${BASE}/onchain/networks/solana/tokens/${token.address}/info`, {
        headers,
        next: { revalidate: 300 },
      });
      if (r.ok) info = (await r.json()).data?.attributes || null;
    } catch (e) {
      info = null;
    }

    const smartMoney = await getSmartMoney(token.address);
    const risk = scoreRisk({
      pool: poolObj,
      holders: info?.holders || null,
      verified: info?.gt_verified === true,
      traders: smartMoney,
    });

    return Response.json({
      token: {
        name: token.name || (a.name || "").split(" / ")[0],
        symbol: token.symbol || "?",
        image: token.image_url || null,
        mint: token.address,
        poolAddress: pool,
        priceUsd: poolObj.priceUsd,
        capUsd: poolObj.marketCapUsd ?? poolObj.fdvUsd,
        capType: poolObj.marketCapUsd != null ? "market cap" : "FDV",
        liquidityUsd: poolObj.liquidityUsd,
        volume24h: poolObj.volume24h,
      },
      risk,
      smartMoney,
    });
  } catch (e) {
    return Response.json({ error: "Could not reach CoinGecko." }, { status: 502 });
  }
    }
