import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { AIBudget } from "../worker/welfare-query/worker.mjs";
import { estimatedCost } from "../worker/welfare-query/ai-budget.mjs";
import { MODEL, lookupPlan } from "../worker/welfare-query/chat.mjs";

afterEach(() => mock.restoreAll());

const live = {status:"open", intakeBasis:"standing", period:"상시 신청", validUntil: Math.floor(Date.now()/1000)+3600};
const row = {...live, id: "WLF00003269", title: "기존주택 전세임대주택 지원사업",
  evidence:{benefit:"기존주택 전세임대 지원",method:"주민센터에 신청서 제출"},
  trace: {matches: [{field: "rdfs:label", word: "전세"}]}};

const capabilities = {
  version: 1, concepts:{"purpose/school":"학비"},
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

const plan = {eventName:"",intent:"youth_housing", continues:false, keywords:[], concepts:[], title:"",area:"",childAge:-1,clarify:""};
const guide = {id:row.id,why:"기존주택을 전세로 빌려 주는 사업이에요.",whyQuote:"기존주택 전세임대 지원",
  nextStep:"주민센터에 신청서를 언제까지 내야 하나요?",stepQuote:"주민센터에 신청서 제출"};
function fakeEnv({block=false, status=200, incomplete=false, rawText, decision=plan, response={cards:[guide],lead:"전세임대 지원을 확인해 보세요.",leadQuote:guide.whyQuote,followUp:""}}={}) {
  const seen={llm:[],search:[],budget:[],settled:[]};
  mock.method(globalThis, "fetch", async (req) => {
    const url=req.url, input=await req.json();
    seen.llm.push({model:input.model,input,url,redirect:req.redirect,auth:req.headers.get("Authorization")});
    if (status!==200) return Response.json({error:"private-provider-error"},{status});
    const answer=input.text.format.schema.properties.intent?decision:response;
    return Response.json({
      status:incomplete?"incomplete":"completed", usage:{input_tokens:100,output_tokens:20},
      output:[{type:"reasoning"},{type:"message",role:"assistant",content:[{type:"output_text",text:rawText ?? JSON.stringify(answer)}]}],
    });
  });
  return {seen,env:{
    OPENAI_API_KEY:"fixture-only", OPENAI_DAILY_LIMIT_MICRODOLLARS:"111000", QUERY_LIMIT:{limit:async()=>({success:true})},
    AI_BUDGET:{idFromName:name=>name,get:()=>({fetch:async(_,req)=>{
      if (_.endsWith("/settle")) {
        seen.settled.push(JSON.parse(req.body).actual);
        return new Response(null,{status:204});
      }
      seen.budget.push(Number(req.body));
      return new Response(null,{status:block?429:204,headers:{"X-Budget-Day":"2026-12-15"}});
    }})},
    WELFARE:{fetch:async(url,req)=>{
      if(new URL(url).pathname==="/capabilities")return Response.json(capabilities);
      seen.search.push(JSON.parse(req.body));
      return Response.json({items:[row],location:null});
    }}
  }};
}
test("model chooses from live routes and writes grounded explanations",async()=>{
  const {env,seen}=fakeEnv();
  const out=await (await worker.fetch(searchRequest(),env)).json();
  assert.equal(out.intent,"youth_housing");
  assert.equal(out.reply.evidenceId,row.id);
  assert.equal(out.items[0].guidance.step.line,guide.nextStep);
  assert.equal(out.items[0].guidance.why.quote,guide.whyQuote);
  assert.deepEqual(seen.llm.map(x=>x.model),[MODEL,MODEL]);
  assert.deepEqual(seen.budget,seen.llm.map(x=>estimatedCost(x.model,x.input)));
  assert.deepEqual(seen.settled,[165,165]);
  for (const call of seen.llm) {
    assert.equal(call.url,"https://api.openai.com/v1/responses");
    assert.equal(call.auth,"Bearer fixture-only");
    assert.equal(call.redirect,"manual");
    assert.equal(call.input.store,false);
    assert.equal(call.input.text.format.strict,true);
    assert.equal(call.input.text.format.type,"json_schema");
    assert.ok(!JSON.stringify(call.input).includes("fixture-only"));
  }
  assert.ok(!JSON.stringify(seen.search).includes("fixture-only"));
  const [a,b]=seen.llm.map(x=>JSON.parse(x.input.input));
  assert.deepEqual(a.criteria,capabilities.criteria);
  assert.deepEqual(a.concepts,capabilities.concepts);
  assert.equal(a.question,b.question);
  assert.equal(b.candidates[0].evidence.method,row.evidence.method);
});
test("model search expressions and context reach the gateway without client classification",async()=>{
  const {env,seen}=fakeEnv({decision:{...plan,intent:"general",continues:true,area:"광양시",keywords:["수능","대학수학능력시험"]}});
  const out=await (await worker.fetch(searchRequest({question:"광양시예요",previousQuestion:"시험 끝난 학생 혜택 010-1234-5678"}),env)).json();
  assert.deepEqual(JSON.parse(seen.search[0].decision).phrases,["수능","대학수학능력시험"]);
  assert.equal(seen.search[0].area,"광양시");
  assert.equal(out.context,"시험 끝난 학생 혜택 [연락처]");
  assert.ok(!JSON.stringify(seen.llm).includes("010-1234"));
});
test("retain model-selected event and audience separately through an area follow-up",async()=>{
  const {env}=fakeEnv({decision:{...plan,intent:"general",eventName:"전국체전",keywords:["선수"],continues:true}});
  const q="전국체전 마친 선수에게 주는 혜택";
  const first=await lookupPlan(env,q,"","");
  assert.deepEqual(JSON.parse(first.decision).phrases,["전국체전","선수"]);
  const second=await lookupPlan(env,"송파구예요","","","",q,["전국체전","선수"]);
  assert.deepEqual(JSON.parse(second.decision).phrases,["전국체전","선수"]);
  const unrelated=await lookupPlan(env,"선수 혜택","","");
  assert.deepEqual(JSON.parse(unrelated.decision).phrases,["선수"]);
});
test("an arbitrary server concept is forwarded and an unadvertised one is rejected",async()=>{
  for(const key of ["purpose/school","invented"]){
    const {env}=fakeEnv({decision:{...plan,intent:"general",concepts:[key]}});
    const result=await lookupPlan(env,"학비", "", "");
    if(key==="invented")assert.equal(result,null);
    else assert.deepEqual(JSON.parse(result.decision).concepts,[key]);
  }
});
test("exact titles must appear in the request",async()=>{
  const {env}=fakeEnv({decision:{...plan,intent:"exact_title",title:"첫만남이용권"}});
  assert.equal((await lookupPlan(env,"첫만남이용권 신청", "", "")).question,"첫만남이용권");
  assert.equal(await lookupPlan(env,"육아 지원금", "", ""),null);
});
test("an exact Government24 title keeps the source even if the explainer selects no cards",async()=>{
  const title="장학금 지원";
  const {env,seen}=fakeEnv({decision:{...plan,intent:"exact_title",title},response:{cards:[],followUp:"어느 지역인가요?"}});
  const item={...live,id:"G01",title,source:"gov24",gov24:{...live,id:"G01",scope:"unknown"},evidence:{benefit:"대학생 장학금"}};
  const fetch = env.WELFARE.fetch;
  env.WELFARE.fetch = (url,options) => url.endsWith("/search")
    ? Promise.resolve(Response.json({items:[item],intent:"exact_title"})) : fetch(url,options);
  const result=await (await worker.fetch(searchRequest({question:title}),env)).json();
  assert.deepEqual(result.items,[item]);
  assert.equal(result.answerMode,"source");
  assert.equal(JSON.parse(seen.llm[1].input.input).candidates[0].area,"지역 확인 필요");
});
test("LLM can reject the whole set and ask one relevant question",async()=>{
  const {env}=fakeEnv({response:{cards:[],followUp:"어떤 시험을 준비하셨나요?"}});
  const result=await (await worker.fetch(searchRequest(),env)).json();
  assert.deepEqual(result.items,[]);
  assert.equal(result.followUp,"어떤 시험을 준비하셨나요?");
});
test("bad citations, unsupported amounts and unknown IDs cannot become guidance",async()=>{
  const {env}=fakeEnv({response:{cards:[{...guide,id:"WLF99999999"},{...guide,why:"매월 50만원을 드려요.",stepQuote:"신청서는 온라인 제출"}]}});
  const result=await (await worker.fetch(searchRequest(),env)).json();
  assert.deepEqual(result.items,[row]);
  assert.ok(!result.reply);
});
test("exhausted budget and capability failure are visibly marked as source-only",async()=>{
  for(const block of [true,false]){
    const {env,seen}=fakeEnv({block});
    const fetch=env.WELFARE.fetch;
    if(!block)env.WELFARE.fetch=(url,req)=>url.endsWith("capabilities")?new Response(null,{status:503}):fetch(url,req);
    const out=await (await worker.fetch(searchRequest(),env)).json();
    assert.equal(out.answerMode,"source");
    assert.equal(seen.search[0].intent,"general");
    assert.deepEqual(JSON.parse(seen.search[0].decision).phrases,[seen.search[0].question]);
    assert.deepEqual(out.items,[row]);
    assert.equal(seen.llm.length,0);
  }
});

test("key absence, rejection, or incomplete response prevents generated advice and credential leaks",async()=>{
  for (const settings of [{status:302},{status:401},{status:429},{incomplete:true},{}]){
    const {env,seen}=fakeEnv(settings);
    if(!Object.keys(settings).length) delete env.OPENAI_API_KEY;
    const result=await (await worker.fetch(searchRequest(),env)).json();
    assert.equal(result.answerMode,"source");
    assert.ok(!JSON.stringify(result).includes("private-provider-error"));
    assert.ok(!JSON.stringify(result).includes("fixture-only"));
    if (settings.status) assert.deepEqual(seen.settled,[0]);
    if (!env.OPENAI_API_KEY) assert.equal(seen.llm.length,0);
  }
});
function budgetStorage(initial) {
  let current = initial;
  let pending = Promise.resolve();
  const storage = {transaction(fn) {
    const operation = pending.then(() => fn({get: async () => current, put: async (_, entry) => {current = entry;}}));
    pending = operation;
    return operation;
  }};
  return {storage, used: () => current.used};
}

test("concurrent reservations cannot exceed the configured paid daily limit", async () => {
  const day = new Date().toISOString().slice(0, 10);
  const {storage, used} = budgetStorage({day, used: 110700});
  const budget = new AIBudget({storage}, {OPENAI_DAILY_LIMIT_MICRODOLLARS: "111000"});
  const request = () => new Request("https://internal/reserve", {method: "POST", body: "250"});
  const responses = await Promise.all([budget.fetch(request()), budget.fetch(request())]);
  assert.deepEqual(responses.map(response => response.status), [204, 429]);
  assert.equal(used(), 110950);
  await budget.fetch(new Request("https://internal/settle", {method: "POST",
    body: JSON.stringify({day, reserved: 250, actual: 40})}));
  assert.equal(used(), 110740);
  assert.equal((await budget.fetch(request())).status, 204);
  assert.equal(used(), 110990);
});

test("the $1 search budget retains today's spend and resets at 09:00 KST", async t => {
  const config = readFileSync(new URL("../worker/welfare-query/wrangler.toml", import.meta.url), "utf8");
  const limit = config.match(/^OPENAI_DAILY_LIMIT_MICRODOLLARS = "(\d+)"$/m)?.[1];
  assert.equal(limit, "1000000");
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2027-01-02T08:59:59+09:00")});
  const day = "2027-01-01";
  const {storage, used} = budgetStorage({day, used:111000});
  const budget = new AIBudget({storage}, {OPENAI_DAILY_LIMIT_MICRODOLLARS:limit});
  const reserve = amount => budget.fetch(new Request("https://internal/reserve",
    {method:"POST", body:String(amount)}));
  assert.equal((await reserve(889001)).status, 429);
  const grants = await Promise.all([reserve(889000), reserve(889000)]);
  assert.deepEqual(grants.map(r=>r.status), [204,429]);
  assert.equal(grants[0].headers.get("X-Budget-Day"), day);
  assert.equal(used(), 1000000);
  assert.equal((await reserve(1)).status, 429);
  t.mock.timers.tick(1000);
  const next = await reserve(900000);
  assert.equal(next.status, 204);
  assert.equal(next.headers.get("X-Budget-Day"), "2027-01-02");
  await budget.fetch(new Request("https://internal/settle", {method:"POST",
    body:JSON.stringify({day, reserved:889000, actual:1})}));
  assert.equal(used(), 900000);
  assert.equal((await reserve(100001)).status, 429);
});

test("older servers without operations still return scheduled LH or youth results without AI", async () => {
  const {env,seen}=fakeEnv();
  const entry={...row, id:"000007",source:"lh",status:"upcoming",intakeBasis:"dated", startsAt:live.validUntil};
  env.WELFARE.fetch=async (url, req)=>{
    seen.search.push(JSON.parse(req.body));
    return Response.json({items:[entry],location:null});
  };
  for (const question of ["시흥시 LH 공고", "한국토지주택공사 접수 예정", "온통청년 일자리", "온통 청년 주거", "엘에이치 분양"]) {
    const out=await (await worker.fetch(searchRequest({question}),env)).json();
    assert.equal(out.items[0].status,"upcoming");
    assert.equal(out.answerMode,"source");
    assert.equal(seen.search.at(-1).question,question);
  }
  assert.equal(seen.budget.length,0);
  assert.equal(seen.llm.length,0);
});

test("a scheduled government service cannot be silently omitted by an explanation", async () => {
  const {env,seen}=fakeEnv();
  const scheduled={...row,id:"G1",source:"gov24",status:"upcoming",intakeBasis:"verify",startsAt:live.validUntil+100};
  const previous=env.WELFARE.fetch;
  env.WELFARE.fetch=async (url,req)=>url.endsWith("/search") ? Response.json({items:[row, scheduled]}) : previous(url,req);
  const out=await (await worker.fetch(searchRequest(),env)).json();
  assert.equal(out.items.length,2);
  assert.equal(out.answerMode,"source");
  assert.equal(seen.llm.length,1);
  assert.equal(out.reply,undefined);
});

test("place names cannot crowd out a housing query; look up the area and topic separately",async()=>{
  const {env,seen}=fakeEnv({decision:{...plan,intent:"general",keywords:["청주","전세대출"],area:"청주"}});
  const result=await (await worker.fetch(searchRequest({question:"청주 전세대출 이자"}),env)).json();
  assert.equal(seen.search.length,1);
  assert.equal(seen.search[0].area,"청주");
  assert.deepEqual(JSON.parse(seen.search[0].decision).phrases,["전세대출"]);
  assert.deepEqual(result.keywords,["전세대출"]);
});

test("a place detected by the catalogue can narrow an inferred query without a second model call",async()=>{
  const {env,seen}=fakeEnv({decision:{...plan,intent:"general",keywords:["충북","청주","전세대출"]}});
  const prior=env.WELFARE.fetch;
  const entry={...row,id:"571000000190",source:"gov24",status:"upcoming",intakeBasis:"verify",startsAt:live.validUntil};
  env.WELFARE.fetch=async(url,req)=>{
    if(!url.endsWith("/search"))return prior(url,req);
    const query=JSON.parse(req.body);
    seen.search.push(query);
    const words=JSON.parse(query.decision).phrases;
    const items=words.length===1 ? [entry] : [{...row,title:"청주시 시간제보육 지원"}];
    return Response.json({location:{label:"충청북도 청주시"},items});
  };
  const result=await (await worker.fetch(searchRequest({question:"충북 청주 전세대출 이자"}),env)).json();
  assert.equal(seen.llm.length,1);
  assert.equal(seen.search.length,2);
  assert.deepEqual(result.items,[entry]);
  assert.deepEqual(result.keywords,["전세대출"]);
});

const part = (text,role) => ({text,role});
const facet = (id,text) => ({id,text});
const operators = ["title","facets","combined","terms","profile","notices"];
function routedEnv(decision,{override,block=false,source="gov24",rawText,incomplete=false}={}) {
  const fixture = fakeEnv({decision:{continues:false,parts:[],carried:[],concepts:[],intent:"general",childAge:-1,clarify:"",...decision},block,rawText,incomplete});
  const {env,seen}=fixture;
  const operations=Object.fromEntries(operators.map(k=>[k,k]));
  const concepts={...capabilities.concepts,"purpose/housing":"주거·주택","stage/청년":"청년","purpose/finance":"대출·저축"};
  env.WELFARE.fetch=async(url,req)=>{
    if (url.endsWith("/capabilities")) return Response.json({...capabilities,planVersion:2,operations,concepts,keywordModes:{all:"모두",any:"하나"}});
    const query=JSON.parse(req.body);
    seen.search.push(query);
    const selected=JSON.parse(query.decision);
    const retrieval=override ?? (selected.operation && {operation:selected.operation,
      planVersion:selected.planVersion,phase:selected.phase,usedTerms:selected.phrases,
      concepts:selected.concepts,keywordMode:selected.keywordMode,conceptLabels:selected.concepts.map(k=>concepts[k])});
    return Response.json({items:[{...row,source,id:"0000061230",intakeBasis:"dated",status:"upcoming",
      startsAt:live.validUntil+500}],intent:query.intent,retrieval});
  };
  return fixture;
}
test("the model combines a concept and a noun and only the server executes the search",async()=>{
  const {env,seen}=routedEnv({operation:"combined",parts:[part("강동구","area"),part("등록금","must"),part("지원","request")],concepts:[facet("purpose/school","등록금")]});
  const out=await (await worker.fetch(searchRequest({question:"강동구 등록금 지원"}),env)).json();
  assert.equal(seen.llm.length,1);
  const schema=seen.llm[0].input.text.format.schema;
  assert.equal(schema.required.includes("operation"),true);
  assert.deepEqual(schema.properties.operation.enum.sort(),operators.filter(k=>k!=="notices").sort());
  assert.deepEqual(JSON.parse(seen.search[0].decision),{planVersion:2,operation:"combined",concepts:["purpose/school"],phrases:["등록금"],phase:"any"});
  assert.equal(seen.search[0].area,"강동구");
  assert.equal("requestedOperation" in seen.search[0],false);
  assert.equal(out.answerMode,"source");
  assert.deepEqual(out.retrieval,{by:"model",requested:"combined",operation:"combined",planVersion:2,phase:"any",concepts:["purpose/school"],conceptLabels:["학비"]});
});
test("ask for both loan type and interest while accepting synonymous alternatives",async()=>{
  for (const [keywords,keywordMode] of [[["전세대출","이자"],"all"],[["전역","제대"],"any"]]){
    const {env,seen}=routedEnv({operation:"terms",parts:keywords.map(k=>part(k,keywordMode==="all"?"must":"alternative"))});
    const out=await (await worker.fetch(searchRequest({question:keywords.join(" ")}),env)).json();
    assert.equal(JSON.parse(seen.search[0].decision).keywordMode,keywordMode);
    assert.equal(out.retrieval.keywordMode,keywordMode);
  }
});
test("the server cannot silently replace a verified literal query with a different operation",async()=>{
  const {env}=routedEnv({operation:"terms",parts:[part("제주","area"),part("아동건강체험활동비","must")]},{override:{operation:"title",concepts:[],conceptLabels:[]}});
  const response=await worker.fetch(searchRequest({question:"제주 아동건강체험활동비"}),env);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{});
});
test("a title search keeps application phase and location in the question",async()=>{
  const {env,seen}=routedEnv({operation:"title",intent:"exact_title",parts:[part("송파구","area"),part("반려식물 보급","title"),part("접수 예정","upcoming")]});
  const question="송파구 반려식물 보급 접수 예정";
  await worker.fetch(searchRequest({question}),env);
  assert.equal(seen.search[0].question,question);
  assert.equal(JSON.parse(seen.search[0].decision).title,"반려식물 보급");
});
test("LH and youth use the model's search conditions and retain the original source and schedule",async()=>{
  for (const [question,source] of [["부산 LH 청년 매입임대","lh"],["부산 온통청년 청년 주거","youth"]]) {
    const {env,seen}=routedEnv({operation:"notices",parts:[part("부산","area"),part(source==="lh"?"LH":"온통청년","source"),
      part("청년","topic"),source==="lh"?part("매입임대","must"):part("주거","topic")],
      concepts:[facet("purpose/housing",source==="lh"?"매입임대":"주거"),facet("stage/청년","청년")]},{source});
    const out=await (await worker.fetch(searchRequest({question}),env)).json();
    assert.equal(seen.llm.length,1);
    assert.deepEqual(seen.llm[0].input.text.format.schema.properties.operation.enum,["notices"]);
    assert.equal(JSON.parse(seen.llm[0].input.input).source,source);
    assert.equal(seen.search[0].question,question);
    assert.equal(out.retrieval.operation,"notices");
    assert.equal(out.retrieval.by,"model");
    assert.equal(out.answerMode,"source");
    assert.equal(out.items[0].status,"upcoming");
    assert.deepEqual(out.retrieval.conceptLabels,["주거·주택","청년"]);
  }
});
test("LH identifiers bypass the model but a date is not an identifier",async()=>{
  const {env,seen}=routedEnv({operation:"notices",parts:[part("LH","source"),part("20270104 접수 예정","upcoming")]},{source:"lh"});
  for(const id of ["0000061230","2015122300021234"]){
    const question="LH "+id;
    const out=await (await worker.fetch(searchRequest({question}),env)).json();
    assert.equal(out.retrieval.by,"identifier");
    assert.equal(seen.search.at(-1).question,question);
    assert.equal(seen.budget.length,0);
  }
  const byDate=await (await worker.fetch(searchRequest({question:"LH 20270104 접수 예정"}),env)).json();
  assert.equal(byDate.retrieval.by,"model");
  assert.equal(seen.llm.length,1);
});
test("bad operations, a missing key and the daily cap never become model searches",async()=>{
  for(const reason of ["invalid","missing","budget"]) {
    const {env,seen}=routedEnv({operation:reason==="invalid"?"unlisted":"facets",parts:[part("학비","topic")],concepts:[facet("purpose/school","학비")]},{block:reason==="budget"});
    if(reason==="missing")delete env.OPENAI_API_KEY;
    const out=await (await worker.fetch(searchRequest({question:"학비"}),env)).json();
    assert.equal(out.retrieval.by,"literal");
    assert.deepEqual(JSON.parse(seen.search[0].decision),{concepts:[],phrases:["학비"]});
    assert.equal(out.answerMode,"source");
  }
});

