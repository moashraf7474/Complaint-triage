# شرح المشروع الكامل (عشان تكمل في أي مكان)

## ازاي تستخدم الملف ده
ارفع الـ zip كله في أي مساعد AI تاني، والصق الرسالة دي:

> أنا بتعلم Docker و FastAPI، ودا مشروعي. اقرا HANDOVER.md و README.md والكود، وكلمني بالعامية المصرية.
> كل الأدوات لازم تكون مجانية، ومن غير Streamlit. عايز أكمل من قسم "الخطوات الجاية" خطوة خطوة،
> واشرحلي كل جزء قبل ما تكتبه.

لو الأداة مبتقبلش zip، ارفع الملف ده مع ملفات `app/` و `docker-compose.yml`.

## 1. الفكرة
نظام فرز شكاوى عملاء بالعامية المصرية. الهدف: مشروع تعليمي وللـ portfolio يجمع ML و LLM.
- ML يصنف الشكوى فوراً: delivery / payment / product / account
- LLM يلخصها ويكتب رد مقترح في الخلفية
- الإنسان يصحح، والموديل يتدرب تاني على التصحيحات

**قواعد المشروع:** كل الكومنتس في الكود بالإنجليزي، ومفتاح Groq في `.env` بس.

## 2. القرارات وليه
| القرار | السبب |
|---|---|
| FastAPI | هو المطلوب أتعلمه، وبيعمل `/docs` لوحده فمش محتاج واجهة |
| TF-IDF بحروف 2-4 + Logistic Regression | خفيف وسريع ويستحمل أخطاء الإملاء |
| Groq بموديل openai/gpt-oss-20b | free tier وأسرع بكتير من Ollama على الجهاز (جربناه وكان بطيء) |
| Redis + RQ worker | الـ LLM بطيء، فالـ API ميستناهوش |
| Postgres | تخزين الشكاوى والتصحيحات |
| MLflow | متابعة دقة كل تدريب |

## 3. مسار الشكوى
1. `POST /tickets`: الـ ML يصنف، والشكوى تتحفظ بـ `status=pending`، ومهمة تتحط في Redis
2. الـ worker ياخد المهمة ويبعت النص لـ Groq ويطلب JSON بشكل محدد
3. لو ثقة الـ ML أقل من 0.6 يتاخد تصنيف الـ LLM (`source=llm`)
4. `status=done`، أو `llm_failed` لو Groq فشل (وتصنيف الـ ML يفضل)
5. `PATCH` يخلي `source=human`، وده محدش بيغيره بعدها
6. `POST /retrain`: تدريب على الداتا الأساسية + التصحيحات (متكررة 5 مرات)، وتسجيل في MLflow
7. التدريب بيأثر على تصنيف الشكاوى الجديدة فقط؛ الشكاوى القديمة بتفضل زي ما هي
8. الـ API بيلاحظ إن ملف الموديل اتغير ويحمله من غير restart

## 4. الملفات
| الملف | فيه إيه |
|---|---|
| `app/config.py` | الإعدادات من environment variables |
| `app/data.py` | جمل التدريب (4 أنواع × 6 جمل × صيغ مختلفة = 600 سطر) |
| `app/ml.py` | `train` و `predict` والتقييم بـ GroupKFold |
| `app/db.py` | جدول `tickets` بـ SQLAlchemy |
| `app/llm.py` | طلب Groq والـ system prompt |
| `app/tasks.py` | `analyze_ticket` و `retrain` |
| `app/main.py` | الـ endpoints والـ priority (بالكلمات المفتاحية) |
| `tests/` | 6 اختبارات بـ SQLite و queue وهمي و LLM وهمي |
| `Dockerfile` | image واحدة للـ api والـ worker، بمستخدم مش root |
| `docker-compose.yml` | api, worker, db, redis, mlflow |

## 5. الـ Endpoints
| Endpoint | دوره |
|---|---|
| `GET /health` | السيرفر شغال؟ |
| `POST /tickets` | شكوى جديدة `{"text": "..."}` |
| `GET /tickets` و `GET /tickets/{id}` | عرض |
| `PATCH /tickets/{id}` | تصحيح `{"category": "product"}` |
| `DELETE /tickets/{id}` | حذف شكوى؛ حذف تصحيح بشري بيشيله من التدريب المستقبلي |
| `POST /tickets/{id}/retry` | إعادة تشغيل الـ LLM |
| `POST /retrain` | إعادة تدريب |
| `GET /retrain/{job_id}` | حالة التدريب ونتيجته |

## 6. مفاهيم Docker اللي في المشروع
- **Layer caching:** `requirements.txt` بيتنسخ قبل الكود، فالتثبيت ميتكررش مع كل تعديل
- **Networking:** الخدمات بتكلم بعض بالاسم (`db`, `redis`, `mlflow`)
- **Volumes:** الداتا والموديلات بتفضل بعد ما الـ container يقفل
- **healthcheck و depends_on:** الترتيب: db و redis، بعدين api، بعدين worker
- **Ports على 127.0.0.1:** مفتوحة لجهازك بس

## 7. حالة المشروع
**اتجرب ونجح:** الاختبارات الستة، ومسار كامل (مع LLM وهمي) بـ Postgres و Redis و RQ و MLflow حقيقيين (برة Docker).

**لسه متجربش:** `docker compose up`، ونداء Groq الحقيقي (جودة التلخيص والرد بالعربي مش معروفة).

**نقاط ضعف:**
- دقة الـ ML على جمل جديدة حوالي 46% (الداتا مصطنعة وقليلة)
- مفيش authentication
- مفيش migrations، فلو غيرت الجدول لازم `docker compose down -v` (بيمسح الداتا)
- لو الـ worker وقع في نص مهمة، الشكوى ممكن تفضل `pending` (استخدم retry)
- هيظهر FutureWarning بخصوص `C` في التدريب، ومش مأثر على الإصدار الحالي

## 8. الخطوات الجاية بالترتيب
- [ ] شغل `docker compose up --build` وحل أي error
- [ ] جرب 20 شكوى من تأليفك وسجل الغلطات
- [ ] زود داتا حقيقية ومتنوعة (من غير بيانات شخصية) وقارن `cv_accuracy`
- [ ] اختبر ردود الـ LLM، وجرب موديل تاني لو العربي ضعيف
- [ ] جرب embeddings (مثلاً multilingual-e5-small) بدل TF-IDF
- [ ] ضيف API key على الـ endpoints
- [ ] ضيف Alembic للـ migrations
- [ ] ضيف GitHub Actions يشغل الاختبارات
- [ ] ضيف RAG: سياسات الشركة عشان الرد يبقى مبني عليها

## 9. لو حصلت مشكلة
| المشكلة | جرب |
|---|---|
| مش عارف السبب | `docker compose ps` وبعدها `docker compose logs <service>` |
| البورت 8000 أو 5000 مشغول | غير الرقم الشمال في `ports` |
| `llm_failed` ومكتوب 401 أو GROQ_API_KEY missing | راجع المفتاح في `.env` وبعدين `docker compose up -d` |
| `llm_failed` | `docker compose logs worker` وبعدها retry |
| عدلت الكود ومفيش تغيير | `docker compose up --build` |
