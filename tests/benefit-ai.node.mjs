import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { AIBudget } from "../worker/welfare-query/worker.mjs";

const row = {id: "WLF00003269", title: "기존주택 전세임대주택 지원사업", status: "unknown",
  trace: {matches: [{field: "rdfs:label", word: "전세"}]}};

function searchRequest() {
  const body = JSON.stringify({question: "스물셋인데 자취방 구하는 데 도움 받을 수 있을까요?", previousArea: "용인시"});
  return new Request("https://benny-pick.lynply.com/api/beta/search", {
    method: "POST",
    headers: {"Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)), "CF-Connecting-IP": "192.0.2.4"},
    body,
  });
}

function fakeEnv({block = false, invented = false} = {}) {
  const seen = {llm: [], search: [], budget: []};
  return {seen, env: {
    AI_DAILY_MICRODOLLARS: "10000",
    QUERY_LIMIT: {limit: async () => ({success: true})},
    AI_BUDGET: {
      idFromName: name => name,
      get: () => ({fetch: async (_, req) => {
        seen.budget.push(Number(req.body));
        return new Response(null, {status: block ? 429 : 204});
      }}),
    },
    AI: {run: async (_, input) => {
      seen.llm.push(input);
      const response = seen.llm.length === 1 ? {intent: "youth_housing", area: "부산", title: ""}
        : {lead: "전세임대부터 살펴볼 만해요.", evidenceId: invented ? "WLF99999999" : row.id};
      return {choices: [{message: {content: JSON.stringify(response)}}]};
    }},
    WELFARE: {fetch: async (_, req) => {
      seen.search.push(JSON.parse(req.body));
      return Response.json({items: [row], location: null});
    }},
  }};
}

test("model intent selects a query and the reply references a returned policy", async () => {
  const {env, seen} = fakeEnv();
  const response = await worker.fetch(searchRequest(), env);
  const result = await response.json();
  assert.equal(result.intent, "youth_housing");
  assert.equal(result.reply.evidenceId, row.id);
  assert.deepEqual(result.items, [row]);
  assert.equal(seen.search[0].intent, "youth_housing");
  assert.equal(seen.search[0].area, "");
  assert.equal(seen.search[0].prior_area, "용인시");
  assert.equal(seen.llm.length, 2);
  assert.ok(seen.budget.every(cost => cost > 0));
});

test("exhausted AI budget still returns SPARQL results", async () => {
  const {env, seen} = fakeEnv({block: true});
  const response = await worker.fetch(searchRequest(), env);
  assert.deepEqual((await response.json()).items, [row]);
  assert.equal(seen.llm.length, 0);
  assert.equal(seen.search[0].intent, undefined);
});

test("reply citing a policy absent from the results is discarded", async () => {
  const {env} = fakeEnv({invented: true});
  const response = await worker.fetch(searchRequest(), env);
  assert.equal((await response.json()).reply, null);
});

test("concurrent reservations cannot exceed the daily budget", async () => {
  let current = {day: new Date().toISOString().slice(0, 10), used: 9700};
  let pending = Promise.resolve();
  const storage = {transaction(fn) {
    const operation = pending.then(() => fn({get: async () => current, put: async (_, entry) => {current = entry;}}));
    pending = operation;
    return operation;
  }};
  const budget = new AIBudget({storage}, {AI_DAILY_MICRODOLLARS: "10000"});
  const request = () => new Request("https://internal/reserve", {method: "POST", body: "250"});
  const responses = await Promise.all([budget.fetch(request()), budget.fetch(request())]);
  assert.deepEqual(responses.map(response => response.status), [204, 429]);
  assert.equal(current.used, 9950);
});
