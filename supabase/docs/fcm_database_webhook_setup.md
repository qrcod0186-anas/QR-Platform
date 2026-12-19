# دليل إعداد Supabase Database Webhook لربط `owner_notifications` بـ FCM

> **تنبيه:** هذا الدليل للمراجعة والإعداد اليدوي فقط. لم يتم تطبيق أي Migration أو نشر أي Edge Function أو إضافة أي أسرار أو إنشاء Webhook تلقائيًا.

---

## 1. المتطلبات المسبقة قبل تفعيل الـ Webhook

يجب تنفيذ الخطوات التالية يدويًا بعد مراجعتها واعتمادها على مشروع **Supabase DEV (`upelseojppxdafoahudi`)**:

1. **مراجعة وتطبيق الـ Migrations بالترتيب:**
   - `supabase/migrations/20261219000500_grant_user_push_devices_service_role.sql`
   - `supabase/migrations/20261219000600_create_fcm_delivery_attempts.sql`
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

## 4. ملاحظة مهمة حول إعادة المحاولة وحدود منع التكرار

- **هل يُعيد Supabase `pg_net` المحاولة تلقائيًا عند HTTP `503`؟**
  - يُرجى الانتباه إلى أن `pg_net` (المستخدم خلف Supabase Database Webhooks) ينفّذ طلبًا غير متزامن `fire-and-forget` ولا يوفّر دائمًا سياسة إعادة محاولة متقدمة (exponential backoff) من تلقاء نفسه.
  - لذلك يمكن مراقبة الصفوف ذات الحالة `retryable_failed` أو `sending` منتهية الـ `lease_expires_at`، وإعادة استدعاء الدالة لنفس `notification_id` بأمان بفضل `fcm_delivery_attempts` — حيث تُتخطى الأجهزة ذات الحالة `sent` ولن يُعاد إرسالها.
- **حدود exactly-once (بشفافية):**
  - لا يدّعي النظام ضمان `exactly-once` بنسبة 100%؛ ففي الحالة النادرة التي يقبل فيها FCM الرسالة ثم يتوقف الخادم قبل تنفيذ `complete_fcm_delivery_attempt` في قاعدة البيانات، قد تُستعاد المحاولة بعد انتهاء مهلة `lease_expires_at` (60 ثانية) ويُعاد إرسال الإشعار لذلك الجهاز.
  - تم إضافة `android.notification.tag` و`android.collapse_key` بقيمة `notification_id` لتقليل التكرار المرئي على هاتف Android كطبقة دفاع إضافية.
