// @vitest-environment node
import { describe, expect, test } from "vitest";
import { createPage, setup, url } from "@nuxt/test-utils/e2e";

const live = {intakeBasis:"standing", status:"open", period:"연중",
  checked:new Date().toISOString(), validUntil:Math.floor(Date.now()/1000)+86400};

describe("베니픽 공개 홈", async () => {
  await setup({
    rootDir: ".",
    host: process.env.TEST_BASE_URL,
    browser: true,
    browserOptions: {
      type: "chromium",
      launch: { channel: process.env.CHROME_CHANNEL },
    },
  });

  test.each([
    "/beta", "/beta/", "/login", "/register", "/onboarding",
    "/dashboard", "/chat", "/result", "/policy/123",
  ])("%s 북마크를 홈으로 연결한다", async (path) => {
    const response = await fetch(url(path), { redirect: "manual" });
    expect([301, 302, 307, 308]).toContain(response.status);
    expect(new URL(response.headers.get("location")!, response.url).href).toBe(url("/"));
  });

  test.each([375,1280])("접수 예정 공고에서 유형별 일정과 공식 링크를 보고 시작 시각에 재검증한다 (%i)", async width => {
    const page=await createPage(undefined,{viewport:{width,height:812}});
    const opening=Date.parse("2027-01-04T10:00:00+09:00")/1000;
    const item={...live, source:"lh",id:"0000061230", title:"[정정공고]시흥거모 A-10블록",
      agency:"한국토지주택공사(LH)", locationText:"경기도 시흥시", status:"upcoming",
      url:"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=0000061230&ccrCnntSysDsCd=02&uppAisTpCd=05&aisTpCd=05&mi=1027",
      intakeBasis:"dated",period:"2027.01.04 10:00 ~ 2027.01.04 17:00",
      startsAt:opening,validUntil:opening,sessionCount:3,evidence:{method:"인터넷접수"}};
    const slot={start:opening,until:opening+25200,group:"다자녀",period:item.period,method:"인터넷접수"};
    const sessions=[slot,{...slot,group:"신혼부부"},{...slot,start:opening+86400,until:slot.until+86400,group:"일반공급",period:"2027.01.05 10:00 ~ 2027.01.05 17:00"}];
    let searches=0,details=0;
    await page.route("**/api/beta/**", route=>{
      if(route.request().url().endsWith("/search")){
        searches++;
        return route.fulfill({json:{items:[item],answerMode:"source"}});
      }
      details++;
      const intake=details===1?{}:{status:"open",validUntil:opening+3600};
      return route.fulfill({json:{...item,...intake,method:slot.method, sessions, target:"",criteria:"",facts:[]}});
    });
    try{
      await page.clock.install({time:new Date((opening-120)*1000)});
      await page.goto(url("/"),{waitUntil:"hydration"});
      await page.getByLabel("메시지").fill("시흥시 LH 공고");
      await page.getByRole("button",{name:"보내기"}).click();
      await page.getByText("접수 예정",{exact:true}).waitFor();
      await page.getByText("유형별 일정 3건 보기").click();
      await page.getByText("다자녀 · 신혼부부").waitFor();
      await page.getByText("일반공급",{exact:true}).waitFor();
      expect(await page.getByRole("button",{name:/캘린더/}).count()).toBe(2);
      const pending=page.waitForEvent("download");
      await page.getByRole("button",{name:/캘린더/}).first().click();
      const file=await pending;
      expect(file.suggestedFilename()).toBe("benny-lh-0000061230.ics");
      await file.delete();
      expect(await page.getByRole("link",{name:/LH청약플러스/}).getAttribute("href")).toBe(item.url);
      expect(await page.locator("article").evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
      await page.clock.fastForward(121000);
      await page.getByText("접수 기간 내",{exact:true}).waitFor();
      expect(searches).toBe(1);
      expect(details).toBe(2);
      expect(await page.getByText("접수 예정",{exact:true}).count()).toBe(0);
    }finally{await page.close();}
  },30000);

  test.each([375,1280])("후속 질문은 직전 검색의 접수 시기를 전달하고 새 대화에서는 지운다 (%i)",async width=>{
    const page=await createPage(undefined,{viewport:{width,height:840}});
    const sent:{question:string;previousPhase?:string;previousQuestion?:string}[]=[];
    await page.route("**/api/beta/search",r=>{
      sent.push(r.request().postDataJSON());
      const phase=sent.length===1?"open":"upcoming";
      return r.fulfill({json:{items:[],retrieval:{by:"model",planVersion:2,operation:"notices",phase,concepts:[],conceptLabels:[]},
        location:{label:"서울특별시"},followUp:"조건을 변경할 수 있어요."}});
    });
    async function ask(input:string){
      await page.getByLabel("메시지").fill(input);
      const done=page.waitForResponse(r=>r.url().endsWith("/api/beta/search"));
      await page.getByRole("button",{name:"보내기"}).click();
      await done;
      await page.getByText("조건을 변경할 수 있어요.",{exact:true}).last().waitFor({timeout:5000});
    }
    try{
      await page.goto(url("/"),{waitUntil:"hydration"});
      await ask("서울 LH 접수 중만");
      await ask("그럼 예정인 건?");
      await ask("시흥에서는?");
      await page.getByRole("button",{name:"새 대화"}).click();
      await ask("학자금대출 이자");
      expect(sent.map(s=>s.previousPhase)).toEqual([undefined,"open","upcoming",undefined]);
      expect(sent[1]?.previousQuestion).toBe("서울 LH 접수 중만");
      expect(sent[3]?.previousQuestion).toBe("");
    }finally{await page.close();}
  },30000);

  test.each([375,1280])("검증하지 못한 조건을 결과 없음과 구분하고 직전 지역과 표현을 보존한다 (%i)",async width=>{
    const page=await createPage(undefined,{viewport:{width,height:840}});
    const sent:{question:string;previousQuestion?:string;previousKeywords?:string[];previousArea?:string}[]=[];
    await page.route("**/api/beta/search",r=>{
      sent.push(r.request().postDataJSON());
      return r.fulfill({json:sent.length===2
        ? {items:[],retrieval:{by:"literal",planRejected:true,operation:"terms"}}
        : {items:[],retrieval:{by:"model",planVersion:2,operation:"combined",phase:"any",concepts:[],conceptLabels:[]},
          keywords:["전세대출","이자"],location:{label:"충청북도 청주시"},followUp:"계속 물어보세요."}});
    });
    try{
      await page.goto(url("/"),{waitUntil:"hydration"});
      for (const question of ["청주 전세대출 이자","학자금대출 이자는?","접수 중인 건?"]) {
        await page.getByLabel("메시지").fill(question);
        const done=page.waitForResponse(r=>r.url().endsWith("/api/beta/search"));
        await page.getByRole("button",{name:"보내기"}).click();
        await done;
        if(sent.length===2) await page.getByText(/검색 조건을 정확히 확인하지 못했어요/).waitFor({timeout:5000});
      }
      expect(await page.getByText(/조건에 맞는 사업을 찾지 못했어요/).count()).toBe(0);
      expect(sent[2]?.previousQuestion).toBe("청주 전세대출 이자");
      expect(sent[2]?.previousKeywords).toEqual(["전세대출","이자"]);
      expect(sent[2]?.previousArea).toBe("충청북도 청주시");
    }finally{await page.close();}
  },30000);

  test.each([375,1280])("조회 근거에서 지역, 필수어와 접수 시기를 확인한다 (%i)",async width=>{
    const page=await createPage(undefined,{viewport:{width,height:860}});
    const item={...live,id:"571000000190",title:"청주시 청년 전세자금 대출이자 지원",source:"gov24",area:"청주시",
      province:"충청북도",evidence:{benefit:"전세자금 대출 이자 지원"},priority:"20",
      trace:{source:"gov24",matches:[],evidence:[],points:[{reason:"keyword",points:20}]}};
    const retrieval={by:"model",planVersion:2,requested:"combined",operation:"combined",phase:"any",
      keywordMode:"all",concepts:["purpose/finance"],conceptLabels:["대출·저축"]};
    await page.route("**/api/beta/search",r=>r.fulfill({json:{items:[item],retrieval,
      location:{label:"충청북도 청주시"},keywords:["전세대출","이자"]}}));
    try{
      await page.goto(url("/"),{waitUntil:"hydration"});
      await page.getByLabel("메시지").fill("청주 전세대출 이자");
      await page.getByRole("button",{name:"보내기"}).click();
      await page.getByText("조회 경로 보기").click();
      for (const label of ["필수 검색어 · 전세대출 / 이자","검색 지역 · 충청북도 청주시","접수 시기 · 접수 예정 포함",
        "실제 조회 방식 · 정책 분류와 원문 검색","검색에 쓴 분류 · 대출·저축"]){
        await page.getByText(label,{exact:true}).waitFor({timeout:4000});
      }
      expect(await page.locator(".lookup-trace").evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
    }finally{await page.close();}
  },30000);

  test.each([true,false])("공고 열람 중 정기 수집에서 같은 버전만 유지한다 (일치 %s)", async same => {
    const page=await createPage(undefined,{viewport:{width:375,height:812}});
    const now=Math.floor(Date.now()/1000);
    const row={...live,id:"0000061230",source:"lh",noticeRevision:"a".repeat(64),title:"시흥거모 주택",
      status:"upcoming",intakeBasis:"dated",period:"2027.01.04 10:00 ~ 17:00",validUntil:now+600,
      checked:new Date((now-2400)*1000).toISOString(),startsAt:now+7200,sessionCount:1,
      url:"https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=0000061230&ccrCnntSysDsCd=02&uppAisTpCd=05&aisTpCd=05&mi=1027"};
    let searches=0,details=0;
    await page.route("**/api/beta/**",route=>{
      if(route.request().url().endsWith("/search")){
        searches++;
        return route.fulfill({json:{items:[row],answerMode:"source"}});
      }
      details++;
      return route.fulfill({json:{...row,checked:new Date(now*1000).toISOString(),validUntil:now+2400,
        noticeRevision:same?row.noticeRevision:"b".repeat(64),target:"",criteria:"",facts:[],
        sessions:[{start:row.startsAt,until:row.startsAt+25200,group:"일반공급",period:row.period,method:"인터넷"}]}});
    });
    try{
      await page.goto(url("/"),{waitUntil:"hydration"});
      await page.getByLabel("메시지").fill("시흥 LH 공고");
      await page.getByRole("button",{name:"보내기"}).click();
      await page.getByText("유형별 일정 1건 보기").click();
      await page.getByText(same?"일반공급":"다시 검색",{exact:true}).waitFor();
      expect(await page.locator(".plan li").count()).toBe(same?1:0);
      expect(searches).toBe(1);
      expect(details).toBe(1);
    }finally{await page.close();}
  },30000);

  test("온통청년 준비 서류와 공식 신청 기관을 안내하고, 검색 실패 시 공고 목록으로 연결한다",async()=>{
    const page=await createPage(undefined,{viewport:{width:375,height:812}});
    const row={...live,source:"youth",id:"youth-1",title:"취업 활동비",scope:"national",url:"https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail/youth-1"};
    let searches=0;
    await page.route("**/api/beta/**",route=>route.request().url().endsWith("/search")
      ?route.fulfill({json:{items:searches++===0?[row]:[],answerMode:"source"}})
      :route.fulfill({json:{...row,method:"온라인",criteria:"",target:"청년",documents:"재학 증명서",applyUrl:"https://www.work24.go.kr/form",facts:[]}}));
    try{
      await page.goto(url("/"),{waitUntil:"hydration"});
      const send=async (text:string)=>{
        await page.getByLabel("메시지").fill(text);
        await page.getByRole("button",{name:"보내기"}).click();
      };
      await send("온통청년 취업 활동비");
      await page.getByText("신청 방법과 준비 서류").click();
      await page.getByText("재학 증명서").waitFor();
      expect(await page.getByRole("link",{name:/신청 기관/}).getAttribute("href")).toBe("https://www.work24.go.kr/form");
      await send("서울 LH 접수중");
      await page.getByRole("button",{name:"접수 예정까지 함께 검색"}).click();
      await page.getByText("서울 LH",{exact:true}).waitFor();
      await send("LH 청년 전세임대");
      expect(await page.getByRole("link",{name:/LH 임대주택 공고/}).last().getAttribute("href")).toContain("mi=1026");
      await send("온통청년 특별 사업");
      expect(await page.getByRole("link",{name:/온통청년에서 정책 검색/}).getAttribute("href")).toBe("https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch");
    }finally{await page.close();}
  },30000);

  test("키보드가 열리고 닫혀도 입력창이 보이는 화면 하단을 따라간다", async () => {
    const page = await createPage(undefined, {
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    try {
      await page.goto(url("/"), { waitUntil: "hydration" });
      const form = page.locator("form");
      const bottom = () => form.evaluate(el => el.getBoundingClientRect().bottom);
      expect(await bottom()).toBeCloseTo(832, 0);
      await page.getByLabel("메시지").focus();
      // Simulate a keyboard that pans the visual viewport without resizing the layout.
      for (const [height, top] of [[480, 0], [480, 84], [844, 0]] as const) {
        await page.evaluate(({ height, top }) => {
          const viewport = window.visualViewport!;
          const resized = viewport.height !== height;
          Object.defineProperties(viewport, {
            height: { value: height, configurable: true },
            offsetTop: { value: top, configurable: true },
          });
          viewport.dispatchEvent(new Event(resized ? "resize" : "scroll"));
        }, { height, top });
        expect(await bottom()).toBeCloseTo(height + top - 12, 0);
      }
      await page.getByLabel("메시지").blur();
      expect(await bottom()).toBeCloseTo(832, 0);
    } finally {
      await page.close();
    }
  }, 30000);

  test.each([
    {joined:true, linked:true, width:375}, {joined:false, linked:false, width:375},
    {joined:true, linked:false, width:1280, changed:true},
    {joined:true, linked:true, width:1280}, {joined:true, linked:false, width:375},
  ])("출처별 링크와 상세를 구분한다 (통합 $joined, 연결 $linked, 너비 $width)", async ({joined,linked,width,changed}) => {
    const page = await createPage(undefined, { viewport: { width, height: 812 } });
    const serviceUrl = "https://plus.gov.kr/portal/benefitV2/benefitTotalSrvcList/benefitSrvcDtl?svcSeq=23&bnefType=all&svcId=G1";
    const gov24 = { ...live, ...(joined ? {intakeBasis:"event", status:"conditional", period:"전입일부터 3개월 이내"} : {}), id:"G1", title:"난방비 지원", agency:"서울특별시 송파구", department:"복지과", scope:"regional", url:serviceUrl };
    const item = { ...live, id:joined?"WLF00000001":"G1", source:joined?"regional":"gov24",
      title:joined?"송파구 난방비 지원사업":"난방비 지원", province:"서울특별시", area:"송파구", gov24,
      evidence:{benefit:"겨울 난방비 지급"}, priority:"12", trace:{source:"gov24", evidence:[], points:[{reason:"keyword",points:12}], matches:[]} };
    const requests: unknown[] = [];
    const retrieval = changed
      ? {by:"catalogue",operation:"facets",concepts:["stage/아동"],conceptLabels:["아동"]}
      : {by:"model",requested:"combined",operation:"title",concepts:["stage/아동"],conceptLabels:["아동"]};
    await page.route("**/api/beta/**", route => {
      if (route.request().url().endsWith("/search")) return route.fulfill({ json:{items:[item],retrieval} });
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json:{...live,target:"송파구 거주 가구",criteria:"",period:"연중",benefit:"난방비 일부 지급",facts:[],
        agency:"송파구청 복지과",
        gov24:joined ? {...gov24, id:linked||changed?"G1":"G2", checked:changed?"2025-01-01T00:00:00Z":live.checked, benefit:"동절기 난방비 보조", method:"주민센터 방문", target:"관내 저소득 가구", criteria:""} : undefined} });
    });
    try {
      await page.goto(url("/"), { waitUntil:"hydration" });
      await page.getByLabel("메시지").fill("송파구 난방비 지원");
      await page.getByRole("button", { name:"보내기" }).click();
      await page.getByRole("heading", {name:item.title,exact:true}).waitFor();
      expect(await page.locator("article").count()).toBe(1);
      expect(await page.getByRole("link", {name:/정부24/}).getAttribute("href")).toBe(serviceUrl);
      expect(await page.getByRole("link", {name:/복지로/}).count()).toBe(joined ? 1 : 0);
      const compare = page.getByText("두 출처 지원 내용 비교");
      expect(await compare.count()).toBe(joined ? 1 : 0);
      if (joined) {
        await compare.click();
        await page.getByText("송파구청 복지과").waitFor();
        if (linked) {
          await page.getByText("전입일부터 3개월 이내").waitFor();
          await page.getByText("주민센터 방문").waitFor();
          await page.getByText("동절기 난방비 보조").waitFor();
          await page.getByText("정부24 지원 대상과 선정 기준").click();
          await page.getByText("관내 저소득 가구").waitFor();
        } else {
          await page.getByText(/현재 이 사업에 연결된/).waitFor();
          expect(await page.getByText("동절기 난방비 보조").count()).toBe(0);
        }
      }
      await page.getByText("지원 조건 자세히 보기").click();
      await page.getByText("송파구 거주 가구").waitFor();
      expect(requests).toEqual([{source:item.source, id:item.id}]);
      await page.getByText("난방비 일부 지급").waitFor();
      await page.getByText("조회 경로 보기").click();
      if (changed) {
        await page.getByText("AI 해석 없이 질문에 나온 조건을 정책 분류와 대조했어요.").waitFor();
        await page.getByText("실제 조회 방식 · 정책 분류 조회").waitFor();
        await page.getByText("정책 분류 일치", {exact:false}).waitFor();
        expect(await page.getByText(/AI가 선택한 방식/).count()).toBe(0);
      } else {
        await page.getByText("AI가 선택한 방식 · 정책 분류와 원문 검색").waitFor();
        await page.getByText("실제 조회 방식 · 사업명 조회").waitFor();
        await page.getByText("사업명과 관련된 근거", {exact:false}).waitFor();
      }
      await page.getByText("검색에 쓴 분류 · 아동").waitFor();
      if (joined) await page.getByText("두 출처를 함께 보여주는 이유").waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator("article").evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
      if (linked) {
        await page.getByLabel("메시지").fill("송파구 겨울철 난방비");
        await page.getByRole("button", { name:"보내기" }).click();
        await page.locator("article").nth(1).waitFor();
        expect(await page.locator("article").first().getByText("전입일부터 3개월 이내").isVisible()).toBe(true);
        await page.locator("article").nth(1).getByText("두 출처 지원 내용 비교").click();
        await page.locator("article").nth(1).getByText("동절기 난방비 보조").waitFor();
        expect(requests).toHaveLength(1);
      }
    } finally {
      await page.close();
    }
  }, 30000);

  test.each([375, 1280])("기한이 지나면 화면에서 해당 안내만 제외한다 (%i)", async width => {
    const page = await createPage(undefined, { viewport:{width,height:812} });
    const instant = Date.now();
    const soon = Math.floor(instant/1000) + 75;
    const deadline = "신청장소: 행정복지센터에 신청신청기간: 출생일로부터 1년이내 신청구비서류: 통장사본";
    const base = {...live, source:"regional", province:"경기도", area:"하남시"};
    const items = [
      {...base, id:"WLF00000001", title:"출산장려금", status:"conditional", intakeBasis:"event", period:deadline, evidence:{method:deadline}, validUntil:soon},
      {...base, id:"WLF00000002", title:"이사비", intakeBasis:"dated", period:"2027.1.1 ~ 2027.1.31"},
      {...base, id:"WLF00000003", title:"종료된 정책", validUntil:1},
      {...base, id:"WLF00000004", title:"미확인 정책", status:"unknown"},
    ];
    await page.route("**/api/beta/**", route=>route.request().url().endsWith("/search")
      ? route.fulfill({json:{items,reply:{lead:"아이를 위한 사업을 찾았어요.",evidenceId:items[0]!.id}}})
      : route.fulfill({status:404,json:{}}));
    try {
      await page.clock.install({time:new Date(instant)});
      await page.goto(url("/"),{waitUntil:"hydration"});
      await page.getByLabel("메시지").fill("하남시 지원");
      await page.getByRole("button",{name:"보내기"}).click();
      await page.getByText("개인별 신청 기한",{exact:true}).waitFor();
      expect(await page.getByText("출생일로부터 1년 이내 신청",{exact:true}).count()).toBe(1);
      expect(await page.locator(".guidance p").first().innerText()).toBe("신청장소: 행정복지센터에 신청\n신청기간: 출생일로부터 1년이내 신청\n구비서류: 통장사본");
      expect(await page.getByText("접수 기간 내",{exact:true}).count()).toBe(1);
      expect(await page.locator("article").count()).toBe(2);
      expect(await page.getByText("아이를 위한 사업을 찾았어요.").count()).toBe(1);
      await page.clock.fastForward(76000);
      await page.getByText("개인별 신청 기한",{exact:true}).waitFor({state:"detached"});
      expect(await page.locator("article").count()).toBe(1);
      expect(await page.getByText("아이를 위한 사업을 찾았어요.").count()).toBe(0);
      expect(await page.getByText("2027.1.1 ~ 2027.1.31").isVisible()).toBe(true);
      await page.getByText("지원 조건 자세히 보기").click();
      await page.getByText(/신청 정보가 바뀌었거나/).waitFor();
      expect(await page.locator("article").count()).toBe(0);
    } finally {
      await page.close();
    }
  }, 30000);

  test.each([375, 1280])("너비 %i에서 계정 없이 조회하고 새 대화를 연다", async (width) => {
    const page = await createPage(undefined, { viewport: { width, height: 812 } });
    const requests: string[] = [];
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      requests.push(path);
      if (path === "/api/beta/search") {
        return route.fulfill({ json: { items: [{
          ...live, id: "WLF00000001", source: "central", title: "테스트 주거 지원",
          evidence: { benefit: "월세 일부를 지원합니다." },
        }] } });
      }
      if (path === "/api/beta/detail") {
        return route.fulfill({ json: { ...live, target: "테스트 대상", criteria: "상세 조건\n".repeat(60), facts: [] } });
      }
      await route.abort();
    });

    try {
      await page.goto(url("/"), { waitUntil: "hydration" });
      expect(await page.locator("body").innerText()).not.toMatch(/베타|로그인|회원가입/);
      expect(await page.getByLabel("메시지").isVisible()).toBe(true);
      await page.getByLabel("메시지").fill("주거 지원이 궁금해요");
      await page.getByRole("button", { name: "보내기" }).click();
      await page.getByRole("heading", { name: "테스트 주거 지원" }).waitFor();
      await page.getByText("지원 조건 자세히 보기").click();
      await page.getByText("테스트 대상").waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const formBottom = () => page.locator("form").evaluate(el => el.getBoundingClientRect().bottom);
      expect(await formBottom()).toBeCloseTo(800, 0);
      await page.locator("main").evaluate(el => el.scrollTop = el.scrollHeight);
      expect(await page.locator("main").evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      expect(await formBottom()).toBeCloseTo(800, 0);
      expect(await page.locator("footer").evaluate(el => el.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual(await page.locator("form").evaluate(el => el.getBoundingClientRect().top));
      await page.getByRole("button", { name: "새 대화" }).click();
      expect(await formBottom()).toBeCloseTo(800, 0);
      expect(await page.locator("article").count()).toBe(0);
      expect(await page.getByLabel("메시지").inputValue()).toBe("");
      expect(requests).toEqual(["/api/beta/search", "/api/beta/detail"]);
    } finally {
      await page.close();
    }
  }, 30000);
});
