# منصة الاختبارات الشهرية عن بُعد
## المعهد السعودي المتخصص العالي للتدريب

منصة إلكترونية متكاملة لإدارة وتنفيذ الاختبارات الشهرية عن بُعد، مبنية بملف واجهة أمامية واحد (`index.html`) باللغة العربية (RTL) مع بنية خلفية تعتمد على **Supabase (PostgreSQL + RLS + Auth + Edge Functions)** و**SheetJS** لاستيراد الأسئلة والطلاب وتصدير النتائج.

---

## هيكل المشروع

```text
/
├── index.html                  # الواجهة الكاملة (بوابة الطالب + لوحة تحكم المدير)
├── README.md                   # دليل التشغيل والنشر
├── .gitignore
├── templates/
│   ├── exam-template.xlsx      # قالب استيراد 10 أسئلة (اختيار من متعدد + صح/خطأ)
│   └── students-template.xlsx  # قالب استيراد الطلاب مع حفظ الأصفار البادئة
└── supabase/
    ├── config.toml
    ├── migrations/
    │   ├── 20261208000001_initial_schema.sql
    │   └── 20261208000002_rls_and_functions.sql
    └── functions/
        ├── _shared/            # CORS, Auth, Validation, Structured Responses
        ├── admin-login/
        ├── create-exam/
        ├── update-exam/
        ├── publish-exam/
        ├── close-exam/
        ├── import-students/
        ├── add-exam-student/
        ├── remove-exam-student/
        ├── get-exam-access/
        ├── submit-exam/
        ├── get-exam-results/
        └── export-exam-results/
```

---

## 1. إعداد Supabase وتطبيق Migrations

1. ربط المشروع بحساب Supabase:
   ```bash
   supabase link --project-ref <PROJECT_REF>
   ```
2. تطبيق ملفات الهجرة (Migrations) بالترتيب دون حذف أي بيانات قائمة:
   ```bash
   supabase db push
   ```
3. إعداد الأسرار (Secrets) الخاصة بـ Edge Functions (يُفضّل تعيين سر مستقل لجلسات الطلاب):
   ```bash
   supabase secrets set STUDENT_SESSION_SECRET="<random-64-char-secret>"
   ```

---

## 2. إعداد حساب المدير (Admin)

1. من لوحة Supabase: انتقل إلى **Authentication → Users** وأنشئ حساب المدير بالبريد الإلكتروني `admin@saudi-institute.local` وكلمة المرور المطلوبة (وهذا يسمح بتسجيل الدخول من الواجهة بكتابة اسم المستخدم `admin` مباشرة).
2. انسخ `User UID` الخاص بالمدير، ثم نفذ الاستعلام التالي في **SQL Editor**:
   ```sql
   INSERT INTO public.admin_users (user_id, email, role)
   VALUES ('<USER_UID>', '<ADMIN_EMAIL>', 'admin')
   ON CONFLICT (user_id) DO NOTHING;
   ```

---

## 3. نشر Edge Functions

انشر جميع الوظائف الاثنتي عشرة دفعة واحدة:
```bash
supabase functions deploy admin-login create-exam update-exam publish-exam close-exam import-students add-exam-student remove-exam-student get-exam-access submit-exam get-exam-results export-exam-results
```

---

## 4. ربط الواجهة والنشر على Vercel

1. افتح `index.html` وحدّث `SUPABASE_URL` و `SUPABASE_ANON_KEY` (المفتاح العام فقط — لا تضع `SERVICE_ROLE_KEY` مطلقًا في الواجهة)، أو اضبطهما من تبويب **إعدادات المنصة** بعد تسجيل الدخول.
2. للنشر على Vercel:
   - ارفع المجلد إلى مستودع Git أو استخدم Vercel CLI:
     ```bash
     vercel --prod
     ```
   - Vercel سيقدم `index.html` كملف ثابت عبر CDN مع HTTPS تلقائي.
   - يمكن إرسال رابط الاختبار المباشر للطلاب بالشكل:
     `https://<your-domain>/?exam=<EXAM_UUID>`
   - وللدخول إلى لوحة الإدارة:
     `https://<your-domain>/#admin`

---

## 5. قوالب Excel وطريقة إنشاء الاختبار

### قالب الأسئلة (`templates/exam-template.xlsx`)
- يجب أن يحتوي على **10 أسئلة بالضبط**.
- الأعمدة: `question | option_a | option_b | option_c | option_d | correct_answer`.
- في أسئلة **الاختيار من متعدد**: تُملأ الاختيارات الأربعة وتكون `correct_answer` إحدى القيم `A, B, C, D`.
- في أسئلة **صح أو خطأ**: يُترك `option_c` و `option_d` فارغين وتكون `correct_answer` إما `A` أو `B`.

### قالب الطلاب (`templates/students-template.xlsx`)
- الأعمدة: `national_id | student_name`.
- يُعامل `national_id` كنص للحفاظ على الأصفار البادئة (مثل `0123456789`).

---

## 6. الأمان وحماية البيانات

- تفعيل **Row-Level Security (RLS)** على جميع الجداول.
- لا يملك الطالب أي صلاحية `SELECT` مباشرة على جداول الطلاب أو الأسئلة أو النتائج.
- يتم التصحيح وحساب الدرجة بالكامل على الخادم داخل دالة `fn_submit_exam_attempt` في معاملة واحدة (Single Transaction) مع دعم **Idempotency** ومنع المحاولات المكررة.
- لا تُرسل الإجابة الصحيحة أو الدرجة إلى متصفح الطالب مطلقًا.
- حفظ إجابات الطالب مؤقتًا في `localStorage` أثناء الحل ومسحها فور تأكيد الإرسال.
- تنبيه أمني: دخول الطالب برقم الهوية فقط مخصص للتحقق من وجوده في كشف الاختبار، ولا يمثل مصادقة قوية لإثبات ملكية الهوية.

---

## 7. النسخ الاحتياطي (Backup)

- تفعيل النسخ الاحتياطي اليومي التلقائي في Supabase (Point-in-Time Recovery / Daily Backups).
- قبل أي تعديل مستقبلي في Schema، يتم أخذ نسخة احتياطية يدوية عبر:
  ```bash
  supabase db dump -f backup_$(date +%F).sql
  ```
- عدم حذف الاختبارات التي تحتوي على نتائج؛ بل استخدام خاصية **الأرشفة** للحفاظ على السجلات التاريخية.
