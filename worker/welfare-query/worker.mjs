import { lookupPlan, explainResults } from "./chat.mjs";
import { currentPolicy, currentResults, noticePlatform, useSourceSchedule } from "./intake.mjs";
export { AIBudget } from "./ai-budget.mjs";

const identifiers = new Map([
  ["central", /^WLF[0-9]{8}$/], ["regional", /^WLF[0-9]{8}$/],
  ["gov24", /^[A-Za-z0-9_-]{1,100}$/], ["lh", /^[0-9]{1,24}$/], ["youth", /^[A-Za-z0-9_-]{1,80}$/],
]);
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

    let body, previousQuestion = "", previousKeywords = [];
    try {
      const input = await request.json();
      if (route === "/search") {
        previousQuestion = input.previousQuestion ?? "";
        previousKeywords = input.previousKeywords ?? [];
        if (!Array.isArray(previousKeywords) || previousKeywords.length > 4 ||
            !previousKeywords.every(t => typeof t === "string" && t.length >= 2 && t.length <= 30 && !/[\x00-\x1f\x7f]/.test(t))) return error(400);
        if (typeof previousQuestion !== "string" || previousQuestion.length > 100) return error(400);
        const {question, area = "", previousArea = "", previousChildcare = false, previousChildAge = null} = input;
        if (typeof question !== "string" || !question.trim() || question.length > 100 ||
            typeof area !== "string" || area.length > 25 ||
            typeof previousArea !== "string" || previousArea.length > 25 || typeof previousChildcare !== "boolean" ||
            (previousChildAge !== null && (!Number.isInteger(previousChildAge) || previousChildAge < 0 || previousChildAge > 99))) return error(400);
        body = {question, area, prior_area: previousArea, prior_intent: previousChildcare ? "childcare" : "",
          prior_child_age: previousChildcare && previousChildAge !== null ? String(previousChildAge) : ""};
      } else {
        const {source, id} = input;
        if (typeof id !== "string" || !identifiers.get(source)?.test(id)) return error(400);
        body = {source, id};
      }
    } catch {
      return error(400);
    }
    try {
      const plan = route === "/search" && !noticePlatform(body.question)
        ? await lookupPlan(env, body.question, body.area, body.prior_area, body.prior_intent, previousQuestion, previousKeywords)
        : null;
      if (plan?.clarify) return Response.json({items:[], followUp:plan.clarify}, {headers});
      const {context, ...query} = plan ?? {};
      // Without a model decision only perform a literal lookup, without inferring a category.
      if (route === "/search" && !plan) {
        const literal = body.question.trim();
        query.intent = literal.length >= 2 && literal.length <= 30 ? "general" : "exact_title";
        query.decision = JSON.stringify({concepts:[], phrases:query.intent === "general" ? [literal] : []});
      }
      const response = await welfare(env, route, {...body,...query});
      if (response.status !== 200) return error([400, 404, 429].includes(response.status) ? response.status : 503);
      if (route === "/search") {
        const result = currentResults(await response.json());
        const intent = result.intent ?? plan?.intent;
        const needsArea = result.location?.choices?.length || result.location?.unresolved;
        if (needsArea) return Response.json({...result, intent}, {headers});
        // A model may drop future opportunities or imply that registration is already open.
        let explained = plan && result.items.length > 0 && !result.items.some(useSourceSchedule)
          ? await explainResults(env, body.question, {...result, intent}, context).catch(() => null)
          : null;
        // An exact catalogue lookup should survive an empty model selection.
        if (intent === "exact_title" && result.items?.length && !explained?.items.length) explained = null;
        // An application can close while the explanation is being generated.
        return Response.json(currentResults({...result, intent, ...explained, answerMode:explained && (explained.followUp || explained.reply || explained.items.some(p=>p.guidance)) ? "model" : "source",
          keywords:plan ? JSON.parse(plan.decision).phrases : [], ...(context ? {context} : {})}), {headers});
      }
      const detail = currentPolicy(await response.json());
      if (!detail || (detail.id && detail.id !== body.id) || (detail.source && detail.source !== body.source)) return error(404);
      if (["lh", "youth"].includes(body.source) && (detail.id !== body.id || detail.source !== body.source)) return error(404);
      return Response.json(detail, {headers});
    } catch {
      return error(503);
    }
  }
};
