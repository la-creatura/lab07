// 02_seed_data.js
// Реалістичне наповнення БД blog_system: 20 користувачів, 10 категорій, 60 постів, 300+ коментарів (з вкладеними відповідями)

const blog = db.getSiblingDB("blog_system");
print("\n=== [02] Заповнення БД 'blog_system' ===");

// Детермінований генератор псевдовипадкових чисел для відтворюваності
let seed = 4207;
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
function pick(arr) {
  return arr[Math.floor(rand() * arr.length)];
}
function randInt(min, max) {
  return Math.floor(rand() * (max - min + 1)) + min;
}

const fullNames = [
  "Олексій Коваленко", "Марія Бондаренко", "Іван Ткаченко", "Анна Мельник", "Дмитро Шевченко",
  "Софія Кравчук", "Максим Олійник", "Олена Поліщук", "Андрій Савченко", "Наталія Лисенко",
  "Тарас Мороз", "Юлія Павленко", "Артем Захарченко", "Ірина Руденко", "Богдан Петренко",
  "Катерина Гончар", "Віктор Тимошенко", "Дарина Сидоренко", "Роман Клименко", "Вікторія Марченко"
];

const usernames = [
  "oleksiy_dev", "maria_admin", "ivan_backend", "anna_ml", "dmytro_ops",
  "sofia_ui", "maksym_sec", "olena_cloud", "andrii_arch", "nataliia_qa",
  "taras_js", "yuliia_py", "artem_go", "iryna_data", "bohdan_mobile",
  "kateryna_ux", "viktor_reader", "daryna_reader", "roman_reader", "viktoriia_reader"
];

// 2 admins, 12 authors, 6 readers = 20 users
const roles = [
  "author", "admin", "author", "author", "author",
  "author", "author", "author", "author", "author",
  "author", "author", "author", "admin", "reader",
  "reader", "reader", "reader", "reader", "reader"
];

const now = Date.now();
const dayMs = 24 * 60 * 60 * 1000;

const users = usernames.map((username, i) => ({
  username,
  email: `${username}@techblog.ua`,
  password_hash: "$2b$10$" + "a".repeat(53), // демонстраційний 60-символьний bcrypt-формат
  role: roles[i],
  status: "active",
  profile: {
    full_name: fullNames[i],
    bio: `Інженер та автор матеріалів на платформі TechBlog UA (${roles[i]}).`,
    avatar_url: `https://api.dicebear.com/9.x/identicon/svg?seed=${username}`,
    website: i % 3 === 0 ? `https://${username}.dev` : null
  },
  statistics: { posts_count: Int32(0), comments_count: Int32(0) },
  created_at: new Date(now - randInt(60, 420) * dayMs),
  last_login: new Date(now - randInt(0, 7) * dayMs)
}));

blog.users.insertMany(users);
const allUsers = blog.users.find().toArray();
const authors = allUsers.filter((u) => u.role === "author");

// 10 categories
const categoryDefs = [
  { name: "Веброзробка", slug: "web-development", description: "Frontend, Backend, REST API та сучасні фреймворки." },
  { name: "Бази даних", slug: "databases", description: "NoSQL, PostgreSQL, індексування, реплікація та шардинг." },
  { name: "DevOps", slug: "devops", description: "Docker, Kubernetes, CI/CD та моніторинг систем." },
  { name: "Штучний інтелект", slug: "ai", description: "LLM, машинне навчання, RAG та практична аналітика." },
  { name: "Хмарні технології", slug: "cloud", description: "Архітектура хмарних сервісів, serverless та IaC." },
  { name: "Безпека", slug: "security", description: "Аутентифікація, OWASP, шифрування та аудит." },
  { name: "Мобільна розробка", slug: "mobile", description: "Android, iOS, Kotlin, Swift та кросплатформність." },
  { name: "UX/UI дизайн", slug: "ux-ui", description: "Дизайн-системи, доступність та дослідження користувачів." },
  { name: "Архітектура ПЗ", slug: "architecture", description: "Мікросервіси, DDD, подійно-орієнтовані системи." },
  { name: "Тестування", slug: "testing", description: "Автоматизація E2E, навантажувальне тестування та QA." }
];

blog.categories.insertMany(
  categoryDefs.map((c) => ({
    ...c,
    parent_id: null,
    statistics: { posts_count: Int32(0) },
    created_at: new Date(now - 400 * dayMs)
  }))
);
const allCategories = blog.categories.find().toArray();

const cities = [
  { city: "Луцьк", coords: [25.3249, 50.7472] },
  { city: "Київ", coords: [30.5234, 50.4501] },
  { city: "Львів", coords: [24.0297, 49.8397] },
  { city: "Рівне", coords: [26.2516, 50.6199] },
  { city: "Івано-Франківськ", coords: [24.7111, 48.9226] },
  { city: "Харків", coords: [36.2304, 49.9935] },
  { city: "Одеса", coords: [30.7233, 46.4825] },
  { city: "Вінниця", coords: [28.4682, 49.2331] }
];

