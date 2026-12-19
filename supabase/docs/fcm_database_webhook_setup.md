# دليل إعداد Supabase Database Webhook لربط `owner_notifications` بـ FCM

> **تنبيه:** هذا الدليل للمراجعة والإعداد اليدوي فقط. لم يتم تطبيق أي Migration أو نشر أي Edge Function أو إضافة أي أسرار أو إنشاء Webhook تلقائيًا.

---

## 1. المتطلبات المسبقة قبل تفعيل الـ Webhook

يجب تنفيذ الخطوات التالية يدويًا بعد مراجعتها واعتمادها على مشروع **Supabase DEV (`upelseojppxdafoahudi`)**:

1. **مراجعة وتطبيق الـ Migrations بالترتيب:**
   - `supabase/migrations/20261219000500_grant_user_push_devices_service_role.sql`
   - `supabase/migrations/20261219000600_create_fcm_delivery_attempts.sql`
   - `supabase/migrations/20261219000700_create_fcm_notification_dispatches.sql`
2. **ضبط أسرار Edge Function في لوحة Supabase (Edge Functions → Secrets):**
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: محتوى ملف Service Account JSON من Firebase Console.
   - `FCM_INTERNAL_WEBHOOK_SECRET`: سر عشوائي عالي الإنتروبيا بطول **32 حرفًا أو أكثر** (الحد الأدنى الإلزامي داخل الدالة هو 16 حرفًا).
   - *(ملاحظة: `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY` يوفّرهما Supabase تلقائيًا داخل بيئة Edge Function.)*
   - **لا تضع أي سر في الكود أو المستودع أو تطبيق Android.**
3. **نشر Edge Function `send-fcm-notification`:**
   - الإعداد المحلي في `supabase/config.toml` يضبط `verify_jwt = false` لتمكين وصول Database Webhook دون JWT، مع بقاء الحماية الإلزامية داخل الدالة عبر `x-qreza-webhook-secret` فقط بمقارنة ثابتة الزمن.
   - مثال النشر اليدوي لاحقًا:
     ```bash
     supabase functions deploy send-fcm-notification --no-verify-jwt --project-ref upelseojppxdafoahudi
     ```
4. **مراجعة مصادر إنشاء `public.owner_notifications` في DEV (استعلام قراءة فقط):**
   - داخل مستودع `QR-Platform` لا توجد أي عمليات `INSERT` مباشرة في `owner_notifications`؛ الإدخال يحدث من جهة الخادم/قاعدة البيانات أو مشاريع خارجية مثل `QREZA-Visitor`.
   - يُنصح بتشغيل استعلام فحص قراءة فقط في SQL Editor للتأكد من كل الدوال والـ Triggers التي تُدرج في `owner_notifications`، وللتأكد من عدم وجود أي مسار موازٍ ينادي `send-fcm-notification` مباشرة:
     ```sql
     SELECT n.nspname AS schema_name, p.proname AS function_name
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE pg_get_functiondef(p.oid) ILIKE '%owner_notifications%'
       AND pg_get_functiondef(p.oid) ILIKE '%insert%';

     SELECT event_object_table, trigger_name, event_manipulation, action_statement
     FROM information_schema.triggers
     WHERE event_object_schema = 'public'
       AND event_object_table = 'owner_notifications';
     ```

---

## 2. إعداد Database Webhook من لوحة Supabase

**لا تُنشئ SQL Trigger يدويًا** — إعداد Database Webhook من لوحة Supabase يتولى إنشاء آلية التشغيل تلقائيًا (`pg_net`).

انتقل إلى: **Database → Webhooks → Create a new hook** واضبط القيم التالية:

| الحقل | القيمة |
| --- | --- |
| **Name** | `qreza_owner_notifications_to_fcm` |
| **Table** | `public.owner_notifications` |
| **Events** | `INSERT` **فقط** (لا تفعّل `UPDATE` أو `DELETE`) |
| **Type** | `Supabase Edge Function` (أو `HTTP Request` إذا اخترت إدخال الرابط يدويًا) |
| **Edge Function / URL** | `send-fcm-notification` — `https://upelseojppxdafoahudi.supabase.co/functions/v1/send-fcm-notification` |
| **Method** | `POST` |
| **HTTP Headers** | `Content-Type: application/json`<br>`x-qreza-webhook-secret: <نفس قيمة FCM_INTERNAL_WEBHOOK_SECRET>` |
| **Timeout** | `10000` مللي ثانية (مناسب لإرسال عدة أجهزة + مهلة الحجز `60` ثانية) |

### صيغة البيانات (Payload) التي يرسلها Supabase وتقبلها الدالة

يرسل Supabase Database Webhook تلقائيًا جسم JSON بالصيغة التالية:

