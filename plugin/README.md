# @zhangchi835/skill-manager

DeepSeek Harness（DSH）技能加载与管理插件：从任意文件夹**无命名规则**地递归加载技能（中文文件名、无 frontmatter、任意子目录均可），支持**目录型技能**与**任意位置的单个技能文件**，在输入框「模式」选择器旁提供**勾选即启用**的会话技能选择器，并附带只做配置与展示的「技能管理」设置页（无启用/停用开关）。

要求 Node.js >= 18；零运行时依赖，只用 `node:` 内置模块。

## 功能

- **递归加载**：配置一个文件夹（默认 `~/.dsh/skills`），其中所有 `.md` 都被识别为技能；不要求 `SKILL.md`、kebab-case 或 YAML frontmatter（名称自动清洗为 kebab-case，上限 64 字符；中文名等无 ASCII 字符的文件名回退为哈希名）。扫描上限：递归深度 24 层、最多 4000 个目录项。
- **目录型技能**：任意子目录内出现 `SKILL.md`（大小写不敏感）时，整个目录算一个技能，目录内其他 `.md`/资源不再单独注册；根文件夹本身不受此规则影响。
- **单个技能文件**：在管理页按绝对路径逐个添加 `.md`（可位于任意位置）；与文件夹技能重名时以文件为准。
- **选择即启用**：勾选哪个技能就只启用哪个——未勾选的技能不出现在模型 `<available_skills>` 目录与 `/技能` 菜单中。
- **技能管理页**：设置 → 技能管理，可配置文件夹、增删单个技能文件、重新扫描、查看全部技能与选中状态（**无启用/停用开关**，启用只通过输入框旁的勾选器），并列出会话中其他提供者的技能。
- **持久化**：文件夹、文件清单与勾选状态保存在 `~/.dsh/skill-manager.json`（`{ folder, selected, files }`；首次运行自动迁移旧版 `~/.dsh/skills-hub.json`），重启自动恢复。

## 安装（一条命令）

```bash
dsh plugin --profile web add @zhangchi835/skill-manager
```

该命令会：① 把包安装进 `~/.dsh/profiles/web` 的 dependencies；② 因本包声明了 `dsh.bundle.patch`，自动把包名 reconcile 进 `dsh.profile.bundles`，插件行随之进入组合。重启 DSH 进程后生效。

> 如果你之前装过 npm 上的 1.0.0 / 1.0.2 / 1.0.3，那三个版本是仓库根目录误发的空壳（缺 `dsh` 元数据，装上也加载不了）。升级到 **1.1.0** 即可。
>
> 手动安装（不使用 `dsh plugin` CLI 时）：`cd ~/.dsh/profiles/web && pnpm add @zhangchi835/skill-manager`，然后把下行写进 `~/.dsh/profiles/web/cordis.patch.yml`（用户补丁层）：
>
> ```yaml
> - insert:
>     - id: skill-manager
>       name: '@zhangchi835/skill-manager'
>       inject: [skills, webServer]
> ```

## 验证

```bash
curl http://127.0.0.1:<DSH Web 端口>/skill-manager/state   # 返回 JSON 即成功
```

其余路由：`POST /skill-manager/set-folder`、`POST /skill-manager/set-selected`、`POST /skill-manager/set-files`、`POST /skill-manager/reload`（均为 JSON）。

## 使用

1. 设置 → 技能管理：填写技能文件夹路径（默认 `~/.dsh/skills`），保存并加载。
2. 同一页可按绝对路径逐个添加单个 `.md` 技能文件（可选）。
3. 任一会话输入框工具行、「模式」选择器旁，点「🧩 技能」勾选要启用的技能。
4. 勾选后下一回合模型即可通过 `skill` 工具加载对应技能。

## 发布（维护者）

**在本包目录（`plugin/`）内发布**——仓库根目录是 `private` 工程壳，不是发布单元：

```bash
cd plugin
npm login                                # 首次
npm publish                              # publishConfig.access = public
npm pack --dry-run --json                # 发布前核对文件清单
```

- 清单应只有 `package.json`、`README.md`、`LICENSE`、`cordis.patch.yml`、`lib/index.js`、`lib/client.js`。
- `lib/index.js` 与 `cordis.patch.yml` 中的 `inject: [skills, webServer]` 是**必须**的（修复启动并发竞态导致的行空挂载），发布前请勿移除。
- `package.json` 的 `dsh`、`exports`、`files`、`publishConfig`、`type`、`main` 都是承重字段。

## 本地开发

```bash
cd ~/.dsh/profiles/web
pnpm add "link:<本包目录绝对路径>"   # link: 软链，改源码即时生效（file: 会复制、不同步）
```

包内自测：`npm test`（`node test/smoke.mjs`）。

## 结构

- `lib/index.js`：Host 插件（skills 提供者 + `/skill-manager/*` JSON 路由）
- `lib/client.js`：Web 客户端插件（模式选择器旁勾选器 + 技能管理页）
- `cordis.patch.yml`：bundle 组合补丁（`dsh plugin add` 依赖它自动归入 bundles）

## License

MIT，版权人 zhangchi（2026）。见随包发布的 [LICENSE](./LICENSE)。