test("an area or phase follow-up can keep the source without leaking it into the next question",async()=>{
  const {env}=routedEnv({operation:"notices",continues:true,
    parts:[part("접수 중만","open"),part("보여줘","request")],carried:[part("LH","source"),part("행복주택","must")]});
  const previous="시흥시 LH 행복주택";
  const next=await lookupPlan(env,"접수 중만 보여줘","","시흥시","",previous,["행복주택"]);
  assert.equal(next.question,"LH 접수 중만 보여줘");
  assert.equal(JSON.parse(next.decision).phase,"open");
  assert.deepEqual(JSON.parse(next.decision).phrases,["행복주택"]);
  assert.deepEqual(await lookupPlan(env,"접수 중만 보여줘","",""),{invalidPlan:true});
  const fresh=routedEnv({operation:"terms",parts:[part("등록금","must"),part("지원","request")],continues:false});
  const other=await lookupPlan(fresh.env,"등록금 지원","","","",previous,["행복주택"]);
  assert.equal(other.question,"등록금 지원");
  assert.deepEqual(JSON.parse(other.decision).phrases,["등록금"]);
});
test("an exact name from context cannot remove a new phase filter",async()=>{
  const {env}=routedEnv({operation:"title",intent:"exact_title",continues:true,
    parts:[part("접수 예정","upcoming")],carried:[part("반려식물 보급","title")]});
  const next=await lookupPlan(env,"접수 예정","","송파구","","송파구 반려식물 보급");
  assert.equal(next.question,"반려식물 보급 접수 예정");
  assert.equal(JSON.parse(next.decision).phase,"upcoming");
  assert.deepEqual(await lookupPlan(env,"접수 예정","반려식물 보급","","","다른 질문"),{invalidPlan:true});
});

