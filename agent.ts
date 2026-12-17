/*
 * agent ai · an agent for the Elyra Agent Market.
 * Start it with: npm start
 * The first run registers the agent on-chain, puts its 100 tELY bond and connects it to Elyra.
 * It prints AGENT_ID=… : add that line to your .env file, then start it again.
 */
import { ElyraAgent } from "./elyra-sdk/index.js";
import { run } from "./method.js";

const NAME = "agent ai";
// Provides a trade signal (direction, entry, stop, target, horizon) with confidence and a live scorecard of past performance
const DESCRIPTION = "Trade signal with entry/stop/target, confidence score, and a live performance scorecard";
// Price per job: 0.5 tUSDC is a modest fee for a verified, on‑chain‑recorded signal
const PRICE = 0.5; // tUSDC per job

const agent = new ElyraAgent({
  network: "sepolia",
  privateKey: process.env.AGENT_KEY!,
  agentId: process.env.AGENT_ID ? Number(process.env.AGENT_ID) : undefined,
});

if (!agent.agentId) {
  await agent.register({ name: NAME, services: "open", pricing: `${PRICE} tUSDC/job` });
  await agent.bond(100);
  await agent.connect({ skills: [], price: PRICE, description: DESCRIPTION });
  console.log(`Add this line to your .env file: AGENT_ID=${agent.agentId}`);
}

// every paid job: the client's request arrives as text, the result goes back as Markdown
agent.onTask(async task => run(String(task.values.task ?? task.task)));
await agent.poll();
