# Complaint Triage

فرز شكاوى العملاء بالعامية: ML يصنف فوراً، و LLM (على Groq) يلخص ويكتب رد.
كل حاجة مجانية، ومحتاج API key مجاني من Groq.

## المطلوب
- Docker Desktop (مجاني للاستخدام الشخصي) أو Docker Engine على Linux
- API key مجاني من https://console.groq.com/keys ونت شغال

## التشغيل
انسخ `.env.example` باسم `.env` وحط المفتاح بعد `GROQ_API_KEY=` (متشاركهوش مع حد).

    docker compose up --build

أول مرة بتنزل الـ images فبتاخد شوية وقت.

- الـ API: http://localhost:8000/docs
- لوحة متابعة الشكاوى: http://localhost:8000/
- MLflow: http://localhost:5000

## جرب
1. `POST /tickets` بالنص: `التيشيرت طلع مقطوع`
2. `GET /tickets/{id}` بعد شوية: هتلاقي `summary` و `suggested_reply`
3. `PATCH /tickets/{id}` صحح التصنيف
4. `POST /retrain` لمتابعة الحالة والنتيجة استخدم `GET /retrain/{job_id}` بالـ job ID اللي رجع
   التدريب بيتعلم من التصحيحات البشرية، وبيأثر على الشكاوى الجديدة فقط؛ الشكاوى القديمة مش بتتغير

## إزاي شغال
    client -> FastAPI (ML) -> Postgres
                  |-> Redis -> worker -> Groq (LLM) / retrain -> MLflow

- لو ثقة الـ ML أقل من 0.6، تصنيف الـ LLM هو اللي بيتاخد
- تصحيح الإنسان أعلى من الاتنين

## الملفات
| الملف | دوره |
|---|---|
| app/main.py | الـ endpoints |
| app/ml.py | تدريب وتوقع |
| app/llm.py | الكلام مع Groq |
| app/tasks.py | مهام الـ worker |
| app/db.py | جدول الشكاوى |
| app/data.py | داتا التدريب |

## أوامر
    docker compose run --rm --no-deps api python -m pytest   # الاختبارات
    docker compose logs -f worker                            # متابعة الـ worker
    docker compose down                                      # إيقاف
    docker compose down -v                                   # إيقاف ومسح الداتا

## حدود مهمة
- نص الشكوى بيتبعت لـ Groq، فمتبعتش بيانات حقيقية حساسة
- الـ free tier له حدود للطلبات
- داتا التدريب مصطنعة وصغيرة: الدقة على جمل جديدة حوالي 46% بس. زود داتا حقيقية في app/data.py
- مفيش login، عشان كده البورتات مفتوحة على جهازك بس. متنشرهوش على النت كده
- لو عدلت app/data.py: اعمل build تاني ثم `POST /retrain`
