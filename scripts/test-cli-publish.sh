#!/usr/bin/env bash
# test-cli-publish.sh — 使用 gh act 在本地验证 cli-publish.yml 工作流
#
# 用法:
#   ./scripts/test-cli-publish.sh [选项]
#
# 选项:
#   --validate          仅验证工作流 YAML 语法（默认）
#   --list              列出工作流中的所有 job / step
#   --build             运行 build-and-test job（需要 Docker）
#   --publish           模拟 tag push，运行 publish-npm job（需要 Docker + token）
#   --job <job-id>      运行指定 job（build-and-test | publish-npm）
#   --token <token>     覆盖 GITHUB_TOKEN（默认读取 GITHUB_TOKEN 环境变量或 gh auth token）
#   --dry-run           显示将要执行的 gh act 命令，但不实际运行
#   -h, --help          显示此帮助信息

set -euo pipefail

# ── 路径 ──────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKFLOW_FILE="$REPO_ROOT/.github/workflows/cli-publish.yml"

# ── 颜色输出 ──────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; RESET='\033[0m'
info()    { echo -e "${CYAN}[INFO]${RESET}  $*"; }
success() { echo -e "${GREEN}[OK]${RESET}    $*"; }
warn()    { echo -e "${YELLOW}[WARN]${RESET}  $*"; }
error()   { echo -e "${RED}[ERROR]${RESET} $*" >&2; }

# ── 参数解析 ──────────────────────────────────────────────────────────────────
MODE="validate"          # validate | list | run
JOB_ID=""                # 空 = 根据 MODE 决定
GITHUB_TOKEN_ARG=""
DRY_RUN=false
SIMULATE_TAG="v0.0.0-local"   # 用于 publish 模拟的伪 tag

usage() {
  # 打印文件顶部连续注释块（遇到空行或非注释行停止）
  awk '/^#!/{next} /^#/{sub(/^# ?/,""); print; next} /^[^#]/{if(NR>2)exit}' "$0"
  exit 0
}

while [[ $# -gt 0 ]]; do
  case $1 in
    --validate)      MODE="validate" ;;
    --list)          MODE="list" ;;
    --build)         MODE="run"; JOB_ID="build-and-test" ;;
    --publish)       MODE="run"; JOB_ID="publish-npm" ;;
    --sandbox-smoke) MODE="sandbox-smoke" ;;
    --job)       MODE="run"; JOB_ID="${2:?'--job 需要 job-id 参数'}"; shift ;;
    --token)     GITHUB_TOKEN_ARG="${2:?'--token 需要 token 值'}"; shift ;;
    --dry-run)   DRY_RUN=true ;;
    -h|--help)   usage ;;
    *) error "未知选项: $1"; usage ;;
  esac
  shift
done

# ── 前置检查 (skipped for --sandbox-smoke mode) ───────────────────────────────
if [[ "$MODE" != "sandbox-smoke" ]]; then
  if ! command -v gh &>/dev/null; then
    error "未找到 gh CLI。请先安装：https://cli.github.com/"
    exit 1
  fi

  if ! gh act --version &>/dev/null 2>&1; then
    error "'gh act' 扩展不可用。安装方式：gh extension install nektos/gh-act"
    exit 1
  fi

  if [[ ! -f "$WORKFLOW_FILE" ]]; then
    error "工作流文件不存在：$WORKFLOW_FILE"
    exit 1
  fi
fi

# ── 解析 GITHUB_TOKEN ─────────────────────────────────────────────────────────
resolve_token() {
  if [[ -n "$GITHUB_TOKEN_ARG" ]]; then
    echo "$GITHUB_TOKEN_ARG"
  elif [[ -n "${GITHUB_TOKEN:-}" ]]; then
    echo "$GITHUB_TOKEN"
  elif gh auth token &>/dev/null 2>&1; then
    gh auth token
  else
    echo ""
  fi
}

TOKEN=""
if [[ "$MODE" != "sandbox-smoke" ]]; then
  TOKEN="$(resolve_token)"
fi

# ── 构建 act 通用参数 ─────────────────────────────────────────────────────────
# 使用 micro runner 镜像以加快速度，不需要完整 ubuntu 环境时可切换
ACT_PLATFORM="-P ubuntu-latest=catthehacker/ubuntu:act-latest"

