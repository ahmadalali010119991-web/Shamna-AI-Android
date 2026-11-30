# Owner release administration — deployment handover (2026-11-30)

## State
- Proposed private admin Worker: midan-release-admin. Source: owner-admin-worker.mjs.
- Cloudflare deployment connector rejected two attempts, including one without credentials. Worker was not created. Do not claim a public admin URL exists.
- No password value or verifier has been committed, and no password has been set in production.
- Publisher module owner-release-operations.mjs was deployed (version 01789240-820d-4c2a-8ff0-d92bbade2573). It provides internal-only APK inspection and Telegram send routes. Previous publisher version dc991508-d998-4f01-8bcc-1c243ffaed9c is the rollback point.
- Render reader commit 11ab46bcc5a03f48bad156216a968b674cfa4684 is live; previous deploy dep-dc6dmecipgvc73ckipc0 is the rollback point.
- Existing midan-app-releases catalog and archive release paths were not modified in this iteration.
- Unit-test workflow owner-release-admin-tests.yml has been committed; completion has not been verified.

## Deployment prerequisites
- Review source, execute unit tests and test deployed password/session enforcement; use a SQLite-backed Durable Object (ReleaseCoordinator) and existing release KV.
- Configure PASSWORD_RECORD as a Worker secret, containing JSON salt and PBKDF2-SHA256 hash in lowercase hex (32-byte random salt; 100000 iterations; 32-byte derived key). Never commit the password or verifier. Rotate any password previously transmitted in chat before production use.
- Verify baseline package, APK signature and certificate for all apps. Dallalna has no independently confirmed signing pin; fail closed until it is established. Do not enroll an arbitrary candidate as a trust root.
- Verify actual APK inspection against Android aapt/apksigner, upload limit 20 MiB, HTTPS/session cookie, throttling, cross-origin rejection and access to all API routes. Test both successful and failing storage operations.
- Wire public release service to private service binding for approved metadata; serve only verified immutable APK bytes from KV. Keep fallback for existing known release URLs until integration checks succeed.
- Test Telegram send once with authorized real release. Reconcile ambiguous results before retry. Do not duplicate old release announcements during testing.
- Integrate each app's in-app release check/download/Android installer; FCM push topics and credentials must be audited separately. No notification delivery or on-device installation has been verified.
- Keep existing news and Telegram ingestion paths intact as recovery fallback. No paid plan enabled.
