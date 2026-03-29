# github-release Protocol Reference

The `github-release` protocol is the built-in default update-checker for the skillkit CLI.
It queries the GitHub Releases API for the latest release of the repository that hosts
the CLI.

## Configuration

| Config field   | Purpose                                      | Default |
|---------------|----------------------------------------------|---------|
| `updateProtocol` | Must be `"github-release"` (or omitted)    | `"github-release"` |
| `releaseToken`   | Bearer token for private repos              | `""` (public) |
| `checkUpdates`   | Set `false` to skip entirely                | `true` |

## API Endpoint

```
GET https://api.github.com/repos/{owner}/{repo}/releases/latest
Accept: application/vnd.github.v3+json
Authorization: Bearer <releaseToken>   # only when releaseToken is non-empty
```

## Response Format

```json
{
  "tag_name": "v1.2.3",
  ...
}
```

The plugin strips the `v` prefix and returns `"1.2.3"`.

## Error Handling

- Non-200 responses → returns `null`
- Network timeout (3s) → aborts via `AbortController`, returns `null`
- JSON parse error → caught, returns `null`

## Source Code

Implementation: `cli/src/lib/update-checker-plugin.ts` (search for `githubReleasePlugin`).
