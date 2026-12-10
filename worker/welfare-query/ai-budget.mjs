// Workers AI includes 10,000 neurons/day at 11 microdollars per neuron.
const FREE_DAILY_MICRODOLLARS = 110_000;

function dailyLimit(env) {
  const overage = Number(env.AI_DAILY_OVERAGE_MICRODOLLARS);
  return Number.isSafeInteger(overage) && overage >= 0 &&
    Number.isSafeInteger(FREE_DAILY_MICRODOLLARS + overage)
    ? FREE_DAILY_MICRODOLLARS + overage
    : 0;
}

export class AIBudget {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    const cap = dailyLimit(this.env);
    if (!cap) return new Response(null, {status: 429});
    if (request.method !== "POST") return new Response(null, {status: 405});
    if (new URL(request.url).pathname === "/settle") {
      const {day, reserved, actual} = await request.json();
      if (!Number.isSafeInteger(reserved) || reserved <= 0 ||
          !Number.isSafeInteger(actual) || actual < 0) return new Response(null, {status: 400});
      await this.storage.transaction(async tx => {
        const budget = await tx.get("today");
        if (budget?.day === day && budget.used >= reserved) {
          await tx.put("today", {day, used: budget.used - reserved + actual});
        }
      });
      return new Response(null, {status: 204});
    }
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
    return new Response(null, {
      status: granted ? 204 : 429,
      headers: granted ? {"X-Budget-Day": day} : {},
    });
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
  if (!env.AI_BUDGET || !dailyLimit(env)) return null;
  const cost = estimatedCost(model, input);
  if (!Number.isSafeInteger(cost) || cost <= 0) return null;
  try {
    const object = env.AI_BUDGET.get(env.AI_BUDGET.idFromName("beta-search"));
    const response = await object.fetch("https://internal/reserve", {method: "POST", body: String(cost)});
    const day = response.headers.get("X-Budget-Day");
    return response.status === 204 && day ? {object, day, cost} : null;
  } catch {
    return null;
  }
}

export async function settleAI(reservation, model, usage) {
  const input = usage?.prompt_tokens ?? usage?.input_tokens;
  const output = usage?.completion_tokens ?? usage?.output_tokens;
  const rate = rates.get(model);
  if (!Number.isSafeInteger(input) || input <= 0 ||
      (rate.output && (!Number.isSafeInteger(output) || output < 0))) return;
  const actual = Math.ceil(input * rate.input + (rate.output ? output * rate.output : 0));
  try {
    await reservation.object.fetch("https://internal/settle", {
      method: "POST",
      body: JSON.stringify({day: reservation.day, reserved: reservation.cost, actual}),
    });
  } catch {
    // Keep the original reservation when metering is unavailable.
  }
}
