---
name: dsh-llm-api-config
description: 在 DeepSeek Harness (DSH) 中接入或修改自定义 LLM API 提供商——智谱 GLM、Z.AI、Kimi、OpenRouter 或任意 OpenAI 兼容网关。通过 ~/.dsh/settings.yaml 的 llm-pi-ai.providers 声明路由与模型、~/.dsh/.credentials.yaml 存 API key，chokidar 热生效无需重启。当用户要求配置/添加/更换模型 API、接入新模型供应商，或遇到 401、UNKNOWN_MODEL、UNSUPPORTED_REASONING_EFFORT 等模型路由问题时使用。
whenToUse: 用户想在 DSH 中配置、添加、修改任意 LLM API（模型供应商、端点、API key、推理档位、上下文参数），或排查模型路由配置问题时。
---

# DSH 自定义 LLM API 接入（llm-pi-ai）

DSH 的模型接入由官方适配器 `@deepseek-ai/dsh-llm-pi-ai`（底层 `@earendil-works/pi-ai`）提供，**纯配置、零代码**：改两个 YAML 文件即可让任意 OpenAI 兼容 API 出现在 GUI 模型选择器中。

## 核心机制

| 事实 | 说明 |
|---|---|
| 路由配置 | `~/.dsh/settings.yaml` 的 `llm-pi-ai.providers` 段；dict 结构，key 即 provider 路由名 |
| API key | `~/.dsh/.credentials.yaml`，一行 `引用名: key`；路由里用 `apiKeyEnv: 引用名` 引用。明文 key 绝不写进 settings.yaml |
| 生效方式 | settings 与 credentials 均被 chokidar watch，**外部编辑热生效，无需重启 GUI**；GUI 未运行则下次启动加载 |
| 默认模型 | settings.yaml 的 `agent-default-model` 段（provider / model / reasoningEffort） |
| 凭据优先级 | 进程环境变量 > `.credentials.yaml` > 项目 `.env` > `~/.dsh/.env` |
| 权威文档 | `~/.dsh/profiles/node_modules/@deepseek-ai/dsh-llm-pi-ai/README.zh.md` |

## 两类路由

**1. catalog 路由** —— 路由 key 恰为 pi-ai 内置 provider id 时，端点、协议、模型目录全部自动继承，最简只需 `apiKeyEnv`。内置 id 清单见 `~/.dsh/profiles/node_modules/@earendil-works/pi-ai/dist/models.generated.js`（deepseek、zai、openai、anthropic、moonshotai、moonshotai-cn、minimax-cn、xiaomi、openrouter、together、groq、fireworks、nvidia、xai 等 30+）；每个 provider 收录的模型与参数见同目录 `providers/data/<provider>.json`。

**2. 手写路由** —— key 任意（如 `zhipu`），用于内置目录没有的端点或尚未收录的新模型。必须同时提供：`api`（协议）+ `baseURL` + 非空 `models` 列表。路由名不能与其他适配器已占用的路由冲突（本机 `deepseek-official` 已由 dsh-llm-deepseek 占用）。

常见端点速查：

| 平台 | baseURL | 备注 |
|---|---|---|
| 智谱国内 | `https://open.bigmodel.cn/api/paas/v4` | 手写路由；模型 id 如 glm-5.3 |
| Z.AI（智谱海外） | `https://api.z.ai/api/coding/paas/v4` | 内置 `zai` 路由，免配置 |
| DeepSeek | `https://api.deepseek.com` | 内置 `deepseek` 路由 |

## 配置步骤

1. 确认目标端点为 OpenAI 兼容；查 `providers/data/*.json` 看 pi-ai 是否已收录该 provider 与目标模型
2. 已收录 → catalog 路由（两行）；未收录 → 手写路由（见模板）
3. 编辑 `~/.dsh/settings.yaml`：保留既有段，只增改 `llm-pi-ai.providers`
4. 把 key 追加进 `~/.dsh/.credentials.yaml`（如 `ZHIPU_API_KEY: aaaa.bbbb`）
5. 跑下方验证脚本，确认 schema 通过
6. GUI 模型选择器选新 provider/model；要设为默认则改 `agent-default-model` 段

## 手写路由模板（GLM-5.3 实测样例）

