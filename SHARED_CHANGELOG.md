# NaiWa Pet 多 Worktree 共享变更日志（SHARED_CHANGELOG）

> **用途**：本文件用于让同一仓库下不同 Orca Worktree（例如 `Ant-main`、`picture-creater` 等）中的 Agent 彼此同步修改内容、接口约定、文件迁移与验证状态，避免重复踩坑或覆盖彼此改动。
>
> **协作规范**：每次完成一个阶段性改动后，请在文末按时间顺序追加一条记录，包含：
> - **时间 & 分支 / Worktree**
> - **变更摘要**
> - **涉及文件**
> - **关键接口 / 约定**
> - **验证结果**
> - **对其他 Agent 的注意事项**

---

## [2026-12-17] 仓库解绑与 `YuLing-YL/NaiWa-pet` 初始化

- **回滚编号**：`5ed7321`

- **分支 / Worktree**：`YuLing-YL/Ant-main`（`/Users/yuling/orca/workspaces/usage to orca/Ant-main`）
- **变更摘要**：
  - 解除与原 `YuLing-YL/Long-tigravity` 仓库的远程绑定（原项目 `/Users/yuling/code/plugins/antigravity额度显示` 不受任何影响）。
  - 在 GitHub 创建全新公开仓库 `https://github.com/YuLing-YL/NaiWa-pet` 并绑定为 `origin`（`git@github.com:YuLing-YL/NaiWa-pet.git`），保留原有提交历史推送 `main`。
- **对其他 Agent 的注意事项**：
  - 新项目目标在 Orca 生态上重构，不要改回原 Antigravity 仓库地址。

---

## [2026-12-17] 第一步：迁移为 Orca 原生插件（`naiwa-pet/`）

- **回滚编号**：`0765877`

- **分支 / Worktree**：`YuLing-YL/Ant-main`
- **变更摘要**：
  - 建立 Orca 原生 `trusted-worker` 插件包目录 `naiwa-pet/`（ID：`naiwa-pet`，名称：`NaiWa Pet`），移除旧 Antigravity 插件壳 `long-tigravity/` 以及 `src/activity-hook.mjs`、`src/server.mjs`、`src/ui/app.js`。
  - 接入 Orca 原生事件 `agent.status.changed` 与 `workspace.changed`，将所有运行中 Agent 任务状态写入 `~/.orca/plugin-data/naiwa-pet/activity.json`，驱动桌面小宠穿西装打工及多任务并发加速。
  - 增加 Orca 底部状态栏开关 `pet-toggle`（`NaiWa`）、命令面板命令（`toggleHud`、`openHud`、`closeHud`、`refreshQuota`）与右侧栏 HTML 趋势面板（`naiwa-pet/dist/panel.html`）。
  - 适配 macOS Swift 悬浮窗（`src/hud/mac/QuotaHud.swift`）和 Windows WPF 配置默认值，将目标宿主切换为 Orca（`com.stablyai.orca` / `Orca`），使用独立 `NaiWaPet*` `UserDefaults` 和 `~/.orca/plugin-data/naiwa-pet` 数据目录，Orca 退出时自动关闭原生悬浮窗。
- **涉及文件**：
  - 新增：`naiwa-pet/orca-plugin.json`、`src/orca-worker.mjs`、`src/hud-manager.mjs`、`src/ui/panel.js`、`test/naiwa-pet.test.mjs`
  - 修改：`scripts/build.mjs`、`install.sh`、`package.json`、`.gitignore`、`src/quota-fetcher.mjs`、`src/ui/template.html`、`src/ui/styles.css`、`src/hud/mac/QuotaHud.swift`、`src/hud/win/App.xaml.cs`
  - 删除：`long-tigravity/`、`src/activity-hook.mjs`、`src/server.mjs`、`src/ui/app.js`、`test/long-tigravity.test.mjs`
- **验证结果**：
  - `npm run build`、`npm test`（7/7）、`orca plugin validate ./naiwa-pet --json` 均通过，已以开发模式（`local.naiwa-pet`）加载至本机 Orca 并启动悬浮窗（`quota-hud`）。

---

## [2026-12-17] 第二步：接入 Orca 全平台多 AI 额度与 4 圆环自定义变量设置

- **回滚编号**：`900ee4a`

