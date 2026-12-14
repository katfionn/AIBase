# AGENTS.md — AIbase (AI能力统筹平台) 智能体协作与技能路由规范

本文档定义了本仓库（**AIbase - AI能力统筹平台**）在产品设计、架构规划、UI/UX 重构、功能开发与质量验证中的标准工作流，以及本地 `skills/` 技能包的语义触发与调用规则。

---

## 一、项目背景速览

- **项目定位**：AI能力统筹平台（`AIbase`），核心解决无标准化流程、缺定制化功能、缺自动化调用三大痛点，实现“能力模块化组装、业务动态适配、数据全链路闭环”。
- **背景规划文档**：`/public/assets/aistudio/_______f4faacb6.md`
- **核心业务域**：
  1. 账号与权限（邀请式注册、首次设密/常规登录、兼容业务中台）
  2. 系统设置（通知设置：飞书 API / 钉钉 API / 企微机器人 / Webhook）
  3. 业务管理（业务线授权、API 细粒度开关与接口文档、业务字段映射）
  4. 应用管理（简单应用两步走配置引擎、工作流应用、管道流/对话型应用、任务管理与失败重试）
  5. AI 能力中心（文本/生图/音频/视频动态参数树管控、资产管理-预设管理）
  6. 模型管理（可用模型、模型配置、模型渠道，样式参考 FastGPT）

---

## 二、技能调用铁律 (Skill Invocation Protocol)

在响应任何需求、提出澄清问题、编写文档或修改代码**之前**，必须执行以下路由检查：

1. **先匹配再行动**：根据用户意图的语义，在下表检索所有相关技能；哪怕只有轻微相关性，也必须先用 `view_file` 读取对应的 `SKILL.md`（及按需读取其 `references/`）。
2. **显式声明加载**：在执行复杂任务时，清晰说明当前调用了哪些技能包及用途。
3. **优先级与组合顺序**：
   - **优先级**：用户当轮明确指令 > 本文件与项目 PRD > 本地技能包规范 > 默认行为。
   - **执行顺序**：`工程流程技能 (superpowers)` → `产品方法论技能 (pm-skills)` → `视觉与设计系统技能 (taste-skill / open-artifacts)` → `编码实现` → `完成前核验 (superpowers:verification-before-completion + pm-skills:intended-vs-implemented)`。
4. **严禁仅凭记忆套用**：每次触发对应技能时，必须直接读取 `/skills/...` 下对应文件原文，按文档约束执行。

---

## 三、本地技能库目录与语义触发路由表

根目录 `/skills/` 已离线托管四套核心技能包，按场景触发如下：

### 1. 工程流程与研发纪律 — `skills/superpowers/`
> 来源：`obra/superpowers`（共 15 项核心流程技能）

| 语义触发场景 / 用户需求关键词 | 必读技能文件 | 核心职责 |
|---|---|---|
| 任意新任务启动 / 建立技能使用纪律 | `/skills/superpowers/skills/using-superpowers/SKILL.md` | 技能检查总纲与反偷懒红线 |
| 新功能构思、模块设计、方案讨论、重构前澄清 | `/skills/superpowers/skills/brainstorming/SKILL.md` | 先发散收敛、权衡取舍并沉淀设计方案，再动代码 |
| 多步骤开发任务、需求落地拆解、排期计划 | `/skills/superpowers/skills/writing-plans/SKILL.md` | 产出可执行、可验证的分步实施计划 |
| 按既有计划逐步执行实现 | `/skills/superpowers/skills/executing-plans/SKILL.md` | 严格按计划推进并阶段性汇报 |
| 报错排查、Bug 修复、交互异常、状态不同步 | `/skills/superpowers/skills/systematic-debugging/SKILL.md` | 根因定位四步法，禁止盲猜打补丁 |
| 编写核心逻辑、校验规则、表单引擎、状态管理 | `/skills/superpowers/skills/test-driven-development/SKILL.md` | 测试驱动与边界用例保障 |
| 声称“已完成 / 已修复 / 构建通过”之前 | `/skills/superpowers/skills/verification-before-completion/SKILL.md` | 必须基于真实构建/检查证据确认，禁止口头宣称 |
| 代码评审、自检质量、采纳 Review 意见 | `/skills/superpowers/skills/requesting-code-review/SKILL.md`<br>`/skills/superpowers/skills/receiving-code-review/SKILL.md` | 严谨的双向 Code Review 规范 |
| 多模块相互独立、可并行推进的复杂改动 | `/skills/superpowers/skills/dispatching-parallel-agents/SKILL.md` | 独立子任务拆解与并行协作 |
| 编写、迭代或优化本仓库自定义 Skill | `/skills/superpowers/skills/writing-skills/SKILL.md` | 技能文档编写与可触发性规范 |

