# Push Skills 自动推送工具

这是一个自动化脚本，用于发现和推送 `skills/` 目录中的所有技能到配置的 Registry。

## 概述

- **目的**：自动化技能包的发现和发布流程
- **入口**：`scripts/push-skills.js`
- **配置**：使用 `~/.skillkitrc.json` 或环境变量

## 文件列表

| 文件 | 说明 |
|------|------|
| `scripts/push-skills.js` | 主脚本（Node.js ESM） |
| `scripts/push-skills.sh` | Shell 包装器 |
| `scripts/PUSH_SKILLS.md` | 详细使用文档 |
| `skills/*/*/skill.json` | 技能 manifest 文件 |

## 快速使用

### 1. 安装/配置

首先配置 Registry token（如未配置）：

```bash
cd /root/workspaces/zlink-cloudtech/agent-skills

# 使用 CLI 配置 token
npm run skillkit -- config set-token <your-registry-token>

# 或设置环境变量
export SKILLKIT_TOKEN=<your-registry-token>
export SKILLKIT_REGISTRY=https://your-registry.url
```

### 2. 预览（干跑）

查看将被推送的技能列表而不实际上传：

```bash
npm run push-skills:dry-run
```

输出示例：
```
🚀 Skill Registry Push Tool

Discovering skills...
Found 3 skill(s):
  - anthropics/mcp-builder@1.0.0
  - anthropics/skill-creator@1.0.0
  - zlink-cloudtech/readme-creator@1.0.0

[DRY RUN MODE] Will not actually push any skills

Pushing with concurrency=1...
→ Pushing anthropics/mcp-builder@1.0.0... (dry-run, skipped)
→ Pushing anthropics/skill-creator@1.0.0... (dry-run, skipped)
→ Pushing zlink-cloudtech/readme-creator@1.0.0... (dry-run, skipped)

[DRY RUN] Would push 3 skill(s)
```

### 3. 推送技能

实际推送所有发现的技能到 Registry：

```bash
npm run push-skills
```

## 脚本工作流程

```
┌─────────────────────────────────────┐
│ 1. 发现阶段                          │
│    - 扫描 skills/<author>/<name>/  │
│    - 查找 skill.json               │
│    - 验证 manifest 格式            │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│ 2. 构建阶段                          │
│    - 检查 CLI 是否编译              │
│    - 如需要则编译 CLI               │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│ 3. 上传阶段                          │
│    - 执行 skillkit upload           │
│    - 处理成功/失败                  │
│    - 支持顺序或并行上传             │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│ 4. 报告阶段                          │
│    - 汇总成功/失败数量              │
│    - 显示错误详情                   │
└─────────────────────────────────────┘
```

## 命令参数

### `--dry-run`

预览模式，显示会被推送的技能但不实际执行上传。

```bash
npm run push-skills -- --dry-run
node scripts/push-skills.sh --dry-run
```

### `--parallel=N`

并行推送数量（默认为 1）。

```bash
# 并行推送 4 个技能
npm run push-skills -- --parallel=4

# 或使用 shell 脚本
./scripts/push-skills.sh --parallel=4
```

### 组合使用

```bash
npm run push-skills -- --dry-run --parallel=2
```

## 技能目录结构

脚本期望的目录结构如下：

```
skills/
├── anthropics/
│   ├── mcp-builder/
│   │   ├── skill.json          ← 必需
│   │   ├── SKILL.md
│   │   ├── LICENSE.txt
│   │   └── ...
│   └── skill-creator/
│       ├── skill.json          ← 必需
│       ├── SKILL.md
│       └── ...
└── zlink-cloudtech/
    └── readme-creator/
        ├── skill.json          ← 必需
        ├── SKILL.md
        └── ...
```

### skill.json 格式

每个技能必须包含 `skill.json` manifest：

```json
{
  "name": "author/skill-name",
  "version": "1.0.0",
  "description": "描述...",
  "author": "author",
  "tags": ["tag1", "tag2"],
  "license": "MIT"
}
```

**要求**：
- `name`：格式为 `author/skill-name`（小写、字母/数字/下划线/横线）
- `version`：语义化版本号（X.Y.Z）
- `description`：技能功能说明
- `author`：作者名称
- `tags`：类别标签（可选）
- `license`：许可证名称