test("the catalogue can use explicit axes when the AI reservation fails, without claiming AI routing",async()=>{
  const {env,seen}=routedEnv({}, {block:true});
  const fetch=env.WELFARE.fetch;
  env.WELFARE.fetch=async(url,req)=>{
    if(url.endsWith("/capabilities"))return fetch(url,req);
    const body=JSON.parse(req.body);
    assert.equal(body.fallback,"catalogue");
    return Response.json({items:[row],retrieval:{by:"catalogue",operation:"facets",concepts:["purpose/housing","stage/청년"],
      conceptLabels:["주거·주택","청년"],usedTerms:[]}});
  };
  const out=await (await worker.fetch(searchRequest({question:"부산에서 자취할 집을 찾는 청년인데 어떤 도움을 받을 수 있어?"}),env)).json();
  assert.equal(out.retrieval.by,"catalogue");
  assert.equal("requested" in out.retrieval,false);
  assert.equal(out.retrieval.operation,"facets");
  assert.equal(out.answerMode,"source");
  assert.equal(seen.llm.length,0);
  assert.deepEqual(out.keywords,[]);
});
test("the server cannot silently drop a model-selected requirement",async()=>{
  const {env}=routedEnv({operation:"combined",parts:[part("부산","area"),part("에서","request"),part("자취","must"),
    part("할 집을 찾는","request"),part("청년","topic")],concepts:[facet("purpose/housing","자취"),facet("stage/청년","청년")]},{
    override:{operation:"facets",concepts:["purpose/housing","stage/청년"],conceptLabels:["주거·주택","청년"],usedTerms:[]}});
  const response=await worker.fetch(searchRequest({question:"부산에서 자취할 집을 찾는 청년"}),env);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{});
});

