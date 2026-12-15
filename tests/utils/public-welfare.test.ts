// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import worker from "../../worker/welfare-query/worker.mjs";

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

describe("계정 없는 복지 조회", () => {
  it("모델을 사용할 수 없으면 질문과 지역을 그대로 검색하고 원문을 돌려준다", async () => {
    const input = { question: "28살 서울 월세 지원", previousArea: "서울" };
    const items = [{ title: "주거 지원", evidence: { target: "사업 공고 참고" } }];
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
    const result = { target: "지역 주민", criteria: "거주지 확인", facts: [] };
    const { fetch, response } = query("detail", input, result);
    const res = await response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    const [url, options] = fetch.mock.calls[0]!;
    expect(new URL(url).pathname).toBe("/detail");
    expect(JSON.parse(String(options.body))).toEqual(input);
  });

  it.each(["search", "detail"])("%s 요청 제한을 유지한다", async (path) => {
    const { fetch, response } = query(path, { question: "주거 지원", source: "central", id: "WLF00000001" }, {}, false);
    expect((await response).status).toBe(429);
    expect(fetch).not.toHaveBeenCalled();
  });
});
