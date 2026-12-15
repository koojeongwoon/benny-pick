// @vitest-environment node
import { describe, expect, test } from "vitest";
import { createPage, setup, url } from "@nuxt/test-utils/e2e";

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

  test.each([375, 1280])("너비 %i에서 계정 없이 조회하고 새 대화를 연다", async (width) => {
    const page = await createPage(undefined, { viewport: { width, height: 812 } });
    const requests: string[] = [];
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      requests.push(path);
      if (path === "/api/beta/search") {
        return route.fulfill({ json: { items: [{
          id: "WLF00000001", source: "central", title: "테스트 주거 지원",
          evidence: { benefit: "월세 일부를 지원합니다." },
        }] } });
      }
      if (path === "/api/beta/detail") {
        return route.fulfill({ json: { target: "테스트 대상", criteria: "상세 조건\n".repeat(60), facts: [] } });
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