const tagsPool = [
  "mongodb", "nosql", "nodejs", "express", "javascript", "typescript",
  "docker", "kubernetes", "postgresql", "rest-api", "caching", "security",
  "react", "python", "ai", "performance", "testing", "cloud"
];

const topicTemplates = [
  "Оптимізація індексів у MongoDB для високонавантажених систем",
  "Проєктування документних схем: embedding vs referencing",
  "Агрегаційний pipeline та пагінація через $facet",
  "Побудова RESTful API на Node.js та Express.js",
  "Кешування запитів у вебзастосунках: TTL та інвалідація",
  "Docker Compose для локальної розробки мікросервісів",
  "Геопросторові запити 2dsphere у MongoDB на реальних координатах",
  "Порівняння PostgreSQL та MongoDB на прикладі блог-платформи",
  "Захист REST API: валідація даних та профілактика XSS",
  "Патерни Bucket і Computed у NoSQL-системах",
  "Реплікація та відмовостійкість кластера MongoDB",
  "Модерація контенту та робота з вкладеними коментарями"
];

const commentTexts = [
  "Дуже структурований і корисний матеріал, дякую за приклади!",
  "Цікаво порівняти це з нашим досвідом міграції з PostgreSQL.",
  "Чи варто використовувати $facet, якщо колекція перевищує мільйон документів?",
  "Спробував індекси на тестовому стенді — час відповіді впав у кілька разів.",
  "Хороша стаття, але хотілося б побачити ще більше деталей про моніторинг.",
  "Чудовий розбір патернів проєктування схем, зберігаю у закладки!",
  "А як ви обробляєте інвалідацію кешу при масовому оновленні документів?",
  "Супер пояснення різниці між embedding та referencing."
];

const replyTexts = [
  "Дякую за запитання! Для великих offset краще переходити на cursor-based пагінацію.",
  "Повністю погоджуюсь, для транзакцій ми теж лишили PostgreSQL.",
  "Класний результат! Також перевірте покриті (covered) індекси.",
  "Оновив статтю й додав коментар щодо стратегії інвалідації за префіксом."
];

const postsCount = 60;
const posts = [];
const notifications = [];
const authorPostCount = {};
const categoryPostCount = {};
const userCommentCount = {};

for (let i = 0; i < postsCount; i++) {
  const author = authors[i % authors.length];
  const category = allCategories[i % allCategories.length];
  const cityInfo = cities[i % cities.length];
  const baseTitle = topicTemplates[i % topicTemplates.length];
  const createdAt = new Date(now - randInt(1, 180) * dayMs);

  // 2–4 унікальні теги
  const postTags = [];
  const tCount = randInt(2, 4);
  while (postTags.length < tCount) {
    const t = pick(tagsPool);
    if (!postTags.includes(t)) postTags.push(t);
  }

  // 4–6 кореневих коментарів + 1–2 вкладені відповіді на пост => > 300 коментарів
  const rootCount = randInt(4, 6);
  const comments = [];
  for (let c = 0; c < rootCount; c++) {
    const cUser = pick(allUsers);
    const rootId = new ObjectId();
    const statusRoll = rand();
    const cStatus = statusRoll < 0.78 ? "approved" : statusRoll < 0.92 ? "pending" : "rejected";
    const cDate = new Date(createdAt.getTime() + randInt(1, 72) * 3600 * 1000);

    comments.push({
      comment_id: rootId,
      parent_comment_id: null,
      author: { user_id: cUser._id, username: cUser.username },
      text: pick(commentTexts),
      created_at: cDate,
      status: cStatus,
      likes: Int32(randInt(0, 24))
    });
    userCommentCount[cUser._id] = (userCommentCount[cUser._id] || 0) + 1;

    // Сповіщення автору для частини останніх коментарів
    if (i < 15 && c === 0 && cUser._id.toString() !== author._id.toString()) {
      notifications.push({
        recipient_user_id: author._id,
        recipient_username: author.username,
        post_slug: `post-${i + 1}`,
        post_title: `${baseTitle} (#${i + 1})`,
        from_username: cUser.username,
        message: `Новий коментар від @${cUser.username}: "${comments[comments.length - 1].text.slice(0, 60)}..."`,
        is_read: rand() < 0.4,
        created_at: cDate
      });
    }

    // Вкладена відповідь (Level 3: recursive replies)
    if (c === 0 || (c === 1 && rand() < 0.5)) {
      const rUser = c === 0 ? author : pick(allUsers);
      const rDate = new Date(cDate.getTime() + randInt(1, 24) * 3600 * 1000);
      comments.push({
        comment_id: new ObjectId(),
        parent_comment_id: rootId,
        author: { user_id: rUser._id, username: rUser.username },
        text: pick(replyTexts),
        created_at: rDate,
        status: "approved",
        likes: Int32(randInt(0, 12))
      });
      userCommentCount[rUser._id] = (userCommentCount[rUser._id] || 0) + 1;
    }
  }

  const slug = `post-${i + 1}-${category.slug}`;
  const content =
    `${baseTitle}. Практичний розбір архітектури та підходів для категорії «${category.name}» (${cityInfo.city}). ` +
    `У цьому матеріалі розглядаються реальні сценарії використання MongoDB, індексування, кешування запитів, ` +
    `валідація JSON Schema та інтеграція з RESTful API на Node.js/Express. ` +
    `Особливу увагу приділено балансу між швидкістю читання денормалізованих документів і підтримкою узгодженості даних.`;

  posts.push({
    title: `${baseTitle} (#${i + 1})`,
    slug,
    content,
    excerpt: `Практичний гайд із категорії «${category.name}»: ключові патерни, метрики та приклади коду.`,
    author: {
      user_id: author._id,
      username: author.username,
      avatar_url: author.profile.avatar_url
    },
    category: {
      category_id: category._id,
      name: category.name
    },
    tags: postTags,
    featured_image: `https://picsum.photos/seed/blog${i + 1}/800/400`,
    status: i < 57 ? "published" : "draft",
    version: Int32(1),
    location: {
      type: "Point",
      coordinates: [
        cityInfo.coords[0] + (rand() - 0.5) * 0.04,
        cityInfo.coords[1] + (rand() - 0.5) * 0.04
      ],
      city: cityInfo.city
    },
    comments,
    statistics: {
      views: Int32(randInt(80, 2400)),
      likes: Int32(randInt(10, 210)),
      dislikes: Int32(randInt(0, 18)),
      comments_count: Int32(comments.length)
    },
    created_at: createdAt,
    updated_at: createdAt,
    published_at: i < 57 ? createdAt : null
  });

  authorPostCount[author._id] = (authorPostCount[author._id] || 0) + 1;
  categoryPostCount[category._id] = (categoryPostCount[category._id] || 0) + 1;
}

