---
name: cordis-skills-manager-plugin
description: 完整记录 DeepSeek Harness「技能加载与管理」插件（npm 包 @zhangchi835/skill-manager）的需求、创建过程、动态版与永久版两套架构、实测验证结果、自查清单与三种安装方式（动态 A、本地 profile B、npm 分发 C），用于复刻、维护或二次开发。
whenToUse: 需要复刻、维护该插件，发布新版本到 npm，安装/更新永久版，或排查"重启后插件消失/识别不了技能"类问题时使用。
---

# DeepSeek Harness 技能加载与管理插件（skill-manager）创建与安装指南

> 本插件有两个交付形态，代码逻辑相同：
> - **动态版**（Cordis 动态插件，进程内临时）：`code.host` + `code.client` 函数体，经 `cordis_define`/`cordis_run` 安装。
> - **永久版**（重启不消失）：npm 包 `@zhangchi835/skill-manager`，源码位于 `<workspace>/plugin/`；两种安装路径——方式 B（本地 `pnpm add link:` + 用户补丁层行，开发联调用）与方式 C（发布到 npm 后 `dsh plugin --profile web add @zhangchi835/skill-manager` 一条命令安装，分发给他人用）。

## 一、功能需求

1. **加载 skills**：从用户配置的文件夹递归加载技能。
2. **无命名规则**：任意子目录、任意文件名（含中文）、有无 YAML frontmatter 的 `.md` 文件都能被加载（修复官方 filesystem 提供者只认 `SKILL.md`、kebab-case 名称、强制 frontmatter 的限制）。
3. **复合型（目录/SKILL.md）技能（v1.0.1）**：目录内含 `SKILL.md`（不区分大小写）时整个目录视为一个技能——目录内其余 `.md`/子目录都是附属资源，不单独成技能；`resourceBase` 指向该技能自己的目录（模型可读相对资源）；无 frontmatter 时名称回退为目录名。
4. **单文件任意位置加载（v1.0.1）**：管理页可逐个添加任意位置的 `.md` 文件路径（例如桌面上的文件）加载为技能，与文件夹扫描互不干扰，重名时显式文件优先；技能列表带「文件」徽标。
5. **管理所有 skills**：设置页提供「技能管理」面板：配置文件夹、添加/移除单个技能文件、重新扫描、查看全部技能与描述，**不提供启用/停用开关**。
6. **会话技能选择**：在输入框工具行的「模式」（访问模式/权限选择器）之后添加「技能」勾选器；勾选哪个技能就只启用哪个（精确启用，既不是默认全启用，也不是全部不启用）。未勾选的技能不出现在 `/技能` 菜单和模型可见的 `<available_skills>` 目录中。
7. **安装自查面板（仅动态版）**：在 `cordis_run` 卡片中渲染状态面板（文件夹、扫描结果、已选技能、错误信息）；永久版没有 cordis_run 卡片，状态经 `/skill-manager/state` 路由获取。

## 二、运行机制调研（创建过程第 1 步）

用 `cordis_inspect_list` / `cordis_inspect_query` 查询真实契约，并阅读 DSH 源码（`node_modules/@deepseek-ai/dsh-*`）确认：

- **Host `skills` 服务**：分层技能注册表。`registerProvider(create)` 注册提供者（返回取消注册函数）；`list(options)` 返回摘要；`get(name, options)` 按名加载；提供者的 `control.invalidate()` 使缓存失效并通知消费者；`skills/change` 事件广播变更。
- **`dsh-tool-skill`**：模型侧 `skill` 工具 + 会话 `<available_skills>` 目录。每个 `agent/pre-step` 都会调用 `ctx.skills.snapshot({cwd, scope: agent})`，只保留 `invocation.modelInvocable === true` 的技能。因此**只要提供者只列出被勾选的技能，模型目录就会精确反映选择**。
- **`dsh-skill-filesystem`** 的命名规则限制（bug 根源）：目录技能必须叫 `SKILL.md`；名称必须是 kebab-case（`isSkillName`）；必须有 name+description frontmatter。本项目提供者绕过全部限制。
- **UI 插槽**（`Slots.listSubTree`）：
  - `conversation.input.left`：输入框工具行左端，位于访问模式（模式选择器）、计划、附件等常驻控件**之后** —— 技能选择按钮挂这里。
  - `conversation.input.overlay`：输入条浮动浮层锚点（list，浮层卡片用 `position:absolute; bottom:calc(100%+4px)` 向上弹出）。
  - `settings.section`：设置页分区（list，注册 `{id, order, label}`）。
  - `tool.view.cordis`：`cordis_run` 卡片内面板，唯一允许 key 为 `'self'`。