build_act_cmd() {
  local cmd="gh act"

  # 工作流文件
  cmd+=" -W '$WORKFLOW_FILE'"
  # 平台镜像
  cmd+=" $ACT_PLATFORM"
  # 工作目录
  cmd+=" --directory '$REPO_ROOT'"

  echo "$cmd"
}

# ── MODE: validate ────────────────────────────────────────────────────────────
run_validate() {
  info "验证工作流 YAML 语法: $WORKFLOW_FILE"
  local CMD
  CMD="$(build_act_cmd) --validate"

  if $DRY_RUN; then
    warn "[DRY-RUN] $CMD"
    return
  fi

  if eval "$CMD"; then
    success "工作流语法验证通过 ✓"
  else
    error "工作流语法验证失败"
    exit 1
  fi
}

# ── MODE: list ────────────────────────────────────────────────────────────────
run_list() {
  info "列出工作流 jobs & steps: $WORKFLOW_FILE"
  local CMD
  CMD="$(build_act_cmd) -l"

  if $DRY_RUN; then
    warn "[DRY-RUN] $CMD"
    return
  fi

  eval "$CMD"
}

# ── MODE: run ─────────────────────────────────────────────────────────────────
run_job() {
  local job="$JOB_ID"
  local event="push"

  # publish-npm 仅在 tag push 时触发，需要模拟 tag 事件
  local event_payload_args=""
  if [[ "$job" == "publish-npm" ]]; then
    event="push"
    local payload_file
    payload_file="$(mktemp /tmp/act-tag-event-XXXXXX.json)"
    cat > "$payload_file" <<JSON
{
  "ref": "refs/tags/$SIMULATE_TAG",
  "ref_type": "tag",
  "repository": {
    "full_name": "zlink-cloudtech/agent-skills"
  }
}
JSON
    event_payload_args="-e '$payload_file'"
    info "模拟 tag push 事件（ref: refs/tags/$SIMULATE_TAG）"
    warn "publish-npm job 需要 GITHUB_TOKEN 具有 packages:write 权限"
  fi

  local CMD
  CMD="$(build_act_cmd) $event -j '$job' $event_payload_args"

  # 注入 secrets
  if [[ -n "$TOKEN" ]]; then
    CMD+=" -s GITHUB_TOKEN='$TOKEN'"
  else
    warn "未找到 GITHUB_TOKEN，涉及认证的步骤可能失败"
  fi

  # env vars
  CMD+=" --env REGISTRY_TOKEN=${TOKEN:-dummy}"

  info "运行 job: $job (event: $event)"
  echo ""

  if $DRY_RUN; then
    warn "[DRY-RUN] $CMD"
    return
  fi

  if eval "$CMD"; then
    success "Job '$job' 运行成功 ✓"
  else
    error "Job '$job' 运行失败"
    exit 1
  fi

  # 清理临时 payload 文件
  [[ -n "${payload_file:-}" ]] && rm -f "$payload_file"
}

# ── Sandbox smoke tests ────────────────────────────────────────────────────────
# Run with: ./scripts/test-cli-publish.sh --sandbox-smoke
#
# Tests added for feat/003-sandbox-kind-integration:
#   T002 (US1): kubectl/helm present inside sandbox image
#   T002 (US3): unsupported scheme and missing file:// path exit non-zero BEFORE docker build

