# Звіт з лабораторної роботи №7

## Загальна інформація
- **Тема:** Повний цикл розробки NoSQL застосунку з інтеграцією
- **ПІБ студента:** Сюйва Дмитро Русланович
- **Група:** ІПЗ-32
- **Стек:** MongoDB 8.0, Node.js 20 / Express.js, Vanilla JS, Chart.js, Docker Compose
- **База даних:** `blog_system`
- **Рівень виконання:** Рівень 3 (виконано всі завдання рівнів 1, 2 і 3)

---

## 1. Архітектура та схема бази даних (Рівень 1)

Проєкт розгорнуто через [`docker-compose.yml`](../docker-compose.yml):
- **Вебзастосунок:** `http://localhost:3000`
- **MongoDB 8.0 (Compass):** `mongodb://localhost:27018` *(окремий порт для паралельної роботи з `lab06`)*

Створено 5 колекцій із суворою валідацією `$jsonSchema` ([`database/01_schema_and_indexes.js`](../database/01_schema_and_indexes.js)) та детальним описом у [`docs/schema_design.md`](schema_design.md):

| Колекція | Документів | Призначення |
|---|---|---|
| `users` | 20 | Користувачі (`admin`, `author`, `reader`), профіль, статистика |
| `categories` | 10 | Категорії з унікальним `slug` і лічильником постів |
| `posts` | 60 (57 опубл., 3 черн.) | Статті з вбудованими коментарями, `location` (`Point`), `statistics`, `version` |
| `post_versions` | 5 (початкові) | Історія редагувань та відкату |
| `notifications` | 14 | Сповіщення авторів про нові коментарі |
| **Всього коментарів** | **400** (сер. **6.67**/пост) | Кореневі + вкладені відповіді (`parent_comment_id`), статуси `approved`/`pending`/`rejected` |

> *[Місце для скріншота: головна сторінка `http://localhost:3000` зі списком постів, тегами та пагінацією]*
![posts](01_posts.png)

---

## 2. Агрегаційні запити (Рівень 1 і 2)

Реалізовано в [`database/03_aggregations.js`](../database/03_aggregations.js) та на ендпоінті `GET /api/analytics`:
- **Топ-10 авторів** за кількістю постів (`@ivan_backend`, `@andrii_arch`, `@nataliia_qa` тощо — по 5 опублікованих статей).
- **Популярні категорії** за кількістю постів і середнім числом лайків.
- **Статистика коментарів:** 60 постів, **400 коментарів**, максимум **8** на пост, середнє **6.67**.
- **Топ-10 тегів** (`#postgresql`, `#nodejs`, `#mongodb` — по 13 постів).
- **Пагінація через `$facet`:** одним запитом повертає і сторінку `items`, і загальну кількість `total`.

---

## 3. Вебзастосунок та RESTful API (Рівень 1, 2 і 3)

Сервер ([`app/src/server.js`](../app/src/server.js)) використовує єдиний пул `MongoClient`, валідацію параметрів, рекурсивне дерево коментарів (`buildCommentTree`) та TTL-кеш ([`app/src/cache.js`](../app/src/cache.js)):

- **Рівень 2:** фільтр за кількома тегами (`$all`), повнотекстовий пошук (`/api/posts/search/text` із `textScore`), лайки/дизлайки, інкремент переглядів (`$inc`), черга модерації коментарів (`pending` / `approved` / `rejected`), вебформа створення нової статті.
- **Рівень 3:**
  - **Версіонування постів:** кожне редагування (`PUT /api/posts/:id`) записує знімок у `post_versions`; підтримується відкат (`POST /api/posts/:id/rollback`).
  - **Вкладені коментарі:** рекурсивне дерево відповідей через `parent_comment_id` і форма «Відповісти» у модальному вікні.
  - **Сповіщення авторів:** автоматичне створення запису в `notifications` при кожному новому коментарі чи відповіді.
  - **Геопошук (`2dsphere`):** `/api/posts/nearby?lon=...&lat=...&radius_km=150` (кнопки швидкого пошуку для Луцька, Києва, Львова).
  - **Аналітична панель:** 4 інтерактивні графіки **Chart.js** + KPI-картки + моніторинг і очищення кешу.
  - **Кешування:** заголовок `X-Cache: HIT|MISS`, інвалідація при операціях запису.

![post detail](02_post_detail.png)
![analytics](03_analytics.png)
![moderation](04_moderation.png)
![moderation](05_moderation.png)

---

## 4. Результати тестування продуктивності та порівняльний аналіз

Повні результати: [`docs/benchmark_results.txt`](benchmark_results.txt) та [`docs/comparative_analysis.md`](comparative_analysis.md).

| Тест | Без оптимізації | З оптимізацією | Ефект |
|---|---|---|---|
| MongoDB Q1 (`category + status + sort(created_at DESC) LIMIT 20`, 20 000 док.) | 16 ms (`COLLSCAN`, 20 000 док.) | **1 ms** (`IXSCAN`, 20 док.) | **-93.8%** |
| MongoDB Q2 (`tags: { $all: [...] } LIMIT 50`) | 400 док. переглянуто | **100 док.** (`idx_b_tags`) | **4× менше сканів** |
| API `GET /api/analytics` (TTL Cache) | 50.02 ms (`MISS`) | **4.61 ms** (`HIT`) | **10.8× швидше** |
| API `GET /api/posts?page=1&limit=9` (TTL Cache) | 11.60 ms (`MISS`) | **3.52 ms** (`HIT`) | **3.3× швидше** |

Усі 11 функціональних smoke-тестів API (`health`, `$facet` pagination, `$geoNear`, `$text`, `moderation`, `notifications`, `create → view (+1) → update (v2) → versions → rollback (v3) → delete`) виконано успішно.