```json
{
  "type": "INSERT",
  "table": "owner_notifications",
  "schema": "public",
  "record": {
    "id": "<uuid>",
    "owner_user_id": "<uuid>",
    "card_id": "<uuid|null>",
    "notification_type": "visitor_alert",
    "title": "...",
    "body": "..."
  },
  "old_record": null
}
```

- تقرأ الدالة `record.id` فقط كمعرّف، ثم تُعيد جلب الصف الموثوق مباشرةً من `public.owner_notifications` عبر `service_role` ولا تثق بأي نص مرسل داخل جسم Webhook.
- لا تُرسِل أي `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` في إعدادات Webhook؛ الدالة ترفضه وتقبل `x-qreza-webhook-secret` فقط.

---

## 3. اختبار وصول Webhook والتحقق من الاستجابة

1. **اختبار الرفض بدون السر (يجب أن يعود `401`):**
   ```bash
   curl -i -X POST \
     "https://upelseojppxdafoahudi.supabase.co/functions/v1/send-fcm-notification" \
     -H "Content-Type: application/json" \
     -d '{"type":"INSERT","schema":"public","table":"owner_notifications","record":{"id":"00000000-0000-4000-8000-000000000000"}}'
   ```
2. **اختبار إشعار حقيقي في DEV:**
   - أدخل إشعار اختبار عبر المسار الفعلي لـ `owner_notifications` (للمستخدم الذي يملك جهاز Android مفعّلًا في `user_push_devices`).
   - افحص:
     - **Edge Functions → `send-fcm-notification` → Logs**: يجب ألا تظهر أي رموز FCM أو أسرار أو أجسام أخطاء خام.
     - **SQL Editor (قراءة فقط):**
       ```sql
       SELECT notification_id, status, attempt_count, last_attempt_at, sent_at, last_error_code
       FROM public.fcm_delivery_attempts
       ORDER BY updated_at DESC
       LIMIT 20;
       ```
3. **معاني رموز الاستجابة (HTTP Status):**
   - `200`: نجاح كامل، أو لا توجد أجهزة مفعّلة، أو كل الأجهزة أُرسِلت بالفعل (`sent`)، أو فشل دائم لرمز الجهاز (`permanent_failed`) بعد تسجيل حالته وتعطيله.
   - `401`: سر Webhook مفقود أو خاطئ أو قصير (< 16 حرفًا).
   - `503`: فشل مؤقت (جزئي أو كلي)، أو حجز نشط متزامن لم يكتمل بعد، أو تعذّر قراءة/تسجيل حالة المحاولة أو تعطيل رمز غير صالح — **إشارة صريحة لإعادة المحاولة**.
   - `500`: خطأ إعداد أو صلاحيات Firebase (`firebase_env_missing`, `firebase_env_invalid`, `SENDER_ID_MISMATCH`, `THIRD_PARTY_AUTH_ERROR`, `401/403`) — **لا يُخفى خلف `200`**.

---

## 4. المسار الفعلي لإعادة المحاولة التلقائية (`fcm-retry.yml`)

- **لماذا لا نفترض وجود `pg_cron` أو `pgmq`؟**
  - لم يتم التحقق حيًّا من الامتدادات المفعّلة داخل قاعدة DEV (`upelseojppxdafoahudi`) من داخل بيئة العمل الحالية، لذلك لا يفترض التنفيذ وجود `pg_cron` أو `pgmq`، ولا يُنشئ أي Trigger مكرر على `public.owner_notifications` ولا أي جدول إضافي.
- **كيف تعمل إعادة المحاولة الفعلية؟**
  1. ملف GitHub Actions المجدول: `.github/workflows/fcm-retry.yml` (يعمل كل 5 دقائق `*/5 * * * *` + تشغيل يدوي عبر `workflow_dispatch`).
  2. يستدعي نفس الدالة `send-fcm-notification` باستخدام السر الموحّد `x-qreza-webhook-secret` مع الجسم:
     ```json
     {"action":"retry_pending","limit":20,"include_config_errors":false}
     ```
  3. تعالج الدالة تلقائيًا:
     - الصفوف ذات الحالة `retryable_failed` التي لم تصل إلى الحد الأقصى (`8` محاولات).
     - الصفوف العالقة بحالة `sending` بعد انتهاء مهلة الحجز `lease_expires_at <= now()` مع تدوير `lease_token`.
  4. تُتخطى دائمًا كل الأجهزة المسجّلة بحالة `sent` أو `permanent_failed` فلا يُعاد إرسالها أبدًا.
- **أسرار GitHub Actions المطلوبة (تُضبط يدويًا في Settings → Secrets and variables → Actions):**
  - `SUPABASE_URL` (مثال: `https://upelseojppxdafoahudi.supabase.co`)
  - `FCM_INTERNAL_WEBHOOK_SECRET` (نفس القيمة المضبوطة في أسرار Supabase Edge Function)
  - *ملاحظة: لا يعمل المسار التلقائي فعليًا إلا بعد نشر `send-fcm-notification`، تطبيق الـ Migrations، وضبط أسرار Supabase وGitHub.*