- **分支 / Worktree**：`YuLing-YL/Ant-main`
- **变更摘要**：
  - **多 AI 额度抓取（`src/quota-provider.mjs`）**：
    - 新增 `findOrcaBinary()` 与 `parseOrcaAccountListPayload()`，优先调用 `orca account list --json` 读取 Orca 中已绑定的所有 AI 额度（包括 Antigravity、Codex、Claude、Copilot、Gemini CLI、Cursor、DeepSeek、Kimi、MiniMax、Grok、OpenCode Go、ZCode、Muse 等），当 Orca CLI 不可用或无数据时平滑回退至 `agy usage --json`。
    - 统一规范化额度项格式：`id`（如 `antigravity:gemini-5h`、`codex:session`、`copilot:chat`）、`legacyId`、`provider`、`providerName`、`shortLabel`、`color`、`windowMinutes`、`resetAt`、`remainingPercent`；并附带 `providers` 汇总列表。
  - **4 圆环变量化与可配置槽位（`src/hud/hud-core.mjs`、`src/hud/hud.html`、`src/hud/hud.css`）**：
    - 原固定 4 个圆环重构为 4 个可独立配置的变量槽位 `ringConfig = [slot1, slot2, slot3, slot4]`，支持：
      - `"auto"`：按优先级自动分配当前可用额度（优先展示已绑定额度，不重复占位）；
      - 具体额度 ID（如 `"codex:session"`、`"copilot:chat"`、`"antigravity:gemini-5h"` 等，同时兼容旧 ID）；
      - `"none"`：隐藏该圆环并自动居中其余圆环。
    - 各个圆环颜色、悬浮提示（Tooltip）、低额度泛红预警、虚弱状态与 0% 倒地倒计时均根据当前可见槽位动态适配；新增 `window.__setRingConfig(...)` 热更新接口，无需重新拉取接口即可立即切换圆环显示。
  - **设置联动与面板交互（`naiwa-pet/orca-plugin.json`、`src/orca-worker.mjs`、`src/hud-manager.mjs`、`src/hud/mac/QuotaHud.swift`、`src/ui/panel.js`、`src/ui/template.html`、`src/ui/styles.css`）**：
    - 在 Orca 设置页新增 `ringSlot1` ~ `ringSlot4` 四个下拉设置项；同时在右侧栏面板顶部新增「桌面圆环配置（4 个槽位）」选择器及「恢复自动」按钮与已绑定 AI 状态条。
    - Worker 将配置持久化至 `~/.orca/plugin-data/naiwa-pet/ring-config.json` 并双向同步 Orca Settings；macOS 原生悬浮窗每 2 秒自动检测 `ring-config.json` 变化并实时下发到 WebView。
    - 修复右侧栏初始加载时 `.qm-summary[hidden]` 被 `display: grid` 覆盖导致闪烁的问题；Swift 侧补充 `/Applications/Orca.app/Contents/Resources/bin` 到 `PATH`。
- **涉及文件**：
  - 修改：`src/quota-provider.mjs`、`src/hud/hud-core.mjs`、`src/hud/hud.html`、`src/hud/hud.css`、`src/hud-manager.mjs`、`src/orca-worker.mjs`、`src/hud/mac/QuotaHud.swift`、`src/hud/win/App.xaml.cs`、`naiwa-pet/orca-plugin.json`、`src/ui/template.html`、`src/ui/styles.css`、`src/ui/panel.js`、`test/naiwa-pet.test.mjs`
  - 新增：`SHARED_CHANGELOG.md`
- **关键接口 / 约定（供其他 Worktree Agent 参考）**：
  - 额度数据结构：`snapshot.quotas[]` 中每项使用 `<provider>:<bucket>` 作为 `id`（例如 `codex:session`、`antigravity:gemini-5h`、`copilot:chat`），`color` 为各 AI 专属十六进制配色。
  - 圆环配置存储路径：`~/.orca/plugin-data/naiwa-pet/ring-config.json`，格式为 `{ "slots": ["auto", "auto", "auto", "auto"], "updatedAt": "..." }`。
  - 桌宠贴图资源仍在 `src/hud/pet/`（39 张 PNG）及 `src/hud/pet-raw/`，`scripts/build.mjs` 会自动打包成 WebP/PNG 内嵌进 `naiwa-pet/dist/hud.html`；`picture-creater` 分支若调整贴图，请保持文件名与 `scripts/build.mjs` 中的 `PET_SPRITE_KEYS` 一致，或同步更新 `PET_SPRITE_KEYS`。