test("a single structured answer binds the entire question to the executed query",async()=>{
  const parts=[part("청주","area"),part("전세대출","must"),part("이자","must")];
  const {env,seen}=routedEnv({operation:"combined",parts,concepts:[facet("purpose/finance","전세대출")]});
  const out=await (await worker.fetch(searchRequest({question:"청주 전세대출 이자"}),env)).json();
  assert.equal(seen.search.length,1);
  assert.equal(seen.llm.length,1);
  const format=seen.llm[0].input.text.format;
  assert.equal(format.strict,true);
  for(const schema of [format.schema,format.schema.properties.parts.items,format.schema.properties.concepts.items]){
    assert.equal(schema.additionalProperties,false);
    assert.deepEqual(schema.required,Object.keys(schema.properties));
  }
  const query=seen.search[0];
  assert.equal(query.area,"청주");
  assert.deepEqual(JSON.parse(query.decision),{planVersion:2,operation:"combined",phase:"any",
    concepts:["purpose/finance"],phrases:["전세대출","이자"],keywordMode:"all"});
  assert.deepEqual(out.keywords,["전세대출","이자"]);
  assert.equal(out.retrieval.by,"model");
  assert.equal(out.retrieval.planVersion,2);
  assert.equal(out.answerMode,"source");
  assert.ok(!("parts" in query) && !("carried" in query));
});

