// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  modules: ["@nuxtjs/tailwindcss"],

  css: ["~/assets/css/main.css"],

  routeRules: {
    "/beta": { redirect: "/" },
    "/login": { redirect: "/" },
    "/register": { redirect: "/" },
    "/onboarding": { redirect: "/" },
    "/dashboard": { redirect: "/" },
    "/chat": { redirect: "/" },
    "/result": { redirect: "/" },
    "/policy/**": { redirect: "/" },
  },

  // 로컬 개발: 백엔드 API(localhost:8000)로 프록시
  nitro: {
    devProxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
        rewrite: (path: string) => path.replace(/^\/api/, ""),
      },
    },
  },
  runtimeConfig: {
    public: {
      apiBase: "/api",
    },
  },

  app: {
    head: {
      title: "베니픽 | 우리 집 복지 찾기",
      link: [
        {
          rel: "stylesheet",
          href: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css",
        },
      ],
    },
  },
});
