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
        return route.fulfill({ json: { target: "테스트 대상", criteria: "", facts: [] } });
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
      await page.getByRole("button", { name: "새 대화" }).click();
      expect(await page.locator("article").count()).toBe(0);
      expect(await page.getByLabel("메시지").inputValue()).toBe("");
      expect(requests).toEqual(["/api/beta/search", "/api/beta/detail"]);
    } finally {
      await page.close();
    }
  }, 30000);
});
