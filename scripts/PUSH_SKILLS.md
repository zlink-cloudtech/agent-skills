# Push Skills Script

自动发现并推送 `skills/` 目录下的所有技能到配置的 Registry。

## 快速开始

```bash
# 检查哪些技能会被推送（不会真正上传）
npm run push-skills:dry-run

# 推送所有技能到 Registry
npm run push-skills

# 或使用 shell 脚本
./scripts/push-skills.sh
```

## 用法

```bash
# 基本用法
npm run push-skills

# 干跑模式（预览，不实际上传）
npm run push-skills -- --dry-run

# 并行推送（指定并发数）
npm run push-skills -- --parallel=4

# 组合选项
npm run push-skills -- --dry-run --parallel=2
```

## 脚本工作原理

1. **发现阶段**
   - 扫描 `skills/<author>/<skill-name>/` 目录结构
   - 检查每个技能目录中是否存在 `skill.json` 文件
   - 读取并验证 manifest

2. **上传阶段**
   - 为每个发现的技能执行 `skillkit publish <path>`
   - 支持顺序上传（默认）或并行上传

3. **报告**
   - 显示成功/失败的技能统计
   - 详细列出失败的技能和错误信息

## 环境变量

脚本继承全局 Registry 配置：

```bash
# 可选：覆盖 Registry URL（默认从 ~/.skillkitrc.json 读取）
export SKILLKIT_REGISTRY=https://your-registry.com

# 可选：覆盖 Token（默认从 ~/.skillkitrc.json 读取）
export SKILLKIT_TOKEN=your-token

# 然后执行
npm run push-skills
```

如果未设置环境变量，脚本会读取 `~/.skillkitrc.json` 配置文件。

## 技能目录结构

脚本期望的目录结构：

```
skills/
├── <author>/
│   └── <skill-name>/
│       ├── skill.json          # 必需：技能 manifest
│       ├── SKILL.md            # 推荐：技能文档
│       ├── LICENSE.txt         # 推荐：许可证
│       └── ...                 # 其他技能文件
└── ...
```

## skill.json 格式

```json
{
  "name": "author/skill-name",
  "version": "1.0.0",
  "description": "技能描述",
  "author": "author",
  "tags": ["tag1", "tag2"],
  "license": "MIT"
}
```

**要求**：
- `name` 字段必须遵循 `author/skill-name` 格式（小写字母、数字、下划线、横线）
- `version` 字段必须是有效的语义化版本号

## 选项说明

### `--dry-run`

预览模式，显示会被推送的技能列表，但不实际执行上传。用于验证发现逻辑是否正确。

### `--parallel=N`

并行推送数量（N >= 1）。默认值为 1（顺序推送）。

- `--parallel=1`: 顺序上传（默认，更稳定）
- `--parallel=4`: 同时上传最多 4 个技能（更快）

## 错误处理

脚本会跳过以下情况的技能：

- 缺少 `skill.json` 文件
- `skill.json` 格式无效（不是有效 JSON）
- `name` 字段格式不符合要求
- 上传 API 返回错误（会详细记录错误信息）

## 示例场景

### 场景 1：首次推送所有技能

```bash
# 1. 验证配置
npm run push-skills:dry-run

# 2. 推送技能
npm run push-skills
```

### 场景 2：快速推送多个技能

```bash
# 使用 4 个并发连接加速
npm run push-skills -- --parallel=4
```

### 场景 3：在 CI/CD 中使用

```bash
#!/bin/bash
set -e

# 从环境变量读取 token
export SKILLKIT_TOKEN=$REGISTRY_TOKEN

# 推送所有技能
npm run push-skills -- --parallel=2

# 验证
echo "✓ All skills pushed successfully"
```

## 故障排除

### 问题：显示 "No skills found to push"

**原因**：未发现任何技能目录。

**解决**：
- 检查 `skills/` 目录是否存在
- 检查子目录中是否有 `skill.json` 文件
- 运行 `npm run push-skills:dry-run` 查看详细的跳过信息

### 问题：推送失败，显示 "no token configured"

**原因**：未配置 Registry token。

**解决**：
```bash
# 配置 token
npm run config -- set-token <your-token>

# 或设置环境变量
export SKILLKIT_TOKEN=<your-token>
npm run push-skills
```

### 问题：部分技能推送失败

**解决**：
- 检查失败技能的 `skill.json` 格式
- 确保技能名称符合 `author/name` 格式
- 查看详细错误信息并检查 Registry 服务状态

## 高级用法

### 推送特定作者的技能

虽然脚本自动发现所有技能，但可以编辑脚本的发现逻辑只推送特定作者：

```bash
# 临时方案：手动推送
npm run config -- --filter=author/skill-name
```

### 自动化推送（使用 Git Hooks）

```bash
# .git/hooks/post-commit
#!/bin/bash
# 检查 skills/ 目录是否有变更
if git diff-tree --no-commit-id --name-only -r HEAD | grep -q '^skills/'; then
    npm run push-skills
fi
```

## 相关命令

```bash
# 单个技能发布
npm run skillkit -- publish skills/author/skill-name

# 查看 Registry 中的技能
npm run skillkit -- list

# 下载技能
npm run skillkit -- download author/skill-name@version

# 显示技能信息
npm run skillkit -- show author/skill-name@version
```

## 许可证

与主项目相同
