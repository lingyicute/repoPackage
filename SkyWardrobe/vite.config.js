import { defineConfig } from 'vite';

export default defineConfig({
  base: './',                       // 相对路径，放在任何子目录下都能用
  build: {
    assetsDir: 'app',               // 打包出的 js/css 放 app/，和 assets/（游戏资源）分开
    target: 'es2022',
    chunkSizeWarningLimit: 700,
  },
  worker: { format: 'es' },
});
