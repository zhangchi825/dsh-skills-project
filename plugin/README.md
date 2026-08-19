# @zhangchi835/skill-manager

DeepSeek Harness（DSH）技能加载与管理插件：从任意文件夹**无命名规则**地递归加载技能（中文文件名、无 frontmatter、任意子目录均可），在输入框「模式」选择器旁提供**勾选即启用**的会话技能选择器，并附带「技能管理」设置页（无启用/停用开关）。

## 功能

- **递归加载**：配置一个文件夹，所有 `.md` 文件都被识别为技能；不要求 `SKILL.md`、kebab-case 或 YAML frontmatter（名称自动清洗，中文名回退为哈希名）。
- **选择即启用**：勾选哪个技能就只启用哪个——未勾选的技能不出现在模型 `<available_skills>` 目录与 `/技能` 菜单中。
- **技能管理页**：设置 → 技能管理，可配置文件夹、重新扫描、查看全部技能（**无启用/停用开关**，启用只通过输入框旁的勾选器）。
- **持久化**：文件夹与勾选状态保存在 `~/.dsh/skill-manager.json`（首次运行自动迁移旧版 `~/.dsh/skills-hub.json`），重启自动恢复。

## 安装（一条命令）

```bash
dsh plugin --profile web add @zhangchi835/skill-manager
```

该命令会：① 把包安装进 `~/.dsh/profiles/web` 的 dependencies；② 因本包声明了 `dsh.bundle.patch`，自动把包名 reconcile 进 `dsh.profile.bundles`，插件行随之进入组合。重启 DSH 进程后生效。

> 手动安装（不使用 dsh plugin CLI 时）：`cd ~/.dsh/profiles/web && pnpm add @zhangchi835/skill-manager`，然后把下行写进 `~/.dsh/profiles/web/cordis.patch.yml`（用户补丁层）：
>
> ```yaml
> - insert:
>     - id: skill-manager
>       name: '@zhangchi835/skill-manager'
>       inject: [skills, webServer]
> ```

## 验证

```bash
curl http://127.0.0.1:<端口>/skill-manager/state   # 返回 JSON 即成功
```

## 使用

1. 设置 → 技能管理：填写技能文件夹路径（默认 `~/.dsh/skills`），保存并加载。
2. 任一会话输入框工具行、「模式」选择器旁，点「🧩 技能」勾选要启用的技能。
3. 勾选后下一回合模型即可通过 `skill` 工具加载对应技能。

## 发布（维护者）

```bash
npm login          # 首次
npm publish --access public   # 在包目录执行
```

- 依赖只使用 Node 内置模块，profile 解析零负担；
- `lib/index.js` 与 `cordis.patch.yml` 中的 `inject: [skills, webServer]` 是**必须**的（修复启动并发竞态导致的行空挂载），发布前请勿移除。

## 本地开发

```bash
cd ~/.dsh/profiles/web
pnpm add "link:<本包目录绝对路径>"   # link: 软链，改源码即时生效（file: 会复制、不同步）
```

## 结构

- `lib/index.js`：Host 插件（skills 提供者 + `/skill-manager/*` JSON 路由）
- `lib/client.js`：Web 客户端插件（模式选择器旁勾选器 + 技能管理页）
- `cordis.patch.yml`：bundle 组合补丁（`dsh plugin add` 依赖它自动归入 bundles）

## License

MIT
