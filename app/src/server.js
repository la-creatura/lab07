const path = require("path");
const express = require("express");
const { connectDB, getDB, ObjectId, toObjectId, buildCommentTree, slugify } = require("./db");
const { TTLCache } = require("./cache");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const cache = new TTLCache(Number(process.env.CACHE_TTL_SECONDS || 60));

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "../public")));

function invalidatePostCaches() {
  cache.invalidatePrefix("posts:");
  cache.invalidatePrefix("analytics:");
  cache.invalidatePrefix("meta:");
}

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await getDB().admin().ping();
    res.json({ status: "ok", cache: cache.stats() });
  } catch (err) {
    res.status(500).json({ status: "error", error: err.message });
  }
});

// Meta: categories, users, tags (cached)
app.get("/api/meta", async (req, res) => {
  try {
    const cacheKey = "meta:all";
    const cached = cache.get(cacheKey);
    if (cached) {
      res.set("X-Cache", "HIT");
      return res.json(cached);
    }

    const db = getDB();
    const [categories, authors, tagsAgg] = await Promise.all([
      db.collection("categories").find({}, { projection: { name: 1, slug: 1, description: 1, statistics: 1 } }).sort({ name: 1 }).toArray(),
      db.collection("users").find({ role: { $in: ["author", "admin"] } }, { projection: { username: 1, role: 1, "profile.full_name": 1, "profile.avatar_url": 1 } }).sort({ username: 1 }).toArray(),
      db.collection("posts").aggregate([
        { $match: { status: "published" } },
        { $unwind: "$tags" },
        { $group: { _id: "$tags", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
        { $project: { _id: 0, tag: "$_id", count: 1 } }
      ]).toArray()
    ]);

    const payload = { categories, authors, tags: tagsAgg };
    cache.set(cacheKey, payload, 60);
    res.set("X-Cache", "MISS");
    res.json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load metadata" });
  }
});

// GET /api/posts — пагінація через агрегаційний pipeline ($facet), фільтр за категорією, тегами (множинними), повнотекстовий пошук
app.get("/api/posts", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 9));
    const category = (req.query.category || "").trim();
    const tagsParam = (req.query.tags || "").trim();
    const q = (req.query.q || "").trim();
    const status = (req.query.status || "published").trim();
    const sortBy = (req.query.sort || "newest").trim();
    const useCache = req.query.nocache !== "1";

    const cacheKey = `posts:${page}:${limit}:${category}:${tagsParam}:${q}:${status}:${sortBy}`;
    if (useCache) {
      const cached = cache.get(cacheKey);
      if (cached) {
        res.set("X-Cache", "HIT");
        return res.json(cached);
      }
    }

    const match = {};
    if (status && status !== "all") match.status = status;
    if (category) {
      const catId = toObjectId(category);
      match["category.category_id"] = catId ? catId : { $exists: true };
      if (!catId) match["category.name"] = category;
    }
    if (tagsParam) {
      const tagsList = tagsParam.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
      if (tagsList.length > 0) {
        match.tags = { $all: tagsList };
      }
    }
    if (q) {
      match.$or = [
        { title: { $regex: q, $options: "i" } },
        { content: { $regex: q, $options: "i" } },
        { excerpt: { $regex: q, $options: "i" } },
        { tags: { $regex: q, $options: "i" } }
      ];
    }

    let sortStage = { created_at: -1, _id: -1 };
    if (sortBy === "views") sortStage = { "statistics.views": -1, _id: -1 };
    else if (sortBy === "likes") sortStage = { "statistics.likes": -1, _id: -1 };
    else if (sortBy === "comments") sortStage = { "statistics.comments_count": -1, _id: -1 };

    const pipeline = [
      { $match: match },
      { $sort: sortStage },
      {
        $facet: {
          items: [
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                title: 1,
                slug: 1,
                excerpt: 1,
                author: 1,
                category: 1,
                tags: 1,
                featured_image: 1,
                status: 1,
                version: 1,
                location: 1,
                statistics: 1,
                created_at: 1,
                published_at: 1
              }
            }
          ],
          total: [{ $count: "count" }]
        }
      }
    ];

    const result = await getDB().collection("posts").aggregate(pipeline).toArray();
    const items = result[0]?.items || [];
    const total = result[0]?.total?.[0]?.count || 0;
    const payload = {
      items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit))
      }
    };

    if (useCache) cache.set(cacheKey, payload, 60);
    res.set("X-Cache", "MISS");
    res.json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch posts" });
  }
});

