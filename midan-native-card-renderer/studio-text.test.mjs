import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {renderStudioText} from './studio-text.mjs';
test('Studio Arabic original text-only design renders 4:5 image using pinned Cairo',async()=>{
 const input={text:'وزارة الخارجية: بحث سبل تعزيز التعاون الثنائي بين البلدين، والعمل على دعم الاستقرار الإقليمي.',priority:'urgent'};
 const a=await renderStudioText(input);
 const m=await sharp(a.bytes).metadata();
 assert.equal(m.format,'png');assert.equal(m.width,1200);assert.equal(m.height,1500);
 assert.ok(a.fontPx>=27);assert.match(a.sha256,/^[a-f0-9]{64}$/);
 const stats=await sharp(a.bytes).stats();assert.ok(stats.channels.some(c=>c.stdev>10));
 const b=await renderStudioText({...input,priority:'normal'});assert.notEqual(a.sha256,b.sha256);
});
test('Reject empty and excessive content without truncation',async()=>{
 await assert.rejects(renderStudioText({text:'',priority:'normal'}),/studio_input/);
 await assert.rejects(renderStudioText({text:'س'.repeat(5001),priority:'normal'}),/studio_input/);
});