- **التحقق القرائي الاختياري من الامتدادات في DEV لاحقًا (في حال الرغبة بالانتقال إلى `pg_cron` مستقبلًا):**
  ```sql
  SELECT extname, extversion
  FROM pg_extension
  WHERE extname IN ('pg_cron', 'pg_net', 'pgmq');
  ```

### اكتشاف الإشعارات التي لم يُنشأ لها أي سجل محاولة (`fcm_notification_dispatches`)

- تضيف الهجرة `20261219000700_create_fcm_notification_dispatches.sql` جدول تتبّع على مستوى الإشعار (`public.fcm_notification_dispatches`) وعلامة زمنية آمنة (`public.fcm_dispatch_state`) **دون أي Trigger جديد على `owner_notifications`**.
- **حالات الإشعار الواضحة:**
  - **لا يوجد صف + `created_at >= enabled_since`:** إشعار لم تبدأ معالجته بعد (فشل وصول Webhook أو فشل قاعدة البيانات قبل أول حجز) ← تلتقطه الدالة `list_unprocessed_fcm_notifications` تلقائيًا (بحد نافذة 24 ساعة).
  - **`processing`:** حجز نشط يمنع التشغيل المزدوج المتزامن بين Webhook وWorkflow (يُستعاد تلقائيًا بعد 60 ثانية عند تعطل العامل).
  - **`completed`:** اكتملت المعالجة بنجاح (أو انتهت بأعطال رموز دائمة مسجّلة) ← لا يُعاد إرساله.
  - **`no_enabled_devices`:** تمت المعالجة ولا توجد أجهزة Android مفعّلة ← لا يُعاد فحصه أو إرساله.
  - **`retryable_failed`:** فشل مؤقت (بما يشمل فشل قراءة الأجهزة أو فشل أول `claim_fcm_delivery_attempt`) ← يُعاد تلقائيًا حتى `8` محاولات.
  - **`config_error`:** خطأ إعدادات Firebase ← يتوقف عن إعادة المحاولة التلقائية ويُستعاد يدويًا عبر `include_config_errors = true`.
  - **`exhausted`:** وصل إلى الحد الأقصى (`8` محاولات) ← يتوقف عن التكرار اللانهائي ويظهر عدّاده في مخرجات الـ Workflow (`exhausted_notifications` و`exhausted_device_attempts`).
- **حماية الإشعارات التاريخية القديمة:** عند تطبيق الهجرة `000700` يُحفظ وقت التفعيل في `public.fcm_dispatch_state (id = 1, enabled_since = now())`، لذلك **لا تُرسل أي إشعارات قديمة تلقائيًا** لمجرد أنه لا توجد لها سجلات محاولات. كما يتوفر متغير بيئة اختياري `FCM_DISPATCH_ENABLED_SINCE` (بصيغة ISO) لدفع الحد الزمني للأمام فقط عند الحاجة.

### مراجعة واستعادة الحالات المستنفدة (`exhausted` / 8 محاولات)

- **استعلام مراجعة (قراءة فقط):**
  ```sql
  SELECT notification_id, status, attempt_count, last_attempt_at, last_error_code
  FROM public.fcm_notification_dispatches
  WHERE status = 'exhausted'
  ORDER BY updated_at DESC
  LIMIT 50;

  SELECT notification_id, status, attempt_count, last_attempt_at, last_error_code
  FROM public.fcm_delivery_attempts
  WHERE status IN ('retryable_failed', 'sending')
    AND attempt_count >= 8
  ORDER BY updated_at DESC
  LIMIT 50;
  ```
- **الاستعادة الآمنة بعد إصلاح السبب:** شغّل GitHub Actions Workflow يدويًا عبر **Run workflow** مع تفعيل `include_exhausted = true` لمنح الحالات المستنفدة محاولة استعادة واحدة مضبوطة في **تشغيل واحد فقط** (تشمل `exhausted` و`retryable_failed` التي بلغت `8` محاولات و`processing` المنتهية مهلة حجزها عند المحاولة `8` أو أكثر)، مع بقاء الحجوزات النشطة غير المنتهية محمية واستمرار تخطي كل جهاز حالته `sent` أو `permanent_failed`. إذا فشلت مجددًا تعود فورًا إلى `exhausted` ولا تدخل حلقة لا نهائية.
  - في التشغيل التلقائي المجدول (`include_exhausted = false`) **لا** يُسمح أبدًا بتجاوز حد الـ `8` محاولات.

### استعادة `config_error` بعد إصلاح إعدادات Firebase

