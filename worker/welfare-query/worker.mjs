import { lookupPlan, naturalReply } from "./chat.mjs";
export { AIBudget } from "./ai-budget.mjs";

const routes = new Map([["/api/beta/search", "/search"], ["/api/beta/detail", "/detail"]]);
const headers = {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"};
const error = status => new Response("{}", {status, headers});

function welfare(env, route, body) {
  return env.WELFARE.fetch("http://welfare-query" + route, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(14000),
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = routes.get(url.pathname);
    if (!route || url.hostname !== "benny-pick.lynply.com") return error(404);
    if (request.method !== "POST") return error(405);
    if (request.headers.has("origin") && request.headers.get("origin") !== url.origin) return error(403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return error(415);
    const size = Number(request.headers.get("content-length"));
    if (!Number.isSafeInteger(size) || size <= 0 || size > 2048) return error(413);
    const client = request.headers.get("CF-Connecting-IP");
    if (!client || !(await env.QUERY_LIMIT.limit({key: client})).success) return error(429);

    let body;
    try {
      const input = await request.json();
      if (route === "/search") {
        const {question, area = "", previousArea = "", previousChildcare = false, previousChildAge = null} = input;
        if (typeof question !== "string" || !question.trim() || question.length > 100 ||
            typeof area !== "string" || area.length > 25 ||
            typeof previousArea !== "string" || previousArea.length > 25 || typeof previousChildcare !== "boolean" ||
            (previousChildAge !== null && (!Number.isInteger(previousChildAge) || previousChildAge < 0 || previousChildAge > 99))) return error(400);
        body = {question, area, prior_area: previousArea, prior_intent: previousChildcare ? "childcare" : "",
          prior_child_age: previousChildcare && previousChildAge !== null ? String(previousChildAge) : ""};
      } else {
        const {source, id} = input;
        if (!["central", "regional"].includes(source) || !/^WLF[0-9]{8}$/.test(id) || typeof id !== "string") return error(400);
        body = {source, id};
      }
    } catch {
      return error(400);
    }
    try {
      const plan = route === "/search"
        ? await lookupPlan(env, body.question, body.area, body.prior_area, body.prior_intent)
        : null;
      const response = await welfare(env, route, plan ? {...body, ...plan} : body);
      if (response.status !== 200) return error([400, 404, 429].includes(response.status) ? response.status : 503);
      if (plan) {
        const result = await response.json();
        const intent = result.intent ?? plan.intent;
        const needsArea = result.location?.choices?.length || result.location?.unresolved;
        const reply = !needsArea && Array.isArray(result.items)
          ? await naturalReply(env, intent, result.items, result.childAge, result.location)
          : null;
        return Response.json({...result, intent, reply}, {headers});
      }
      return new Response(response.body, {headers});
    } catch {
      return error(503);
    }
  }
};