- **对其他 Agent 的注意事项**：
  - 修改 `src/hud/`、`src/ui/`、`src/orca-worker.mjs` 或 `naiwa-pet/orca-plugin.json` 后，请运行 `npm run build && npm test && orca plugin validate ./naiwa-pet --json` 确保产物与清单校验通过。
  - 若新增权限或更改 `contributes.settings` / `commands`，Orca `dev reload` 会生成新的授权指纹并要求用户再次确认 `--approve`。

---

## [2026-12-17] 第三步：接入 CodeBuddy & 豆包（国内/国际版通用）积分型额度抓取与圆环适配

- **回滚编号**：`5ff63e4`

- **分支 / Worktree**：`YuLing-YL/Ant-main`
- **变更摘要**：
  - **泛化积分型数据源（`src/credit-providers.mjs`）**：
    - 抽象 `CREDIT_PROVIDER_PRESETS` 通用积分平台预设，支持 **CodeBuddy**（国内版 `codebuddy.cn`、WorkBuddy `workbuddy.cn`、国际版 `codebuddy.ai`、自定义网址）与 **豆包**（国内版 `doubao.com`、国际版 `cici.com`、自定义网址）。
    - 通过 Orca 内置浏览器 CLI（`orca tab list` / `tab create` / `wait` / `eval` / `tab close`）实现「一键登录 + 低打扰后台抓取」：优先复用已打开的对应标签页，未打开时在后台临时打开读取完立即关闭；遇到未登录页返回 `login_required` 并停止后台自动开窗，避免打扰。
    - 多策略纯函数解析页面文本中的剩余积分、总积分、近期到期积分，无总积分时自动记录历史最高水位 `highWaterMark` 作为 100% 满环基准，并支持手动设置 `maxBaseline` 与绝对积分预警值 `lowAlertThreshold`。
  - **合并额度快照与圆环适配（`src/quota-provider.mjs`、`src/hud-manager.mjs`、`src/hud/hud-core.mjs`、`src/hud/mac/QuotaHud.swift`）**：
    - `createQuotaProvider` 自动合并 `credits-cache.json` 中的可用积分桶（`codebuddy:credits`、`doubao:credits`），与周期限额型 AI 共用 4 个自定义圆环槽位。
    - 圆环 Tooltip 直接展示精确剩余积分（如 `CodeBuddy · 剩余 1,280 / 2,000 积分 (64%)`）及近期到期积分；支持全局百分比或专属绝对积分预警，macOS 系统通知同步适配积分预警文案。
  - **Orca 设置、Worker 与面板交互（`naiwa-pet/orca-plugin.json`、`src/orca-worker.mjs`、`src/ui/*`）**：
    - 新增 `loginCodeBuddy`、`loginDoubao` 命令与 `codebuddy*` / `doubao*` 8 项设置；4 个圆环下拉项新增 `codebuddy:credits` / `doubao:credits`。
    - 面板新增「积分型 AI 账号（CodeBuddy / 豆包）」配置区（版本切换、自定义网址、满环基准、低分预警、「登录账号」/「抓取积分」按钮、未识别时展示页面文本片段），卡片列表区分为「周期限额型 AI」和「积分余额型 AI」。
    - Worker 支持后台每 10 分钟及任务完成后对已登录积分账号做节流静默刷新。
- **涉及文件**：
  - 新增：`src/credit-providers.mjs`
  - 修改：`src/quota-provider.mjs`、`src/hud-manager.mjs`、`src/hud/hud-core.mjs`、`src/hud/mac/QuotaHud.swift`、`src/orca-worker.mjs`、`naiwa-pet/orca-plugin.json`、`src/ui/template.html`、`src/ui/styles.css`、`src/ui/panel.js`、`test/naiwa-pet.test.mjs`、`SHARED_CHANGELOG.md`
- **关键接口 / 约定**：
  - 积分配置与缓存文件路径：`~/.orca/plugin-data/naiwa-pet/credits-config.json`、`~/.orca/plugin-data/naiwa-pet/credits-cache.json`（可通过 `QUOTA_CREDITS_CONFIG_FILE` / `QUOTA_CREDITS_CACHE_FILE` 覆盖）。
  - 积分圆环 ID：`codebuddy:credits`（配色 `#06b6d4`）、`doubao:credits`（配色 `#ec4899`）；`kind: "credits"` 的桶携带 `creditsRemaining`、`creditsTotal`、`creditsBaseline`、`creditsLowThreshold`、`creditsExpiringSoon`、`creditsUnit`。
  - Worker 新增面板 RPC：`credits.get`、`credits.saveConfig`、`credits.login`、`credits.refresh`。