// GET /api/posts/search/text — MongoDB $text search з textScore
app.get("/api/posts/search/text", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    if (!q) return res.json({ items: [] });

    const items = await getDB().collection("posts")
      .find(
        { $text: { $search: q }, status: "published" },
        { projection: { title: 1, slug: 1, excerpt: 1, author: 1, category: 1, tags: 1, statistics: 1, score: { $meta: "textScore" } } }
      )
      .sort({ score: { $meta: "textScore" } })
      .limit(20)
      .toArray();
    res.json({ items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/posts/nearby — геопросторовий пошук постів (2dsphere)
app.get("/api/posts/nearby", async (req, res) => {
  try {
    const lon = parseFloat(req.query.lon);
    const lat = parseFloat(req.query.lat);
    const maxDistanceKm = Math.min(2000, Math.max(1, parseFloat(req.query.radius_km) || 150));

    if (Number.isNaN(lon) || Number.isNaN(lat)) {
      return res.status(400).json({ error: "Valid lon and lat query params required" });
    }

    const items = await getDB().collection("posts").aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: [lon, lat] },
          distanceField: "distance_meters",
          maxDistance: maxDistanceKm * 1000,
          spherical: true,
          query: { status: "published" }
        }
      },
      { $limit: 20 },
      {
        $project: {
          title: 1,
          slug: 1,
          excerpt: 1,
          author: 1,
          category: 1,
          tags: 1,
          location: 1,
          statistics: 1,
          distance_km: { $round: [{ $divide: ["$distance_meters", 1000] }, 2] }
        }
      }
    ]).toArray();

    res.json({ center: { lon, lat }, radius_km: maxDistanceKm, items });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/posts/:id — детальний перегляд + інкремент переглядів + рекурсивне дерево коментарів
app.get("/api/posts/:id", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });

    const db = getDB();
    const post = await db.collection("posts").findOneAndUpdate(
      { _id: postId },
      { $inc: { "statistics.views": 1 } },
      { returnDocument: "after" }
    );

    if (!post) return res.status(404).json({ error: "Post not found" });

    const showAllComments = req.query.all_comments === "1";
    const visibleComments = showAllComments
      ? (post.comments || [])
      : (post.comments || []).filter((c) => c.status === "approved");

    res.json({
      ...post,
      comments_tree: buildCommentTree(visibleComments)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load post" });
  }
});