- **动态插件运行环境**：Host 只有 `ctx/harness/console` 等内置符号，**没有** `import`/`require`/`process`/Node 全局 —— 文件读写必须走 `fs` 服务（`resolve`/`stat`/`listDir`/`readText`）；Client 只有 `ctx/React/host/styles/console`。

## 三、架构设计（创建过程第 2 步）

两版共享同一套解析/扫描/选择语义（`parseSkill` 无命名规则解析、递归扫描、提供者只暴露已勾选技能、`setSelected` 校验裁剪），差异只在运行环境与通信方式：

**动态版 Host 半**（`code.host`，返回 `{ apply(ctx) {...} }`）：

1. `ctx.get('skills')`、`ctx.get('fs')`、`ctx.get('sandboxPolicy')`（取 `workspaceRoot` 作默认技能文件夹 `<workspace>/skills`）。
2. 内存状态：`folder`、`skills`（扫描结果）、`selected`（勾选名称）、`scanError` 等。
3. `scanNow()`：`fs.resolve(folder)` → `stat` 判断目录 → 递归 `listDir`（深度/数量上限），每个 `.md` 文件解析：
   - frontmatter（手写极简解析器，只处理标量字段）有 `name` 用之，否则用文件名；
   - `kebab()` 清洗（小写、非 `[a-z0-9]` 转 `-`），空结果回退为 `skill-` + 路径哈希 —— 中文名也能加载；
   - 无 frontmatter 时描述取正文首行。
4. `ctx.effect(() => skills.registerProvider(control => ({name:'skills-hub', list, get})), 'skills-hub provider')`：
   - `list()` **只返回 `selected` 集合内的技能**，`invocation: {modelInvocable:true, userInvocable:true}`，`source:'custom'`，`rank:350`，`locator:{path,rel}`，**不要**在 `list()` 里等待扫描 Promise（会与扫描内部的 `skills.list()` 死锁，见自查清单）；
   - `get(candidate)` 用 `fs.resolve/readText` 重新读文件并解析出 `content`。
5. RPC（`harness.handle` 注册进 `ctx.effect`）：`state`、`setFolder({path})`、`setSelected({names})`、`reload`；每次变更后 `control.invalidate()`，`setSelected` 只保留扫描结果中存在的名称。
6. `apply` 末尾 `scheduleScan()` 做首次扫描。

**动态版 Client 半**（`code.client`）：

1. 模块级小 store（view + open + listeners）连接多个插槽组件；`host.call('state')` 拉取状态。
2. `slots.inject('conversation.input.left', () => slots.register({name, id:'skills-hub-trigger', order:0}, Trigger))`：显示「技能 N」小按钮（N=已勾选数）。
3. `slots.inject('conversation.input.overlay', () => slots.register({name, id:'skills-hub-popup', order:2}, Popup))`：关闭时返回 `null`；打开时渲染透明全屏 backdrop（点击关闭）+ 向上弹出的勾选卡片（纯 React 实现，不用 document）。
4. `slots.inject('settings.section', () => slots.register({name, id:'skills-hub', order:25, label:'技能管理'}, Admin))`：文件夹输入 + 保存并加载 + 重新扫描 + 技能列表（**只有查看徽标，没有启用/停用开关**）+ 其他提供者技能只读列表。
5. `slots.inject('tool.view.cordis', () => slots.register({name, key:'self'}, Panel))`：安装后立刻可见的自查面板。
6. `ctx.effect(() => styles.insert(css))` 管理自有样式（用 `--dsw-alias-*` 主题变量）。

