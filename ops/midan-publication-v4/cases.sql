with samples(a,b,want) as (values
('وزير الصحة: نعمل على افتتاح مشفى جديد في مدينة حلب مطلع الشهر المقبل','وزير الصحة: نعمل على افتتاح مشفى جديد في مدينة حمص مطلع الشهر المقبل',false),
('وزير الصحة: نعمل على افتتاح مشفى جديد في مدينة حلب مطلع الشهر المقبل','وزير الصحة: لا نعمل على افتتاح مشفى جديد في مدينة حلب مطلع الشهر المقبل',false),
('وزير الصحة: نعمل على افتتاح 3 مستشفيات جديدة في مدينة حلب مطلع الشهر المقبل','وزير الصحة: نعمل على افتتاح 4 مستشفيات جديدة في مدينة حلب مطلع الشهر المقبل',false),
('وزير الصحة: نعمل على افتتاح مشفى جديد في مدينة حلب مطلع الشهر المقبل','وزير الصحة: نسعى لتأمين الأدوية في مشافي المدينة مع بداية العام',false),
('اندلاع حريق في منطقة جبلية بسبب ارتفاع درجات الحرارة بريف دمشق الغربي','نشوب حريق في منطقة جبلية جراء ارتفاع درجات الحرارة بريف دمشق الغربي',true),
('رئيس الحكومة يبحث مع وزير الخارجية اليوم آليات التعاون في مجال الطاقة','رئيس الحكومة يبحث اليوم مع وزير الخارجية آليات التعاون في مجال الطاقة',true))
select array_agg(midan_dispatch.story_match_v4(a,'عنوان واحد',b,'عنوان واحد') is not distinct from want) checks,
(select array_agg(midan_dispatch.story_match_v4(x.approved_draft->>'fullText',x.approved_draft->>'title',y.approved_draft->>'fullText',y.approved_draft->>'title')) from (values(4467,4474),(4443,4449),(4434,4439),(4414,4417)) z(i,j) join midan_dispatch.jobs x on x.message_id=i join midan_dispatch.jobs y on y.message_id=j) real from samples;
;
select length(midan_dispatch.editorial_complete_clause_v3(repeat('افتتاح مدرسة جديدة في ريف حلب لخدمة الطلاب في المنطقة. ',12),'الخابور')->>'body') n,midan_dispatch.editorial_complete_clause_v3('وزير الصحة يعلن افتتاح مشفى جديد في...','الخابور') is null as fragment_rejected, (select count(*) from midan_facebook.regional_video_items_v1()) videos;
;
select x,midan_facebook.editorial_allowed_v2(jsonb_build_object('title',x,'fullText',x)) as ok from unnest(array['افتتاح مدرسة جديدة في حلب','إلغاء الدوام في المدارس بسبب الثلوج','مهرجان ثقافي في دمشق','حفل غنائي كبير في حلب','انطلاق منافسات الدوري السوري لكرة القدم','وزارة الثقافة تعلن افتتاح جامعة جديدة في دمشق','المنتخب السوري يفوز على نظيره القطري بهدفين','مسلسل جديد يعرض في رمضان','إصابة 10 أشخاص جراء تدافع خلال حفل غنائي في دمشق']) x;