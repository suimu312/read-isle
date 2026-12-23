import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  expect: { timeout: 6_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  outputDir: '.vite-cache/e2e-results',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    // 本地直接复用系统已安装的 Chrome，无需额外下载浏览器；CI 使用 Playwright 自带 Chromium。
    channel: process.env.CI ? undefined : 'chrome',
    viewport: { width: 1280, height: 800 },
    trace: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: 'node tests/e2e/server.mjs',
    url: 'http://127.0.0.1:4173/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