**永久版差异**（源码在 `<workspace>/plugin/`，与动态版逐项对应）：

| 方面 | 动态版 | 永久版 |
| --- | --- | --- |
| 代码形态 | Guard 沙箱内函数体（无 import/require） | 真实 ESM（`lib/index.js`，`export {apply, inject}`） |
| 文件读写 | `fs` 服务（受会话沙箱） | `node:fs/promises` 直接读写 |
| Client↔Host 通信 | Package 私有 `host.call` | `webServer.register({kind:'prefix', path:'/skill-manager', handler})` JSON 路由 + 浏览器 `fetch` |
| 状态持久化 | 无（进程内存） | `~/.dsh/skill-manager.json`（folder + selected；首次运行自动迁移旧版 `~/.dsh/skills-hub.json`） |
| 默认文件夹 | `<workspaceRoot>/skills` | `~/.dsh/skills`（本机配置已迁移为工作区 skills 文件夹） |
| 客户端样式注入 | `styles.insert(css)` | `document.createElement('style')`（`window.__ModuleLoader__.load` 格式，`require('react')`） |
| Run 卡片面板 | 有（`tool.view.cordis` key self） | 无 |
| 依赖 | 无 | **只用 node: 内置模块**（避免 profile 解析不到第三方包） |

## 四、创建过程（实际时间线）

1. **调研**：`cordis_inspect_list/query` 读 `skills`/`fs`/`webServer` 服务契约与插槽树，并阅读 shipped 包源码（`dsh-skill`、`dsh-skill-filesystem`、`dsh-tool-skill`、`dsh-client-ui-skill` 等）确认目录生成机制与命名规则限制。
2. **动态版 v1**：`cordis_define`（new，idPrefix `skhub`）→ 自查（见下节）→ `cordis_run` → 用户在 Run 卡片批准 → `running`，四处 UI 实时挂载确认。
3. **重启丢失事件**：DSH 进程重启后动态插件整体消失（定义/版本/运行态均在进程内存）。→ 结论：动态插件是进程内临时扩展；要持久必须走 profile 依赖 + 用户补丁层。
4. **临时恢复**：同代码重新 `cordis_define`（新进程内同 idPrefix 得到同名 `skhub-1`）+ `cordis_run` + 批准。
5. **永久版打包与分发**：把插件源码改写为真实 ESM 包 `<workspace>/plugin/`（包名 `@zhangchi835/skill-manager`，只用 node: 内置依赖）。方式 B：本地 `pnpm add link:` + 用户补丁层行联调（经实践验证的稳定路径）；方式 C：发布到 npm（`npm publish --access public`），用户 `dsh plugin --profile web add @zhangchi835/skill-manager` 一条命令安装（包声明 `dsh.bundle.patch`，CLI 自动 reconcile 进 `dsh.profile.bundles`）。
6. 每个 Package 不可变；改代码 = 追加新 Package（`kind:'existing'`），`mode:'update'` 切换，`mode:'run'` 回滚。

动态版日常操作速查：`cordis_define`（new/existing）→ `cordis_run`（首次 run / 换版本 update）。返回 `awaiting-approval` 表示等待 UI 批准；返回 `starting` 表示进入异步流程，等系统通知最终结果。诊断用 `cordis_inspect_self(pluginId, packageId)`。

## 五、安装前自查（实际做法与结果）

**动态版（18/18 通过）**——`<workspace>/_verify/host-test.js`：

1. `cordis_define` 记录源码后，把 `code.host` / `code.client` 的**函数体原文**复制到本地 `_verify/host-body.js` 与 `_verify/client-body.js`。
2. `new Function(body)` 做语法编译检查（Host/Client 都过）。
3. 用 mock `fs`（映射到真实 `<workspace>/skills` 文件夹）、mock `skills`、mock `harness` 运行 Host 逻辑，断言：
   - 中文文件名、无 frontmatter 的 `.md` 能加载（回退名 `skill-<hash>`，符合 kebab-case）；
   - 未勾选时提供者暴露 0 个技能；勾选 1 个只暴露 1 个；全选全暴露；清空全部停用（选择即启用的精确语义）；
   - `get()` 返回完整 `content` 与正确 `resourceBase`；
   - 未知名称被裁剪；文件夹不存在只报错不崩溃；重新扫描生效；变更触发 `invalidate`。
