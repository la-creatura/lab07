const { MongoClient, ObjectId } = require("mongodb");

const MONGO_URL = process.env.MONGO_URL || "mongodb://localhost:27018";
const DB_NAME = process.env.MONGO_DB || "blog_system";

const client = new MongoClient(MONGO_URL, { maxPoolSize: 20 });
let dbInstance = null;

async function connectDB() {
  if (!dbInstance) {
    await client.connect();
    dbInstance = client.db(DB_NAME);
    console.log(`[DB] Connected to ${MONGO_URL}/${DB_NAME}`);
  }
  return dbInstance;
}

function getDB() {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return dbInstance;
}

function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

// Рекурсивна побудова дерева вкладених коментарів (parent_comment_id -> replies[])
function buildCommentTree(flatComments = []) {
  const map = new Map();
  const roots = [];

  for (const c of flatComments) {
    const key = String(c.comment_id);
    map.set(key, { ...c, replies: [] });
  }

  for (const node of map.values()) {
    if (node.parent_comment_id) {
      const parent = map.get(String(node.parent_comment_id));
      if (parent) {
        parent.replies.push(node);
        continue;
      }
    }
    roots.push(node);
  }

  const sortRec = (list) => {
    list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    list.forEach((n) => sortRec(n.replies));
  };
  sortRec(roots);
  return roots;
}

function slugify(text) {
  const base = String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "post"}-${Date.now().toString(36)}`;
}

module.exports = {
  connectDB,
  getDB,
  client,
  ObjectId,
  toObjectId,
  buildCommentTree,
  slugify
};
