# skills-registry

[![Helm](https://img.shields.io/badge/helm-v3-blue)](https://helm.sh)
[![License](https://img.shields.io/badge/license-MIT-green)](../../LICENSE)

A Helm chart for deploying the **Agent Skills Registry** — a REST API for storing, versioning, and serving agent skill packages on Kubernetes.

## Prerequisites

- Kubernetes ≥ 1.25
- Helm ≥ 3.10
- A writable `StorageClass` (for persistent skill storage)
- Gateway API CRDs installed when using the default `HTTPRoute` exposure

## Installation

```bash
# Minimal install — skills storage persisted on a 5 Gi PVC
helm install my-registry ./charts/skills-registry \
  --set auth.token=<your-secret-token>
```

> [!IMPORTANT]
> `auth.token` is required unless you supply `auth.existingSecret`. The token protects `POST /skills` (upload) and, when `config.publicRead=false`, all endpoints.

## Uninstall

```bash
helm uninstall my-registry
```

> [!NOTE]
> The PVC created by this chart is **not** deleted automatically on uninstall. Remove it manually if you no longer need the data:
> ```bash
> kubectl delete pvc my-registry-skills-registry-storage
> ```

---

## Configuration

All values can be overridden with `--set key=value` or a custom `values.yaml`.

### Image

| Parameter | Description | Default |
|-----------|-------------|---------|
| `image.repository` | Container image repository | `ghcr.io/zlink-cloudtech/skills-registry` |
| `image.tag` | Image tag (defaults to `appVersion`) | `""` |
| `image.pullPolicy` | Image pull policy | `IfNotPresent` |
| `imagePullSecrets` | Pull secrets for private registries | `[]` |

### Application

| Parameter | Description | Default |
|-----------|-------------|---------|
| `config.port` | HTTP port the server listens on | `3000` |
| `config.publicRead` | Allow unauthenticated `GET` requests | `"true"` |
| `config.storageDir` | Skill storage path inside the container | `/data/skills` |

### Authentication

| Parameter | Description | Default |
|-----------|-------------|---------|
| `auth.token` | Registry token — stored in a chart-managed Secret | `""` |
| `auth.existingSecret` | Name of an existing Secret to use instead | `""` |
| `auth.existingSecretKey` | Key name inside the existing Secret | `SKILLREG_TOKEN` |

To use an existing Secret:

```bash
kubectl create secret generic my-token \
  --from-literal=SKILLREG_TOKEN=<your-token>

helm install my-registry ./charts/skills-registry \
  --set auth.existingSecret=my-token
```

### Upstreams

Upstream synchronization is off by default. Enable it by passing the upstream list under
`upstreams.config`:

```yaml
upstreams:
  enabled: true
  intervalSeconds: 3600            # 0 = manual sync only
  timeoutMs: 30000
  existingSecret: my-upstream-tokens
  config:
    - id: company-github
      type: github
      repo: anthropics/skills
      ref: main
      path: skills
      tokenEnv: GITHUB_TOKEN
```

When enabled, the chart renders a ConfigMap named `<fullname>-upstreams`, mounts it
read-only at `/etc/skills-registry`, and sets
`SKILLREG_UPSTREAMS_CONFIG=/etc/skills-registry/upstreams.yaml` (the fixed file path
inside the pod). When `upstreams.enabled=false`, that environment variable is not set
and upstream synchronization is disabled.

Upstream credentials stay out of the ConfigMap: put the `tokenEnv` variables into a
Secret and reference it with `upstreams.existingSecret`. Every key in that Secret is
injected as an environment variable:

```bash
kubectl create secret generic my-upstream-tokens \
  --from-literal=GITHUB_TOKEN=<your-token>

helm upgrade --install my-registry ./charts/skills-registry \
  -f my-values.yaml
```

The `tokenEnv` name is arbitrary (it does not have to be `GITHUB_TOKEN`). Alternatively,
an inline `token` field can be set directly in an upstream entry; because
`upstreams.config` is rendered into a ConfigMap, prefer the Secret-backed `tokenEnv`.

If `intervalSeconds` is `0`, trigger a pull manually with the registry token:

```bash
curl -X POST -H "Authorization: Bearer $SKILLREG_TOKEN" \
  http://<registry-host>/upstreams/company-github/sync
curl -H "Authorization: Bearer $SKILLREG_TOKEN" http://<registry-host>/upstreams
```

Run one registry replica per persistent storage volume when synchronization is enabled;
each replica schedules its own pulls.

### Persistence

| Parameter | Description | Default |
|-----------|-------------|---------|
| `persistence.enabled` | Create a PVC for skill storage | `true` |
| `persistence.size` | PVC size | `5Gi` |
| `persistence.storageClass` | StorageClass name (empty = cluster default) | `""` |
| `persistence.accessMode` | PVC access mode | `ReadWriteOnce` |
| `persistence.existingClaim` | Reuse an existing PVC | `""` |

Disable persistence (ephemeral, data lost on pod restart):

```bash
--set persistence.enabled=false
```

### Service

| Parameter | Description | Default |
|-----------|-------------|---------|
| `service.type` | Service type (`ClusterIP`, `NodePort`, `LoadBalancer`) | `ClusterIP` |
| `service.port` | Service port | `80` |
| `service.nodePort` | NodePort number (only when `type=NodePort`) | `""` |

### HTTPRoute (default)

```bash
helm install my-registry ./charts/skills-registry \
  --set auth.token=<token> \
  --set "httproute.parentRefs[0].name=inference-gateway" \
  --set "httproute.parentRefs[0].namespace=gateway-system" \
  --set "httproute.hostnames[0]=skills.example.com"
```

| Parameter | Description | Default |
|-----------|-------------|---------|
| `httproute.enabled` | Enable Gateway API `HTTPRoute` | `true` |
| `httproute.annotations` | HTTPRoute annotations map | `{}` |
| `httproute.parentRefs` | Gateway parent references | `[]` |
| `httproute.hostnames` | Route hostnames | `["skills-registry.local"]` |
| `httproute.rules` | Route rules, matches, filters, and optional backend overrides | see `values.yaml` |

The chart defaults each rule's backend to the release Service, so most installs only need `parentRefs` and `hostnames`.

For method/path matching like your Gateway example, use a values file:

```yaml
httproute:
  parentRefs:
    - name: inference-gateway
      namespace: gateway-system
  hostnames:
    - skills.example.com
  rules:
    - matches:
        - method: GET
          path:
            type: Exact
            value: /skills
        - method: POST
          path:
            type: Exact
            value: /skills
```

### Ingress

```bash
helm install my-registry ./charts/skills-registry \
  --set auth.token=<token> \
  --set httproute.enabled=false \
  --set ingress.enabled=true \
  --set ingress.className=nginx \
  --set "ingress.hosts[0].host=skills.example.com" \
  --set "ingress.hosts[0].paths[0].path=/" \
  --set "ingress.hosts[0].paths[0].pathType=Prefix" \
  --set "ingress.tls[0].secretName=skills-tls" \
  --set "ingress.tls[0].hosts[0]=skills.example.com"
```

| Parameter | Description | Default |
|-----------|-------------|---------|
| `ingress.enabled` | Enable Ingress | `false` |
| `ingress.className` | IngressClass name | `""` |
| `ingress.annotations` | Ingress annotations map | `{}` |
| `ingress.hosts` | List of host/path rules | see `values.yaml` |
| `ingress.tls` | TLS configuration | `[]` |

### Resources & Scaling

```yaml
# values.yaml
resources:
  limits:
    cpu: 500m
    memory: 256Mi
  requests:
    cpu: 100m
    memory: 128Mi

autoscaling:
  enabled: true
  minReplicas: 1
  maxReplicas: 5
  targetCPUUtilizationPercentage: 80
```

### Other Parameters

| Parameter | Description | Default |
|-----------|-------------|---------|
| `replicaCount` | Number of pod replicas (ignored when HPA is enabled) | `1` |
| `serviceAccount.create` | Create a dedicated ServiceAccount | `true` |
| `nodeSelector` | Node selector constraints | `{}` |
| `tolerations` | Pod tolerations | `[]` |
| `affinity` | Pod affinity rules | `{}` |
| `extraEnv` | Additional environment variables | `[]` |

---

## Verify the Deployment

```bash
# Port-forward (ClusterIP default)
kubectl port-forward svc/my-registry-skills-registry 3000:80

# List skills
curl http://localhost:3000/skills

# Upload a skill (requires token)
curl -X POST http://localhost:3000/skills \
  -H "Authorization: Bearer <your-token>" \
  -F "skill=@skill.tgz"
```

---

## Configure skillkit CLI

After the registry is running, point the CLI at it:

```bash
skillkit config set-registry http://skills.example.com
skillkit config set-token <your-secret-token>
skillkit list
```

---

## Security Notes

- Pods run as non-root (UID 1000) with `allowPrivilegeEscalation: false` and all Linux capabilities dropped.
- `auth.token` is stored in a Kubernetes `Secret`, never in a ConfigMap.
- Set `config.publicRead=false` to require authentication on all endpoints.