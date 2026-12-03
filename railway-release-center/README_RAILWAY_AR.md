# مركز إدارة الإصدارات — خدمة Railway المستقلة (مرحلة تجهيز)

## التصميم المقترح — وظائف لم تُنفذ بعد
- خدمة FastAPI مستقلة، واجهة إدارة عربية، جلسات خاصة، حماية CSRF والتحقق من Origin وHTTPS، وتحديد محاولات تسجيل الدخول.
- فحص APK بواسطة Android `apksigner` الرسمي مع `-Werr`، ومقارنة شهادة التوقيع مع البصمة المثبتة لكل تطبيق، ومقارنة AndroidManifest مع `aapt dump badging`.
- تخزين خاص متوافق مع S3 عبر Railway Bucket. مفاتيح الملفات مبنية على SHA-256، والتحقق من الحجم والبصمة عند الرفع وإنشاء روابط مؤقتة للتنزيل.
- دورة منفصلة: رفع ← فحص ← اعتماد يدوي ← نشر يدوي. لا ينشر الرفع وحده أي تحديث.
- قاعدة SQLite على Volume خاص `/data` لحالة الجلسات والإصدارات وسجل إرسال الإشعارات. خدمة واحدة فقط، ونسخة واحدة؛ لا تستخدم أكثر من replica مع SQLite.
- مسارات API متوافقة مع الحقول التي تقرؤها حالياً تطبيقات Midan وShamna، وتضيف حقولاً متوافقة مع manifests حاسبة الليرة. دلّالنا يرجع `410 updates_disabled`، ويُتاح ملفه النهائي فقط بعد رفعه ومطابقته حرفياً.
- إرسال Telegram إلى قناة ميدان الخبر، وإرسال FCM HTTP v1 عند تهيئة topic معروف. لا توجد إعادة إرسال آلية عند النتيجة الملتبسة؛ تسجل `uncertain` لمنع التكرار.

## إعداد Railway — لا توجد موارد منشأة
1. أنشئ مشروعاً واحداً وخدمة Docker لهذه المجلد فقط.
2. اربط Volume واحداً عند `/data`.
3. أنشئ Bucket خاصاً، ثم ضع بيانات S3 في متغيرات الخدمة.
4. اضبط المتغيرات من `.env.example` في Secret Manager، ولا تضع أي قيمة سرية في GitHub أو المحادثة.
5. شغّل `python3 create_admin_hash.py` محلياً لإنتاج `ADMIN_PASSWORD_HASH` و`SESSION_SECRET`، ثم أدخل القيمتين مباشرة في أسرار Railway.
6. اضبط `APP_ORIGIN` على نطاق لوحة Railway المستقلة `https://<service>.up.railway.app`، واضبط `PUBLIC_BASE_URL` على نطاق بوابة العملاء الحالية `https://midan-al-khabar.vercel.app`.
7. يلزم إعداد proxy في Vercel يمرر `/api/release` و`/api/download` و`/api/apps` و`/files/managed/*` إلى خدمة Railway. فحص المشروع أظهر أن نطاق `midan-al-khabar.vercel.app` موجود، لكن إعداد المسارات الحالي لا يحتوي proxy للإصدارات بعد؛ لا تضف المسارات قبل معرفة نطاق خدمة Railway الفعلي.
8. أضف اعتماد Firebase كـJSON في `NEWS_FIREBASE_SERVICE_ACCOUNT`، والـtopic المعروف لميدان هو `midan_updates_all`. لا تُضف topics لحاسبة الليرة أو شامنا قبل التأكد من أن نسخ Android تشترك فيها فعلاً.
9. أضف `TELEGRAM_BOT_TOKEN` في أسرار الخدمة واحتفظ بـ`TELEGRAM_CHAT_ID=@maydan_alkhabar`.
10. افحص `/readyz`؛ يجب أن يعيد 200 قبل استخدام اللوحة. لا ترفع أي APK قبل ذلك.

