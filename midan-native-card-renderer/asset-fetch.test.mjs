import test from 'node:test';
import assert from 'node:assert/strict';
import {ARCHIVE_ASSET_USER_AGENT,archiveAssetRequestOptions} from './asset-fetch.mjs';

test('archive asset requests use the app route allowed by the web gate',()=>{
 const options=archiveAssetRequestOptions();
 assert.equal(options.headers['user-agent'],ARCHIVE_ASSET_USER_AGENT);
 assert.equal(ARCHIVE_ASSET_USER_AGENT,'MidanAlKhabarApp/1.3.12');
 assert.equal(options.redirect,'error');
 assert.ok(options.signal instanceof AbortSignal);
});
