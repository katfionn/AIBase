import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command }) => ({
  // 开发态使用 '/'，编译打包态使用 './' 以兼容 OpenResty 根路径或任意子路径部署
  base: command === 'serve' ? '/' : './',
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