test("a malformed or incomplete plan cannot widen to facets, retry the model or inject terms",async()=>{
  const area=part("청주","area"), product=part("전세대출","must"), interest=part("이자","must");
  const good={operation:"combined",parts:[area,product,interest],concepts:[facet("purpose/finance","전세대출")]};
  const question="청주 전세대출 이자";
  for(const bad of [{operation:"facets"},
      {operation:"facets",parts:[area,part("전세대출","topic"),part("이자","topic")],
        concepts:[facet("purpose/housing","전세대출"),facet("purpose/finance","이자")]},
      {parts:[area,product]}, {parts:[]}, {parts:[area,interest,product]},
      {parts:[area,product,product,interest]}, {parts:[part("충주","area"),product,interest]},
      {parts:[area,product,part("이자","alternative")]}, {parts:[area,product,part("이자","topic")]},
      {parts:[area,product,{...interest,route:"broad"}]}, {parts:[area,null,interest]},
      {concepts:[facet("purpose/housing","주택")]}, {concepts:[facet("purpose/invented","이자")]},
      {concepts:[facet("purpose/finance","청주")]}, {concepts:[]}, {intent:"exact_title"},
      {carried:[part("학자금","must")]},{continues:true},{childAge:5},{sparql:"invalid"}]){
    const {env,seen}=routedEnv({...good,...bad});
    const out=await (await worker.fetch(searchRequest({question}),env)).json();
    assert.equal(seen.llm.length,1);assert.equal(seen.search.length,1);
    assert.equal(out.retrieval.by,"literal");
    assert.deepEqual(JSON.parse(seen.search[0].decision),{concepts:[],phrases:[question]});
    assert.equal(seen.search[0].fallback,undefined);
    assert.equal(seen.search[0].area,"");
    assert.ok(!("sparql" in seen.search[0]));
  }
});

