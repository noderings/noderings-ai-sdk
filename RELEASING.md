# Releasing @noderings/ai-sdk

How a release gets from this repository to [npm](https://www.npmjs.com/package/@noderings/ai-sdk).
Part 1 is done once; part 2 is every release.

Publishing uses **npm trusted publishing**: the `release` workflow proves to npm that it runs in
this repository, npm accepts the upload without a stored token, and every version gets a signed
**provenance** statement linking it to the exact commit and workflow run.

One catch: npm sets up trusted publishing on a package's settings page, so the package has to
exist first. The very first version (0.1.0) is therefore published once with a short-lived token
by a one-off `first-publish` workflow (Part 1, step 5, done on 2026-11-29 and since removed);
every later version goes through `release.yml` with no token (step 6).

## Part 1: one-time setup

Steps 1-4 need an owner of the `noderings` GitHub organization; steps 5-6 need an npm account
that is an owner of the `noderings` npm organization (the `@noderings` scope).

### 1. Make the repository public

**npm rejects provenance from private repositories.** The npm page also links to the repository
and its README. **Settings → General → Danger Zone → Change visibility → Make public.** The
repository holds no secrets; `api/openapi.json` is the public file served at
`https://api.noderings.com/v1/openapi.json`.

### 2. Create the `noderings` environment

Both publish workflows run in this environment. The name must equal the Environment field of
the npm trusted publisher (`noderings`).

**Settings → Environments → New environment** → name `noderings` → **Configure environment**:

- **Required reviewers:** add the release owners. Each publish waits for approval in Actions.
- **Deployment branches and tags:** **Selected branches and tags** → add a **Tag** rule `v*`.

### 3. Rulesets, release bot and secrets

- **Branch ruleset on `main`:** require a pull request; require the status checks
  `Test (Node.js 22)`, `Test (Node.js 24)`, `Lint, types and package`, `Edge runtime` and
  `Example (Next.js)`; block force pushes; admin role in the bypass list.
- **Tag ruleset on `v*`:** restrict creations, updates and deletions; bypass for the admin role
  and the release bot GitHub App (it creates the tags).
- **Settings → Secrets and variables → Actions:**

  | Kind | Name | Used by |
  |---|---|---|
  | Variable | `RELEASE_BOT_APP_ID` (or `RELEASE_BOT_CLIENT_ID`) | `release-please` (opens release PRs and pushes tags that start other workflows) |
  | Secret | `RELEASE_BOT_PRIVATE_KEY` | `release-please` |
  | Secret | `NODERINGS_TOKEN` | `live` (nightly tests; skipped without it). A service account with SSH keys and DNS zones/records (create, read, delete), read on organization, marketplace and metadata; for the billed run also virtual machines and snapshots. |
  | Variable | `NODERINGS_TEST_PLAN_ID`, `NODERINGS_TEST_REGION_ID` | `live`, billed run only: a usage-billed (hourly) plan and its region |

  Without the release bot, `release-please` skips itself with a warning.

### 4. Topics

`ai-sdk`, `vercel-ai-sdk`, `ai-agents`, `llm-tools`, `nextjs`, `noderings`, `vps`, `typescript`.

### 5. First release only: 0.1.0 with a short-lived npm token

Done: 0.1.0 was published this way on 2026-11-29, the `NPM_TOKEN` secret was deleted and
`first-publish.yml` was removed. Kept for reference.

1. Sign in at <https://www.npmjs.com> with an account that has two-factor authentication on and
   owns the `noderings` npm organization.
2. Avatar → **Access Tokens → Generate New Token → Granular Access Token**:
   - **Token name:** `noderings-ai-sdk first release`
   - **Expiration:** the shortest offered (1 day)
   - **Packages and scopes:** **Read and write**, scope `@noderings` (or **All packages**; the
     package does not exist yet, so it cannot be selected by name)
   - Tick **Bypass two-factor authentication**: CI cannot answer a 2FA prompt.
3. Copy the token (npm shows it once) and store it **only** as the repository secret `NPM_TOKEN`.
4. Merge the `chore: release 0.1.0` pull request. release-please pushes tag `v0.1.0` and a draft
   GitHub release. The tag starts `release.yml`, which sees that the package is not on npm yet
   and skips publishing with a warning; that is expected.
5. **Actions → first-publish → Run workflow**, tag `v0.1.0`, and approve the `noderings`
   deployment. It tests, checks the tag against `package.json`, builds, publishes 0.1.0 with
   provenance and publishes the GitHub release.

**Alternative without a CI token:** an npm org owner publishes 0.1.0 by hand from a clean
checkout of the tag (`git checkout v0.1.0 && npm ci && npm run build && npm publish --access
public`). That version then has no provenance; later ones do.

### 6. Right after the first release: switch to trusted publishing

Do this within two days: an unused trusted publisher configuration expires.

1. <https://www.npmjs.com/package/@noderings/ai-sdk> → **Settings → Trusted Publisher → GitHub
   Actions**, fill in exactly:

   | Field | Value |
   |---|---|
   | Organization or user | `noderings` |
   | Repository | `noderings-ai-sdk` |
   | Workflow filename | `release.yml` |
   | Environment name | `noderings` |

   Tick **Allow npm publish** (new configurations default to stage-only).
2. **Publishing access:** **Require two-factor authentication and disallow tokens**.
3. Delete the `NPM_TOKEN` secret on GitHub and revoke the token on npm.
4. Delete `.github/workflows/first-publish.yml` in a pull request (`ci: remove the first-publish workflow`).
5. Give the NodeRings npm organization's maintainers access so the package never depends on one
   account.
6. Validate with a patch release (0.1.1) through Part 2: the npm page must show the provenance
   badge and the GitHub release must exist.

## Part 2: every release

1. Merge pull requests with [Conventional Commits](https://www.conventionalcommits.org/) titles
   (`feat:`, `fix:`, ...). release-please keeps one open pull request, `chore: release X.Y.Z`,
   that bumps `package.json`, `src/version.ts` (sent in the User-Agent) and `CHANGELOG.md`.
   While the version is 0.x, `feat` bumps the minor version and `fix` the patch version.
2. Wait for CI on the release pull request, then merge it. release-please pushes the `vX.Y.Z`
   tag and a draft GitHub release.
3. The tag starts `release.yml`. **Actions → release → Review deployments → noderings →
   Approve and deploy.** It tests, checks that the tag equals `v` + the `package.json` version,
   builds, publishes with provenance (OIDC, no token) and publishes the GitHub release.
4. Check it:

   ```sh
   npm view @noderings/ai-sdk version
   mkdir /tmp/nr-ai && cd /tmp/nr-ai && npm init -y >/dev/null && npm install @noderings/ai-sdk ai zod noderings
   node -e "import('@noderings/ai-sdk').then(m => console.log(Object.keys(m.nodeRingsTools()).length))"  # 12
   ```

If a publish failed after the tag was created, fix the cause and run **Actions → release → Run
workflow** with the same tag.
