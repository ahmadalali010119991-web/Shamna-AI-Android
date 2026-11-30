# Local release center V8 — recovery index (2026-11-30)

This branch is a documentation-only recovery pointer for the independent, offline Python/SQLite prototype. It is not a Railway deployment, not a Cloudflare migration, and does not authorize distribution. No workflow or production resource was changed.

## Exact saved archive
- Owner's ChatGPT Library: /Release-Center-Recovery/release-center-local-v8.zip
- Archive size: 34352 bytes
- SHA-256: 76dc34226bb9e3935a79979e99ad356e1a78f49dd2d0eef60fb846cc1e420a37
- ZIP integrity test passed. The archive is saved in the owner's Library; GitHub stores this index, not the actual ZIP bytes.
- Extracted archive contains 17 files, including center.py, apk_audit.py, sdk_verify.py, reference_preflight.py, recovery.py, requirements.txt, README.md, eight test modules and test/preflight results. No APK files, passwords, tokens, database or signing keys included.
- Verification: unpack the archive locally, use Python with requirements.txt (cryptography==46.0.4), point APK_REFERENCE_DIR at locally available reference APKs, and run python -m unittest -q. Re-run on the exact archived source in the current environment: 76 tests completed successfully in 20.775 seconds; no failures or skips reported.
- Run the local prototype only on 127.0.0.1, as described in README.md. It has no production distribution endpoint. Recovery export/restore covers audit metadata only, not sessions, passwords or files.

## Source file fingerprints
center.py: 44d8780dc8d7e20cc1529113f9bfbd5d1653f30de3d0d3f4b66a7e2a687373ad
apk_audit.py: 22466fdac592d306171e6694b0a0ac8134849423fc1b08780ddeae4ca02f2109
sdk_verify.py: d1a01c3da107954e0192eeb0773867af6e460466bba596580a46cdc1723d74f4
reference_preflight.py: 062f50344a6d6695882e1cd60aa681b1c1c54544098150b60b78507ee91e9972
recovery.py: 89b3cb9761bd0a0bef230cdfac2e08550228a59b05b8bcbdf24433156f44b9aa
README.md: 9a981be7177903864991fca9a5d59dbc552e7dca05c91dd469faba8e56fe2d4a

## Owner decisions
Midan, Hasibat and Shamna QA are update-capable applications. Dallalna-3.apk is permanently fixed, not a native rebuild or an update channel. The owner personally supplies APKs. Do not upload or promote a reference as an update on the owner's behalf.

## Outstanding acceptance criteria
- Independent protected production dashboard is absent. Previous connector explicitly rejected deployment; no live deployment was attempted in this phase.
- Android SDK apksigner actual execution remains unverified; integration tests use mock output. No Midan APK available locally in this phase.
- Actual release storage/delivery, Telegram announcement, FCM and client integration, signed Android builds and device installation testing are not implemented in the local prototype.
- The previous Cloudflare-based source remains in independent-app-releases-v1-20261130. Its verified 32-test result and other details are documented in independent-app-releases/OWNER_ADMIN_HANDOVER.md. Do not confuse the two implementations.
- No changes to the existing production projects or fees incurred.

## V9 — actual official SDK parser compatibility
- Saved complete V9 local prototype archive in owner's Library: /Release-Center-Recovery/release-center-local-v9.zip (36771 bytes; SHA-256 28b3eb9670ffa22d907b80b5b47ec51f24d311ef93c908ca1f65822bc60dab8c; 19 entries, ZIP integrity checked). V8 preserved.
- Real GitHub Actions Android SDK Build Tools 37.0.0 (apksigner reports 0.9) exposed changed signer certificate output in runs 46405650713 and 46405755878. New sdk_output.py recognizes the observed single-signer V3.0 format and legacy numbered output, rejects ambiguous, mixed and unsupported formats; still requires independent matching v2 certificate and successful SDK exit code. Source at local-release-center-recovery/sdk_output.py, SHA-256 c3014d02ea333353373f6e05f99de65fc67c2c7daa091bc2316b1ae0bee1005f matches local archive.
- Actual successful SDK smoke test run 46406011834 job 141804417034, commit fff36548caab1210aa9ca8186c97b6f2d41160da; verified parser hash, real SDK verified v2/v3 on synthetic disposable fixture, rejected modified and unsigned fixtures. https://github.com/ahmadalali010119991-web/Shamna-AI-Android/actions/runs/46406011834 . No owner APK, credentials, signing keys or fixture APK uploaded or distributed.
- Local full suite: 87 tests in 20.649s, all passed. Real SDK test covers command and actual parser, not the full dashboard or owner APK official verification. Owner files remain v2-local checked only; Midan reference missing locally. No production authorization, deployment, distribution, FCM, Telegram, Android release or paid resource. Local archive remains loopback-only.