4. 全部通过后再 `cordis_run` 安装；安装后用 `cordis_inspect_self(pluginId, packageId)` 读运行时诊断复核。

**永久版（17/17 通过，更名后 13/13 复验，v1.0.1 复合型+单文件 17/17 复验）**——在 profile 目录内临时脚本（验证后已清理）：

1. `node --check` 编译检查 `plugin/lib/index.js`、`plugin/lib/client.js`。
2. 组合预检：`import { loadProfile, composeEntries } from '@deepseek-ai/dsh-app-boot'`，`loadProfile('dsh','web',<dsh 安装锚点 package.json>)` + `composeEntries` —— 确认 `skill-manager` 行进入组合条目（实测 142 条中命中）。
3. 端到端：mock `ctx`（skills/webServer/effect/logger）直接 `import` 真实 `plugin/lib/index.js`，用 mock req/res 调用四条路由断言：boot 扫描、set-folder 扫描真实文件夹、中文文件哈希名、选择即启用语义、`get()` 完整内容、配置持久化到 `~/.dsh/skill-manager.json`（含旧 `skills-hub.json` 迁移）、invalidate 触发。
4. **并发竞态复现**（关键）：真实 `cordis-plugin-loader` + 真实 `SkillRegistry`/`WebServer`，`root.baseUrl='file:///…/profiles/web/'`、`await root.plugin(Loader)`（不传 config）、服务与行**同时** `Promise.all` 挂载，随后 `GET /skill-manager/state` 断言返回 JSON——验证 `inject: ['skills','webServer']` 修复生效。
5. **复合型 + 单文件（v1.0.1）**：构造临时目录（平面 .md + `my-bundle/SKILL.md` + 目录内 `template.md`/`assets/notes.md` 资源 + 中文文件）+ 目录外的独立 .md，断言：目录技能只注册 1 个（资源不独立成技能）、`resourceBase`=技能自身目录、`set-files` 加载目录外文件（origin=file）、移除文件恢复、`files` 持久化进 `~/.dsh/skill-manager.json`。

## 六、安装方式

### 方式 A：动态安装（临时，进程内）

1. 进入 DSH Web（本插件宿主进程），确认 `skills` 与 `fs` 服务存在（`cordis_inspect_list` → `Service.listService`）。
2. `cordis_define`（new，idPrefix 如 `skhub`）→ 记录 pluginId/packageId。
3. `cordis_run`（mode run）→ 批准（如需要）→ 等待 `starting` → 系统通知成功。
4. 验证：`cordis_run` 卡片出现自查面板；设置 → 技能管理 可配置文件夹；输入框工具行「模式」选择器旁出现「技能」按钮。
5. 更新版本：`cordis_define`（existing）→ `cordis_run`（mode update）。回滚：对 `currentPackageId` 用 `mode:'run'`。
6. 临时停用 `cordis_stop`（保留版本与授权）；永久删除 `cordis_undefine`。

**注意：动态插件只在当前 DSH 进程内存中，重启进程即消失（设计如此），需要持久请用方式 B（本地）或方式 C（npm）。**

### 方式 B：永久安装（profile 依赖 + 用户补丁层，重启不消失）——经实践验证

原理（**经实践验证的正确姿势**）：把插件包用 `pnpm add link:` 装进 `~/.dsh/profiles/<name>/` 的 **`dependencies`**（使包在 profile 的 `node_modules` 中可解析），再把**插件行写进 profile 的用户补丁层 `cordis.patch.yml`**（DSH 启动时该层在全部 bundle 层之后应用，行随组合永久挂载）。**不要**手动把包名追加进 `dsh.profile.bundles`——bundles 列表只放官方 bundle 包；`dependencies + 用户补丁行` 才是稳定路径。客户端半无需任何清单条目：`dsh-client-modules` 扫描 profile 依赖里的 `dsh.client` 声明自动加入 wire 图。