---

### 2. 产品管理与需求分析 — `skills/pm-skills/`
> 来源：`phuryn/pm-skills`（覆盖 Discovery / Strategy / Execution / Analytics / Market Research / GTM / AI Shipping）

| 语义触发场景 / 用户需求关键词 | 必读技能文件 | 核心职责 |
|---|---|---|
| 编写/补全/迭代 PRD、功能规格说明 | `/skills/pm-skills/pm-execution/skills/create-prd/SKILL.md` | 结构化 PRD 编写（目标、用户故事、验收标准、边界条件） |
| 评审 PRD 漏洞、挑战方案合理性、识别风险 | `/skills/pm-skills/pm-execution/skills/strategy-red-team/SKILL.md`<br>`/skills/pm-skills/pm-execution/skills/pre-mortem/SKILL.md` | 红队对抗审查与事前验尸（Pre-mortem） |
| 核对“PRD 规划 vs 代码实际实现”的偏差 | `/skills/pm-skills/pm-ai-shipping/skills/intended-vs-implemented/SKILL.md` | 逐项比对需求意图与落地代码，输出缺口清单 |
| 需求优先级排序、迭代排期、Roadmap 规划 | `/skills/pm-skills/pm-execution/skills/prioritization-frameworks/SKILL.md`<br>`/skills/pm-skills/pm-execution/skills/outcome-roadmap/SKILL.md`<br>`/skills/pm-skills/pm-product-discovery/skills/prioritize-features/SKILL.md` | RICE/ICE 优先级与结果导向路线图 |
| 痛点分析、机会方案树、假设识别与验证 | `/skills/pm-skills/pm-product-discovery/skills/opportunity-solution-tree/SKILL.md`<br>`/skills/pm-skills/pm-product-discovery/skills/identify-assumptions-existing/SKILL.md` | OST 拆解与核心假设验证 |
| 编写用户故事、Job Stories、测试用例/验收场景 | `/skills/pm-skills/pm-execution/skills/user-stories/SKILL.md`<br>`/skills/pm-skills/pm-execution/skills/job-stories/SKILL.md`<br>`/skills/pm-skills/pm-execution/skills/test-scenarios/SKILL.md` | 面向开发与测试的可验证需求颗粒度 |
| 设计监控大盘、调用成功率/耗时/成本指标体系 | `/skills/pm-skills/pm-product-discovery/skills/metrics-dashboard/SKILL.md`<br>`/skills/pm-skills/pm-marketing-growth/skills/north-star-metric/SKILL.md` | 指标体系与数据闭环看板设计 |
| 生成高质量 Mock / 演示数据集（符合真实业务语义） | `/skills/pm-skills/pm-execution/skills/dummy-dataset/SKILL.md` | 构造真实感业务线、应用、任务与日志数据 |
| 产品战略、价值主张、竞品分析（如对标 FastGPT / Dify / Coze） | `/skills/pm-skills/pm-product-strategy/skills/product-strategy/SKILL.md`<br>`/skills/pm-skills/pm-product-strategy/skills/value-proposition/SKILL.md`<br>`/skills/pm-skills/pm-market-research/skills/competitor-analysis/SKILL.md` | 战略画布与竞品差异化定位 |
| 版本发布说明、迭代回顾、干系人映射 | `/skills/pm-skills/pm-execution/skills/release-notes/SKILL.md`<br>`/skills/pm-skills/pm-execution/skills/stakeholder-map/SKILL.md` | 发布交付与跨团队协作文档 |

*(其余全部 65+ PM 细分技能均存放于 `/skills/pm-skills/pm-*/skills/*/SKILL.md`，遇到具体细分场景可直接按目录检索阅读。)*

---

### 3. 前端视觉审美与去 AI 味 — `skills/taste-skill/`
> 来源：`Leonxlnx/taste-skill`（`design-taste-frontend` + 22 份细分视觉/排版/文案/动效参考）

