// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import worker from "../../worker/welfare-query/worker.mjs";
import { areaName, bokjiroUrl, governmentUrl, applicationFields, intakeText, sameIntake, intakeTitle, applicationUrl,
  noticeUrl, providerName, groupedSessions, officePhone, officialSearch } from "../../app/utils/policySources";

import { lookupPointLabel, type LookupTrace } from "../../app/utils/lookupTrace";
import { applicationCalendar } from "../../app/utils/applicationCalendar";
import { currentIntake, currentResults } from "../../worker/welfare-query/intake.mjs";

const live = {status:"open", intakeBasis:"standing", period:"상시 신청", validUntil: Math.floor(Date.now()/1000)+86400} as const;
const origin = "https://benny-pick.lynply.com";

function query(path: string, input: object, result: object, allowed = true) {
  const body = JSON.stringify(input);
  const request = new Request(origin + "/api/beta/" + path, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(body)),
      "CF-Connecting-IP": "192.0.2.1",
    },
    body,
  });
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.json(result));
  const response = worker.fetch(request, {
    QUERY_LIMIT: { limit: async () => ({ success: allowed }) },
    WELFARE: { fetch },
  });
  return { fetch, response };
}

describe("신청기한과 연결된 안내", () => {
  it("한 줄에 붙은 신청 원문을 구분하고 기한만 요약한다", () => {
    const period = "신청장소: 동 주민센터에 신청신청기간: 출생일로부터 1년이내에 신청구비서류： 신분증";
    expect(applicationFields(period)).toBe("신청장소: 동 주민센터에 신청\n신청기간: 출생일로부터 1년이내에 신청\n구비서류： 신분증");
    expect(applicationFields("접수처: 시청\n제출서류: 신분증")).toBe("접수처: 시청\n제출서류: 신분증");
    expect(intakeText({...live, status:"conditional", intakeBasis:"event", period})).toBe("출생일로부터 1년 이내에 신청");
    const multiple = "신청기간: 1차 공고 참조 신청방법: 방문 접수기간: 추가 접수";
    expect(intakeText({...live, intakeBasis:"dated", period:multiple})).toBe(multiple);
  });
  it("같은 ID도 수집 시점이나 기한이 바뀌면 검색 시점의 안내와 구분한다", () => {
    const service = {...live, checked:"2027-01-01T01:09:58Z"};
    expect(sameIntake(service, {...service})).toBe(true);
    expect(sameIntake(service, {...service, checked:"2027-01-02T01:10:00Z"})).toBe(false);
    expect(sameIntake(service, {...service, period:"기한 변경"})).toBe(false);
    expect(sameIntake(service, {...service, validUntil:service.validUntil-1})).toBe(false);
  });
});