实际完成的安装记录（可直接对照检查）：

1. 插件包目录：`C:\Users\ZC\Desktop\dsh-skills\plugin\`（包名 `@zhangchi835/skill-manager`）：
   - `package.json`：`"type":"module"`、`"main":"lib/index.js"`、`exports`（含 `./client`）、`"dsh":{"client":{"inject":[],"platform":"web"}}`（`"dsh":{"bundle":{...}}` 可选保留——本方式用不到，方式 C 才需要）。
   - `lib/index.js`：Host 插件（真实 ESM，只用 `node:fs/promises`/`node:path`/`node:os`；**不要依赖第三方包**以免 profile 解析不到）；**`export const inject = ['skills', 'webServer']` 硬依赖**（修复启动并发竞态）；`ctx.skills.registerProvider` 注册提供者（名 `skill-manager`）；`ctx.webServer.register({kind:'prefix', path:'/skill-manager', handler})` 提供 JSON 路由（GET `/state`，POST `/set-folder` `/set-selected` `/reload`）；配置持久化到 `~/.dsh/skill-manager.json`（JSON 结构：`{folder, selected}`，首启自动迁移旧 `skills-hub.json`）。
   - `lib/client.js`：`window.__ModuleLoader__.load({ id:'@zhangchi835/skill-manager', factory(require){...} })` 格式（`require('react')` 可用），`export { apply, inject }`；插槽注册与动态版相同（`ctx.slots.inject(...)`），**不注册 `tool.view.cordis`**（永久版没有 cordis_run 卡片）。
2. 安装到 dependencies：`cd ~/.dsh/profiles/web && pnpm add "link:C:/Users/ZC/Desktop/dsh-skills/plugin"`（**必须用 `link:` 协议**——软链指向源目录，改源文件即时生效；`file:` 协议会把源码**复制**进 profile，之后改源文件不会同步，导致"改了代码却不生效/识别不了技能"的疑难杂症。若已用 file: 安装，先 `pnpm remove` 再 `link:` 重装，或每次改完重跑 `pnpm add`）。
3. **插件行写进用户补丁层** `~/.dsh/profiles/web/cordis.patch.yml`（**不是 bundles**）：
   ```yaml
   - insert:
       - id: skill-manager
         name: '@zhangchi835/skill-manager'
         inject:
           - skills
           - webServer
   ```
   `name` 指向依赖包名，Loader 从 profile 的 `node_modules` 解析并挂载其 `lib/index.js` 导出的 `apply/inject`；`id` 全局唯一；行级 `inject` 与模块内 `inject` 双保险。
4. 预检（重启前）：临时脚本 `import { loadProfile, composeEntries } from '@deepseek-ai/dsh-app-boot'` → `loadProfile('dsh','web','C:/Users/ZC/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh/package.json')` → `composeEntries([...各 bundle 层 patches, ...用户补丁层])`，确认含 `{id:'skill-manager', name:'@zhangchi835/skill-manager'}` 条目。
5. 重启 DSH 进程 → 插件自动挂载（设置/勾选状态从 `~/.dsh/skill-manager.json` 恢复）。重启后动态版消失属预期，永久版接替同一套 UI。验证：`curl http://127.0.0.1:<端口>/skill-manager/state` 返回 JSON。

### 方式 C：npm 发布 + 一条命令安装（分发给他人的推荐方式）

**发布侧（维护者，一次性）：**

1. 包目录 `<workspace>/plugin/`（包名 `@zhangchi835/skill-manager`）已备齐（与方式 B 同一套源码），发布要点：
   - `package.json` 额外含 `"publishConfig":{"access":"public"}`（scope 包公开访问必需）与 `"dsh":{"bundle":{"patch":"./cordis.patch.yml"},...}`（**`dsh plugin add` 的自动 reconcile 依赖它**）。
   - `cordis.patch.yml`：`- insert: [{ id: skill-manager, name: '@zhangchi835/skill-manager', inject: [skills, webServer] }]`（行级 `inject` 与模块内 `inject` 双保险，**发布前勿删**）。
