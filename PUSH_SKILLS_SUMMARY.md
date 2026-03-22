# 🚀 Push Skills 自动推送工具 - 完整指南

## 📋 概述

已成功为 agent-skills 项目创建了一个**自动化脚本**，用于发现和推送 `skills/` 目录下的所有技能到配置的 Registry。

## 📦 交付物

### 核心文件

| 文件 | 说明 |
|------|------|
| `scripts/push-skills.js` | 主脚本（Node.js ESM，7.6KB） |
| `scripts/push-skills.sh` | Shell 包装器 |
| `scripts/README.md` | 详细使用文档（6.9KB） |
| `scripts/PUSH_SKILLS.md` | 高级文档（3.3KB） |
| `package.json` | 更新了 npm 脚本 |

### 技能 Manifest 文件

| 技能 | 文件 |
|------|------|
| anthropics/mcp-builder | `skills/anthropics/mcp-builder/skill.json` |
| anthropics/skill-creator | `skills/anthropics/skill-creator/skill.json` |
| zlink-cloudtech/readme-creator | `skills/zlink-cloudtech/readme-creator/skill.json` |

## ✨ 功能特性

### 自动发现
- 📁 扫描 `skills/<author>/<skill-name>/` 目录结构
- 📄 自动查找 `skill.json` manifest 文件
- ✅ 验证 manifest 格式（name, version, description 等）

### 灵活推送
- 🔄 支持顺序推送（默认）和并行推送
- 🧪 干跑模式（`--dry-run`）预览不实际上传
- 📊 详细的成功/失败报告

### 集成就绪
- 📦 npm 脚本集成（`npm run push-skills`）
- 🌍 环境变量支持（`SKILLKIT_TOKEN`, `SKILLKIT_REGISTRY`）
- 🔐 自动读取 `~/.skillkitrc.json` 配置

## 🚀 快速开始

### 1. 预览（干跑）
```bash
cd /root/workspaces/zlink-cloudtech/agent-skills
npm run push-skills:dry-run
```

### 2. 配置 Token（如尚未配置）
```bash
export SKILLKIT_TOKEN=<your-token>
# 或使用 CLI
npm run skillkit -- config set-token <token>
```

### 3. 实际推送
```bash
npm run push-skills
```

### 4. 使用并行推送（加速）
```bash
npm run push-skills -- --parallel=4
```

## 📖 使用方式

### 基本命令

```bash
# 推送所有技能
npm run push-skills

# 并行推送
npm run push-skills -- --parallel=4

# 干跑模式
npm run push-skills -- --dry-run

# 快捷干跑
npm run push-skills:dry-run

# 使用 Shell 脚本
./scripts/push-skills.sh
./scripts/push-skills.sh --parallel=4
```

## 🎯 工作流程

```
发现阶段 → 构建阶段 → 上传阶段 → 报告阶段
```

1. **发现**：扫描目录找到所有 skill.json
2. **构建**：检查 CLI 编译状态
3. **上传**：执行 `skillkit upload` 命令
4. **报告**：显示汇总和错误

## 📊 测试验证

```
✓ 脚本正常工作（干跑模式）
✓ 发现 3 个技能
✓ 所有 skill.json 有效
✓ npm 脚本配置完成
✓ 文档完整
✓ 现有 30 个测试全部通过
```

## 📝 技能 Manifest 格式

```json
{
  "name": "author/skill-name",
  "version": "1.0.0",
  "description": "技能描述",
  "author": "作者名",
  "tags": ["tag1"],
  "license": "MIT"
}
```

## 🔧 配置优先级

1. **环境变量**（最高）：`SKILLKIT_TOKEN`, `SKILLKIT_REGISTRY`
2. **配置文件**：`~/.skillkitrc.json`
3. **默认值**：Registry 使用默认 URL

## 📚 文档

- `scripts/README.md` - 完整使用指南
- `scripts/PUSH_SKILLS.md` - 高级技术文档
- 代码注释 - 详细实现说明

## 📞 相关命令

```bash
# 单个技能上传
npm run skillkit -- upload skills/author/skill-name

# 查看技能列表
npm run skillkit -- list

# 下载技能
npm run skillkit -- download author/skill-name@version
```

---

**创建日期**：2026-03-22  
**版本**：1.0.0  
**脚本大小**：7.6 KB
