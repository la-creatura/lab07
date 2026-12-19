// 03_aggregations.js
// Демонстрація агрегаційних запитів рівня 1 і 2

const blog = db.getSiblingDB("blog_system");
print("\n=== [03] Агрегаційні запити blog_system ===");

print("\n1. Топ-10 авторів за кількістю опублікованих постів:");
blog.posts.aggregate([
  { $match: { status: "published" } },
  {
    $group: {
      _id: "$author.user_id",
      username: { $first: "$author.username" },
      posts_count: { $sum: 1 },
      total_views: { $sum: "$statistics.views" },
      total_likes: { $sum: "$statistics.likes" }
    }
  },
  { $sort: { posts_count: -1, total_views: -1 } },
  { $limit: 10 },
  {
    $project: {
      _id: 0,
      username: 1,
      posts_count: 1,
      total_views: 1,
      avg_views: { $round: [{ $divide: ["$total_views", "$posts_count"] }, 1] }
    }
  }
]).forEach((d) => print(`  - @${d.username}: ${d.posts_count} постів, ${d.total_views} переглядів (сер. ${d.avg_views})`));

print("\n2. Популярні категорії за кількістю постів:");
blog.posts.aggregate([
  { $match: { status: "published" } },
  {
    $group: {
      _id: "$category.name",
      posts_count: { $sum: 1 },
      total_views: { $sum: "$statistics.views" },
      avg_likes: { $avg: "$statistics.likes" }
    }
  },
  { $sort: { posts_count: -1, total_views: -1 } },
  { $project: { _id: 0, category: "$_id", posts_count: 1, total_views: 1, avg_likes: { $round: ["$avg_likes", 1] } } }
]).forEach((d) => print(`  - ${d.category}: ${d.posts_count} постів, сер. ${d.avg_likes} лайків`));

print("\n3. Статистика коментарів:");
const cStats = blog.posts.aggregate([
  {
    $group: {
      _id: null,
      total_posts: { $sum: 1 },
      total_comments: { $sum: "$statistics.comments_count" },
      avg_comments_per_post: { $avg: "$statistics.comments_count" },
      max_comments: { $max: "$statistics.comments_count" }
    }
  },
  { $project: { _id: 0, total_posts: 1, total_comments: 1, avg_comments_per_post: { $round: ["$avg_comments_per_post", 2] }, max_comments: 1 } }
]).toArray();
printjson(cStats[0]);

print("\n4. Топ-10 тегів:");
blog.posts.aggregate([
  { $match: { status: "published" } },
  { $unwind: "$tags" },
  { $group: { _id: "$tags", count: { $sum: 1 }, avg_views: { $avg: "$statistics.views" } } },
  { $sort: { count: -1 } },
  { $limit: 10 },
  { $project: { _id: 0, tag: "$_id", posts_count: "$count", avg_views: { $round: ["$avg_views", 0] } } }
]).forEach((d) => print(`  - #${d.tag}: ${d.posts_count} постів (сер. ${d.avg_views} переглядів)`));

print("\n5. Пагінація через агрегаційний pipeline ($facet), сторінка 1 по 5 постів:");
const page1 = blog.posts.aggregate([
  { $match: { status: "published" } },
  { $sort: { published_at: -1, _id: -1 } },
  {
    $facet: {
      items: [
        { $skip: 0 },
        { $limit: 5 },
        { $project: { _id: 0, title: 1, "author.username": 1, "statistics.views": 1 } }
      ],
      total: [{ $count: "count" }]
    }
  }
]).toArray()[0];
print(`Усього опублікованих: ${page1.total[0].count}, повернуто на сторінці 1: ${page1.items.length}`);