## حدود الخطة المجانية — حسب وثائق Railway الحالية
- Free تكلفتها الاشتراكية 0 دولار، وتمنح 1 دولار رصيد موارد شهرياً؛ لا تتراكم الأرصدة.
- بعد فترة الخمول تنام الخدمات ثم تستيقظ عند الطلب؛ ليست خدمة دائمة التشغيل.
- مشروع واحد حتى 3 خدمات، Volume واحد بسعة 0.5 GB، وBucket واحد حتى 10 GB-month.
- الخدمات تنام بعد 5–10 دقائق من عدم وجود حركة صادرة وتستيقظ عند الطلب؛ لذلك الخطة المجانية ليست تشغيلًا دائمًا.
- الرصيد الشهري $1 يغطي CPU وRAM والخروج الشبكي وتخزين Volume. تخزين Bucket بسعر $0.015 لكل GB-month، ورفع الملف من الخدمة إلى Bucket يُحتسب خروجًا من الخدمة بسعر $0.05/GB؛ تنزيل المستخدمين من Bucket عبر الرابط الموقّع لا يستهلك خروج الخدمة.
- إذا نفد الرصيد تتوقف الخدمة، ويتوقف الوصول إلى ملفات Bucket حتى تجدد الدورة؛ الملفات لا تُحذف. لا يوجد custom domain في الخطة المجانية؛ نطاق `up.railway.app` هو رابط اللوحة المستقل.
- لم أنشئ مشروعاً أو خدمة أو Bucket، ولم أفعّل خطة مدفوعة. راجع: https://docs.railway.com/pricing/free-plan وhttps://docs.railway.com/storage-buckets/billing .

## عقود العملاء وحدود الربط
- Midan الحالي يطلب `/api/release?app=midan-alkhabar` من نطاق موقع الأخبار. واجهة الخدمة تعيد رابط تنزيل `/api/download?app=midan-alkhabar`؛ لا يعمل ذلك حتى تُضاف قواعد Vercel proxy.
- Shamna QA source now points to `https://midan-al-khabar.vercel.app` instead of Cloudflare, and the builder has a fail-closed guard. لكن APK المثبت لم يُبنَ من هذه الشيفرة بعد؛ يلزم بناء وتوقيع بمفتاح QA الأصلي بعد تفعيل proxy.
- Hasibat policy confirms the installed app trusts the Vercel path `/api/download?app=hasibat`; API returns `apkSha256`, `apkSize`, `required=false`, `requiresUninstall=false`, `url` and `message`. However, Hasibat currently discovers releases via Dallalna Supabase `app_downloads` and GitHub fallback, so proxy routing/manifest publication must be integrated and tested against its actual client.
- دلّالنا لا يُحدّث إطلاقاً. لا يعاد بناؤه ولا توقيعه.

## حالة هذه الحزمة
- هذا الملف وثيقة تصميم فقط؛ لا يتضمن فرع Railway خدمة FastAPI المنفذة أو Dockerfile أو تكامل S3/FCM/Telegram. لا يجوز استخدامه كدليل على اكتمال تلك الوظائف. لم يتم نشرها على Railway، ولم يتم ربط أي Secret أو Bucket، ولم يُرسل Telegram أو FCM، ولم تُعتمد أي نسخة APK حقيقية للنشر.
- المراجع المرجعية المثبتة: Midan 1.3.12/code16، Hasibat 1.8.26/code39، Shamna QA 1.7/code8، ودلّالنا Dallalna-3.apk النهائي.
- نجاح اختبارات محلية أو CI لا يعني تشغيل الخدمة أو وصول الإشعارات أو نجاح تثبيت تحديث على جهاز حقيقي.
## تحديث الحالة — 2026-12-03
النسخة المحلية V16 محفوظة في مكتبة المالك `/Release-Center-Recovery/release-center-local-v16.zip`. نجحت 128 حالة اختبار محلية، منها قيود سعة الأرشيف ومنع تضارب رقم البناء. لم يُنشأ مشروع Railway ولم يجر نشر أو إرسال إشعارات. هذه الوثيقة تصف تصميمًا مقترحًا وليس خدمة جاهزة للتشغيل.
