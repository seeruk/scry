# Releasing Scry

How Scry and its API are versioned, built, checked, and published. Both are released automatically
from `main` by [`.github/workflows/release.yml`](../.github/workflows/release.yml) when a version
has no Git tag yet on GitHub.

## Versions

There are two separate versions:

| What | File | Tag | Where it's published |
| --- | --- | --- | --- |
| **Scry** (connectors and service) | `VERSION` | `v<version>` | GitHub Release, `ghcr.io/seeruk/scry` |
| **Scry API** (`dev.seeruk.scry:scry-api`) | `connector/api/VERSION` | `api-v<version>` | Maven Central, GitHub Release (`--latest=false`) |

Scry's connectors and service share a single version ([ADR 0020](adr/0020-the-connector-and-the-service-share-a-version.md)).
A connector's jar adds the Minecraft line it's built for, e.g. `scry-fabric-0.1.0+26.4.jar`. The
service and connector versions don't declare compatibility — the format versions checked on startup
do ([ADR 0005](adr/0005-one-repo-with-two-licences.md)).

The API keeps its own version so other mods only rebuild when the API changes
([ADR 0019](adr/0019-other-mods-use-an-api-of-its-own.md)). Because each connector embeds the API
jar, Scry can only be released when the API is not a `-SNAPSHOT`.

Between releases, versions carry a `-SNAPSHOT` suffix (e.g. `0.1.6-SNAPSHOT`) so builds from `main`
can't be mistaken for a release. CI runs `tools/check-version.sh` to fail if:

- `connector/` or `service/` changed since the current Scry version's tag, or
- `connector/api/` changed since the current API version's tag.

## Bumping versions

Use `tools/bump-version.sh`:

```bash
tools/bump-version.sh [--api] major|minor|patch|release
```

- `major`, `minor`, or `patch` moves the version to the next `-SNAPSHOT` of that kind without
  skipping versions (e.g. `minor` changes `0.1.3-SNAPSHOT` to `0.2.0-SNAPSHOT`, and leaves
  `0.2.0-SNAPSHOT` as it is). For Scry, it also inserts an `## Unreleased` section at the top of
  `CHANGELOG.md` if one isn't there yet.
- `release` drops `-SNAPSHOT`. For Scry, it also renames `## Unreleased` in `CHANGELOG.md` to
  `## <version>`, and fails if:
  - `CHANGELOG.md` has no unreleased changes (or still says `No changes yet.`), or
  - `connector/api/VERSION` is still a `-SNAPSHOT`.
- With `--api`, the script edits `connector/api/VERSION` only; the API has no changelog of its own.
- Moving past a non-`-SNAPSHOT` version is blocked until its release tag exists locally (wait for
  the release workflow to finish, then run `git fetch --tags`).

## Making a release

### Scry

1. Make sure `CHANGELOG.md` has the changes listed under `## Unreleased` (`### Upgrading`,
   `### Connector`, `### Service`).
