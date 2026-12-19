# TechBlog UA — Лабораторна робота №7 (Full-Stack NoSQL Blog)

Повноцінний вебзастосунок блог-системи на **MongoDB 8.0**, **Node.js / Express** та **Chart.js** у Docker Compose (Рівні 1, 2 і 3).

## Швидкий запуск

```bash
# 1. Зібрати та запустити MongoDB 8.0 і Express-застосунок
docker compose up -d --build --wait

# 2. Ініціалізувати схему, індекси та наповнити БД реалістичними даними
./scripts/init_db.sh

# 3. Запустити бенчмарки (MongoDB індекси + HTTP TTL Cache)
./scripts/run_benchmark.sh
```

- **Вебзастосунок:** http://localhost:3000
- **MongoDB (Compass):** `mongodb://localhost:27018` *(порт 27018, щоб не конфліктувати з `lab06` на 27017)*
- **Health check:** http://localhost:3000/api/health

## Основні можливості (Рівні 1–3)

- **Схема та валідація:** `users`, `categories`, `posts`, `post_versions`, `notifications` зі суворою `$jsonSchema` валідацією
- **Тестові дані:** 20 користувачів, 10 категорій, 60 статей, 300+ коментарів (із вкладеними відповідями та статусами модерації)
- **Пошук та фільтрація:** категорії, множинні теги (`$all`), текстовий пошук, сортування, **пагінація через `$facet`**
- **Взаємодія:** лайки/дизлайки, автоінкремент переглядів (`$inc`), форма створення нової статті, редагування з **версіонуванням і відкатом**
- **Коментарі та сповіщення:** рекурсивне дерево вкладених коментарів (`parent_comment_id`), модерація (`pending`/`approved`/`rejected`), сповіщення авторам
- **Геопросторовий пошук:** `2dsphere` індекс та запит `$geoNear` (`/api/posts/nearby`)
- **Аналітична панель:** 4 інтерактивні графіки **Chart.js** (автори, категорії, теги, статуси коментарів)
- **Продуктивність:** in-memory TTL-кеш з заголовком `X-Cache: HIT|MISS`, інвалідацією при змінах та статистикою (`/api/cache/stats`)

## Основні REST API ендпоінти

| Метод | Ендпоінт | Призначення |
|---|---|---|
| `GET` | `/api/posts` | Список постів (`$facet` пагінація, фільтри, кеш) |
| `GET` | `/api/posts/search/text?q=...` | Повнотекстовий `$text` пошук із `textScore` |
| `GET` | `/api/posts/nearby?lon=...&lat=...&radius_km=150` | Геопошук (`2dsphere`) |
| `GET` | `/api/posts/:id` | Деталі посту (+1 перегляд, дерево коментарів) |
| `POST` | `/api/posts` | Створення посту |
| `PUT` | `/api/posts/:id` | Оновлення посту (створює нову версію) |
| `GET` | `/api/posts/:id/versions` | Історія версій посту |
| `POST` | `/api/posts/:id/rollback` | Відкат посту до версії |
| `POST` | `/api/posts/:id/like` / `/dislike` | Лайк / дизлайк |
| `POST` | `/api/posts/:id/comments` | Новий коментар або вкладена відповідь |
| `GET` | `/api/moderation/comments?status=pending` | Черга модерації |
| `PATCH` | `/api/posts/:postId/comments/:commentId/moderate` | Зміна статусу коментаря |
| `GET` | `/api/notifications` | Сповіщення авторів |
| `GET` | `/api/analytics` | Агрегована аналітика (кешована) |
| `GET` | `/api/cache/stats` | Статистика TTL-кешу |
