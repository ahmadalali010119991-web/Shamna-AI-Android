import test from 'node:test';
import assert from 'node:assert/strict';
import {omitNamedSource} from './template.mjs';

test('hides the private channel source in both Telegram URL forms',()=>{
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/Private_Source99/123'}),true);
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/s/Private_Source99/123'}),true);
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/private_source99/123/'}),true);
});

test('keeps existing public source visibility rules unchanged',()=>{
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/AlEkhbariahSY/123'}),true);
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/another_channel/123'}),false);
 assert.equal(omitNamedSource({sourceUrl:'http://t.me/Private_Source99/123'}),false);
 assert.equal(omitNamedSource({sourceUrl:'https://evil.example/Private_Source99/123'}),false);
});
