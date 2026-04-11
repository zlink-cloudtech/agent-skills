# sandbox/certs.d — Registry Mirror Configuration

Place containerd `hosts.toml` files here to configure registry mirrors for the
kind cluster. The entire `certs.d/` directory is mounted read-only into every
kind node at `/etc/containerd/certs.d/`.

Changes take effect immediately — no containerd restart required.

## Directory Layout

```
certs.d/
├── README.md               ← this file (tracked by git)
├── docker.io/              ← mirror config for Docker Hub
│   └── hosts.toml
├── ghcr.io/                ← mirror config for GitHub Container Registry
│   └── hosts.toml
├── myregistry.io:5000/     ← private registry (port in dir name)
│   ├── hosts.toml
│   └── ca.crt              ← optional CA cert (referenced from hosts.toml)
└── _default/               ← fallback for ALL registries
    └── hosts.toml
```

## Examples

### Docker Hub mirror (e.g. China network)

`certs.d/docker.io/hosts.toml`:

```toml
server = "https://registry-1.docker.io"

[host."https://mirror.example.com"]
  capabilities = ["pull", "resolve"]
```

### Global default mirror for all registries

`certs.d/_default/hosts.toml`:

```toml
[host."https://registry.example.com"]
  capabilities = ["pull", "resolve"]
```

### Private registry with custom CA

`certs.d/myregistry.io:5000/hosts.toml`:

```toml
server = "https://myregistry.io:5000"

[host."https://myregistry.io:5000"]
  capabilities = ["pull", "resolve", "push"]
  ca = "ca.crt"
```

### Skip TLS verification (dev only)

`certs.d/myregistry.io:5000/hosts.toml`:

```toml
[host."http://myregistry.io:5000"]
  capabilities = ["pull", "resolve", "push"]
  skip_verify = true
```

## hosts.toml Fields Reference

| Field | Description |
|-------|-------------|
| `server` | Default upstream registry URL (omit to use the namespace itself) |
| `[host."<url>"]` | Mirror/host entry |
| `capabilities` | `["pull"]`, `["pull", "resolve"]`, `["pull", "resolve", "push"]` |
| `ca` | Path to CA cert (absolute or relative to hosts.toml) |
| `client` | Client cert path, array, or `[[cert, key]]` pairs |
| `skip_verify` | `true` to skip TLS verification (default: `false`) |
| `override_path` | `true` if the host URL includes the full API path |
| `dial_timeout` | Connection timeout, e.g. `"3s"` (default: `"30s"`) |

## Reference

- [containerd registry host configuration](https://github.com/containerd/containerd/blob/main/docs/hosts.md)
- [kind local registry guide](https://kind.sigs.k8s.io/docs/user/local-registry/)