## 使用场景

### 场景 1：首次推送所有技能

```bash
# 步骤 1：验证配置
npm run push-skills:dry-run

# 步骤 2：查看发现的技能
# 输出应显示所有 3 个技能

# 步骤 3：推送
npm run push-skills
```

### 场景 2：快速推送（使用并行）

对于网络良好的环境，使用并行上传加速：

```bash
npm run push-skills -- --parallel=4
```

### 场景 3：在 CI/CD 中集成

```bash
#!/bin/bash
set -e

export SKILLKIT_TOKEN=$REGISTRY_TOKEN
export SKILLKIT_REGISTRY=$REGISTRY_URL

# 推送所有技能
npm run push-skills -- --parallel=2

echo "✓ Skills published successfully"
```

### 场景 4：添加新技能

创建新技能时：

1. 在 `skills/<author>/<skill-name>/` 下创建目录
2. 创建 `skill.json` manifest
3. 添加 `SKILL.md` 文档
4. 运行 `npm run push-skills:dry-run` 验证
5. 运行 `npm run push-skills` 推送

```bash
# 示例：添加新技能 acme/cool-skill
mkdir -p skills/acme/cool-skill
cat > skills/acme/cool-skill/skill.json << 'EOF'
{
  "name": "acme/cool-skill",
  "version": "1.0.0",
  "description": "A cool skill",
  "author": "acme",
  "license": "MIT"
}
EOF

# 验证
npm run push-skills:dry-run

# 推送
npm run push-skills
```

## 故障排除

### 问题：显示 "No skills found to push"

**可能原因**：
- 缺少 `skill.json` 文件
- `skill.json` 格式无效
- 目录结构不符合 `skills/<author>/<name>/` 规范

**解决方案**：
```bash
# 检查发现情况（会显示警告）
npm run push-skills:dry-run
```

### 问题："no token configured"

**原因**：未配置 Registry token

**解决方案**：
```bash
# 方法 1：使用 CLI 配置
npm run skillkit -- config set-token <token>

# 方法 2：设置环境变量
export SKILLKIT_TOKEN=<token>
npm run push-skills

# 方法 3：编辑 ~/.skillkitrc.json
```

### 问题：推送失败，显示验证错误

**常见错误**：
- `name` 字段格式不符合 `author/name` 要求
- `version` 不是有效的语义化版本号
- 缺少必需字段

**检查方式**：
```bash
# 查看 skill.json 是否有效
cat skills/author/skill-name/skill.json | jq .
```

### 问题：Registry 连接失败

**原因**：可能是 Registry URL 或网络问题

**检查方式**：
```bash
# 查看当前配置
cat ~/.skillkitrc.json

# 测试连接
curl -v https://your-registry.url/skills
```

## 环境变量配置

脚本读取以下环境变量（优先级从高到低）：

```bash
# 1. 环境变量（最高优先级）
export SKILLKIT_TOKEN=<token>
export SKILLKIT_REGISTRY=https://registry.skills.zlink.dev

# 2. 配置文件 ~/.skillkitrc.json
# 如果环境变量未设置，则读取此文件
# 格式：
# {
#   "token": "<token>",
#   "registry": "https://registry.skills.zlink.dev"
# }

# 3. 默认值（如果都未设置）
# Registry: https://registry.skills.zlink.dev
# Token: 必需（脚本会报错）
```

## 输出示例

### 干跑模式

```
🚀 Skill Registry Push Tool

Discovering skills...
Found 3 skill(s):
  - anthropics/mcp-builder@1.0.0
  - anthropics/skill-creator@1.0.0
  - zlink-cloudtech/readme-creator@1.0.0

[DRY RUN MODE] Will not actually push any skills

Pushing with concurrency=1...
→ Pushing anthropics/mcp-builder@1.0.0... (dry-run, skipped)
→ Pushing anthropics/skill-creator@1.0.0... (dry-run, skipped)
→ Pushing zlink-cloudtech/readme-creator@1.0.0... (dry-run, skipped)

[DRY RUN] Would push 3 skill(s)
```

### 成功推送

