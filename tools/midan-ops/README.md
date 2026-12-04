# Midan production publisher deployment

On 2026-12-04 a direct Worker upload installed a version with **zero bindings**.
Production was restored by promoting the preceding bound version; PostgreSQL then
confirmed new Telegram messages while D1 continued reporting its daily free-tier limit.

**Stage a version; do not use a direct script upload for the production publisher.**
When staging, retain all existing bindings and do not print their values. Use the
current version as the explicit expected ID and the staged one as the candidate.
On a management machine using an account-scoped Cloudflare Workers token:

```sh
node --test tools/midan-ops/safe-publisher-deploy.test.mjs
node tools/midan-ops/safe-publisher-deploy.mjs CANDIDATE EXPECTED_ACTIVE
node tools/midan-ops/safe-publisher-deploy.mjs CANDIDATE EXPECTED_ACTIVE --apply
```

The default check is read-only. The apply command verifies the staged binding set,
rechecks the active deployment immediately before promotion, and confirms the result.
It reports binding names, never values. Cloudflare does not offer an atomic
compare-and-set for this API, so releases still need a single deployment operator.
An intentional binding change needs its own reviewed procedure. This tool does not
intercept a dashboard deployment or a direct upload that bypasses it.
