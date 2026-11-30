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
