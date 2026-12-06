# Midan Studio 1.3.0
Independent Android project. Five aspect ratios and five optional badges. Curated public-domain Wikimedia photographs fetched on demand and cached; named personal library stored on the device. Government entries without verified photos are explicitly empty and can be populated by the user. Existing optional Gemini editor retained. No signing secrets included.

1.3.1: explicit local library editor; manual image may be used once or saved with name, category, aliases, rights/source and optional archive label. Rename, replace, delete, confirm duplicates and preserve old records on storage failure. Existing library storage remains compatible.

1.4.0: country/organisation filters, thumbnail search, 148 curated Arabic names, exact Wikidata P18 identity and Commons license validation, offline bundled images when available and persistent native on-demand image cache. No invented photos. No current office titles inferred. Existing user library retained and country tagging added.

Priority refresh preserves existing verified assets, requests a small named batch, and stops on HTTP 429; device resolver has a rate-limit cooldown.

1.4.1: separate local photo files and thumbnails, atomic metadata index, migrate the old JSON library without deleting backup, no 100-image cap. Preserve previous bundled portraits and extend with paced Wikidata/Commons requests; stop on HTTP 429.

1.4.2: preserve earlier assets, inspect alternative P18 images and report missing records; paced requests stop at HTTP 429. Add Android instrumentation regression test for legacy migration, >100 photos, valid JPEG, failed writes and deletion. No production signing material in CI.

1.4.3: retain licensed public-figure portraits that carry explicit personality-rights notices for editorial use; preserve notice and attribution, reject unknown restrictions and unsuitable copyright licenses, log specific causes for missing images. Previous native storage test passed on Android 14.

Support explicit attribution-only licenses and the documented OGL, GODL-India, Oman OGL, European Parliament and regional CC BY/SA licenses when attribution and source/license link are available; normalize Commons redirects and try limited direct metadata lookups. Do not retry on HTTP 429.

1.4.4: preserve all 70 earlier portraits; validate and normalize Commons image and source URLs, retain exact canonical file page attribution, use original image only when thumbnail cannot be retrieved, enforce size and host limits and stop on rate limit. Report missing URL fields separately.

1.4.5: targeted final portrait recovery using exact individually researched Commons files. Preserve 142 previously bundled portraits. Missing records remain explicitly unillustrated; no fabricated image or identity.

1.5.0: uniform zoom 50–300%, contain default, opt-in cover, no archive banner, separate gallery with per-person multiple manual images. Legacy photos retained separately and never used by default. New candidate gate verifies source/license, real pixel dimensions, blur heuristic and face framing (no identity recognition). Bounded source retrieval; no claim of five images per person until actual count and review. User can add images manually.

1.5.1: review and isolate five repetitive shots from the first batch; recover original file versions, exact-name source lookup, round-robin prioritization of uncovered names, exclude non-photographic media and distant faces, reject similar-image and same-event candidates, retain low-quality legacy as marked thumbnails only. No identity recognition or guarantees; candidates retain source and license for editorial review.

1.6.0: independent quote and two-photo official editorial templates, shared local PNG/share pipeline, separate zoom/pan, swap, heading, speaker, role, five ratios and social footer. Own brand, not official government branding. Preserve catalog and demote five repetitive images; fixed syntax of the separate high-quality image collection program. Additional collection remains independent of release.

1.6.1: large bounded source-based catalog expansion; batched recovery of attributed originals, round-robin exact-name searches, high-resolution/blur/framing and duplicate checks, stop on HTTP 429 or time budget, preserve previous image bytes and templates. New auto-screened candidates explicitly require editorial identity/source review.

1.6.2: visual redesign based on user feedback; large adaptive pictures, separated decorative blur, compact quote/statement paper panels, enlarged branding and footer, reset inherited zoom when changing templates, independent controls. Recover latest completed catalog without restarting retrieval. Browser portrait/landscape geometry regression tests.

1.6.3: second visual refinement after inspecting generated previews; fill vertical space with larger picture frames and proportionate text, blend portrait edges, test with actual bundled source photos and clearly marked non-news copy.

1.6.4: merge completed 1.6.1 expanded catalog (61 screened photos, 58 people) with tested 1.6.3 visual renderer. Build fails rather than falling back to an older catalog. Actual-photo preview restores both social switches after toggle tests. No new retrieval in this build.

1.6.5: resume the 61-photo high-resolution catalog; retain all previous files, persist definitive quality rejection ledger, prioritize uncovered people, search exact Arabic/English names and explicit transliterations, rotate contexts and search result pages, cap attempts per person per pass. Single-person formal/general framing, no relaxation of resolution/sharpness requirements. No identity guarantee; source-linked review candidates. Preserve all corrected templates.