```yaml
llm-pi-ai:
  providers:
    zhipu:
      displayName: 智谱 GLM
      apiKeyEnv: ZHIPU_API_KEY          # 引用 .credentials.yaml 里的 key 名
      api: openai-completions            # OpenAI 兼容协议
      baseURL: https://open.bigmodel.cn/api/paas/v4
      compat:
        thinkingFormat: zai              # zai = thinking:{type} + reasoning_effort（智谱 GLM 系通用）
        supportsReasoningEffort: true
      models:
        - id: glm-5.3                    # 发给端点的真实模型 id
          name: GLM-5.3                  # 选择器显示名
          contextWindow: 1000000         # 上下文窗口（token）
          maxTokens: 131072              # 最大输出；显式配置即成为该模型请求默认上限
          reasoningEfforts:
            off:                         # 留空 = 提供关推理档（发 thinking disabled 或不发参数）
            high: high                   # key=选择器档位，value=wire 拼写（同名直传）
            max: max
```

catalog 路由最简样例：

```yaml
llm-pi-ai:
  providers:
    zai:
      apiKeyEnv: ZAI_API_KEY
```

## 字段速查

- 路由级：`apiKeyEnv` `displayName` `api` `baseURL` `models` `modelOverrides` `compat` `defaultContextWindow`(默认262144) `defaultMaxTokens`(默认32768) `defaultInput` `headers` `reasoning` `timeoutMs` `streamIdleTimeoutMs` `retryPolicy`
- models 条目：`id`(必) `name` `contextWindow` `maxTokens` `input`(如 [text, image]) `reasoningEfforts` `compat`
- compat 仅两个开关：`thinkingFormat`（openai / deepseek / zai / qwen / together / openrouter / string-thinking / ant-ling）与 `supportsReasoningEffort`

thinkingFormat wire 行为（openai-completions 协议下）：

| 格式 | 请求参数 |
|---|---|
| zai | `thinking: {type: enabled\|disabled}` + `reasoning_effort` |
| deepseek | `thinking: {type: enabled\|disabled}` + `reasoning_effort` |
| openai | 仅 `reasoning_effort` |
| qwen | `enable_thinking: bool` |

## 易踩坑语义

- `models` 列表**整体替换**该路由的目录：想保留原有模型必须逐个列 id（id-only 条目自动继承目录其余字段）
- `modelOverrides` 只能改**目录已有**的模型；命名目录不存在的模型会整段拒绝加载
- `reasoningEfforts: false` = 非推理模型；空 dict 拒绝；只声明 off 也拒绝（至少一个思考档）
- 配置写错会被 settings seam 当场拒绝（settings-rejected，报出错 route/model 名），旧配置保留——**改完必跑验证**
- PowerShell 终端显示中文乱码 ≠ 文件损坏：settings.yaml 本身是 UTF-8，以 yaml 解析结果为准

## 验证脚本

存为 .mjs 用 node 运行（绝对路径 import，任意目录均可）：

```js
import { Config } from "file:///C:/Users/ZC/.dsh/profiles/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js";
import { parseDocument } from "file:///C:/Users/ZC/.dsh/profiles/node_modules/yaml/browser/index.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const doc = parseDocument(readFileSync(resolve(process.env.USERPROFILE, ".dsh/settings.yaml"), "utf8"));
const raw = doc.getIn(["llm-pi-ai"])?.toJSON();
const out = Config["~standard"].validate(raw); // schemastery 走 Standard Schema 协议，没有 .parse/.validate 方法
if (out.issues) { console.log("FAILED:", JSON.stringify(out.issues, null, 2)); process.exitCode = 1; }
else { console.log("VALIDATION OK"); console.log(JSON.stringify(out.value.providers, null, 2)); }
```

## DSH agent 会话内的沙箱限制

- pwsh/命令沙箱通常**无外网**（curl 百度都不通），API key 有效性无法在线实测——配好后告知用户在 GUI 里实测
- 写 `~/.dsh/**` 需文件操作提权（workspace-write 只覆盖会话工作区）；先备份原文件再编辑
- 报错对照：401 = key 无效或无该模型权限；`UNKNOWN_MODEL` = 路由没配这个 model id；`UNSUPPORTED_REASONING_EFFORT` = 请求了模型未声明的档位；`MISSING_CREDENTIAL` = apiKeyEnv 引用解析不到 key
