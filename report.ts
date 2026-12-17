/*
 * REPORT · what the client receives.
 * This module turns a Findings object into a Markdown string.
 * The output format is now:
 *   1. A one‑line verdict (e.g. "Verdict: Long").
 *   2. A small table with key numbers (confidence, horizon, etc.).
 *   3. Each piece of evidence listed with its source URL and timestamp.
 *   4. Optional raw data section.
 * The function stays simple so the agent can embed the result quickly.
 */

export type Findings = {
  /**
   * A short headline that summarizes the result.
   */
  title: string;
  /**
   * The first element should be the verdict (e.g. "Long", "Short", "Hold").
   * Subsequent elements are supporting points.
   */
  points: string[];
  /**
   * URLs or textual references that back up the points.
   * Each entry may optionally include a timestamp, e.g. "https://example.com|1627849200".
   */
  evidence: string[];
  /**
   * Optional raw data that the client might want to inspect.
   */
  data?: unknown;
  /**
   * Optional numeric metrics to show in the table (e.g. confidence, horizonHours).
   */
  metrics?: Record<string, string | number>;
};

/**
 * Render a Findings object into a Markdown string.
 * @param f The findings to render.
 * @returns A Markdown string ready to be sent to the client.
 */
export function render(f: Findings): string {
  const lines: string[] = [];

  // 1. One‑line verdict
  if (f.points.length > 0) {
    lines.push(`Verdict: ${f.points[0]}`);
    lines.push('');
  }

  // 2. Small table of key numbers (if any)
  if (f.metrics && Object.keys(f.metrics).length > 0) {
    lines.push('| Metric | Value |');
    lines.push('|---|---|');
    for (const [key, value] of Object.entries(f.metrics)) {
      lines.push(`| ${key} | ${value} |`);
    }
    lines.push('');
  }

  // 3. Evidence list with source and optional time
  if (f.evidence.length > 0) {
    lines.push('### Evidence');
    lines.push('');
    f.evidence.forEach((e) => {
      // Expected format: "<url>|<unixSeconds>" or just "<url>"
      const [rawUrl, rawTime] = e.split('|');
      const url = rawUrl.trim();
      const time = rawTime ? new Date(parseInt(rawTime, 10) * 1000).toISOString() : null;
      const link = url.match(/^https?:\/\//i) ? `[${url}](${url})` : url;
      if (time) {
        lines.push(`- ${link} (retrieved ${time})`);
      } else {
        lines.push(`- ${link}`);
      }
    });
    lines.push('');
  }

  // 4. Optional raw data section (pretty‑printed JSON)
  if (f.data !== undefined) {
    lines.push('### Raw Data');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(f.data, null, 2));
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n');
}
