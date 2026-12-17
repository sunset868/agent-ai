// method.ts – core logic for generating a trade signal
// This file defines the `run` function that the agent calls for each task.
// We add a second, independent volatility‑breakout signal and only emit a
// trade direction when both the MA‑trend signal and the breakout signal agree.
// If they disagree we return `direction: "none"` with an explanation.
// Additionally we now suggest a position size so that the risk per trade
// equals a fixed percentage of the trader's capital (default 1%).

import { fetchCandles, fetchFunding } from "./data.js";
import { calculateMA, calculateVolatilityBreakout } from "./signals.js";
import { formatResult } from "./report.js";

/**
 * Generate a trade signal for a given asset and horizon.
 * @param request – free‑form text like "BTC, 3 days"
 * @returns markdown string that the agent will send back to the client
 */
export async function run(request: string): Promise<string> {
  // Parse request – very simple split, can be improved later
  const [assetRaw, horizonRaw] = request.split(",").map(s => s.trim());
  const asset = assetRaw?.toUpperCase() ?? "BTC";
  const horizonHours = Number(horizonRaw?.split(" ")[0]) ?? 72; // default 3 days

  // 1 Fetch recent price candles (e.g. last 200 1h candles)
  const candles = await fetchCandles(asset, "1h", 200);

  // 2 Compute first signal – trend from 20/50 period moving averages
  const ma20 = calculateMA(candles, 20);
  const ma50 = calculateMA(candles, 50);
  const trendSignal = ma20 > ma50 ? "long" : ma20 < ma50 ? "short" : "none";

  // 3 Compute second signal – volatility breakout
  const breakoutSignal = calculateVolatilityBreakout(candles);

  // 4 Combine signals – both must agree
  let direction: "long" | "short" | "none" = "none";
  let explanation = "";
  if (trendSignal !== "none" && trendSignal === breakoutSignal) {
    direction = trendSignal;
    explanation = `Both MA trend (${trendSignal}) and volatility breakout agree.`;
  } else {
    direction = "none";
    explanation = `Signals disagree (MA trend: ${trendSignal}, breakout: ${breakoutSignal}); no clear direction.`;
  }

  // 5 If we have a direction, compute entry/stop/target and position size
  let entry = 0,
    stop = 0,
    target = 0,
    confidence = 0,
    positionSize = 0;
  if (direction !== "none") {
    const lastClose = candles[candles.length - 1].c;
    const atr = calculateATR(candles, 14);
    if (direction === "long") {
      entry = lastClose;
      stop = entry - atr;
      target = entry + 2 * atr;
    } else {
      entry = lastClose;
      stop = entry + atr;
      target = entry - 2 * atr;
    }
    confidence = Math.min(1, Math.abs(ma20 - ma50) / ma50); // simple confidence metric

    // ---- position‑size calculation ----
    // Desired risk per trade as a fraction of capital (default 1%).
    const riskPct = Number(process.env.RISK_PCT ?? "0.01"); // 0.01 = 1%
    const capital = Number(process.env.CAPITAL ?? "10000"); // default $10,000
    const riskPerTrade = capital * riskPct;
    const stopDistance = Math.abs(entry - stop);
    // Position size = risk amount / stop distance
    positionSize = stopDistance > 0 ? riskPerTrade / stopDistance : 0;
  }

  // 6 Build result object
  const result = {
    asset,
    direction,
    entry,
    stop,
    target,
    horizonHours,
    confidence,
    positionSize,
  };

  // 7 Append live scorecard (calls.json is read inside report.ts)
  const markdown = formatResult(result, explanation);
  return markdown;
}

/** Simple Average True Range for confidence calculations */
function calculateATR(candles: Array<{ h: number; l: number; c: number }>, period: number): number {
  let sum = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const tr = Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c));
    sum += tr;
  }
  return sum / period;
}
