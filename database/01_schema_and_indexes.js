// 01_schema_and_indexes.js
// Створення колекцій blog_system з JSON Schema валідацією та індексами (Рівень 1–3)

const dbName = "blog_system";
const blog = db.getSiblingDB(dbName);

print(`\n=== [01] Ініціалізація БД '${dbName}' ===`);

["users", "categories", "posts", "post_versions", "notifications"].forEach((col) => {
  if (blog.getCollectionNames().includes(col)) {
    blog.getCollection(col).drop();
  }
});

// 1. users
blog.createCollection("users", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["username", "email", "password_hash", "role", "status", "created_at"],
      properties: {
        username: { bsonType: "string", minLength: 3, maxLength: 30 },
        email: {
          bsonType: "string",
          pattern: "^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$"
        },
        password_hash: { bsonType: "string", minLength: 60 },
        role: { enum: ["admin", "author", "reader"] },
        status: { enum: ["active", "suspended", "deleted"] },
        profile: {
          bsonType: "object",
          properties: {
            full_name: { bsonType: "string" },
            bio: { bsonType: "string" },
            avatar_url: { bsonType: "string" },
            website: { bsonType: ["string", "null"] }
          }
        },
        statistics: {
          bsonType: "object",
          properties: {
            posts_count: { bsonType: "int", minimum: 0 },
            comments_count: { bsonType: "int", minimum: 0 }
          }
        },
        created_at: { bsonType: "date" },
        last_login: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// 2. categories
blog.createCollection("categories", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["name", "slug", "created_at"],
      properties: {
        name: { bsonType: "string", minLength: 2, maxLength: 50 },
        slug: { bsonType: "string", pattern: "^[a-z0-9-]+$" },
        description: { bsonType: "string" },
        parent_id: { bsonType: ["objectId", "null"] },
        statistics: {
          bsonType: "object",
          properties: {
            posts_count: { bsonType: "int", minimum: 0 }
          }
        },
        created_at: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// 3. posts (вбудовані коментарі з підтримкою модерації та вкладеності, GeoJSON location, version)
blog.createCollection("posts", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["title", "slug", "content", "author", "category", "status", "created_at"],
      properties: {
        title: { bsonType: "string", minLength: 3, maxLength: 200 },
        slug: { bsonType: "string", pattern: "^[a-z0-9-]+$" },
        content: { bsonType: "string", minLength: 50 },
        excerpt: { bsonType: "string" },
        author: {
          bsonType: "object",
          required: ["user_id", "username"],
          properties: {
            user_id: { bsonType: "objectId" },
            username: { bsonType: "string" },
            avatar_url: { bsonType: "string" }
          }
        },
        category: {
          bsonType: "object",
          required: ["category_id", "name"],
          properties: {
            category_id: { bsonType: "objectId" },
            name: { bsonType: "string" }
          }
        },
        tags: { bsonType: "array", items: { bsonType: "string" } },
        featured_image: { bsonType: "string" },
        status: { enum: ["draft", "published", "archived"] },
        version: { bsonType: "int", minimum: 1 },
        location: {
          bsonType: "object",
          required: ["type", "coordinates"],
          properties: {
            type: { enum: ["Point"] },
            coordinates: {
              bsonType: "array",
              minItems: 2,
              maxItems: 2,
              items: { bsonType: "double" }
            },
            city: { bsonType: "string" }
          }
        },
        comments: {
          bsonType: "array",
          items: {
            bsonType: "object",
            required: ["comment_id", "author", "text", "created_at", "status"],
            properties: {
              comment_id: { bsonType: "objectId" },
              parent_comment_id: { bsonType: ["objectId", "null"] },
              author: {
                bsonType: "object",
                required: ["user_id", "username"],
                properties: {
                  user_id: { bsonType: "objectId" },
                  username: { bsonType: "string" }
                }
              },
              text: { bsonType: "string", minLength: 1 },
              created_at: { bsonType: "date" },
              status: { enum: ["pending", "approved", "rejected"] },
              likes: { bsonType: "int", minimum: 0 }
            }
          }
        },
        statistics: {
          bsonType: "object",
          properties: {
            views: { bsonType: "int", minimum: 0 },
            likes: { bsonType: "int", minimum: 0 },
            dislikes: { bsonType: "int", minimum: 0 },
            comments_count: { bsonType: "int", minimum: 0 }
          }
        },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" },
        published_at: { bsonType: ["date", "null"] }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// 4. post_versions (історія редагувань постів)
blog.createCollection("post_versions");

// 5. notifications (сповіщення авторів про нові коментарі)
blog.createCollection("notifications");

// --- Індекси ---
blog.users.createIndex({ username: 1 }, { unique: true, name: "idx_users_username_unique" });
blog.users.createIndex({ email: 1 }, { unique: true, name: "idx_users_email_unique" });
blog.users.createIndex({ created_at: -1 }, { name: "idx_users_created_at" });

blog.categories.createIndex({ slug: 1 }, { unique: true, name: "idx_categories_slug_unique" });
blog.categories.createIndex({ name: 1 }, { unique: true, name: "idx_categories_name_unique" });

blog.posts.createIndex({ slug: 1 }, { unique: true, name: "idx_posts_slug_unique" });
blog.posts.createIndex({ "author.user_id": 1, created_at: -1 }, { name: "idx_posts_author_date" });
blog.posts.createIndex({ "category.category_id": 1, status: 1 }, { name: "idx_posts_category_status" });
blog.posts.createIndex({ status: 1, published_at: -1 }, { name: "idx_posts_status_published" });
blog.posts.createIndex({ created_at: -1 }, { partialFilterExpression: { status: "published" }, name: "idx_posts_published_partial" });
blog.posts.createIndex({ tags: 1 }, { name: "idx_posts_tags" });
blog.posts.createIndex({ location: "2dsphere" }, { name: "idx_posts_location_2dsphere" });
blog.posts.createIndex(
  { title: "text", content: "text", excerpt: "text" },
  { default_language: "none", weights: { title: 10, excerpt: 4, content: 2 }, name: "idx_posts_text_none" }
);

blog.post_versions.createIndex({ post_id: 1, version: -1 }, { unique: true, name: "idx_post_versions_post_ver" });
blog.notifications.createIndex({ recipient_user_id: 1, is_read: 1, created_at: -1 }, { name: "idx_notifications_recipient" });

print("Створено колекції:", blog.getCollectionNames().join(", "));
print("Індекси posts:", blog.posts.getIndexes().map((i) => i.name).join(", "));
