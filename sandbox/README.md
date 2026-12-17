# sandbox — CLI 沙盒环境

`sandbox/sandbox.sh` 构建一个 Docker 容器，预装 skillkit CLI、kubectl 和 helm，并可选择通过 kind 部署后端 Registry。进入沙盒后，仓库中的 `skills/` 与 `skills.local/` 都会以只读方式挂载到 `/workspace/`，便于联调上传、下载和本地技能流程。

## 文件结构

| 文件 | 说明 |
|------|------|
| `sandbox.sh` | 宿主机编排脚本：构建、启动 Registry、植入技能、进入容器 |
| `Dockerfile` | 沙盒镜像定义（含 kubectl、helm、skillkit CLI） |
| `entrypoint.sh` | 容器启动脚本：bash 补全、PowerShell profile、欢迎横幅 |
| `kind-config.yaml` | kind 集群配置模板（containerd 镜像源 + certs.d 挂载） |
| `certs.d/` | Registry 镜像源配置目录（挂载到 kind 节点，详见 `certs.d/README.md`） |

## 用法

```bash
# 默认模式（Node.js 进程作为 Registry）
./sandbox/sandbox.sh

# kind 模式（通过 Helm 将 Registry 部署到 kind 集群）
./sandbox/sandbox.sh --kind

# 跳过 pnpm build（复用上次 dist/）
./sandbox/sandbox.sh --no-build

# 自定义本地 Registry 端口
./sandbox/sandbox.sh --port 14000
```

也可通过 `pnpm` 快捷脚本（根目录 `package.json`）：

```bash
pnpm sandbox           # 默认模式
pnpm sandbox:nb        # --no-build
pnpm sandbox:kind      # kind 模式
pnpm sandbox:kind:nb   # kind + --no-build
```

## 自定义 kubectl / helm 下载源

在网络受限（离线/代理）环境中，可以通过 `--kubectl-url` 和 `--helm-url` 指定下载源。
若 `--kind` 模式下未显式指定，脚本会在前置检查阶段优先自动感知宿主机 PATH 中的 `kubectl` / `helm`，并复用本地二进制作为镜像构建来源；自动感知失败时会直接报错：

| 场景 | 示例 |
|------|------|
| 内部镜像站 (http/https) | `./sandbox/sandbox.sh --kubectl-url https://my.mirror.internal/kubectl` |
| 内部 helm 镜像站 | `./sandbox/sandbox.sh --helm-url https://my.mirror.internal/helm-v3.17.0-linux-amd64.tar.gz` |
| 本地已下载的二进制文件 (file://) | `./sandbox/sandbox.sh --kubectl-url file:///opt/binaries/kubectl` |
| 本地 helm 压缩包 (file://) | `./sandbox/sandbox.sh --helm-url file:///opt/binaries/helm` |

**注意：file:// 路径说明：**

- `file://` 路径在 `docker build` 开始前被验证；文件不存在则立即以非零退出
- `--kubectl-url file://...` 指定的是已解压的 kubectl 可执行文件（直接 install）
- `--helm-url file://...` 指定的是已解压的 helm 可执行文件（直接 install，而非 tar.gz）
- 使用 `--no-build` 时，`--kubectl-url` / `--helm-url` 不会应用（跳过构建阶段）

## kind 模式说明

`--kind` 模式会先执行前置检查：

- 检查基础依赖与 Docker daemon 可用性
- 检查宿主机 `kind`、`kubectl`、`helm` 是否可用
- 若未传 `--kubectl-url` / `--helm-url`，自动从宿主机 PATH 感知对应二进制并回填为 `file://...`
- 若未显式指定且也无法自动感知到 `kubectl` / `helm`，立即失败并提示修复方式

进入沙盒容器后，`kubectl` 和 `helm` 已自动配置为操作 kind 集群（kubeconfig 通过 bind-mount 注入）：

```bash
# 在沙盒 shell 内
kubectl get pods          # 列出 kind 集群中的 Pod
helm list                 # 列出已部署的 Helm Release
```

## Registry 镜像源（kind 模式）

`--kind` 模式下，`sandbox/certs.d/` 目录会挂载到 kind 集群的每个节点的
`/etc/containerd/certs.d/`。containerd 的 `config_path` 已通过
`containerdConfigPatches` 自动配置（同时兼容 containerd 1.x 和 2.x），
因此只需在 `sandbox/certs.d/` 下放置 `hosts.toml` 文件即可启用镜像源。

```bash
# 示例：为 Docker Hub 配置镜像源
mkdir -p sandbox/certs.d/docker.io
cat > sandbox/certs.d/docker.io/hosts.toml << 'EOF'
server = "https://registry-1.docker.io"

[host."https://mirror.example.com"]
  capabilities = ["pull", "resolve"]
EOF

# 启动 kind 沙盒，镜像源自动生效
./sandbox/sandbox.sh --kind
```

更新 `certs.d/` 下的配置后无需重启 containerd。详细格式说明见
[sandbox/certs.d/README.md](certs.d/README.md) 和
[containerd registry host 配置文档](https://github.com/containerd/containerd/blob/main/docs/hosts.md)。

## 默认工具版本

| 工具 | 默认版本 | 默认下载源 |
|------|---------|-----------|
| kubectl | v1.31.0 | https://dl.k8s.io/release/v1.31.0/bin/linux/amd64/kubectl |
| helm | v3.17.0 | https://get.helm.sh/helm-v3.17.0-linux-amd64.tar.gz |

## 依赖

| 模式 | 必需工具 |
|------|---------|
| 默认 | docker, node, npm, pnpm, curl，以及任一 sha256 实现（`sha256sum` / `shasum` / `openssl`） |
| `--kind` | 以上全部 + kind, kubectl, helm |

## macOS 兼容性

`sandbox.sh` 使用 `#!/usr/bin/env bash`，同时兼容 macOS 自带的 bash 3.2 与 Linux/CI 上的 bash 4+：

- 不使用 `mapfile`、`local -n`（nameref）等 bash 4 特性，空数组展开使用
  `"${arr[@]+"${arr[@]}"}"`，避免 bash 3.2 在 `set -u` 下报 unbound variable；
- 哈希自动降级：`sha256sum` → `shasum -a 256` → `openssl dgst -sha256`，
  macOS 无需安装 coreutils；
- `mktemp` 模板不使用 BSD 不支持的 `XXXXXX` 后缀写法；
- 打包 CLI 的 tarball 名称用 Node 解析 `npm pack --json`，不再依赖 GNU grep 的 `-oP`/`\K`。

如果依赖缺失或 `npm pack` 失败，脚本会打印可直接复现的命令，而不是静默退出。
