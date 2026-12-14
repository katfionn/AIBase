import { defineConfig } from 'vite';
import path from 'path';
import fs from 'fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

const DEMO_README = `# AIbase 独立静态 Demo 版（零后端依赖）

本目录由根目录 \`npm run build:demo\` 自动编译生成，与生产版共享同一套前端业务组件与逻辑，但**完全独立运行、不依赖任何生产后端服务，且不参与生产环境的 GitHub Actions 与 Docker 容器构建**。

## 核心特性

1. **纯前端本地持久化**：默认内置丰富示例数据，自动保存于浏览器 IndexedDB；可在「系统设置 → 数据备份与恢复」中通过浏览器 File System Access API 绑定本机任意目录，将数据实时读写至 \`aibase-demo-db.json\`。
2. **本地开放 API 引擎**：无后端状态下在浏览器内直接提供完整 \`/v1/*\` 开放接口能力（包含 Bearer Token 鉴权、端点权限校验、规则护栏拦截、知识库 RAG 检索与任务/审计落库），可在「业务管理 → 在线联调实测台」或浏览器控制台通过 \`window.aibaseLocalApi.request(...)\` 实时调试。
3. **沙箱边界清晰**：除「算力节点 / 模型部署 / 模型训练」在 Demo 环境下使用浏览器本地沙箱演示外，其余业务线授权、应用配置、能力中心、规则管理、知识库、数据集、报表与设置流程与生产版保持同步一致。

## 本地独立启动方式

任意静态文件服务器均可直接托管本目录，无需启动 Node.js 后端：

\`\`\`bash
# 方式 1：使用 npx serve
npx serve demo

# 方式 2：使用 Python 内置静态服务
python3 -m http.server 8080 --directory demo
\`\`\`

> 如需更新 Demo 静态产物以同步最新功能改动，请在仓库根目录执行：\`npm run build:demo\`（或 \`npm run build:all\` 同步构建生产版与 Demo 版）。
`;

function emitDemoReadmePlugin() {
  return {
    name: 'emit-demo-readme',
    closeBundle() {
      const outDir = path.resolve(__dirname, './demo');
      if (fs.existsSync(outDir)) {
        fs.writeFileSync(path.join(outDir, 'README.md'), DEMO_README, 'utf-8');
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/' : './',
  define: {
    'import.meta.env.VITE_APP_MODE': JSON.stringify('demo'),
  },
  plugins: [react(), tailwindcss(), emitDemoReadmePlugin()],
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
  build: {
    outDir: path.resolve(__dirname, './demo'),
    emptyOutDir: true,
  },
  assetsInclude: ['**/*.svg', '**/*.csv'],
}));