Targeted source preparation: 16 exact Commons file candidates for Syrian public figures, including caption/category-linked photographs with generic filenames. This preparation commit intentionally does not trigger a duplicate release while the 1.6.5 batch is running. Candidates require source metadata, license and existing image-quality checks before inclusion. Rebase next retrieval on the completed 1.6.5 artifact.

Institution preparation: independent exact-source photo catalog job; 23 new named public institutions/governorates, dated licensed high-resolution photos where available, no placeholder images for missing records. Generalize gallery to all named entities with multiple local photos, separate category identity, native b-series assets. Merge artifact into next release only after successful verification. No change to current signed APK.

1.6.6: independent circular/square portrait frames with 50–100% frame size (92% default), separate photo zoom/pan, editable labels populated from exact library names, phone toggle draws vector handset only with two images. Names and controls follow image swaps; manual uploads clear names. Merge completed 1.6.5 and institution catalogs; test actual canvas pixel changes for shape/size/phone and previous templates.

1.6.7: Remove Gemini/cloud rewrite UI, credentials, networking and native bridge completely. Keep local rule-based spell correction and copy; internet permission remains for on-demand library images. Separate expansion workflow restores current 114 screened photos, attempts up to 300 new candidates under source rate limits, prioritizes complete five-image groups and Syria, searches exact source titles/descriptions and canonical Commons categories, retains evidence and review-required marker. No claim that automated checks prove the depicted identity.

Editorial audit: independent read-only audit of current actual 1.6.7 photos, full-name source metadata checks and exact source license checks, duplicate/near-duplicate screening, explicit per-person deficits. Source evidence does not establish facial identity or editorial appropriateness; all uncertain records remain for review. Does not rebuild the APK or interfere with the expansion job.

Editorial review ledger for the 1.6.7 baseline: 21 specific photo IDs reviewed for composition, source-role conflict, obsolete context and duplicate event. Preserve bytes, demote weak images, quarantine two source-ambiguous entries; three transliteration/source-name variants retained as textual evidence only. Apply to next merged catalog, not to the existing signed release.

Quarantine enforcement: exclude source-ambiguous entries from all gallery/thumbnail selections and block direct selection. Preserve files for audit. Show screened count out of five separately from manually added photos. No release triggered until the expansion artifact is complete.

1.6.8: bundle six licensed Arabic font weights (Vazirmatn, Noto Sans Arabic, Amiri); typography controls across three layouts; body/title/name/source sizes, weight, leading, alignment, strict size mode and rendered pixel readout. Source drawn in both special templates. Recover 188 screened portrait catalog, apply 21 editorial demotions, hide quarantined images, keep institutions. Browser pixel-change regression tests. Cloud rewriting stays removed.

Next catalog pass: reviewed 74 new thumbnails and their existing source captions; ledger v2 demotes 26 more images (7 quarantined for source conflicts/nonportrait, 19 visual/context/event), preserves bytes. New expansion starts from 1.6.8; exclude previously rejected/legacy sources, conservative caption-presence and nonportrait filters, prioritize recent photos (2020 onward where known), reject identical long event captions. Source metadata still requires editorial verification. No change to signed 1.6.8 or its typography. Separate expansion avoids a duplicate APK build.

Next expansion preparation: structured Commons P180 search by validated human QID, verify exact MediaInfo statements, retain license/quality/presence filters and review-required status. Restore latest expansion artifact directly, preserve assets, correct release recovery for nine quarantines. This prep does not launch a second retrieval job while the existing one is active. Tests exercise exact metadata matching, deprecated statements, non-depicts properties and numeric QIDs. Structured metadata is not face recognition or proof of identity.

Structured metadata validation: handle Commons' empty array statements and malformed/unknown snaks; eight regression cases. Persist validated canonical person mappings keyed by unchanged source title and completed group search ledger in future structured catalog reports, leaving incomplete searches retryable. Separate lightweight test job does not duplicate image retrieval or build APK.

1.6.9: merge 53 new screened images from completed expansion, apply 14 further editorial decisions (3 source ambiguity quarantines, 11 visual/context/event demotions), update 20 contextual categories. Build reviewed library with existing typography and original application ID. Independently launch structured metadata expansion from same completed catalog, with EC event-series deduplication and same-name suffix check. All files preserved; no identity verification by facial appearance. 180 screened images after review, pending further source and editorial verification.
