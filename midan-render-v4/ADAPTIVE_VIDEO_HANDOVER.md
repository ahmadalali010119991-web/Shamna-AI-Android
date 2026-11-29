# Midan adaptive video — staged 2026-11-29

Status: tested locally, not enabled in production. Tested compressor blob d84eae4494628b3a6114f08caa604c6c0d3c071a.
Run: node midan-render-v4/adaptive-video.test.cjs (Node 22, FFmpeg and ffprobe on PATH).

Synthetic 720p fixture: 59,654,147 bytes -> 3,900,064 bytes, 12.01 s, complete decoding successful. Additional tests: unchanged small MP4, lossless faststart remux, 480p adaptive, portrait, silent input, long-duration bitrate floor. These are not measurements of actual news footage.

Policy: no forced quality reduction of compatible small files, target 19,000,000 bytes rather than a hard ceiling, no audio watermark or added audio, existing visible graphics stay in frames. Original and output hashes are recorded separately. Unsupported additional tracks and non-square pixels are rejected rather than silently discarded or distorted. Temporary output must be deleted by the caller with dispose() after confirmed delivery.

Integration still required: authorized, pinned MTProto reader (exact message and document identity), bounded range download to temporary file, source/derivative verification, publisher contract update so a compressed derivative is not falsely labelled original_unmodified, verification of visual branding where required, deduplicated delivery and site/archive projection, native playback/share and manual edits/deletions. Do not remove existing publication gates until the complete integration has passed. The reader's sensitive encryption key and state key are provider-managed; never copy them to this repository. Vercel preview/production connection must be tested separately. No paid resources were provisioned.
