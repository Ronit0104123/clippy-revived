# Releasing

| When                 | What runs                                            |
| -------------------- | ---------------------------------------------------- |
| Pull request         | Format, lint, types, tests, builds, dependency audit |
| Push to `main`       | The same checks                                      |
| Manual deploy button | The same checks, then the proxy goes to Cloudflare   |
| Push a `v1.2.3` tag  | The same checks, then the extension zip is built     |

## One-time setup

1. Create a Cloudflare API token with the **Edit Cloudflare Workers** template.
2. In GitHub, open **Settings → Secrets and variables → Actions**. Add the repository
   secret `CLOUDFLARE_API_TOKEN` and the repository variable `CLOUDFLARE_ACCOUNT_ID`.
3. Run **Actions → Deploy proxy → Run workflow** on `main`. This creates the worker.
4. Give the worker its secrets. They stay in Cloudflare, not in GitHub:

   ```bash
   cd proxy
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put ALLOWED_EXTENSION_IDS   # the extension's ID
   ```

   Until `ALLOWED_EXTENSION_IDS` is set, the deployed proxy refuses every hint. Put your
   extension's ID there (from `chrome://extensions`); separate several IDs with commas.
   The Chrome Web Store gives the extension a different ID, so add that one after you upload it.

5. Add the repository variable `PROXY_URL`: the worker's `https://…workers.dev` address,
   with no slash at the end. Later deploys then check that the live proxy works.

Recommended: protect `main` so the CI check must pass before a merge.

## Spending limits

A script can copy the extension's ID, so the ID list alone can't protect the AI bill. The proxy
also stops making paid calls after a set number per UTC day: 1000 in total and 200 from one
network. Change `DAILY_LIMIT` and `DAILY_LIMIT_PER_IP` in `proxy/wrangler.toml`, then deploy.
`DAILY_LIMIT = "0"` turns hints off. Someone who fakes the ID could still use up that day's
hints, but can't raise the bill past the limit. Set a spending limit in your AI account as well.

## Release the extension

1. Change `version` in `extension/package.json` and merge it to `main`.
2. Tag that commit, for example `git tag v1.0.1 && git push origin v1.0.1`.
3. Download the zip from the workflow run, unzip it once if GitHub wrapped it, and upload
   the `clippy-revived-….zip` file to the Chrome Web Store.

## Undo a bad proxy deploy

```bash
cd proxy && npx wrangler rollback
```

A failed live check marks the run as failed. It does not roll back by itself.
