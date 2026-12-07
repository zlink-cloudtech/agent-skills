# Push Skills Script

自动发现 `skills/<author>/<name>/` 下的所有技能，并把它们发布到配置的 Registry。
完整的行为说明、输出示例与 CI 集成见英文参考 [docs/scripts/push-skills.md](../docs/scripts/push-skills.md)。

## 快速开始

```bash
# 预览会被推送的技能（不调用 CLI，不访问 Registry）
npm run push-skills:dry-run

# 推送所有技能
npm run push-skills

# 或使用 shell 包装脚本（参数完全相同）
./scripts/push-skills.sh --dry-run
```

## 用法

```bash
# 默认顺序推送
npm run push-skills

# 干跑：只发现并打印，不执行发布
npm run push-skills -- --dry-run

# 并行推送（N > 1 时走并行路径）
npm run push-skills -- --parallel=4

# 覆盖 Registry 与 Token
npm run push-skills -- --registry=https://your-registry.com --token=<token>

# 组合选项
npm run push-skills -- --dry-run --parallel=2
```

## 脚本工作原理

1. **发现**：扫描 `skills/<author>/<skill-name>/`，读取其中的 `SKILL.md`，用 `js-yaml` 解析
   YAML frontmatter，并规范化为扁平 manifest。
2. **校验**：要求 `name`、`version`、`author` 均为非空字符串；不合格的目录打印黄色
   `⚠ Skipping ...` 警告后跳过，不中断整体运行。
3. **构建**：`cli/dist/` 不存在时先执行
   `pnpm --filter=@zlink-cloudtech/skillkit build`。
4. **发布**：对每个技能执行 `node cli/dist/index.js publish <技能目录>`，并把
   `SKILLKIT_REGISTRY` / `SKILLKIT_TOKEN` 注入子进程环境；`--parallel=1` 时顺序执行，
   大于 1 时走并行路径。
5. **报告**：打印成功/失败数量；失败项在 `Errors:` 下逐条列出。单个技能失败不影响退出码。

`SKILL.md` 的 frontmatter 是唯一的元数据来源。

## 技能目录结构

```text
skills/
└── <author>/
    └── <skill-name>/
        ├── SKILL.md      # 必需：frontmatter 即 manifest
        ├── LICENSE.txt   # 推荐
        └── ...           # 其他技能资源
```

## SKILL.md frontmatter

规范写法把 `name`、`description`、`license` 放在顶层，其余字段放进 `metadata`：

```yaml
---
name: readme-creator
description: Create comprehensive, professional README.md files for software projects.
license: MIT
metadata:
  organization: zlink-cloudtech
  author: zlink-cloudtech
  version: "1.1.2"
  homepage: https://github.com/zlink-cloudtech/agent-skills
  tags:
    - readme
    - documentation
---
```

必填字段：

| 字段           | 说明                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `name`         | 技能名（slug），同时作为发布名                                                   |
| `version`      | 语义化版本号                                                                     |
| `author`       | 作者                                                                             |
| `organization` | 可选；存在时发布引用为 `<organization>/<name>`，否则用 `skills/<author>/` 目录名 |

`name` 只从顶层读取；`version`、`author` 按 `metadata.<field> ?? <field>` 取值。任一必填字段缺失
或为空字符串时，该目录会被跳过。

### 兼容旧版扁平字段

旧技能可能把元数据直接写在顶层。脚本逐字段按 `metadata.<field> ?? <field>` 取值，嵌套值优先：

```yaml
---
name: legacy-skill
description: A skill with a legacy flat manifest.
license: MIT
author: zlink-cloudtech # 旧版扁平字段
version: "1.0.0" # 旧版扁平字段
tags:
  - legacy
---
```

新技能与变更后的技能应使用嵌套形式；`skillkit publish` 检测到扁平布局会打印弃用警告。

## 跳过规则

以下情况会打印黄色 `⚠ Skipping <author>/<name> (...)` 警告并跳过，其余技能继续发布：

| 情况                         | 警告内容                                           |
| ---------------------------- | -------------------------------------------------- |
| 目录下没有 `SKILL.md`        | `no SKILL.md found`                                |
| frontmatter 缺失或 YAML 非法 | `invalid SKILL.md frontmatter`                     |
| 文件读取失败                 | `cannot read SKILL.md`                             |
| 缺少必填字段                 | `SKILL.md missing required field: version, author` |

典型例子是未跟踪的 vendor 拷贝 `skills/gitlab/gitlab-ci-skill/`：其 frontmatter 只有 `name`
和 `description`，没有 `version` / `author`，因此被跳过；其余技能照常发布。

## 选项说明

| 选项             | 说明                                                     |
| ---------------- | -------------------------------------------------------- |
| `--dry-run`      | 只发现并打印，不执行任何发布；并行模式下同样不会调用 CLI |
| `--parallel=N`   | 并发数，默认 `1`（顺序路径）；`N > 1` 时走并行路径       |
| `--registry=URL` | 覆盖 Registry 地址                                       |
| `--token=TOKEN`  | 覆盖 Registry Token                                      |

`--parallel=N` 只用于选择顺序或并行路径；并行路径会一次性对所有技能发起发布，`N` 本身不
限制并发度。

干跑时的输出差异：

- 顺序模式（默认）：每个技能打印 `→ Pushing <ref>@<version>... (dry-run, skipped)`。
- 并行模式：每个技能打印 `✓ <ref>@<version> (dry-run)`，同样不联系 Registry。

最后统一打印 `[DRY RUN] Would push N skill(s)`。

## 配置优先级

1. 命令行参数：`--registry=`、`--token=`
2. 环境变量：`SKILLKIT_REGISTRY`、`SKILLKIT_TOKEN`
3. `~/.skillkitrc.json` 中的 `registry` / `token`
4. 默认值：Registry 为 `https://registry.skills.zlink.dev`，Token 为空

```bash
# 写入 ~/.skillkitrc.json（模式 600）
node cli/dist/index.js config set-token <your-token>

# 或仅在当前会话生效
export SKILLKIT_TOKEN=<your-token>
export SKILLKIT_REGISTRY=https://your-registry.com
npm run push-skills
```

## 故障排除

### 显示 "No skills found to push"

`skills/` 不存在，或所有目录都被跳过。先跑一次 dry-run 并查看黄色警告：

```bash
npm run push-skills:dry-run
ls -la skills/<author>/<skill-name>/
```

### 某个技能被意外跳过

确认 `SKILL.md` 以 `---` 开头并以 `---` 结束 frontmatter，且声明了 `name`、`version`、
`author`（嵌套或旧版扁平均可）。警告信息会列出缺失的字段。

### 提示 "no token configured" 或发布鉴权失败

```bash
node cli/dist/index.js config set-token <your-token>
# 或
export SKILLKIT_TOKEN=<your-token>
```

## 退出码

- `0`：流程跑完（个别技能失败也会返回 `0`，失败项列在汇总里）。
- `1`：致命错误，例如 CLI 构建失败。

## 相关命令

```bash
# 发布单个技能
node cli/dist/index.js publish skills/<author>/<skill-name>

# 查看 Registry 中的技能
node cli/dist/index.js list

# 查看某个技能的版本与元数据
node cli/dist/index.js show <author>/<skill-name>
```

## 另见

- [docs/scripts/push-skills.md](../docs/scripts/push-skills.md)：完整英文参考（输出示例、工作流程、CI 集成、更多故障排除）
- [scripts/push-skills.js](push-skills.js)：脚本源码
- [AGENTS.md](../AGENTS.md)：SKILL.md frontmatter 约定