2. 发布：包目录内 `npm login`（首次）+ `npm publish --access public`。

**安装侧（用户，一条命令）：**

```bash
dsh plugin --profile web add @zhangchi835/skill-manager
```

CLI 自动完成：① 把包 `pnpm add` 进 `~/.dsh/profiles/web` 的 dependencies；② 因包声明 `dsh.bundle.patch`，reconcile 自动追加进 `dsh.profile.bundles`，插件行随之进入组合。**重启 DSH 进程后生效**，验证 `curl http://127.0.0.1:<端口>/skill-manager/state` 返回 JSON。

> 与方式 B 的关系：C 是 B 的"发布版"——B 用本地 `link:` 联调，C 用 registry 版本分发；若不想让 CLI 走 bundles，用户也可在 `pnpm add @zhangchi835/skill-manager` 后按方式 B 第 3 步手动写用户补丁行。本地联调完发布后回切 registry 版：`pnpm add @zhangchi835/skill-manager@latest`。

## 七、自查清单（bug 检查）

- [ ] 中文/任意文件名、任意子目录、无 frontmatter 的 `.md` 均能加载（`kebab()` 空回退哈希名）
- [ ] 复合型技能：**非根目录**含 `SKILL.md`（大小写不敏感）→ 整个目录一个技能，目录内其余 `.md`/子目录是资源；`resourceBase` 与 `get()` 都指向该目录；无 frontmatter 时名称回退目录名
- [ ] 单文件加载：`config.files` 优先于文件夹扫描（重名以文件为准）、逐文件错误不崩溃、`set-files` 去重校验、`origin:'file'` 徽标、`files` 持久化
- [ ] `list()` 中**不得** await 扫描 Promise（否则 `scanNow → skills.list → 本提供者 list → await 自身` 死锁）
- [ ] 提供者只在 `selected` 中列出技能；`setSelected` 校验并裁剪未知名称
- [ ] RPC/路由返回值只含标量/纯 JSON（不传 Service、FsTarget、Agent、req/res 等活对象）
- [ ] 所有副作用进 Fiber：`ctx.effect(() => registerProvider(...))`、`ctx.effect(() => harness.handle(...))`、`ctx.effect(() => webServer.register(...))`、`ctx.effect(() => styles.insert(css))`
- [ ] 扫描异常不抛到提供者外：错误写入 `scanError` 供 UI 展示
- [ ] 文件夹不存在/不是目录/fs 服务缺失 → 状态提示而非崩溃
- [ ] 重名技能按名去重；扫描后裁剪已不存在的勾选
- [ ] （永久版）插件包源码只用 node: 内置 import，`node --check` 通过
- [ ] （永久版）**Host 行必须 `inject: ['skills','webServer']` 硬依赖**（模块内 + `cordis.patch.yml` 行级双保险）——Loader 并发挂载各行，若用 `ctx.get()` 判空，行可能先于服务 apply 而静默空返回（fiber 显示已激活、无报错、贡献为零，boot 审计查不出），表现为"插件装了但识别不了任何技能、路由 404"
- [ ] （永久版）发布前：`package.json` 含 `publishConfig.access=public`（scope 包）、`dsh.bundle.patch` 指向 `cordis.patch.yml`（`dsh plugin add` 的自动 reconcile 依赖它）
- [ ] （永久版）安装前跑 `loadProfile`+`composeEntries` 预检，确认插件行进入组合
- [ ] （永久版）本地联调用 `link:` 软链；`file:` 会复制源码、改源不同步
- [ ] （永久版）配置写入 `~/.dsh/skill-manager.json` 带异常兜底，损坏回退默认值，首启迁移旧 `~/.dsh/skills-hub.json`
- [ ] （永久版）客户端不注册 `tool.view.cordis`；CSS 用 `document.createElement('style')` 且带重复安装保护
- [ ] （永久版）用真实 Loader + 真实 SkillRegistry/WebServer 在本地**并发**挂载复现：`root.baseUrl = 'file:///…/profiles/web/'`、`await root.plugin(Loader)`（无 config）、服务与行同时 `Promise.all` 挂载、随后请求 `/skill-manager/state` 断言 JSON

