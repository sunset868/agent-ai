/*
 * DATA · where your agent's information comes from.
 * This implementation fetches recent price candles and funding rates for a requested asset
 * using the free Hyperliquid public API. It also fetches the current spot price from
 * CoinGecko and the mid price from Hyperliquid. A second independent price source –
 * DefiLlama – is added. The method now flags a discrepancy when the two price sources
 * (CoinGecko and DefiLlama) differ by more than 2%.
 *
 * Added: retry logic (up to 2 retries), 10‑second timeout per request, and an in‑memory
 * cache that stores results for 5 minutes to avoid duplicate network calls.
 */

import fetch, { RequestInit, Response } from "node-fetch";

export type Candle = {
  time: number; // opening timestamp in ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Funding = {
  time: number; // timestamp in ms
  fundingRate: number;
  premium: number;
};

export type Data = {
  asset: string;
  horizonHours: number;
  candles: Candle[];
  funding: Funding[];
  spotPrice: number; // primary price from CoinGecko
  secondaryPrice: number; // price from DefiLlama
  priceDiscrepancy: boolean; // true if >2% difference between primary and secondary
  hyperliquidMid: number; // secondary price from Hyperliquid allMids
  fetchedAt: string;
};

/* -------------------------------------------------------------------------- */
/* Helper: request with retry, timeout and caching */
/* -------------------------------------------------------------------------- */

// In‑memory cache: key -> {data, expires}
const cache = new Map<string, { data: any; expires: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_RETRIES = 2;
const REQUEST_TIMEOUT_MS = 10_000; // 10 seconds

async function fetchWithRetry(url: string, init?: RequestInit, cacheKey?: string): Promise<any> {
  const now = Date.now();
  if (cacheKey) {
    const entry = cache.get(cacheKey);
    if (entry && entry.expires > now) {
      return entry.data;
    }
  }

  let attempt = 0;
  while (attempt <= MAX_RETRIES) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const response: Response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      const json = await response.json();
      if (cacheKey) {
        cache.set(cacheKey, { data: json, expires: now + CACHE_TTL_MS });
      }
      return json;
    } catch (e) {
      attempt++;
      if (attempt > MAX_RETRIES) {
        throw new Error(`Failed after ${MAX_RETRIES + 1} attempts: ${(e as Error).message}`);
      }
      // wait a bit before retrying
      await new Promise(r => setTimeout(r, 200));
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Parsing request */
/* -------------------------------------------------------------------------- */

function parseRequest(request: string): { asset: string; horizonHours: number } | null {
  const parts = request.split(",").map(p => p.trim());
  if (parts.length !== 2) return null;
  const asset = parts[0].toUpperCase();
  const horizonMatch = parts[1].match(/(\d+)\s*day(s)?/i);
  if (!horizonMatch) return null;
  const days = Number(horizonMatch[1]);
  if (isNaN(days) || days <= 0) return null;
  return { asset, horizonHours: days * 24 };
}

/* -------------------------------------------------------------------------- */
/* Fetch functions */
/* -------------------------------------------------------------------------- */

async function fetchCandles(asset: string): Promise<Candle[]> {
  const now = Date.now();
  const twoWeeks = 14 * 24 * 60 * 60 * 1000;
  const start = now - twoWeeks;
  const body = {
    type: "candleSnapshot",
    req: {
      coin: asset,
      interval: "4h",
      startTime: start,
      endTime: now,
    },
  };
  const json = await fetchWithRetry("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, `candle-${asset}`);
  return json.map((item: any) => ({
    time: Number(item.t),
    open: Number(item.o),
    high: Number(item.h),
    low: Number(item.l),
    close: Number(item.c),
    volume: Number(item.v),
  }));
}

async function fetchFunding(asset: string): Promise<Funding[]> {
  const start = Date.now() - 48 * 60 * 60 * 1000; // 48h ago
  const body = {
    type: "fundingHistory",
    coin: asset,
    startTime: start,
  };
  const json = await fetchWithRetry("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, `funding-${asset}`);
  return json.map((item: any) => ({
    time: Number(item.time),
    fundingRate: Number(item.fundingRate),
    premium: Number(item.premium),
  }));
}

async function fetchSpotPrice(asset: string): Promise<number> {
  const idMap: Record<string, string> = {
    BTC: "bitcoin",
    ETH: "ethereum",
    SOL: "solana",
  };
  const id = idMap[asset];
  if (!id) {
    throw new Error(`CoinGecko id not configured for asset ${asset}`);
  }
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd`;
  const json = await fetchWithRetry(url, undefined, `coingecko-${asset}`);
  const price = json[id]?.usd;
  if (price === undefined) {
    throw new Error(`Spot price missing in CoinGecko response for ${asset}`);
  }
  return Number(price);
}

async function fetchHyperliquidMid(asset: string): Promise<number> {
  const json = await fetchWithRetry("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "allMids" }),
  }, `allmids`);
  const mid = json[asset];
  if (mid === undefined) {
    throw new Error(`Mid price missing in Hyperliquid response for ${asset}`);
  }
  return Number(mid);
}

async function fetchDefiLlamaPrice(asset: string): Promise<number> {
  const map: Record<string, string> = {
    BTC: "bitcoin:btc",
    ETH: "ethereum:0x0000000000000000000000000000000000000000",
    SOL: "solana:So11111111111111111111111111111111111111112",
  };
  const key = map[asset];
  if (!key) {
    throw new Error(`DefiLlama price not configured for asset ${asset}`);
  }
  const url = `https://coins.llama.fi/prices/current/${key}`;
  const json = await fetchWithRetry(url, undefined, `defillama-${asset}`);
  const price = json?.coins?.[key]?.price;
  if (price === undefined) {
    throw new Error(`DefiLlama price missing in response for ${asset}`);
  }
  return Number(price);
}

/* -------------------------------------------------------------------------- */
/* Main export */
/* -------------------------------------------------------------------------- */

export async function fetchData(request: string): Promise<Data> {
  const parsed = parseRequest(request);
  if (!parsed) {
    throw new Error(`Unable to parse request "${request}". Expected format: "ASSET, X days"`);
  }
  const { asset, horizonHours } = parsed;
  try {
    const [candles, funding, spotPrice, secondaryPrice, hyperliquidMid] = await Promise.all([
      fetchCandles(asset),
      fetchFunding(asset),
      fetchSpotPrice(asset),
      fetchDefiLlamaPrice(asset),
      fetchHyperliquidMid(asset),
    ]);
    const priceDiscrepancy = Math.abs(spotPrice - secondaryPrice) / ((spotPrice + secondaryPrice) / 2) > 0.02;
    return {
      asset,
      horizonHours,
      candles,
      funding,
      spotPrice,
      secondaryPrice,
      priceDiscrepancy,
      hyperliquidMid,
      fetchedAt: new Date().toISOString(),
    };
  } catch (e) {
    throw new Error(`Data fetch error for ${asset}: ${(e as Error).message}`);
  }
}
