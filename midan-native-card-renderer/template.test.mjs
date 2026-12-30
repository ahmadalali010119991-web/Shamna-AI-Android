import test from 'node:test';
import assert from 'node:assert/strict';
import {omitNamedSource} from './template.mjs';

test('hides the private channel source in both Telegram URL forms',()=>{
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/Private_Source99/123'}),true);
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/s/Private_Source99/123'}),true);
 assert.equal(omitNamedSource({sourceUrl:'https://t.me/private_source99/123/'}),true);
});

test('show only SANA, Anadolu and registered official agencies',()=>{
 for(const sourceUrl of ['https://t.me/AlEkhbariahSY/123','https://t.me/another_channel/123','http://t.me/Private_Source99/123','https://evil.example/Private_Source99/123','https://sana.sy.example.org/1','https://www.aljazeera.net/news/1','https://t.me/suhebb0/123','https://t.me/ISFMOISYcopy/1',''])assert.equal(omitNamedSource({sourceUrl}),true);
 for(const sourceUrl of ['https://sana.sy/news/1','https://www.aa.com.tr/ar/1','https://t.me/aa_arabic/88','https://t.me/s/ISFMOISY/1','https://t.me/SyrMOfh/123'])assert.equal(omitNamedSource({sourceUrl}),false);
});