## 八、常见问题

- **重启后插件消失**：动态插件只在当前 DSH 进程内存中，重启即清空（设计如此）。临时用：重新 `cordis_define`+`cordis_run`；持久用：方式 B（本地 `pnpm add link:` + 用户补丁行）或方式 C（npm 分发）。
- **npm 安装/更新（方式 C）**：安装 `dsh plugin --profile web add @zhangchi835/skill-manager`；更新 `pnpm add @zhangchi835/skill-manager@latest`（在 profile 目录）。CLI 依赖包声明 `dsh.bundle.patch` 自动 reconcile 进 `dsh.profile.bundles`；若包没声明 bundle 清单，则只能走方式 B 的手动路径（dependencies + 用户补丁行）。早期"手动往 bundles 塞包名行不通"是因为当时行缺 `inject`（并发竞态空挂载）与 `file:` 复制旧代码，而非 bundles 机制本身。
- **勾选后模型目录没变**：`tool-skill` 在每个 `agent/pre-step` 用 `skills.snapshot()` 重建目录，下一次回合即生效（提供者 `invalidate()` 已清缓存）。
- **`/技能` 斜杠菜单仍旧**：shipped `dsh-client-ui-skill` 按会话缓存目录，仅在切换预设或重连时失效；勾选器与模型目录始终是权威的。
- **Host 报 `service "x" is not declared`**：未声明 `inject` 却用 `ctx.x`；改用 `ctx.get('x')` 并判空。
- **永久版重启后如何确认生效**：设置 → 技能管理 出现本插件页面；`~/.dsh/skill-manager.json` 存在且 `folder` 指向配置的技能文件夹；`curl http://127.0.0.1:<端口>/skill-manager/state` 返回 JSON。
- **"识别不了文件中的 skill"排查顺序**：① `curl /skill-manager/state` 是否返回 JSON（返回 HTML = Host 行未生效）；② Host 行未生效查三件事——依赖是否 `link:` 软链或 npm 最新版（`file:` 复制导致旧代码）、行是否声明 `inject` 硬依赖（并发挂载竞态导致空挂载）、行是否进入了组合（`dsh plugin add` 自动 reconcile，或手动写在用户补丁层 `cordis.patch.yml`）；③ 路由正常但仍无技能 → 检查 `~/.dsh/skill-manager.json` 的 `folder` 与 `selected`（勾选即启用，未勾选不出现在模型目录）。
- **HMR 用户补丁层热重载**：`profiles/<name>/cordis.patch.yml` 由 Cordis HMR 监听、变更后整树重组；但实测在本部署下对已挂载行的重挂载不可靠，改行配置后仍以**重启进程**为准。
- **如何添加技能（三种形态）**：① 平面技能——直接丢一个 `.md` 进技能文件夹（frontmatter 可选）；② 复合型技能——建一个目录放 `SKILL.md`（frontmatter 可选），其余模板/资源随便放（`.md` 资源不会被误注册）；③ 任意位置单文件——设置 → 技能管理 →「单个技能文件」输入绝对路径（如 `C:\Users\...\Desktop\xxx.md`）→ 添加并加载。三种都需勾选才启用。
- **v1.0.1 新功能（复合型 + 单文件加载）不生效**：运行中的进程缓存旧代码——重启 DSH（本地 `link:` 软链会自动加载新代码；npm 版先 `pnpm add @zhangchi835/skill-manager@latest`）。验证：`curl /skill-manager/state` 的 JSON 里出现 `files` 字段，管理页出现「单个技能文件」区块。
- **动态版与永久版并存**：进程内同时只有动态版在跑时，两版 UI 相同但数据互不相通（动态版内存态 vs 永久版 json 持久态）；重启后仅永久版存活，建议重启前在永久版界面确认勾选，或直接复用同一配置文件路径。
