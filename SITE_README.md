# AIbase 官网静态分支 (`site`)

本分支用于托管 **AIbase** 极速静态官网（零外部框架依赖、首屏即时渲染、自适应桌面与移动端）。

## 修改外链地址

编辑根目录下的 `config.js` 即可一键更新全站所有入口按钮（导航栏、Hero 首屏、底部 CTA）：

```js
window.AIBASE_SITE_CONFIG = {
  githubUrl: "https://github.com/katfionn/AIBase/",
  demoUrl: "https://demo.example.com/aibase",               // 改为你的「体验 Demo」地址
  getStartedUrl: "https://docs.example.com/aibase/getting-started", // 改为你的「开始使用」地址
};
```

## 开启 GitHub Pages

1. 进入仓库 **Settings → Pages**。
2. **Source** 选择 `Deploy from a branch`。
3. **Branch** 选择 `site`，目录选择 `/ (root)`，点击 **Save**。