## V10 — real SDK verification of owner-provided references (2026-11-30)
- Public Ubuntu APT packages apksigner and libapksig-java version 35.0.2-1 downloaded in isolated GitHub Actions run 46406683663, job 141806751311, then transferred to the local workspace via the supported artifact download. Artifact SHA-256 860a373ff66b0ffdc2eb6870dee26d1080306fd40a13fa47e4ba42b91461a724 and both package digests matched the job logs before extraction. No owner APK or secrets uploaded; no system package installation. Source: https://github.com/ahmadalali010119991-web/Shamna-AI-Android/actions/runs/46406683663 .
- Actual local AOSP apksigner command with -Werr succeeded for the original Hasibat 1.8.26, Shamna QA 1.7 and immutable Dallalna-3.apk. All local v2 and official signer fingerprints agree; Shamna v3 also verified and Dallalna has two verified signers. Midan reference absent in current environment, hence overall preflight remains incomplete (exit 2). A corrupted test copy was rejected by the real verifier. Real authenticated HTTP audit verified Hasibat/Shamna SDK evidence and rejected existing versions as not newer; no publication route exists.
- Full suite with real SDK enabled: 90 tests, 90 passed, no skips/failures, 23.046 seconds. Actual reference report SHA-256 50a437f1289172fe72aa81ae87c0bbf14290850bbe4907e1fda2b71e7dfb7782. V10 archive saved to owner's Library /Release-Center-Recovery/release-center-local-v10.zip; 39549 bytes, SHA-256 1ccbe7588e6d84d9bd32cc6b4cb886281198559867a62112a55a037f51fd7395, 21 files, ZIP integrity checked. Includes sdk-provenance.json, actual preflight and test_sdk_live.py; does not include SDK binaries, APKs, keys or databases.
- No production release, Railway project, deployment, distribution, FCM or Telegram changes; prior explicitly rejected deployment has not been resolved. Prototype remains loopback-only, no publication authorization. Real SDK verification is complete for the three available references, not for Midan or future releases and not a device install test. No paid services enabled.

## V11 — all four reference APKs verified (2026-11-30)
- Restored the exact Midan-AlKhabar-v1.3.12-SIGNED.apk from the owner's Library. Local SHA-256 73cd5eaf7e7c570ac7430e07d8f67e7f6f9850cb5a8ecde9bdd9f101fa58be74, 3182918 bytes, matches documented reference. Actual local AOSP apksigner and independent v2 verification agree for all four references. Midan 1.3.12 code 16, Hasibat 1.8.26 code 39, Shamna QA 1.7 code 8, Dallalna fixed code 1. No APK uploaded, modified or re-signed.
- Full offline reference preflight exit 0: all_reference_checks_passed=true, publication_authorized=false. Report SHA-256 8d28dc2ecd5190a4c0327e448fd44bcbe0034daa19dccbce558481617fd92168.
- Full suite with real SDK: 92 tests in 24.226 seconds, all passed, no skips. Local authenticated audit tests cover all three update-capable current versions and reject them as not newer; no publication route. Dallalna fixed policy retained.
- V11 saved to owner's Library /Release-Center-Recovery/release-center-local-v11.zip; 40154 bytes, SHA-256 460b92948892c7e70dbc0f8f69f616712fc6be7bf31b107b861b353ac9216717, 21 files, ZIP integrity checked. No APKs, keys, SDK binaries or databases in archive. V10 preserved.
- Production remains incomplete: no Railway deployment, distribution storage, Telegram/FCM delivery, or client update install test. No production service changed or fees incurred. This is a local audit and recovery prototype, not a deployable production release center.

