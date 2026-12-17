/*
 * TEST · runs your method on a few realistic requests, without Elyra.
 * Run it with: npm test
 */
import { run } from "./method.js";

// Example client requests – asset symbol and horizon (in days)
const examples = [
  "BTC, 3 days",
  "ETH, 5 days",
  "SOL, 2 days",
];

for (const req of examples) {
  console.log(`\n=== Request: ${req} ===`);
  try {
    const result = await run(req);
    console.log(result);
  } catch (e) {
    console.error(`Error processing "${req}":`, e);
  }
}