- في الوضع التلقائي (`include_config_errors: false`) **لا** تُعاد محاولة صفوف `config_error` تلقائيًا لمنع عواصف إعادة المحاولة أثناء وجود خلل في إعدادات Firebase أو الصلاحيات.
- بعد إصلاح الإعدادات (مثل `FIREBASE_SERVICE_ACCOUNT_JSON` أو مطابقة `project_id`/`sender_id`)، شغّل Workflow يدويًا من GitHub Actions عبر **Run workflow** مع تفعيل الخيار `include_config_errors = true` مرة واحدة.
- عندئذٍ يُسمح باستعادة صفوف `config_error` فقط، مع تخطي جميع الأجهزة التي وصلها الإشعار بنجاح (`sent`) أو التي تعطّلت نهائيًا (`permanent_failed`).

### تحليل مهلة Webhook (10 ثوانٍ) مقابل مهلة الحجز (60 ثانية)

- **حجز كل جهاز قبل إرساله مباشرةً (Claim-Just-Before-Send):** لا يتم حجز جميع الأجهزة مسبقًا دفعة واحدة.
  - إذا توقف الـ Worker في منتصف إرسال إشعار لـ 3 أجهزة (الجهاز 1 = `sent`، الجهاز 2 = `sending` قيد الإرسال وتوقف العامل، الجهاز 3 = لم يُلمس بعد):
    - يظل الجهاز 1 متخطّى دائمًا (`sent`).
    - يبقى الجهاز 3 بدون حجز، فيلتقطه مسار إعادة المحاولة فورًا دون انتظار 60 ثانية.
    - يبقى الجهاز 2 محميًا بمهلة الحجز (60 ثانية) حتى لا يحدث إرسال مكرر إذا كان طلب FCM البطيء لا يزال جاريًا بعد انتهاء مهلة Webhook (10 ثوانٍ). وبعد انتهاء الـ 60 ثانية يستعيده Worker إعادة المحاولة مع `lease_token` جديد ويرفض أي استجابة متأخرة من العامل القديم.
- **مهلة لكل طلب FCM فردي (`DEFAULT_FCM_SEND_TIMEOUT_MS = 10_000`):** تستخدم الدالة `AbortController` لإلغاء أي طلب FCM متوقف بعد 10 ثوانٍ وتحويله إلى `retryable_failed` (`NETWORK_ERROR`) حتى لا يتجاوز عمر الطلب مهلة الحجز. كما تُقلَّص مهلة الطلب تلقائيًا إذا كان المتبقي من ميزانية التنفيذ أقل من 10 ثوانٍ.
- **حدود التنفيذ الآمنة لكل تشغيل:**
  - `DEFAULT_FCM_MAX_DEVICES_PER_RUN = 5` أجهزة (محاولة إرسال فعلية) كحد أقصى لكل إشعار في التشغيل الواحد؛ الأجهزة غير المعالَجة لا تُحجز مسبقًا وتُلتقط في التشغيل التالي مع بقاء الأجهزة المرسلة (`sent`) متخطّاة دائمًا.
  - `DEFAULT_FCM_DISPATCH_BUDGET_MS = 35_000` و`DEFAULT_FCM_RETRY_BUDGET_MS = 35_000` (35 ثانية)، ما يبقى ضمن هامش أمان واضح تحت `curl --max-time 50` (50 ثانية) ومهلة الحجز (60 ثانية).
  - عند بلوغ الحد، تُرجع الدالة HTTP `503` مع `deferred_devices` / `deferred_notifications` و`budget_exhausted` ورمز `BATCH_BUDGET_REACHED` لاستكمال الباقي بأمان دون فقد الإشعار.
  - *تنبيه تشغيلي:* مع `maxAttempts = 8` و`maxDevicesPerRun = 5`، قد يصل إشعار واحد يضم أكثر من `40` جهاز Android مفعّل إلى حالة `exhausted` قبل إنهاء جميع الأجهزة، ويمكن استكمال ما تبقى يدويًا عبر `include_exhausted = true` دون إعادة إرسال أي جهاز حالته `sent`.

### حدود exactly-once (بشفافية)

- لا يدّعي النظام ضمان `exactly-once` بنسبة 100%؛ ففي الحالة النادرة التي يقبل فيها FCM الرسالة ثم يتوقف الخادم قبل تنفيذ `complete_fcm_delivery_attempt` في قاعدة البيانات، قد تُستعاد المحاولة بعد انتهاء مهلة `lease_expires_at` (60 ثانية) ويُعاد إرسال الإشعار لذلك الجهاز.
- تم إضافة `android.notification.tag` و`android.collapse_key` بقيمة `notification_id` لتقليل التكرار المرئي على هاتف Android كطبقة دفاع إضافية.