| 语义触发场景 / 用户需求关键词 | 必读技能与参考文件 | 核心职责 |
|---|---|---|
| 页面设计、UI 重构、视觉升级、“太像 AI 模板”、审美抛光 | `/skills/taste-skill/skills/taste-skill/SKILL.md` | 去 AI 味总纲：真实产品感、克制配色、清晰排版、细节质感 |
| 整体设计系统、色彩层次、字体与间距规范 | `/skills/taste-skill/skills/taste-skill/references/system.md`<br>`/skills/taste-skill/skills/taste-skill/references/layout-v4.md` | 视觉系统一致性与对齐边距规范 |
| 卡片、表格、列表区块、信息层级优化 | `/skills/taste-skill/skills/taste-skill/references/cards.md`<br>`/skills/taste-skill/skills/taste-skill/references/sections.md` | 避免“卡片套卡片”与千篇一律的模板结构 |
| 界面微交互、过渡动效与性能克制 | `/skills/taste-skill/skills/taste-skill/references/motion.md`<br>`/skills/taste-skill/skills/taste-skill/references/perf.md` | 丝滑、低延迟、不过度炫技的微动效 |
| 界面文案去腔调、自然简洁表达 | `/skills/taste-skill/skills/taste-skill/references/copy.md`<br>`/skills/taste-skill/skills/taste-skill/references/copy-tells.md` | 清除机械式/营销腔 AI 文案 |
| 图标规范、流程图/架构示意图视觉 | `/skills/taste-skill/skills/taste-skill/references/icons.md`<br>`/skills/taste-skill/skills/taste-skill/references/diagrams.md` | 精准的功能性图标与清晰架构图 |
| 视觉完成度自检门禁 | `/skills/taste-skill/skills/taste-skill/references/gate.md` | 交付前布局、对比度、截断与一致性审查 |

---

### 4. 设计系统与富交互产物 — `skills/open-artifacts/`
> 来源：`openartifactsai/open-artifacts`（宝玉设计 / Open Artifacts 技能套件）

| 语义触发场景 / 用户需求关键词 | 必读技能文件 | 核心职责 |
|---|---|---|
| 制作交互式设计稿、原型画布、富产物总纲 | `/skills/open-artifacts/skills/open-artifacts/SKILL.md` | 多形态交互产物创建与组织规范 |
| 建立或梳理产品 Design System（设计令牌、组件规范） | `/skills/open-artifacts/artifact-types/design-system/SKILL.md` | 色彩、字体、间距、组件变体与状态规范 |
| 界面原型设计、高保真页面布局探索 | `/skills/open-artifacts/artifact-types/design/SKILL.md`<br>`/skills/open-artifacts/artifact-types/page/SKILL.md` | 高保真 UI 原型与交互界面设计 |
| 数据监控看板、可视化报表、成本/调用量分析页 | `/skills/open-artifacts/artifact-types/data/SKILL.md` | 数据可视化仪表盘结构与图表表达 |
| 业务流程白板、信息架构图、工作流拓扑示意 | `/skills/open-artifacts/artifact-types/whiteboard/SKILL.md` | 白板与系统架构可视化 |
| 产品方案汇报文档、PRD 活文档、方案演示 PPT / 表格 | `/skills/open-artifacts/artifact-types/docs/SKILL.md`<br>`/skills/open-artifacts/artifact-types/slides/SKILL.md`<br>`/skills/open-artifacts/artifact-types/sheets/SKILL.md` | 面向评审与汇报的结构化文档与演示产物 |

---

## 四、针对 AIbase 典型任务的推荐技能组合

1. **PRD 差异核查与迭代规划**：
   `pm-skills:intended-vs-implemented` + `pm-skills:create-prd` + `pm-skills:prioritization-frameworks` + `superpowers:writing-plans`
2. **整站 UI/UX 升级与设计系统建立**：
   `superpowers:brainstorming` + `open-artifacts:design-system` + `taste-skill:design-taste-frontend`（结合平台内置 `frontend-design` SaaS 规范）
3. **新业务模块开发（如邀请注册登录、业务线授权、简单应用配置引擎、AI 能力参数树、模型渠道管理等）**：
   `superpowers:brainstorming` → `superpowers:writing-plans` → `taste-skill`（组件视觉）→ `superpowers:verification-before-completion`
4. **Bug 修复与交互联调（如查询筛选不生效、跨模块数据未联动、弹窗层级异常）**：
   `superpowers:systematic-debugging` → `superpowers:verification-before-completion`
