# dsh-skills-project

DeepSeek Harness（DSH）**技能管理插件**的源码仓库。

真正发布到 npm 的包是 **`plugin/` 目录**里的 `@zhangchi835/skill-manager`。仓库根目录是一个 `"private": true` 的私有工程壳（名字也不是包名，且挂了必然失败的 `prepublishOnly` 脚本），**不发布、也不应该发布**——历史上它曾被当成发布单元，把空壳发到了 npm，本仓库已修正这一点。

## 一条命令安装

```bash
dsh plugin --profile web add @zhangchi835/skill-manager
```

这条命令会：① 把包写进 `~/.dsh/profiles/web` 的 dependencies；② 因为本包声明了 `dsh.bundle.patch`，自动把包名 reconcile 进 `dsh.profile.bundles` 并应用 `plugin/cordis.patch.yml` 这一层补丁；③ 插件行随之进入组合。**重启 DSH 进程后生效。**

## 它做什么

- **无命名规则的递归加载**：在「设置 → 技能管理」里填一个文件夹（默认 `~/.dsh/skills`），该文件夹下所有 `.md` 都被当作技能——不要求 `SKILL.md`、不要求 kebab-case、不要求 YAML frontmatter，中文文件名、任意子目录都可以。技能名统一清洗为 kebab-case（超过 64 字符截断），文件名里没有可用 ASCII 字符时回退为 `skill-<哈希>`。扫描有上限保护：递归深度 24 层、最多 4000 个目录项。
- **目录型（复合）技能**：任意**子目录**里出现 `SKILL.md`（不区分大小写）时，整个目录被当作一个技能（名称取 frontmatter 的 `name`，否则取目录名），目录内其他 `.md` 与资源不再单独注册；被指定的根文件夹本身不受这条规则影响。
- **单个技能文件**：在管理页按绝对路径逐个添加 `.md` 文件（可以放在磁盘任意位置）；与文件夹里的技能重名时以文件为准。
- **勾选即启用**：输入框工具行、「模式」选择器旁有「🧩 技能」按钮，勾选哪些技能，就只有哪些技能进入模型可见的 `<available_skills>` 目录与 `/技能` 菜单，未勾选的不出现。
- **技能管理页**：设置 → 技能管理，可改文件夹、重新扫描、增删单个技能文件、查看全部技能与选中状态，并列出会话里其他提供者提供的技能。这一页**故意没有启用/停用开关**——启用只通过输入框旁的勾选器完成。
- **持久化**：文件夹、单个文件清单、勾选状态保存在 `~/.dsh/skill-manager.json`（`{ folder, selected, files }`），重启自动恢复；首次运行会把旧版的 `~/.dsh/skills-hub.json` 迁移过来。
- **零运行时依赖**：只用 Node 内置模块（`node:fs/promises`、`node:path`、`node:os`）。要求 Node.js >= 18。

## 快速验证

插件把 JSON 路由挂在 Host 的 Web 服务上，前缀 `/skill-manager`：

```bash
curl http://127.0.0.1:<DSH Web 端口>/skill-manager/state
```

返回 JSON（含 `folder`、`skills`、`selected`、`scanError` 等字段）即表示 Host 侧插件已加载。Web 侧应能在输入框工具行看到「🧩 技能」按钮，设置里看到「技能管理」页。

路由清单：`GET /skill-manager/state`、`POST /skill-manager/set-folder`、`POST /skill-manager/set-selected`、`POST /skill-manager/set-files`、`POST /skill-manager/reload`。

## 仓库结构

```
.
├─ plugin/                  # 唯一的发布单元（npm 包 @zhangchi835/skill-manager）
│  ├─ package.json          # type/module、main、exports、dsh、files、publishConfig
│  ├─ lib/index.js          # Host 插件：skills 提供者 + /skill-manager/* 路由
│  ├─ lib/client.js         # Web 客户端：输入框勾选器 + 技能管理页
│  ├─ cordis.patch.yml      # bundle 层补丁（inject: [skills, webServer]）
│  ├─ README.md
│  └─ LICENSE
├─ package.json             # 根工程壳：private，不可发布
├─ README.md
├─ LICENSE
├─ .gitignore
├─ skills/                  # 技能样例 .md 文件（把技能文件夹指向它即可被插件加载）
└─ _verify/                 # 早期验证脚本（client-body.js / host-body.js / host-test.js），不随包发布
```

## 本地开发（对着 dsh profile 调试）

```bash
cd ~/.dsh/profiles/web
pnpm add "link:<本仓库绝对路径>/plugin"   # link: 软链，改源码即时生效（file: 会复制、不同步）
```

然后重启 DSH。改 `plugin/lib/index.js` 需要重启 DSH 进程；改 `plugin/lib/client.js` 一般刷新 Web 页面即可，改动较大时也重启一次。

包内自测：`cd plugin && npm test`（等价于根目录的 `npm test`）。

## 发布（维护者）

**只在 `plugin/` 目录里发布**：

```bash
cd plugin
npm login          # 首次
npm publish        # publishConfig.access = public，不必再传 --access
```

- 仓库根目录是 `"private": true` 的工程壳，`name` 与包名不同，并且带一个**必然失败**的 `prepublishOnly` 脚本兜底：实测 npm 12 的 `private` 只对 workspace 成员强制生效，所以从根目录执行 `npm publish` 会在上传前以该脚本的非零退出码直接中止（`npm publish --dry-run` 同样被拦住）。
- 发布前用 `npm pack --dry-run --json` 核对清单：应只有 `package.json`、`README.md`、`LICENSE`、`cordis.patch.yml`、`lib/index.js`、`lib/client.js`。
- 当前版本 **1.1.0**。npm 上已有的 1.0.0 / 1.0.2 / 1.0.3 是旧根目录空壳包（装上去无法加载），缺少 `dsh` 元数据，不要复用这些版本号，也不要基于它们做「同版本覆盖」。

## 许可证

MIT，版权人 zhangchi（2026）。见 [LICENSE](./LICENSE)（仓库）与 [plugin/LICENSE](./plugin/LICENSE)（随包发布的那一份）。
