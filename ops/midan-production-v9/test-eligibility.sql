with t(s,body,k,expected) as (values
('isfmoisy','مشاهد من عمل الدوريات','video',true),
('syrianmoi','مشاهد من عمل الدوريات','video',false),
('sypresidency','أصدر الرئيس مرسوماً تشريعياً رقم 10 يقضي بمنح عفو عام في الجمهورية العربية السورية','text',true),
('syrmoff','بيان رسمي من وزارة المالية حول زيادة الرواتب والأجور للعاملين في الدولة','photo',true),
('symofe','تعلن وزارة الأوقاف أن غداً أول أيام عيد الفطر في الجمهورية العربية السورية','text',true),
('syrianmofaex1','بيان صادر عن وزارة الخارجية تدين فيه العدوان على الأراضي السورية','text',true),
('syrianmoi','استقبل وزير الداخلية وفداً من وزارة الصحة في اجتماع دوري لمناقشة خطة العمل','text',false),
('syrmoegov','تعلن وزارة التربية عن تعليق الدوام في المدارس بسبب السيول','text',true),
('syrmofh','بيان عن ورشة عمل للكوادر الصحية للوقاية من تفشي الأوبئة','text',false),
('syrmoff','بيان || تهنئة وزير المالية بمناسبة أول أيام عيد الفطر المبارك','text',false),
('sypresidency','استقبل السيد الرئيس وفداً دبلوماسياً في قصر الشعب اليوم','text',false),
('unknown','بيان صادر عن وزارة الخارجية تدين فيه العدوان على الأراضي السورية','text',false))
select array_agg(s) filter(where midan_dispatch.gov_admit_v9(s,body,k) is distinct from expected) failed,count(*) total from t;