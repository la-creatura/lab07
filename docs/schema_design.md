# Проєктування документної схеми `blog_system`

У лабораторній роботі №7 застосовано **гібридний підхід** до моделювання даних у MongoDB 8.0 із поєднанням кількох NoSQL-патернів.

## 1. Колекції та зв'язки

| Колекція | Призначення | Патерн |
|---|---|---|
| `users` | Користувачі системи (`admin`, `author`, `reader`), профіль, статистика | **Computed** (`statistics.posts_count`, `comments_count`) |
| `categories` | Категорії статей з ієрархією (`parent_id`) | **Computed** (`statistics.posts_count`) |
| `posts` | Статті з вбудованими коментарями, метаданими автора/категорії, GeoJSON координатами та лічильниками | **Extended Reference** + **Embedded Array** + **Computed** |
| `post_versions` | Історія змін статей (знімки `snapshot` кожної версії) | **Document Versioning / Snapshot** |
| `notifications` | Сповіщення авторів про нові коментарі та відповіді | **Outbox / Event Log** |

## 2. Обґрунтування гібридного підходу

- **Extended Reference** для `post.author` (`user_id`, `username`, `avatar_url`) та `post.category` (`category_id`, `name`): картка статті у стрічці відображається **одним запитом** без `$lookup`, але зберігається `ObjectId` для аналітики та цілісності посилань.
- **Вбудовані коментарі (`posts.comments`)**: для блогу з десятками коментарів на статтю читання сторінки посту виконується одним зверненням до БД. Вкладеність реалізовано через поле `parent_comment_id` і рекурсивну побудову дерева `buildCommentTree()` на сервері.
- **Окрема колекція `post_versions`**: історія редагувань не роздуває основний документ посту та не перевищує ліміт 16 МБ BSON.
- **Геолокація (`posts.location`)**: стандарт GeoJSON `Point` (`[longitude, latitude]`) з індексом `2dsphere`.

## 3. Стратегія індексування

- **Унікальні індекси:** `users.username`, `users.email`, `categories.slug`, `categories.name`, `posts.slug`, `(post_versions.post_id, post_versions.version)`.
- **Складені індекси:** `(author.user_id, created_at DESC)`, `(category.category_id, status)`, `(status, published_at DESC)`, `(notifications.recipient_user_id, is_read, created_at DESC)`.
- **Частковий індекс:** `posts.created_at DESC` з `partialFilterExpression: { status: "published" }`.
- **Multikey індекс:** `posts.tags`.
- **Текстовий індекс:** `{ title: "text", content: "text", excerpt: "text" }` з `default_language: "none"` (українські тексти) та вагами `title: 10, excerpt: 4, content: 2`.
- **Геопросторовий індекс:** `posts.location: "2dsphere"`.