## V12 — private offline archive (2026-11-30)
- Added local_archive.py and ten tests; local CLI only, no HTTP access, activation, distribution or messaging. Validates exact reference or newer candidate identity, independent v2 and official SDK fingerprints before content-addressed storage. Private directories, atomic non-overwrite creation, idempotent duplicates, revalidation on inventory, corruption rejection, fixed Dallalna candidate refusal. No real future owner-signed candidate available. Not WORM storage; assumes trusted local parent directory; no total quota.
- Full suite with real local AOSP verifier: 102 tests passed in 27.721 seconds, no skips. All four actual owner reference APKs were archived and checked in temporary test directories, removed after tests. No APK uploaded to external services or included in source archive.
- V12 archive saved in owner's Library /Release-Center-Recovery/release-center-local-v12.zip, 45897 bytes, SHA-256 a3676ec85931525fcee3f9d809d64f22eab3e7649b988b4f6887f7fe9d3bd091, ZIP integrity checked. V11 preserved. No production service, deployment, distribution, client update, or fees. Earlier production acceptance gaps remain.

## V13 — authenticated local archive integration (2026-11-30)
- Integrated the V12 archive into the loopback-only dashboard as an optional private store. All archive routes require an authenticated local session; imports require exact local Origin. Retrieval re-verifies the same bytes before returning them. Dallalna candidate imports are refused, current versions are not newer, no public API or publishing route exists.
- Six new HTTP integration tests succeeded, covering byte-exact archive import and retrieval for all four original APKs using the real Android verifier, unauthorized access, incorrect Origin, duplicate imports, rejected references/candidates, corrupt storage, unavailable verifier and absence of publishing endpoints. All 108 discovered test IDs have recorded passing results across two runs; first run interrupted by tool timeout during SDK tests, second SDK subset completed 24/24. No skipped or failed test recorded. This is not a single completed full-suite run.
- V13 archive saved in owner's Library /Release-Center-Recovery/release-center-local-v13.zip, 49972 bytes, SHA-256 5bb5eb7b82cb5569db17a9c2e34545fd4a4a7ea3e03f71afa179aaa211564540, 26 files, ZIP integrity checked. V12 preserved. No APKs or credentials included. No future signed candidate tested; private archive assumes a trusted local filesystem and has no aggregate quota.
- No production deployment or distribution, Telegram/FCM integration or Android install test, and no existing service or billing changes. No Railway publication attempted; earlier tool safety rejection remains unresolved and does not establish a provider-level Railway error.

## V14 — authenticated offline release and notification preview
- Added release_preview.py and authenticated read-only /private-preview/{app}/{sha256} for reverified archived candidates. Generates draft metadata and Arabic Telegram/FCM notification preview only; no download URL, transport, destination, credentials, activation or sending. Rejects fixed Dallalna, references, invalid identities, stale version codes and corrupted storage. Positive candidate preview tests use mock metadata; no actual newer owner-signed candidate was tested.
- Ten new tests passed. All 118 discovered test IDs passed across two runs (87 completed before first timeout, 34 in second completed run, three overlapping). No recorded failures or skips; not a single completed full-suite run.
- Exact V14 ZIP saved in owner Library /Release-Center-Recovery/release-center-local-v14.zip, 55999 bytes, SHA-256 460ea58feaac40d7397a205fd4f5c5a6d35c95223a7bf79b9470f12de855a6e4, 31 files, ZIP integrity checked. V13 preserved. No production deployment, distribution, FCM/Telegram delivery, or device install test. No production resources or billing changed.

## V15 — real synthetic signed candidate end-to-end checks
- Added test_candidate_live.py. Disposable synthetic APKs with package org.example.offlinefixture are signed locally by real Android apksigner using temporary RSA test keys. In the isolated test process only, the Midan policy is replaced with the synthetic package and certificate, restored on cleanup; no owner's APK or production signing key changed. Actual verification, authenticated archive import, exact retrieval and notification preview succeeded; stale, tampered and differently signed candidates rejected. No publication authorization, transport, or public endpoint.
- 121 distinct discovered tests recorded passing across three runs: 56 completed before first run timeout, remaining 51 and 14 passed in completed runs. Verified distinct test IDs exactly match discovery. No failures or skips recorded; no single completed full-suite run. V14 runtime source unchanged. No newer owner-signed candidate or physical device installation tested.
- Exact V15 archive saved to owner Library /Release-Center-Recovery/release-center-local-v15.zip; 62945 bytes, SHA-256 8c5b7b06e9b63e1bbd61ea340efa363ac10cd1ba17ecbfe45bb51738e7aa5c53; 36 entries, ZIP integrity checked. V14 preserved. No production deployment, distribution, FCM or Telegram delivery or billing change. Previous deployment rejection remains unresolved, not evidence of Railway provider failure.
