export class AIBudget {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    const cap = Number(this.env.AI_DAILY_MICRODOLLARS);
    if (!Number.isSafeInteger(cap) || cap <= 0) return new Response(null, {status: 429});
    if (request.method !== "POST") return new Response(null, {status: 405});
    const cost = Number(await request.text());
    if (!Number.isSafeInteger(cost) || cost <= 0) return new Response(null, {status: 400});
    const day = new Date().toISOString().slice(0, 10);
    const granted = await this.storage.transaction(async tx => {
      const budget = await tx.get("today");
      const used = budget?.day === day ? budget.used : 0;
      if (used + cost > cap) return false;
      await tx.put("today", {day, used: used + cost});
      return true;
    });
    return new Response(null, {status: granted ? 204 : 429});
  }
}

const rates = new Map([
  ["@cf/cloudflare/clef-flash", {input: .038, output: 0}],
  ["@cf/openai/gpt-oss-120b", {input: .35, output: .75}],
]);

export function estimatedCost(model, input) {
  const rate = rates.get(model);
  if (!rate) return null;
  // Rates in USD per million tokens are also microdollars per token.
  // Reserve UTF-8 bytes plus room for provider formatting, and the full output cap.
  const inputBound = new TextEncoder().encode(JSON.stringify(input)).length + 768;
  return Math.ceil(inputBound * rate.input + (input.max_tokens ?? 0) * rate.output);
}

export async function reserveAI(env, model, input) {
  if (!env.AI_BUDGET || Number(env.AI_DAILY_MICRODOLLARS) <= 0) return false;
  const cost = estimatedCost(model, input);
  if (!Number.isSafeInteger(cost) || cost <= 0) return false;
  try {
    const object = env.AI_BUDGET.get(env.AI_BUDGET.idFromName("beta-search"));
    return (await object.fetch("https://internal/reserve", {method: "POST", body: String(cost)})).status === 204;
  } catch {
    return false;
  }
}
