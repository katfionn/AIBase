import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig(() => ({
  // 生产全栈服务端托管使用绝对根路径 '/'，确保任意路由下静态资源稳定加载（静态 Demo 由 vite.demo.config.ts 单独使用 './'）
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
  },
  assetsInclude: ['**/*.svg', '**/*.csv'],
}))
