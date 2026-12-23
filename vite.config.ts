import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Vitest 2.x 会把转译模块写入系统临时目录；受限环境下改为项目内缓存目录。
const localTmp = resolve('.vite-cache/tmp');
process.env.TEMP = localTmp;
process.env.TMP = localTmp;
process.env.TMPDIR = localTmp;

// 静态产物输出到 app/，根目录 index.html 仍可直接由 GitHub Pages 托管，
// 不需要把 Pages 来源切换为 GitHub Actions，避免部署链路中断。
export default defineConfig({
  cacheDir: '.vite-cache',
  build: {
    outDir: 'app',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    rollupOptions: {
      input: 'src/main.ts',
      output: {
        entryFileNames: 'main.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (info) =>
          info.name && info.name.endsWith('.css') ? 'main.css' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Windows 下 Vitest 2.x 并行写入临时转译缓存会触发 EPERM；测试规模小，串行更稳。
    fileParallelism: false,
  },
});
