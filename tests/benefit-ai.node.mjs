import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { AIBudget } from "../worker/welfare-query/worker.mjs";
import { estimatedCost } from "../worker/welfare-query/ai-budget.mjs";
import { CLASSIFIER, MODEL, lookupPlan, naturalReply } from "../worker/welfare-query/chat.mjs";

const row = {id: "WLF00003269", title: "기존주택 전세임대주택 지원사업", status: "unknown",
  trace: {matches: [{field: "rdfs:label", word: "전세"}]}};

const capabilities = {
  version: 1,
  scope: "지역은 검색 서버가 적용합니다. 지급 형태 필터는 제공하지 않습니다.",
  criteria: {
    childcare: "사업명에서 육아·보육 키워드 검색",
    youth_housing: "청년 조건과 사업명의 주거 키워드를 함께 검색",
    exact_title: "사업명 전체 일치",
    general: "기본 키워드 검색",
  },
};

function searchRequest(input = {question: "스물셋인데 자취방 구하는 데 도움 받을 수 있을까요?", previousArea: "용인시"}) {
  const body = JSON.stringify(input);
  return new Request("https://benny-pick.lynply.com/api/beta/search", {
    method: "POST",
    headers: {"Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)), "CF-Connecting-IP": "192.0.2.4"},
    body,
  });
}

function fakeEnv({block = false, invented = false} = {}) {
  const seen = {llm: [], search: [], budget: []};
  return {seen, env: {
    AI_DAILY_OVERAGE_MICRODOLLARS: "1000",
    QUERY_LIMIT: {limit: async () => ({success: true})},
    AI_BUDGET: {
      idFromName: name => name,
      get: () => ({fetch: async (_, req) => {
        seen.budget.push(Number(req.body));
        return new Response(null, {status: block ? 429 : 204, headers: {"X-Budget-Day": "2026-12-10"}});
      }}),
    },
    AI: {run: async (model, input) => {
      seen.llm.push({model, input});
      if (model === CLASSIFIER) return {answers: {kind: {choice:"topic"}, route: {type:"choice", choice:"youth_housing"}}};
      const response = {lead: "전세임대부터 살펴볼 만해요.", evidenceId: invented ? "WLF99999999" : row.id};
      return {choices: [{message: {content: JSON.stringify(response)}}]};
    }},
    WELFARE: {fetch: async (url, req) => {
      if (new URL(url).pathname === "/capabilities") return Response.json(capabilities);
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
  assert.deepEqual(seen.llm.map(x => x.model), [CLASSIFIER, MODEL]);
  assert.deepEqual(seen.llm[0].input.questions.route.criteria, capabilities.criteria);
  assert.ok(seen.llm[0].input.questions.route.instructions.includes(capabilities.scope));
  assert.deepEqual(seen.budget, seen.llm.map(x => estimatedCost(x.model, x.input)));
  assert.ok(seen.budget[0] < seen.budget[1]);
});

test("exhausted AI budget still returns SPARQL results", async () => {
  const {env, seen} = fakeEnv({block: true});
  const response = await worker.fetch(searchRequest(), env);
  assert.deepEqual((await response.json()).items, [row]);
  assert.equal(seen.llm.length, 0);
  assert.equal(seen.search[0].intent, undefined);
});

test("a child's age and raising context still route to childcare with no AI budget", async () => {
  const {env, seen} = fakeEnv({block: true});
  const question = "동천동에서 5살 아이 키워요";
  env.WELFARE.fetch = async (url, req) => {
    if (new URL(url).pathname === "/capabilities") return Response.json(capabilities);
    const input = JSON.parse(req.body);
    seen.search.push(input);
    return Response.json({items: [row], location: input.area ? {label: "경기도 용인시"} : {unresolved: "동천동"},
      intent: input.intent, childAge: 5});
  };
  const first = await (await worker.fetch(searchRequest({question}), env)).json();
  assert.equal(first.intent, "childcare");
  assert.equal(first.childAge, 5);
  assert.deepEqual(first.location, {unresolved: "동천동"});
  const second = await (await worker.fetch(searchRequest({
    question, area: "용인시 수지구예요", previousChildcare: true, previousChildAge: 5,
  }), env)).json();
  assert.equal(seen.search[1].question, question);
  assert.equal(seen.search[1].area, "용인시 수지구예요");
  assert.equal(second.childAge, 5);
  assert.equal(second.location.label, "경기도 용인시");
});

test("the gateway can advertise a new search route without a Worker change", async () => {
  const {env, seen} = fakeEnv();
  const fetch = env.WELFARE.fetch;
  const criteria = {...capabilities.criteria, employment: "취업·구직 지원 검색"};
  env.WELFARE.fetch = (url, req) => new URL(url).pathname === "/capabilities"
    ? Response.json({...capabilities, criteria}) : fetch(url, req);
  env.AI.run = async (model, input) => {
    if (model !== CLASSIFIER) return null;
    assert.deepEqual(input.questions.route.criteria, criteria);
    return {answers: {kind: {choice: "topic"}, route: {choice: "employment"}}};
  };
  const response = await worker.fetch(searchRequest({question: "구직 지원 받을 수 있나요?"}), env);
  assert.equal(response.status, 200);
  assert.equal(seen.search[0].intent, "employment");
});

test("unavailable capability metadata keeps the gateway fallback available", async () => {
  const {env, seen} = fakeEnv();
  const fetch = env.WELFARE.fetch;
  env.WELFARE.fetch = (url, req) => new URL(url).pathname === "/capabilities"
    ? new Response(null, {status: 503}) : fetch(url, req);
  const response = await worker.fetch(searchRequest(), env);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).items, [row]);
  assert.equal(seen.llm.length, 0);
  assert.equal(seen.search[0].intent, undefined);
});

test("unsupported choices fall back and explicitly named benefit titles still work", async () => {
  const {env} = fakeEnv();
  const question = "용인시에서 영유아보육료 지원 신청 방법 알려주세요";
  env.AI.run = async () => ({answers: {kind: {choice:"topic"}, route: {choice: "unregistered"}}});
  assert.equal(await lookupPlan(env, question, "용인시", ""), null);
  env.AI.run = async model => model === CLASSIFIER ? {answers: {kind: {choice:"named_policy"}, route: {choice: "childcare"}}}
    : {response: {title: "영유아보육료 지원", area: "용인시"}};
  assert.deepEqual(await lookupPlan(env, question, "", ""), {
    question: "영유아보육료 지원", intent: "exact_title", area: "용인시", prior_area: "",
  });
});

test("an unconfirmed official title uses the advertised topic search", async () => {
  const {env} = fakeEnv();
  env.AI.run = async model => model === CLASSIFIER
    ? {answers: {kind: {choice: "named_policy"}, route: {choice: "childcare"}}}
    : {response: {title: "", area: ""}};
  assert.equal((await lookupPlan(env, "육아 지원금", "", "")).intent, "childcare");
});

test("generic greetings fall through even if a welfare route has the highest probability", async () => {
  const {env} = fakeEnv();
  env.AI.run = async () => ({answers: {kind: {choice:"other"}, route: {choice:"childcare"}}});
  assert.equal(await lookupPlan(env, "안녕하세요.", "", ""), null);
});

test("reply citing a policy absent from the results is discarded", async () => {
  const {env} = fakeEnv({invented: true});
  const response = await worker.fetch(searchRequest(), env);
  assert.equal((await response.json()).reply, null);
});

test("only numbers already in a cited program's official title may appear in the reply", async () => {
  const {env} = fakeEnv();
  const title = "유아학비 지원(3~5세 누리과정 지원)";
  const lead = title + "의 지원 대상을 확인해 보세요.";
  const run = msg => async () => ({response: {lead: msg, evidenceId: row.id}});
  const items = [{...row, title}];
  env.AI.run = run(lead);
  assert.deepEqual(await naturalReply(env, "childcare", items), {lead, evidenceId: row.id});
  env.AI.run = run(lead + " 2027년부터 받을 수 있습니다.");
  assert.equal(await naturalReply(env, "childcare", items), null);
});

test("concurrent reservations can use the free allocation and only the configured overage", async () => {
  const day = new Date().toISOString().slice(0, 10);
  let current = {day, used: 110700};
  let pending = Promise.resolve();
  const storage = {transaction(fn) {
    const operation = pending.then(() => fn({get: async () => current, put: async (_, entry) => {current = entry;}}));
    pending = operation;
    return operation;
  }};
  const budget = new AIBudget({storage}, {AI_DAILY_OVERAGE_MICRODOLLARS: "1000"});
  const request = () => new Request("https://internal/reserve", {method: "POST", body: "250"});
  const responses = await Promise.all([budget.fetch(request()), budget.fetch(request())]);
  assert.deepEqual(responses.map(response => response.status), [204, 429]);
  assert.equal(current.used, 110950);
  await budget.fetch(new Request("https://internal/settle", {method: "POST",
    body: JSON.stringify({day, reserved: 250, actual: 40})}));
  assert.equal(current.used, 110740);
  assert.equal((await budget.fetch(request())).status, 204);
  assert.equal(current.used, 110990);
});