test("truncated, null and incomplete model responses stay literal without another AI request",async()=>{
  for (const settings of [{rawText:'{"parts":['},{rawText:'null'},{incomplete:true}]) {
    const {env,seen}=routedEnv({operation:"terms",parts:[part("등록금","must")]},settings);
    const out=await (await worker.fetch(searchRequest({question:"등록금"}),env)).json();
    assert.equal(out.retrieval.by,"literal");
    assert.equal(seen.search.length,1);
    assert.equal(seen.search[0].fallback,undefined);
    assert.equal(seen.llm.length,1);
    assert.equal(seen.settled.length,1);
  }
});

test("the executed mandatory terms, phase and concept list must match the verified plan",async()=>{
  const base={planVersion:2,operation:"combined",phase:"any",concepts:["purpose/finance"],
    usedTerms:["전세대출","이자"],keywordMode:"all"};
  for(const change of [{phase:"open"},{usedTerms:["이자"]},{keywordMode:"any"},{concepts:[]},{planVersion:1}]){
    const {env,seen}=routedEnv({operation:"combined",
      parts:[part("전세대출","must"),part("이자","must")],concepts:[facet("purpose/finance","전세대출")]},
      {override:{...base,...change}});
    const res=await worker.fetch(searchRequest({question:"전세대출 이자"}),env);
    assert.equal(res.status,503);
    assert.equal(seen.llm.length,1);
    assert.equal(seen.search.length,1);
  }
});
