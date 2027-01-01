// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import worker from "../../worker/welfare-query/worker.mjs";
import { areaName, bokjiroUrl, governmentUrl, applicationFields, intakeText, sameIntake } from "../../app/utils/policySources";

import { currentResults } from "../../worker/welfare-query/intake.mjs";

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
