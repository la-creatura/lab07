# Порівняльний аналіз: PostgreSQL vs MongoDB для блог-системи (`blog_system`)

## 1. Порівняння схем даних

### Реляційна модель (PostgreSQL, 6 таблиць)

- `users`, `categories`, `posts`, `tags`, `post_tags` (many-to-many), `comments` (із `parent_comment_id` для дерева відповідей через `WITH RECURSIVE`), плюс окремі таблиці `post_versions` і `notifications` для рівня 3.
- Отримання повної сторінки статті з автором, категорією, тегами та коментарями потребує кількох `JOIN` або окремих запитів і `GROUP BY`:

```sql
SELECT p.post_id, p.title, u.username AS author, c.name AS category,
       ARRAY_AGG(DISTINCT t.name) AS tags,
       COUNT(DISTINCT cm.comment_id) AS comments_count
FROM posts p
JOIN users u ON p.user_id = u.user_id
JOIN categories c ON p.category_id = c.category_id
LEFT JOIN post_tags pt ON p.post_id = pt.post_id
LEFT JOIN tags t ON pt.tag_id = t.tag_id
LEFT JOIN comments cm ON p.post_id = cm.post_id
WHERE p.status = 'published'
GROUP BY p.post_id, u.username, c.name;
```

### Документна модель (MongoDB 8.0, 3 основні + 2 службові колекції)

- `users`, `categories`, `posts` (із вбудованими `author`, `category`, `tags`, `comments`, `location`, `statistics`), а також `post_versions` і `notifications`.
- Читання картки посту або повної сторінки статті виконується **одним запитом** без `JOIN`:

```javascript
db.posts.findOneAndUpdate(
  { _id: postId },
  { $inc: { "statistics.views": 1 } },
  { returnDocument: "after" }
);
```

---

## 2. Порівняльна таблиця

| Критерій | PostgreSQL | MongoDB 8.0 |
|---|---|---|
| **Кількість основних таблиць/колекцій** | 6 таблиць | 3 колекції (+ 2 службові для версій/сповіщень) |
| **Складність типового запиту читання** | 4–5 `JOIN` + `GROUP BY` | 1 `find()` / `findOneAndUpdate()` |
| **Вкладені коментарі** | `WITH RECURSIVE` CTE по таблиці `comments` | Вбудований масив + `buildCommentTree()` у застосунку |
| **Пагінація + загальна кількість** | `LIMIT/OFFSET` + окремий `COUNT(*)` | Один агрегаційний запит `$facet` |
| **Оновлення дубльованих полів** | Одне місце (`users.username`) | Потрібне фонове оновлення `posts.author.username` |
| **Цілісність даних** | `FOREIGN KEY`, `CHECK`, `UNIQUE` | `$jsonSchema`, унікальні індекси, перевірка в коді |
| **Масштабування** | Вертикальне, read-репліки, партиціювання | Вбудований горизонтальний sharding + replica set |
| **Геопошук** | PostGIS | Вбудований `2dsphere` + `$geoNear` |

---

## 3. Реальні вимірювання продуктивності (`scripts/run_benchmark.sh`)

### Вплив складених індексів MongoDB (20 000 документів)

| Запит | До індексів (`COLLSCAN`) | Після індексів (`IXSCAN`) | Прискорення |
|---|---|---|---|
| `category + status + sort(created_at DESC) LIMIT 20` | 16 ms (`docsExamined=20000`, `SORT`) | **1 ms** (`docsExamined=20`, `LIMIT`) | **-93.8%** |
| `tags: { $all: ["mongodb", "docker"] } LIMIT 50` | `docsExamined=400` | `docsExamined=100`, `keysExamined=100` | **4× менше документів** |

### Вплив TTL-кешу REST API (`X-Cache: MISS` vs `HIT`)

| Ендпоінт | Без кешу (`MISS`) | З кешем (`HIT`) | Прискорення |
|---|---|---|---|
| `GET /api/analytics` (5 агрегацій паралельно) | 50.02 ms | **4.61 ms** | **10.8×** |
| `GET /api/posts?page=1&limit=9` (`$facet`) | 11.60 ms | **3.52 ms** | **3.3×** |
