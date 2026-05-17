FROM node:20-slim

# ── China mirror support ─────────────────────────────────────────────────────
# CN_MODE=true → replace Debian apt sources with TUNA mirror and set npm
# registry to npmmirror for significantly faster downloads inside China.
ARG CN_MODE=false
# Use HTTP (not HTTPS) for the TUNA mirror: node:20-slim has no ca-certificates
# pre-installed, so HTTPS would fail the very first apt-get update.  HTTP is
# acceptable here because apt verifies packages via GPG signatures, not TLS.
RUN if [ "$CN_MODE" = "true" ]; then \
      sed -i \
        -e 's|http://deb.debian.org/debian|http://mirrors.tuna.tsinghua.edu.cn/debian|g' \
        -e 's|http://security.debian.org/debian-security|http://mirrors.tuna.tsinghua.edu.cn/debian-security|g' \
        /etc/apt/sources.list 2>/dev/null || true; \
      find /etc/apt/sources.list.d -name '*.sources' -exec sed -i \
        -e 's|http://deb.debian.org/debian|http://mirrors.tuna.tsinghua.edu.cn/debian|g' \
        -e 's|http://security.debian.org/debian-security|http://mirrors.tuna.tsinghua.edu.cn/debian-security|g' \
        {} + 2>/dev/null || true; \
    fi

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       bash-completion \
       ca-certificates \
       curl \
       jq \
    && rm -rf /var/lib/apt/lists/*

# Install PowerShell (Microsoft package repository for Debian 12 / Bookworm)
RUN curl -sSL "https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb" -o /tmp/packages-microsoft-prod.deb \
    && dpkg -i /tmp/packages-microsoft-prod.deb \
    && rm /tmp/packages-microsoft-prod.deb \
    && apt-get update \
    && apt-get install -y --no-install-recommends powershell \
    && rm -rf /var/lib/apt/lists/*

# ── kubectl and helm (kind mode only) ──────────────────────────────────────
# KIND_MODE=true  → install kubectl + helm (required for --kind sandbox mode)
# KIND_MODE=false → skip installation entirely (default sandbox mode)
#
# sandbox.sh always writes __kubectl_local and __helm_local into the build context
# (as empty files when not overriding) so the COPY instructions never fail.
ARG KIND_MODE=false
ARG KUBECTL_URL=https://dl.k8s.io/release/v1.31.0/bin/linux/amd64/kubectl
ARG HELM_URL=https://get.helm.sh/helm-v3.17.0-linux-amd64.tar.gz
ARG KUBECTL_SUPPLIED=false
ARG HELM_SUPPLIED=false

COPY __kubectl_local /tmp/__kubectl_local
COPY __helm_local    /tmp/__helm_local

RUN if [ "$KIND_MODE" = "true" ]; then \
      if [ "$KUBECTL_SUPPLIED" = "true" ]; then \
        install -m 755 /tmp/__kubectl_local /usr/local/bin/kubectl; \
      else \
        curl -sSL "$KUBECTL_URL" -o /usr/local/bin/kubectl && chmod +x /usr/local/bin/kubectl; \
      fi && \
      if [ "$HELM_SUPPLIED" = "true" ]; then \
        install -m 755 /tmp/__helm_local /usr/local/bin/helm; \
      else \
        curl -sSL "$HELM_URL" | tar -xz --strip-components=1 -C /usr/local/bin linux-amd64/helm; \
      fi && \
      kubectl version --client && helm version; \
    fi \
    && rm -f /tmp/__kubectl_local /tmp/__helm_local

ARG TGZ_NAME
COPY ${TGZ_NAME} /tmp/skillkit.tgz
# Use npmmirror in China mode so npm install resolves dependencies faster.
RUN if [ "$CN_MODE" = "true" ]; then npm config set registry https://registry.npmmirror.com; fi
RUN npm install -g /tmp/skillkit.tgz && rm /tmp/skillkit.tgz

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /workspace

ENTRYPOINT ["/entrypoint.sh"]