const insertedPosts = blog.posts.insertMany(posts);

// Оновлення лічильників у users і categories (Computed Pattern)
Object.keys(authorPostCount).forEach((uid) => {
  blog.users.updateOne(
    { _id: new ObjectId(uid) },
    { $set: { "statistics.posts_count": Int32(authorPostCount[uid]) } }
  );
});
Object.keys(userCommentCount).forEach((uid) => {
  blog.users.updateOne(
    { _id: new ObjectId(uid) },
    { $set: { "statistics.comments_count": Int32(userCommentCount[uid]) } }
  );
});
Object.keys(categoryPostCount).forEach((cid) => {
  blog.categories.updateOne(
    { _id: new ObjectId(cid) },
    { $set: { "statistics.posts_count": Int32(categoryPostCount[cid]) } }
  );
});

// Додаємо post_id до notifications та вставляємо їх
const postIdBySlug = {};
blog.posts.find({}, { slug: 1 }).forEach((p) => {
  postIdBySlug[p.slug] = p._id;
});
const finalNotifications = notifications.map((n) => ({
  recipient_user_id: n.recipient_user_id,
  recipient_username: n.recipient_username,
  post_id: postIdBySlug[n.post_slug.replace(/^post-(\d+)$/, (m, num) => {
    const found = posts.find((x) => x.slug.startsWith(`post-${num}-`));
    return found ? found.slug : m;
  })] || null,
  post_title: n.post_title,
  from_username: n.from_username,
  message: n.message,
  is_read: n.is_read,
  created_at: n.created_at
}));
if (finalNotifications.length > 0) {
  blog.notifications.insertMany(finalNotifications);
}

// Збереження початкової історії v1 для перших 5 постів (демо версіонування)
const samplePosts = blog.posts.find().limit(5).toArray();
blog.post_versions.insertMany(
  samplePosts.map((p) => ({
    post_id: p._id,
    version: Int32(1),
    edited_by: p.author.username,
    reason: "Початкова публікація",
    created_at: p.created_at,
    snapshot: {
      title: p.title,
      excerpt: p.excerpt,
      content: p.content,
      tags: p.tags,
      status: p.status
    }
  }))
);

const totalCommentsAgg = blog.posts.aggregate([
  { $group: { _id: null, total: { $sum: { $size: "$comments" } } } }
]).toArray();
const totalComments = totalCommentsAgg[0] ? totalCommentsAgg[0].total : 0;

print(`Створено -> users: ${blog.users.countDocuments()}, categories: ${blog.categories.countDocuments()}, posts: ${blog.posts.countDocuments()}, comments: ${totalComments}, notifications: ${blog.notifications.countDocuments()}, versions: ${blog.post_versions.countDocuments()}`);