// POST /api/posts — створення нового посту
app.post("/api/posts", async (req, res) => {
  try {
    const { title, content, excerpt, author_id, category_id, tags, status, city, lon, lat } = req.body || {};
    if (!title || title.trim().length < 3) return res.status(400).json({ error: "Назва має містити щонайменше 3 символи." });
    if (!content || content.trim().length < 50) return res.status(400).json({ error: "Текст статті має містити щонайменше 50 символів." });

    const db = getDB();
    const authorDoc = toObjectId(author_id)
      ? await db.collection("users").findOne({ _id: toObjectId(author_id) })
      : await db.collection("users").findOne({ role: "author" });
    const catDoc = toObjectId(category_id)
      ? await db.collection("categories").findOne({ _id: toObjectId(category_id) })
      : await db.collection("categories").findOne({});

    if (!authorDoc || !catDoc) {
      return res.status(400).json({ error: "Invalid author_id or category_id" });
    }

    const parsedTags = Array.isArray(tags)
      ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : String(tags || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);

    const now = new Date();
    const postStatus = ["draft", "published", "archived"].includes(status) ? status : "published";
    const coordsLon = Number.isFinite(parseFloat(lon)) ? parseFloat(lon) : 25.3249;
    const coordsLat = Number.isFinite(parseFloat(lat)) ? parseFloat(lat) : 50.7472;

    const newPost = {
      title: title.trim(),
      slug: slugify(title),
      content: content.trim(),
      excerpt: (excerpt && excerpt.trim()) || content.trim().slice(0, 140) + "...",
      author: {
        user_id: authorDoc._id,
        username: authorDoc.username,
        avatar_url: authorDoc.profile?.avatar_url || ""
      },
      category: {
        category_id: catDoc._id,
        name: catDoc.name
      },
      tags: parsedTags.length ? parsedTags : ["mongodb"],
      featured_image: `https://picsum.photos/seed/${Date.now()}/800/400`,
      status: postStatus,
      version: 1,
      location: {
        type: "Point",
        coordinates: [coordsLon, coordsLat],
        city: (city && city.trim()) || "Луцьк"
      },
      comments: [],
      statistics: { views: 0, likes: 0, dislikes: 0, comments_count: 0 },
      created_at: now,
      updated_at: now,
      published_at: postStatus === "published" ? now : null
    };

    const result = await db.collection("posts").insertOne(newPost);
    await Promise.all([
      db.collection("users").updateOne({ _id: authorDoc._id }, { $inc: { "statistics.posts_count": 1 } }),
      db.collection("categories").updateOne({ _id: catDoc._id }, { $inc: { "statistics.posts_count": 1 } }),
      db.collection("post_versions").insertOne({
        post_id: result.insertedId,
        version: 1,
        edited_by: authorDoc.username,
        reason: "Початкова публікація",
        created_at: now,
        snapshot: { title: newPost.title, excerpt: newPost.excerpt, content: newPost.content, tags: newPost.tags, status: newPost.status }
      })
    ]);

    invalidatePostCaches();
    res.status(201).json({ id: result.insertedId, post: { _id: result.insertedId, ...newPost } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/posts/:id — редагування посту з версіонуванням (зберігає попередній знімок у post_versions)
app.put("/api/posts/:id", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });

    const db = getDB();
    const existing = await db.collection("posts").findOne({ _id: postId });
    if (!existing) return res.status(404).json({ error: "Post not found" });

    const { title, excerpt, content, tags, status, reason, edited_by } = req.body || {};
    const nextVersion = (existing.version || 1) + 1;
    const now = new Date();

    const updatedFields = {
      title: title ? title.trim() : existing.title,
      excerpt: excerpt ? excerpt.trim() : existing.excerpt,
      content: content ? content.trim() : existing.content,
      tags: Array.isArray(tags)
        ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
        : (typeof tags === "string" ? tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean) : existing.tags),
      status: ["draft", "published", "archived"].includes(status) ? status : existing.status,
      version: nextVersion,
      updated_at: now
    };

    // Записуємо новий знімок версії
    await db.collection("post_versions").insertOne({
      post_id: postId,
      version: nextVersion,
      edited_by: (edited_by && edited_by.trim()) || existing.author.username,
      reason: (reason && reason.trim()) || "Редагування статті",
      created_at: now,
      snapshot: {
        title: updatedFields.title,
        excerpt: updatedFields.excerpt,
        content: updatedFields.content,
        tags: updatedFields.tags,
        status: updatedFields.status
      }
    });

    const updated = await db.collection("posts").findOneAndUpdate(
      { _id: postId },
      { $set: updatedFields },
      { returnDocument: "after" }
    );

    invalidatePostCaches();
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/posts/:id/versions — історія версій посту
app.get("/api/posts/:id/versions", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });

    const versions = await getDB().collection("post_versions")
      .find({ post_id: postId })
      .sort({ version: -1 })
      .toArray();
    res.json({ versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/posts/:id/rollback — відкат до обраної версії
app.post("/api/posts/:id/rollback", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    const targetVersion = parseInt(req.body?.version, 10);
    if (!postId || !targetVersion) return res.status(400).json({ error: "Valid post id and version required" });

    const db = getDB();
    const existing = await db.collection("posts").findOne({ _id: postId });
    const verDoc = await db.collection("post_versions").findOne({ post_id: postId, version: targetVersion });
    if (!existing || !verDoc) return res.status(404).json({ error: "Post or target version not found" });

    const nextVersion = (existing.version || 1) + 1;
    const now = new Date();
    const restored = {
      title: verDoc.snapshot.title,
      excerpt: verDoc.snapshot.excerpt,
      content: verDoc.snapshot.content,
      tags: verDoc.snapshot.tags,
      status: verDoc.snapshot.status,
      version: nextVersion,
      updated_at: now
    };

    await db.collection("post_versions").insertOne({
      post_id: postId,
      version: nextVersion,
      edited_by: "admin",
      reason: `Відкат до версії v${targetVersion}`,
      created_at: now,
      snapshot: { ...verDoc.snapshot }
    });

    const updated = await db.collection("posts").findOneAndUpdate(
      { _id: postId },
      { $set: restored },
      { returnDocument: "after" }
    );

    invalidatePostCaches();
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/posts/:id — видалення посту
app.delete("/api/posts/:id", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });

    const db = getDB();
    const deleted = await db.collection("posts").findOneAndDelete({ _id: postId });
    if (!deleted) return res.status(404).json({ error: "Post not found" });

    await db.collection("post_versions").deleteMany({ post_id: postId });
    invalidatePostCaches();
    res.json({ deleted: true, id: postId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/posts/:id/like та /dislike
app.post("/api/posts/:id/like", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });
    const updated = await getDB().collection("posts").findOneAndUpdate(
      { _id: postId },
      { $inc: { "statistics.likes": 1 } },
      { returnDocument: "after", projection: { statistics: 1 } }
    );
    if (!updated) return res.status(404).json({ error: "Post not found" });
    invalidatePostCaches();
    res.json(updated.statistics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/posts/:id/dislike", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });
    const updated = await getDB().collection("posts").findOneAndUpdate(
      { _id: postId },
      { $inc: { "statistics.dislikes": 1 } },
      { returnDocument: "after", projection: { statistics: 1 } }
    );
    if (!updated) return res.status(404).json({ error: "Post not found" });
    invalidatePostCaches();
    res.json(updated.statistics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/posts/:id/comments — додавання коментаря або вкладеної відповіді + автосповіщення автору
app.post("/api/posts/:id/comments", async (req, res) => {
  try {
    const postId = toObjectId(req.params.id);
    if (!postId) return res.status(400).json({ error: "Invalid post id" });

    const { text, username, parent_comment_id, auto_approve } = req.body || {};
    if (!text || !text.trim()) return res.status(400).json({ error: "Текст коментаря не може бути порожнім." });

    const db = getDB();
    const post = await db.collection("posts").findOne({ _id: postId });
    if (!post) return res.status(404).json({ error: "Post not found" });

    const cleanUser = (username && username.trim()) || "guest_reader";
    const userDoc = await db.collection("users").findOne({ username: cleanUser });
    const commentObj = {
      comment_id: new ObjectId(),
      parent_comment_id: parent_comment_id && toObjectId(parent_comment_id) ? toObjectId(parent_comment_id) : null,
      author: {
        user_id: userDoc ? userDoc._id : new ObjectId(),
        username: userDoc ? userDoc.username : cleanUser
      },
      text: text.trim(),
      created_at: new Date(),
      status: auto_approve === false ? "pending" : "approved",
      likes: 0
    };

    await db.collection("posts").updateOne(
      { _id: postId },
      {
        $push: { comments: commentObj },
        $inc: { "statistics.comments_count": 1 }
      }
    );

    // Створюємо сповіщення автору посту
    await db.collection("notifications").insertOne({
      recipient_user_id: post.author.user_id,
      recipient_username: post.author.username,
      post_id: post._id,
      post_title: post.title,
      from_username: commentObj.author.username,
      message: commentObj.parent_comment_id
        ? `Нова відповідь у коментарях від @${commentObj.author.username} під постом "${post.title}"`
        : `Новий коментар від @${commentObj.author.username}: "${commentObj.text.slice(0, 70)}"`,
      is_read: false,
      created_at: new Date()
    });

    invalidatePostCaches();
    res.status(201).json({ comment: commentObj });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/moderation/comments — список коментарів для модерації (за замовчуванням pending)
app.get("/api/moderation/comments", async (req, res) => {
  try {
    const status = (req.query.status || "pending").trim();
    const matchStage = status === "all" ? {} : { "comments.status": status };

    const items = await getDB().collection("posts").aggregate([
      { $unwind: "$comments" },
      ...(status === "all" ? [] : [{ $match: matchStage }]),
      { $sort: { "comments.created_at": -1 } },
      { $limit: 50 },
      {
        $project: {
          _id: 0,
          post_id: "$_id",
          post_title: "$title",
          comment_id: "$comments.comment_id",
          author: "$comments.author.username",
          text: "$comments.text",
          status: "$comments.status",
          created_at: "$comments.created_at"
        }
      }
    ]).toArray();

    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/posts/:postId/comments/:commentId/moderate — зміна статусу коментаря
app.patch("/api/posts/:postId/comments/:commentId/moderate", async (req, res) => {
  try {
    const postId = toObjectId(req.params.postId);
    const commentId = toObjectId(req.params.commentId);
    const status = req.body?.status;

    if (!postId || !commentId || !["pending", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Invalid postId, commentId, or status" });
    }

    const result = await getDB().collection("posts").updateOne(
      { _id: postId, "comments.comment_id": commentId },
      { $set: { "comments.$.status": status } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: "Comment not found" });

    invalidatePostCaches();
    res.json({ updated: true, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/notifications та PATCH /api/notifications/:id/read
app.get("/api/notifications", async (req, res) => {
  try {
    const items = await getDB().collection("notifications")
      .find({})
      .sort({ created_at: -1 })
      .limit(30)
      .toArray();
    const unread = items.filter((n) => !n.is_read).length;
    res.json({ unread, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/notifications/:id/read", async (req, res) => {
  try {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid notification id" });
    await getDB().collection("notifications").updateOne({ _id: id }, { $set: { is_read: true } });
    res.json({ updated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/analytics — агрегована статистика для дашборду з графіками (кешована)
app.get("/api/analytics", async (req, res) => {
  try {
    const cacheKey = "analytics:summary";
    const cached = cache.get(cacheKey);
    if (cached && req.query.nocache !== "1") {
      res.set("X-Cache", "HIT");
      return res.json(cached);
    }

    const db = getDB();
    const [topAuthors, categories, tags, commentTotals, commentStatuses] = await Promise.all([
      db.collection("posts").aggregate([
        { $match: { status: "published" } },
        {
          $group: {
            _id: "$author.username",
            posts_count: { $sum: 1 },
            total_views: { $sum: "$statistics.views" },
            total_likes: { $sum: "$statistics.likes" }
          }
        },
        { $sort: { posts_count: -1, total_views: -1 } },
        { $limit: 10 },
        { $project: { _id: 0, username: "$_id", posts_count: 1, total_views: 1, total_likes: 1 } }
      ]).toArray(),
      db.collection("posts").aggregate([
        { $match: { status: "published" } },
        {
          $group: {
            _id: "$category.name",
            posts_count: { $sum: 1 },
            total_views: { $sum: "$statistics.views" },
            avg_likes: { $avg: "$statistics.likes" }
          }
        },
        { $sort: { posts_count: -1 } },
        { $project: { _id: 0, category: "$_id", posts_count: 1, total_views: 1, avg_likes: { $round: ["$avg_likes", 1] } } }
      ]).toArray(),
      db.collection("posts").aggregate([
        { $match: { status: "published" } },
        { $unwind: "$tags" },
        { $group: { _id: "$tags", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
        { $project: { _id: 0, tag: "$_id", count: 1 } }
      ]).toArray(),
      db.collection("posts").aggregate([
        {
          $group: {
            _id: null,
            total_posts: { $sum: 1 },
            published_posts: { $sum: { $cond: [{ $eq: ["$status", "published"] }, 1, 0] } },
            total_views: { $sum: "$statistics.views" },
            total_likes: { $sum: "$statistics.likes" },
            total_comments: { $sum: "$statistics.comments_count" },
            avg_comments_per_post: { $avg: "$statistics.comments_count" }
          }
        },
        {
          $project: {
            _id: 0,
            total_posts: 1,
            published_posts: 1,
            total_views: 1,
            total_likes: 1,
            total_comments: 1,
            avg_comments_per_post: { $round: ["$avg_comments_per_post", 2] }
          }
        }
      ]).toArray(),
      db.collection("posts").aggregate([
        { $unwind: "$comments" },
        { $group: { _id: "$comments.status", count: { $sum: 1 } } },
        { $project: { _id: 0, status: "$_id", count: 1 } }
      ]).toArray()
    ]);

    const payload = {
      overview: commentTotals[0] || { total_posts: 0, published_posts: 0, total_views: 0, total_likes: 0, total_comments: 0, avg_comments_per_post: 0 },
      top_authors: topAuthors,
      categories,
      tags,
      comment_statuses: commentStatuses,
      cache: cache.stats()
    };

    cache.set(cacheKey, payload, 60);
    res.set("X-Cache", "MISS");
    res.json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Cache stats & manual clear
app.get("/api/cache/stats", (req, res) => {
  res.json(cache.stats());
});

app.post("/api/cache/clear", (req, res) => {
  cache.clear();
  res.json({ cleared: true, cache: cache.stats() });
});

// Start server
connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[API] TechBlog UA server running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