```
🚀 Skill Registry Push Tool

Discovering skills...
Found 3 skill(s):
  - anthropics/mcp-builder@1.0.0
  - anthropics/skill-creator@1.0.0
  - zlink-cloudtech/readme-creator@1.0.0

Pushing with concurrency=1...
→ Pushing anthropics/mcp-builder@1.0.0... ✓ Published anthropics/mcp-builder@1.0.0 (sha256: abc123...)
→ Pushing anthropics/skill-creator@1.0.0... ✓ Published anthropics/skill-creator@1.0.0 (sha256: def456...)
→ Pushing zlink-cloudtech/readme-creator@1.0.0... ✓ Published zlink-cloudtech/readme-creator@1.0.0 (sha256: ghi789...)

Summary: 3 pushed, 0 failed
```

## 开发文档

### 添加到现有项目

如果要在其他项目中使用此脚本：

1. 复制 `scripts/push-skills.js` 到您的项目
2. 确保项目使用 Node.js 20+ 和 ESM
3. 创建 `skills/` 目录结构
4. 添加 npm 脚本到 `package.json`

### 扩展脚本

可能的扩展功能：

- [ ] 支持过滤特定作者
- [ ] 支持推送特定版本
- [ ] 与 CI/CD 系统集成
- [ ] 生成推送报告
- [ ] 支持 Rollback 功能
- [ ] 验证技能签名

## 许可证

与主项目相同

## 相关链接

- [详细文档](./PUSH_SKILLS.md)
- [Skillkit CLI 文档](../cli/)
- [Registry API 文档](../backend/)

---

## sandbox.sh — CLI 沙盒环境

`scripts/sandbox.sh` 构建一个 Docker 容器，预装 skillkit CLI、kubectl 和 helm，并可选择通过 kind 部署后端 Registry。

### 用法

```bash
# 默认模式（Node.js 进程作为 Registry）
./scripts/sandbox.sh

# kind 模式（通过 Helm 将 Registry 部署到 kind 集群）
./scripts/sandbox.sh --kind

# 跳过 pnpm build（复用上次 dist/）
./scripts/sandbox.sh --no-build

# 自定义本地 Registry 端口
./scripts/sandbox.sh --port 14000
```

### 自定义 kubectl / helm 下载源

在网络受限（离线/代理）环境中，可以通过 `--kubectl-url` 和 `--helm-url` 指定下载源：

| 场景 | 示例 |
|------|------|
| 内部镜像站 (http/https) | `./scripts/sandbox.sh --kubectl-url https://my.mirror.internal/kubectl` |
| 内部 helm 镜像站 | `./scripts/sandbox.sh --helm-url https://my.mirror.internal/helm-v3.17.0-linux-amd64.tar.gz` |
| 本地已下载的二进制文件 (file://) | `./scripts/sandbox.sh --kubectl-url file:///opt/binaries/kubectl` |
| 本地 helm 压缩包 (file://) | `./scripts/sandbox.sh --helm-url file:///opt/binaries/helm` |

**注意：file:// 路径说明：**
- `file://` 路径在 `docker build` 开始前被验证；文件不存在则立即以非零退出
- `--kubectl-url file://...` 指定的是已解压的 kubectl 可执行文件（直接 install）
- `--helm-url file://...` 指定的是已解压的 helm 可执行文件（直接 install，而非 tar.gz）
- 使用 `--no-build` 时，`--kubectl-url` / `--helm-url` 不会应用（跳过构建阶段）

### kind 模式说明

`--kind` 模式额外需要 `kind`、`kubectl`、`helm` 在宿主机 PATH 中。进入沙盒容器后，
`kubectl` 和 `helm` 已自动配置为操作 kind 集群（kubeconfig 通过 bind-mount 注入）：

```bash
# 在沙盒 shell 内
kubectl get pods          # 列出 kind 集群中的 Pod
helm list                 # 列出已部署的 Helm Release
```

### 默认工具版本

| 工具 | 默认版本 | 默认下载源 |
|------|---------|-----------|
| kubectl | v1.31.0 | https://dl.k8s.io/release/v1.31.0/bin/linux/amd64/kubectl |
| helm | v3.17.0 | https://get.helm.sh/helm-v3.17.0-linux-amd64.tar.gz |