describe("계정 없는 복지 조회", () => {
  it("모델을 사용할 수 없으면 질문과 지역을 그대로 검색하고 원문을 돌려준다", async () => {
    const input = { question: "28살 서울 월세 지원", previousArea: "서울" };
    const items = [{ ...live, title: "주거 지원", evidence: { target: "사업 공고 참고" } }];
    const { fetch, response } = query("search", input, { items });
    const res = await response;
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ items, answerMode: "source" });
    const [url, options] = fetch.mock.calls[0]!;
    expect(new URL(url).pathname).toBe("/search");
    expect(JSON.parse(String(options.body))).toMatchObject({
      question: input.question, prior_area: input.previousArea, intent: "general",
    });
  });

  it.each(["central", "regional"])("%s 사업의 상세만 요청한다", async (source) => {
    const input = { source, id: "WLF00000001" };
    const result = { ...live, target: "지역 주민", criteria: "거주지 확인", facts: [] };
    const { fetch, response } = query("detail", input, result);
    const res = await response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    const [url, options] = fetch.mock.calls[0]!;
    expect(new URL(url).pathname).toBe("/detail");
    expect(JSON.parse(String(options.body))).toEqual(input);
  });

  it("정부24 상세는 문자로 시작하거나 0으로 시작하는 식별자를 그대로 보낸다", async () => {
    for (const id of ["PTR000050390", "021000003937"]) {
      const body = { source: "gov24", id };
      const { fetch, response } = query("detail", body, { ...live, benefit: "신청 안내" });
      expect((await response).status).toBe(200);
      expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual(body);
    }
  });

  it.each(["x/y", "0?limit=2", "0\n", "", "g".repeat(101), 123, null])("잘못된 정부24 ID는 거부한다 (%s)", async (id) => {
    const { fetch, response } = query("detail", { source: "gov24", id }, {});
    expect((await response).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("두 출처의 사업 ID와 공식 링크를 구분하고 기관 소재지를 전국으로 표시하지 않는다", () => {
    const url = "https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?svcSeq=123&bnefType=all&svcId=G1";
    const gov24 = { ...live, id:"G1", title:"정부24 사업", checked:"2027-01-01", url, scope:"unknown" as const };
    const standalone = { source:"gov24" as const, id:"G1", gov24 };
    const joined = { source:"regional" as const, province:"서울특별시", area:"강동구", id:"WLF00000001", gov24 };
    expect(areaName(standalone)).toBe("지역 확인 필요");
    expect(bokjiroUrl(standalone)).toBeUndefined();
    expect(bokjiroUrl(joined)).toContain("wlfareInfoId=WLF00000001&wlfareInfoReldBztpCd=02");
    expect(areaName(joined)).toBe("서울특별시 강동구");
    for (const p of [standalone, joined]) {
      expect(governmentUrl(p)).toBe(url);
      for (const bad of [url + "2", url + "&next=invalid", url.replace("gov.kr","gov.kr.invalid"), "javascript:void(0)"]) {
        expect(governmentUrl({...p, gov24: {...gov24,url:bad}})).toBeUndefined();
      }
    }
  });

  it("마감 시각부터 원문 카드와 해당 답변을 함께 내리고 유효한 출처만 남긴다", () => {
    const joined = {...live, id:"W1", source:"regional", gov24:{...live, id:"G1", validUntil:100}};
    const event = {...live, status:"conditional", intakeBasis:"event", period:"출생 후 1년 이내", id:"G2", validUntil:100};
    const response = {items:[joined, event], reply:{evidenceId:"G2", lead:"안내"}};
    expect(currentResults(response, 99)).toEqual(response);
    const current = currentResults(response, 100);
    expect(current.items).toEqual([{...live, id:"W1", source:"regional"}]);
    expect(current.reply).toBeUndefined();
  });

  it.each([{status:"unknown"}, {status:"closed"}, {validUntil:1}, {period:" "}, {intakeBasis:"event"},
           {intakeBasis:"unverified"}, {status:"conditional"}])("접수 근거가 맞지 않는 정책을 검색과 상세에서 숨긴다 %j", async bad => {
    const policy = {...live, ...bad, id:"G1", source:"gov24"};
    const found = await query("search", {question:"주거 지원"}, {items:[policy]}).response;
    expect((await found.json()).items).toEqual([]);
    expect((await query("detail", {source:"gov24", id:"G1"}, policy).response).status).toBe(404);
  });

  it.each(["search", "detail"])("%s 요청 제한을 유지한다", async (path) => {
    const { fetch, response } = query(path, { question: "주거 지원", source: "central", id: "WLF00000001" }, {}, false);
    expect((await response).status).toBe(429);
    expect(fetch).not.toHaveBeenCalled();
  });
});


describe("현재와 앞으로 접수하는 공고", () => {
  const startsAt=Date.parse("2027-01-04T10:00:00+09:00")/1000;
  const lh={...live, id:"0000061230", source:"lh" as const, status:"upcoming" as const, intakeBasis:"dated" as const, startsAt,
    title:"정정공고, 임대주택", period:"2027.01.04 10:00 ~ 2027.01.04 17:00", validUntil:startsAt-1,
    url:"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=0000061230&ccrCnntSysDsCd=02&uppAisTpCd=05&aisTpCd=05&mi=1027"};
  const youth={...lh, id:"A_20270101-1", source:"youth" as const,
    url:"https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail/A_20270101-1"};
  it("시작과 유효 기한을 분리하고 시각만으로 예정 공고를 접수 중으로 바꾸지 않는다", () => {
    expect(intakeTitle(lh)).toBe("접수 예정");
    expect(currentIntake(lh,startsAt-2)).toBe(true);
    expect(currentIntake(lh,startsAt-1)).toBe(false);
    for(const bad of [{startsAt:undefined},{startsAt:startsAt-4},{validUntil:startsAt+1},{status:"open"},{intakeBasis:"event"}]){
      expect(currentIntake({...lh,...bad},startsAt-2)).toBe(false);
    }
    const check={...lh,intakeBasis:"verify" as const,status:"conditional" as const,validUntil:startsAt+10};
    expect(intakeTitle(check)).toBe("일정·잔여 확인");
    expect(intakeTitle({...check,period:"매월 10일부터 말일"})).toBe("접수 일정 확인");
    expect(currentIntake(check,startsAt)).toBe(true);
    expect(currentIntake({...check,status:"open"},startsAt)).toBe(false);
  });
  it("동일 공고의 확인 시각 갱신만 허용하고 판본·출처·회차가 달라지면 차단한다", () => {
    for(const row of [lh,youth]){
      const previous={...row, noticeRevision:"a".repeat(64),checked:"2027-01-01T07:15:41Z"};
      const fresh={...previous,checked:"2027-01-01T07:48:31Z",validUntil:startsAt};
      expect(sameIntake(previous,fresh)).toBe(true);
      expect(sameIntake(fresh,previous)).toBe(false);
      for(const diff of [{noticeRevision:"b".repeat(64)}, {noticeRevision:undefined}, {id:"2"}, {title:"정정"},
          {source:"gov24"},{url:row.url+"x"},{checked:"2027-01-01T07:01:00Z"},{checked:"invalid"},
          {validUntil:previous.validUntil-1},{period:"변경"},{startsAt:startsAt+1}]){
        expect(sameIntake(previous,{...fresh,...diff})).toBe(false);
      }
      expect(sameIntake(previous,{...previous,noticeRevision:"b".repeat(64)})).toBe(false);
    }
  });
  it("공고 식별자와 공식 상세 경로가 일치하고 신청 사이트를 신뢰할 수 있어야 한다", () => {
    for(const row of [lh,youth]){
      expect(noticeUrl(row)).toBe(row.url);
      for(const url of [row.url+"?to=elsewhere", row.url.replace(".kr/",".kr.other/"),"javascript:test()"]){
        expect(noticeUrl({...row,url})).toBeUndefined();
      }
      expect(noticeUrl({...row,id:"123"})).toBeUndefined();
    }
    expect(providerName(lh)).toBe("LH청약플러스");
    expect(areaName({...lh,area:"금정구",locationText:"금정구 · 수영구"})).toBe("금정구 · 수영구");
    expect(areaName({...youth,scope:"national"})).toBe("전국");
    expect(officialSearch("lh","분양")?.href).toContain("mi=1027");
    expect(applicationUrl("https://www.gov.kr/form?id=100")).toBeTruthy();
    for(const bad of ["https://www.gov.kr/form?redirect=somewhere","https://www.gov.kr.invalid/form","https://www.gov.kr/../path","http://www.gov.kr/form"])
      expect(applicationUrl(bad)).toBeUndefined();
    expect(officePhone("031-790-6552")).toBe("tel:0317906552");
    expect(officePhone("010-1234-5678")).toBeUndefined();
  });
  it("회차별로 대상이 다를 때 시간과 방법이 일치하는 경우에만 함께 표시한다", () => {
    const s={start:startsAt,until:startsAt+3600,group:"일반공급",period:lh.period,method:"온라인"};
    const result=groupedSessions([s,{...s,group:"청년"},{...s,method:"방문"},{...s,until:startsAt+7200}]);
    expect(result).toHaveLength(3);
    expect(result[0]!.groups).toEqual(["일반공급","청년"]);
  });
  it("캘린더는 UTC로 변환한 실제 시각이나 날짜만 기록하고 미정 기간과 캐시 기한은 제외한다", () => {
    const now=startsAt-7200;
    const data=applicationCalendar({...lh,title:"청년\nATTENDEE:foo"+"주택".repeat(60)},"일반",now)!;
    expect(data).toContain("DTSTART:20270104T010000Z\r\n");
    expect(data).not.toContain("DTEND");
    expect(data).not.toContain("\r\nATTENDEE:");
    expect(data.split("\r\n").every(line=>Buffer.byteLength(line)<=75)).toBe(true);
    const dateOnly={...youth,startsAt:startsAt-36000,validUntil:startsAt-36000,period:"2027.1.4~2027.2.3"};
    expect(applicationCalendar(dateOnly,"",startsAt-72000)).toContain("DTSTART;VALUE=DATE:20270104");
    for(const period of ["2027.1월~3월(예정)","2027.01.04 09:00", "2027-01-02"]){
      expect(applicationCalendar({...lh,period},"",now)).toBeUndefined();
    }
    expect(applicationCalendar(lh,"",startsAt)).toBeUndefined();
  });
  it("청년정책과 LH 상세 조회를 출처와 ID에 한정한다",async()=>{
    for(const p of [lh,youth]){
      const input={source:p.source,id:p.id};
      const {fetch,response}=query("detail",input,{...live,...input});
      expect((await response).status).toBe(200);
      expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual(input);
      expect((await query("detail",input,{...live,...input,id:"99"}).response).status).toBe(404);
      for(const id of ["../1","https://example.org","x".repeat(81), ...(p===lh?["a123","1".repeat(25)]:[])]){
        const invalid=query("detail",{...input,id},{});
        expect((await invalid.response).status).toBe(400);
        expect(invalid.fetch).not.toHaveBeenCalled();
      }
    }
  });
});

describe("실제 조회 근거에 맞는 검색 점수", () => {
  const trace:LookupTrace = { source:"lh", evidence:[], evidenceFields:[], grandparentAudience:false,
    matches:[{field:"w:sourceType",word:"LH 주택",quote:""}],points:[{reason:"keyword",points:14}] };
  it("분류 조회를 문자 일치로 표시하지 않는다", () => {
    const selected:LookupTrace = {...trace,retrieval:{by:"model",requested:"combined",operation:"facets",concepts:["stage/청년"],conceptLabels:["청년"]}};
    expect(lookupPointLabel(selected,"keyword")).toBe("정책 분류 일치");
    expect(lookupPointLabel(selected,"regionalCoverage")).toBe("해당 지역 사업");
  });
  it("공고번호를 직접 지정한 근거와 일반 공고 조회를 구분한다", () => {
    const direct:LookupTrace = {...trace,retrieval:{by:"identifier",operation:"notices",concepts:[],conceptLabels:[]},
      matches:[{field:"dcterms:identifier",word:"0000061230",quote:""}]};
    expect(lookupPointLabel(direct,"keyword")).toBe("공고번호 일치");
    expect(lookupPointLabel(trace,"keyword")).not.toContain("검색어");
  });
});
