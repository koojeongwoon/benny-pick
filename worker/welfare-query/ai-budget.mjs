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

export function estimatedCost(input) {
  // GPT-OSS 120B is priced at $0.35/M input and $0.75/M output tokens.
  // Reserve UTF-8 bytes plus room for the provider's chat template, and the full output cap.
  const inputBound = new TextEncoder().encode(JSON.stringify(input)).length + 768;
  return Math.ceil(inputBound * .35 + input.max_tokens * .75);
}

export async function reserveAI(env, input) {
  if (!env.AI_BUDGET || Number(env.AI_DAILY_MICRODOLLARS) <= 0) return false;
  try {
    const object = env.AI_BUDGET.get(env.AI_BUDGET.idFromName("beta-search"));
    return (await object.fetch("https://internal/reserve", {method: "POST", body: String(estimatedCost(input))})).status === 204;
  } catch {
    return false;
  }
}