2. If the API changed too, release it first or at the same time (see [API](#api) below).
3. Ensure `vcsVersion` is active in `connector/`:
   ```bash
   cd connector && ./gradlew "Reset active project"
   ```
4. Drop `-SNAPSHOT` and name the changelog section:
   ```bash
   tools/bump-version.sh release
   ```
5. Commit `VERSION` and `CHANGELOG.md` (and `connector/api/VERSION` if releasing the API too), and
   push to `main`.
6. The `Release` workflow builds, tests, pushes the container image, creates the tag and GitHub
   Release, and triggers a rebuild of `mods.seeruk.dev`.
7. After the release completes, fetch tags and start the next snapshot cycle:
   ```bash
   git fetch --tags
   tools/bump-version.sh patch   # or minor / major
   ```

### API

1. Run:
   ```bash
   tools/bump-version.sh --api release
   ```
2. Commit `connector/api/VERSION` and push to `main`.
3. The `Release` workflow builds `:api:build`, publishes to Maven Central, creates the
   `api-v<version>` GitHub Release with `SHA256SUMS`, `release-meta.json`, and an attestation, and
   triggers a `mods.seeruk.dev` rebuild if Scry isn't releasing in the same run.
4. Once released, fetch tags and bump to the next API snapshot if you plan to change the API:
   ```bash
   git fetch --tags
   tools/bump-version.sh --api patch   # or minor / major
   ```

> [!IMPORTANT]
> A version published to Maven Central cannot be changed or removed. If a mistake ships in an API
> release, fix it in the next version.

## What the release workflow does

[`.github/workflows/release.yml`](../.github/workflows/release.yml) runs with `concurrency` set so
only one release runs at a time (`cancel-in-progress: false`).

| Job | When it runs | What it does |
| --- | --- | --- |
| `plan` | Always | Checks `VERSION` and `connector/api/VERSION` against existing tags. On `push`, validates `tools/release-notes.sh`, `tools/check-version.sh`, and that the API isn't a `-SNAPSHOT`. |
| `connector` | Scry release or `workflow_dispatch` | Runs `./gradlew build releaseJars --continue` with Gradle caching disabled, checks jars with `tools/check-jars.sh`, and uploads `connector/build/release/*.jar`. |
| `service` | Scry release or `workflow_dispatch` | With Node and Go caches disabled, runs `npm ci`, `npm test`, `npm run check`, `npm run build` in `service/web/`, runs `go test -race ./...`, and packs `scryd` with `tools/build-scryd.sh`. |
| `api` | API release (on `push`) | Runs in the `maven-central` environment. Builds `:api:build`, skips publishing if the POM already exists on Maven Central, otherwise runs `:api:publishAndReleaseToMavenCentral`. Prepares `SHA256SUMS` and `release-meta.json` (`tools/api-release-meta.sh`), attests build provenance, creates `api-v<version>`, and dispatches `mods.seeruk.dev` if Scry isn't also releasing. |
| `image` | Scry release or `workflow_dispatch` | Builds the multi-platform (`linux/amd64`, `linux/arm64`) image from `service/Dockerfile` using the built Linux `scryd` binaries. On a Scry release, pushes `ghcr.io/seeruk/scry` tagged with `<version>`, `<major>.<minor>`, and `latest`, then attests build provenance and outputs the image digest. |
| `release` | Scry release (on `push`) | Generates `SHA256SUMS`, runs `scryd -formats`, writes `release-meta.json` (`tools/release-meta.sh`) including the container image digest, attests provenance for all files, creates `v<version>` with notes from `tools/release-notes.sh`, and dispatches `mods.seeruk.dev`. |

All release builds disable dependency caches so nothing from an earlier run can end up in a
release artifact.

### Dry runs

Starting the `Release` workflow manually (`workflow_dispatch`) builds the connectors, `scryd`
archives, and container image without creating tags, publishing to Maven Central, pushing the
image, or creating GitHub Releases. The built jars and archives are attached to the workflow run.

## Release artifacts

A Scry release (`v<version>`) publishes:

- Connector jars (`scry-fabric-<version>+<mc-line>.jar`)
- `scryd` archives (`scryd-<version>-<os>-<arch>.tar.gz` or `.zip` on Windows) for `linux`,
  `darwin`, and `windows` on `amd64` and `arm64`, each containing the binary, `LICENSE`, and
  `config.dist.yml`
- Container image `ghcr.io/seeruk/scry` (`linux/amd64`, `linux/arm64`) tagged `<version>`,
  `<major>.<minor>`, and `latest`
- `SHA256SUMS` and `release-meta.json`
- GitHub build provenance attestations for every file and the container image (see
  [Checking a release](../README.md#checking-a-release))

An API release (`api-v<version>`) publishes:

- `dev.seeruk.scry:scry-api:<version>` on Maven Central
- GitHub Release (`--latest=false`) containing `scry-api-<version>.jar`, `SHA256SUMS`,
  `release-meta.json`, and a build provenance attestation

## Secrets and environments

- **`maven-central` environment** (used by the `api` job):
  - `SIGNING_KEY` and `SIGNING_KEY_PASSWORD` — in-memory GPG key for signing Maven Central artifacts
  - `MAVEN_CENTRAL_USERNAME` and `MAVEN_CENTRAL_PASSWORD` — Maven Central publishing credentials
- **`DOCS_DISPATCH_TOKEN`** (optional repository secret): token used to trigger
  `seeruk/mods.seeruk.dev`'s `deploy.yml` workflow after a release. If unset, the workflow logs a
  warning and skips the trigger.

## Recovering from partial failures

Both the `api` and `release` jobs are safe to re-run:

- Maven Central publishing checks whether `scry-api-<version>.pom` already exists on
  `repo1.maven.org` before uploading.
- GitHub Release creation checks `gh release view "$tag"` before calling `gh release create`.