run_sandbox_smoke() {
  local pass=0 fail=0

  sandbox_assert_pass() {
    local desc="$1"; shift
    if "$@" > /tmp/sandbox-smoke-out.txt 2>&1; then
      success "PASS: $desc"
      pass=$((pass+1))
    else
      error "FAIL: $desc"
      cat /tmp/sandbox-smoke-out.txt >&2
      fail=$((fail+1))
    fi
  }

  sandbox_assert_fail_with_msg() {
    local desc="$1" expected_msg="$2"; shift 2
    if ! "$@" > /tmp/sandbox-smoke-out.txt 2>&1; then
      if grep -qF "$expected_msg" /tmp/sandbox-smoke-out.txt; then
        success "PASS (non-zero + message found): $desc"
        pass=$((pass+1))
      else
        error "FAIL: exited non-zero but expected message not found: '$expected_msg'"
        cat /tmp/sandbox-smoke-out.txt >&2
        fail=$((fail+1))
      fi
    else
      error "FAIL (expected non-zero but exited 0): $desc"
      cat /tmp/sandbox-smoke-out.txt >&2
      fail=$((fail+1))
    fi
  }

  echo ""
  info "=== Sandbox Smoke Tests ==="
  echo ""

  # Determine the latest skillkit-sandbox image tag (if any)
  LATEST_SANDBOX_IMAGE=$(docker images --format '{{.Repository}}:{{.Tag}}' \
    | grep '^skillkit-sandbox:' | head -1 || true)

  # ── US1: kubectl and helm are pre-installed in the sandbox image ──────────
  info "US1: kubectl and helm in sandbox image"
  if [[ -z "$LATEST_SANDBOX_IMAGE" ]]; then
    warn "  No sandbox image found — US1 tests skipped (build the image first with ./sandbox/sandbox.sh)"
  else
    sandbox_assert_pass \
      "kubectl version --client exits 0 inside container" \
      docker run --rm "$LATEST_SANDBOX_IMAGE" kubectl version --client

    sandbox_assert_pass \
      "helm version exits 0 inside container" \
      docker run --rm "$LATEST_SANDBOX_IMAGE" helm version
  fi

  # ── US3: --kubectl-url flag scheme validation (exit before docker build) ──
  info "US3: --kubectl-url / --helm-url scheme validation"

  sandbox_assert_fail_with_msg \
    "--kubectl-url ftp:// exits non-zero with 'unsupported scheme'" \
    "unsupported scheme" \
    bash "$REPO_ROOT/sandbox/sandbox.sh" --no-build --kubectl-url "ftp://bad.example.com/kubectl"

  sandbox_assert_fail_with_msg \
    "--kubectl-url file:///nonexistent exits non-zero with path in error" \
    "nonexistent-path-xyz-abc" \
    bash "$REPO_ROOT/sandbox/sandbox.sh" --no-build --kubectl-url "file:///nonexistent-path-xyz-abc"

  sandbox_assert_fail_with_msg \
    "--helm-url ftp:// exits non-zero with 'unsupported scheme'" \
    "unsupported scheme" \
    bash "$REPO_ROOT/sandbox/sandbox.sh" --no-build --helm-url "ftp://bad.example.com/helm.tar.gz"

  # ── US4: sandbox mounts the skills directory and skills.local/ ───────────
  info "US4: sandbox bind-mounts the skills directory and skills.local/"

  sandbox_assert_pass \
    "sandbox.sh accepts a SKILLS_DIR override" \
    grep -qF 'SKILLS_DIR="${SKILLS_DIR:-$REPO_ROOT/skills}"' "$REPO_ROOT/sandbox/sandbox.sh"

  sandbox_assert_pass \
    "sandbox.sh declares a read-only skills mount" \
    grep -qF 'DOCKER_VOLS+=("--volume" "$SKILLS_DIR:/workspace/skills:ro")' "$REPO_ROOT/sandbox/sandbox.sh"

  sandbox_assert_pass \
    "sandbox.sh declares a read-only skills.local/ mount" \
    grep -qF 'DOCKER_VOLS+=("--volume" "$REPO_ROOT/skills.local:/workspace/skills.local:ro")' "$REPO_ROOT/sandbox/sandbox.sh"

  # ── SC-006: zero-flags regression ─────────────────────────────────────────
  info "SC-006: regression — zero-flags path does not error on prepare_tool_binaries"
  warn "  Full regression tested manually via ./sandbox/sandbox.sh --no-build"

  echo ""
  info "Results: ${pass} passed, ${fail} failed"
  echo ""
  if [[ $fail -gt 0 ]]; then
    error "One or more smoke tests FAILED."
    exit 1
  fi
}

# ── 主逻辑 ────────────────────────────────────────────────────────────────────
cd "$REPO_ROOT"

echo ""
info "工作流: $(basename "$WORKFLOW_FILE")"
info "模式:   $MODE${JOB_ID:+ (job: $JOB_ID)}"
echo ""

case "$MODE" in
  validate)      run_validate ;;
  list)          run_list ;;
  sandbox-smoke) run_sandbox_smoke ;;
  run)
    if [[ -z "$JOB_ID" ]]; then
      error "运行模式需要指定 --job <job-id>，或使用 --build / --publish"
      exit 1
    fi
    run_job
    ;;
  *)
    error "未知模式: $MODE"
    exit 1
    ;;
esac
