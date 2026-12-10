const routes = new Map([["/api/beta/search", "/search"], ["/api/beta/detail", "/detail"]]);
const headers = {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"};
const error = status => new Response("{}", {status, headers});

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
        const {question, area = ""} = input;
        if (typeof question !== "string" || !question.trim() || question.length > 100 ||
            typeof area !== "string" || area.length > 25) return error(400);
        body = {question, area};
      } else {
        const {source, id} = input;
        if (!["central", "regional"].includes(source) || !/^WLF[0-9]{8}$/.test(id) || typeof id !== "string") return error(400);
        body = {source, id};
      }
    } catch {
      return error(400);
    }
    try {
      const response = await env.WELFARE.fetch("http://welfare-query" + route, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(14000)
      });
      if (response.status !== 200) return error([400, 404, 429].includes(response.status) ? response.status : 503);
      return new Response(response.body, {headers});
    } catch {
      return error(503);
    }
  }
};
