const state = {
  page: 1,
  limit: 9,
  category: "",
  tags: new Set(),
  q: "",
  sort: "newest",
  geo: null,
  meta: { categories: [], authors: [], tags: [] },
  charts: {},
  currentPost: null,
  modStatus: "pending"
};

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function fmtDate(d) {
  const dt = new Date(d);
  return isNaN(dt) ? "" : dt.toLocaleDateString("uk-UA");
}

function updateCacheBadge(res) {
  const header = res.headers.get("X-Cache");
  if (!header) return;
  const el = document.getElementById("cacheBadge");
  el.textContent = `CACHE: ${header}`;
  el.className = `cache-pill ${header.toLowerCase()}`;
}

async function apiFetch(url, options) {
  const res = await fetch(url, options);
  updateCacheBadge(res);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// Tabs
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById(`tab-${tab}`).classList.add("active");
    if (tab === "analytics") loadAnalytics();
    if (tab === "moderation") loadModeration(state.modStatus);
    if (tab === "notifications") loadNotifications();
  });
});

// Modals
document.querySelectorAll("[data-close]").forEach((el) => {
  el.addEventListener("click", () => {
    document.getElementById(el.dataset.close).classList.add("hidden");
  });
});

async function loadMeta() {
  const meta = await apiFetch("/api/meta");
  state.meta = meta;

  const catSel = document.getElementById("categorySelect");
  const formCat = document.getElementById("formCategorySelect");
  const formAuth = document.getElementById("formAuthorSelect");

  catSel.innerHTML = `<option value="">Усі категорії</option>` +
    meta.categories.map((c) => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join("");
  formCat.innerHTML = meta.categories.map((c) => `<option value="${esc(c._id)}">${esc(c.name)}</option>`).join("");
  formAuth.innerHTML = meta.authors.map((a) => `<option value="${esc(a._id)}">@${esc(a.username)} (${esc(a.role)})</option>`).join("");

  const tagCloud = document.getElementById("tagCloud");
  tagCloud.innerHTML = meta.tags.slice(0, 12).map((t) =>
    `<button class="tag-chip ${state.tags.has(t.tag) ? "active" : ""}" data-tag="${esc(t.tag)}">#${esc(t.tag)} (${t.count})</button>`
  ).join("");
  tagCloud.querySelectorAll(".tag-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const tg = chip.dataset.tag;
      if (state.tags.has(tg)) state.tags.delete(tg);
      else state.tags.add(tg);
      chip.classList.toggle("active");
      state.geo = null;
      state.page = 1;
      loadPosts();
    });
  });
}

async function loadPosts() {
  const grid = document.getElementById("postsGrid");
  const pag = document.getElementById("pagination");
  const info = document.getElementById("activeFilterInfo");

  if (state.geo) {
    const [lon, lat, label] = state.geo;
    const data = await apiFetch(`/api/posts/nearby?lon=${lon}&lat=${lat}&radius_km=150`);
    info.textContent = `📍 Геопошук (2dsphere): пости у радіусі 150 км від міста ${label} (знайдено: ${data.items.length})`;
    info.classList.remove("hidden");
    pag.innerHTML = "";
    renderPostCards(data.items, true);
    return;
  }

  info.classList.add("hidden");
  const params = new URLSearchParams({
    page: state.page,
    limit: state.limit,
    sort: state.sort
  });
  if (state.category) params.set("category", state.category);
  if (state.tags.size) params.set("tags", Array.from(state.tags).join(","));
  if (state.q) params.set("q", state.q);

  const data = await apiFetch(`/api/posts?${params.toString()}`);
  renderPostCards(data.items, false);
  renderPagination(data.pagination);
}

function renderPostCards(items, showDistance) {
  const grid = document.getElementById("postsGrid");
  if (!items.length) {
    grid.innerHTML = `<div class="empty-state">За обраними фільтрами постів не знайдено.</div>`;
    return;
  }
  grid.innerHTML = items.map((p) => `
    <article class="post-card" data-id="${esc(p._id)}">
      <img src="${esc(p.featured_image || `https://picsum.photos/seed/${esc(p._id)}/800/400`)}" alt="${esc(p.title)}" loading="lazy">
      <div class="post-card-body">
        <div class="post-category">${esc(p.category?.name || "")}${showDistance && p.distance_km != null ? ` • ${p.distance_km} км` : ""}</div>
        <h3 class="post-title">${esc(p.title)}</h3>
        <p class="post-excerpt">${esc(p.excerpt || "")}</p>
        <div class="post-tags">
          ${(p.tags || []).map((t) => `<span class="post-tag">#${esc(t)}</span>`).join("")}
        </div>
        <div class="post-footer">
          <span>@${esc(p.author?.username || "")} • ${esc(p.location?.city || "")}</span>
          <span>👁 ${p.statistics?.views ?? 0} &nbsp;❤️ ${p.statistics?.likes ?? 0} &nbsp;💬 ${p.statistics?.comments_count ?? 0}</span>
        </div>
      </div>
    </article>
  `).join("");

  grid.querySelectorAll(".post-card").forEach((card) => {
    card.addEventListener("click", () => openPostModal(card.dataset.id));
  });
}

function renderPagination(p) {
  const el = document.getElementById("pagination");
  if (p.total_pages <= 1) { el.innerHTML = ""; return; }
  let html = "";
  for (let i = 1; i <= p.total_pages; i++) {
    html += `<button class="page-btn ${i === p.page ? "active" : ""}" data-page="${i}">${i}</button>`;
  }
  el.innerHTML = html;
  el.querySelectorAll(".page-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.page = Number(b.dataset.page);
      loadPosts();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
}

function renderCommentsTree(nodes) {
  if (!nodes.length) return `<p class="empty-state" style="padding:12px;">Коментарів поки немає.</p>`;
  return nodes.map((c) => `
    <div class="comment-card">
      <div class="comment-head">
        <span><strong>@${esc(c.author?.username)}</strong> • ${fmtDate(c.created_at)}</span>
        <button class="btn btn-sm btn-ghost reply-trigger" data-cid="${esc(c.comment_id)}">Відповісти</button>
      </div>
      <p>${esc(c.text)}</p>
      <div id="reply-box-${esc(c.comment_id)}" class="hidden" style="margin-top:8px; display:flex; gap:6px;">
        <input type="text" class="input grow" placeholder="Ваша відповідь..." id="reply-input-${esc(c.comment_id)}">
        <button class="btn btn-sm btn-primary reply-send" data-cid="${esc(c.comment_id)}">Надіслати</button>
      </div>
      ${c.replies && c.replies.length ? `<div class="comment-replies">${renderCommentsTree(c.replies)}</div>` : ""}
    </div>
  `).join("");
}

async function openPostModal(postId) {
  const post = await apiFetch(`/api/posts/${postId}`);
  state.currentPost = post;
  const body = document.getElementById("postModalBody");
  body.innerHTML = `
    <img class="detail-hero" src="${esc(post.featured_image || "")}" alt="${esc(post.title)}">
    <div class="post-category">${esc(post.category?.name)} • v${post.version || 1} • ${esc(post.location?.city || "")}</div>
    <h2>${esc(post.title)}</h2>
    <div class="detail-meta">
      <span>👤 @${esc(post.author?.username)}</span>
      <span>📅 ${fmtDate(post.created_at)}</span>
      <span>👁 ${post.statistics?.views ?? 0} переглядів</span>
      <span>💬 ${post.statistics?.comments_count ?? 0} коментарів</span>
    </div>
    <div class="post-tags" style="margin-bottom:12px;">
      ${(post.tags || []).map((t) => `<span class="post-tag">#${esc(t)}</span>`).join("")}
    </div>
    <p>${esc(post.content)}</p>

    <div class="detail-actions">
      <button id="likeBtn" class="btn btn-sm btn-primary">👍 Подобається (${post.statistics?.likes ?? 0})</button>
      <button id="dislikeBtn" class="btn btn-sm btn-ghost">👎 (${post.statistics?.dislikes ?? 0})</button>
      <button id="toggleEditBtn" class="btn btn-sm btn-ghost">✏️ Редагувати (нова версія)</button>
      <button id="toggleVersionsBtn" class="btn btn-sm btn-ghost">🕘 Історія версій</button>
    </div>

    <div id="editBox" class="section-divider hidden">
      <h4>Редагування статті</h4>
      <div class="form-stack">
        <input type="text" id="editTitle" class="input" value="${esc(post.title)}">
        <textarea id="editContent" class="input textarea" rows="4">${esc(post.content)}</textarea>
        <input type="text" id="editReason" class="input" placeholder="Причина редагування (для історії версій)">
        <div class="form-actions">
          <button id="saveEditBtn" class="btn btn-sm btn-primary">Зберегти нову версію</button>
        </div>
      </div>
    </div>

    <div id="versionsBox" class="section-divider hidden">
      <h4>Історія версій</h4>
      <div id="versionsList">Завантаження...</div>
    </div>

    <div class="section-divider">
      <h3>Коментарі</h3>
      <form id="newCommentForm" class="form-stack" style="margin-bottom:14px;">
        <div class="form-grid">
          <input type="text" id="commentUser" class="input" placeholder="Ваш username (напр. viktor_reader)" value="viktor_reader">
          <label style="flex-direction:row; align-items:center; gap:8px;">
            <input type="checkbox" id="commentPending"> Надіслати на модерацію (pending)
          </label>
        </div>
        <div style="display:flex; gap:8px;">
          <input type="text" id="commentText" class="input grow" placeholder="Напишіть коментар..." required>
          <button type="submit" class="btn btn-primary">Коментувати</button>
        </div>
      </form>
      <div id="commentsContainer">${renderCommentsTree(post.comments_tree || [])}</div>
    </div>
  `;

  document.getElementById("postModal").classList.remove("hidden");

  document.getElementById("likeBtn").onclick = async () => {
    const s = await apiFetch(`/api/posts/${postId}/like`, { method: "POST" });
    document.getElementById("likeBtn").textContent = `👍 Подобається (${s.likes})`;
  };
  document.getElementById("dislikeBtn").onclick = async () => {
    const s = await apiFetch(`/api/posts/${postId}/dislike`, { method: "POST" });
    document.getElementById("dislikeBtn").textContent = `👎 (${s.dislikes})`;
  };
  document.getElementById("toggleEditBtn").onclick = () => {
    document.getElementById("editBox").classList.toggle("hidden");
  };
  document.getElementById("saveEditBtn").onclick = async () => {
    await apiFetch(`/api/posts/${postId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: document.getElementById("editTitle").value,
        content: document.getElementById("editContent").value,
        reason: document.getElementById("editReason").value || "Оновлено через веб-інтерфейс"
      })
    });
    openPostModal(postId);
    loadPosts();
  };
  document.getElementById("toggleVersionsBtn").onclick = async () => {
    const box = document.getElementById("versionsBox");
    box.classList.toggle("hidden");
    if (!box.classList.contains("hidden")) {
      const data = await apiFetch(`/api/posts/${postId}/versions`);
      const list = document.getElementById("versionsList");
      list.innerHTML = data.versions.length
        ? data.versions.map((v) => `
          <div class="version-item">
            <div><strong>v${v.version}</strong> — ${esc(v.reason)} <span style="color:var(--muted)">(${esc(v.edited_by)}, ${fmtDate(v.created_at)})</span></div>
            <button class="btn btn-sm btn-ghost rollback-btn" data-ver="${v.version}">Відкотити</button>
          </div>
        `).join("")
        : "<p class='empty-state' style='padding:8px;'>Немає збережених версій.</p>";
      list.querySelectorAll(".rollback-btn").forEach((rb) => {
        rb.onclick = async () => {
          await apiFetch(`/api/posts/${postId}/rollback`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version: Number(rb.dataset.ver) })
          });
          openPostModal(postId);
          loadPosts();
        };
      });
    }
  };

  document.getElementById("newCommentForm").onsubmit = async (e) => {
    e.preventDefault();
    const text = document.getElementById("commentText").value.trim();
    if (!text) return;
    await apiFetch(`/api/posts/${postId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        username: document.getElementById("commentUser").value.trim(),
        auto_approve: !document.getElementById("commentPending").checked
      })
    });
    openPostModal(postId);
    loadNotificationsBadge();
  };

  body.querySelectorAll(".reply-trigger").forEach((btn) => {
    btn.onclick = () => document.getElementById(`reply-box-${btn.dataset.cid}`).classList.toggle("hidden");
  });
  body.querySelectorAll(".reply-send").forEach((btn) => {
    btn.onclick = async () => {
      const text = document.getElementById(`reply-input-${btn.dataset.cid}`).value.trim();
      if (!text) return;
      await apiFetch(`/api/posts/${postId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          username: document.getElementById("commentUser").value.trim() || "viktor_reader",
          parent_comment_id: btn.dataset.cid,
          auto_approve: true
        })
      });
      openPostModal(postId);
      loadNotificationsBadge();
    };
  });
}

// Create Post
document.getElementById("openCreateBtn").onclick = () => {
  document.getElementById("createModal").classList.remove("hidden");
};
document.getElementById("createPostForm").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const [city, lon, lat] = fd.get("cityPreset").split("|");
  const errEl = document.getElementById("createFormError");
  errEl.classList.add("hidden");
  try {
    await apiFetch("/api/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: fd.get("title"),
        author_id: fd.get("author_id"),
        category_id: fd.get("category_id"),
        tags: fd.get("tags"),
        excerpt: fd.get("excerpt"),
        content: fd.get("content"),
        city,
        lon: parseFloat(lon),
        lat: parseFloat(lat)
      })
    });
    e.target.reset();
    document.getElementById("createModal").classList.add("hidden");
    state.page = 1;
    await loadMeta();
    await loadPosts();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
};

// Filters
document.getElementById("searchBtn").onclick = () => {
  state.q = document.getElementById("searchInput").value.trim();
  state.category = document.getElementById("categorySelect").value;
  state.sort = document.getElementById("sortSelect").value;
  state.geo = null;
  state.page = 1;
  loadPosts();
};
document.getElementById("searchInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("searchBtn").click();
});
document.getElementById("categorySelect").onchange = () => document.getElementById("searchBtn").click();
document.getElementById("sortSelect").onchange = () => document.getElementById("searchBtn").click();
document.getElementById("resetFiltersBtn").onclick = () => {
  state.q = "";
  state.category = "";
  state.sort = "newest";
  state.tags.clear();
  state.geo = null;
  state.page = 1;
  document.getElementById("searchInput").value = "";
  document.getElementById("categorySelect").value = "";
  document.getElementById("sortSelect").value = "newest";
  document.querySelectorAll(".tag-chip").forEach((c) => c.classList.remove("active"));
  loadPosts();
};
document.querySelectorAll("[data-geo]").forEach((btn) => {
  btn.onclick = () => {
    const [lon, lat, label] = btn.dataset.geo.split(",");
    state.geo = [lon, lat, label];
    loadPosts();
  };
});

// Analytics
async function loadAnalytics() {
  const data = await apiFetch("/api/analytics");
  const ov = data.overview;
  document.getElementById("kpiGrid").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Опубліковано постів</div><div class="kpi-value">${ov.published_posts}</div></div>
    <div class="kpi-card"><div class="kpi-label">Усього переглядів</div><div class="kpi-value">${ov.total_views.toLocaleString("uk-UA")}</div></div>
    <div class="kpi-card"><div class="kpi-label">Усього лайків</div><div class="kpi-value">${ov.total_likes.toLocaleString("uk-UA")}</div></div>
    <div class="kpi-card"><div class="kpi-label">Коментарів (сер./пост)</div><div class="kpi-value">${ov.total_comments} (${ov.avg_comments_per_post})</div></div>
  `;
  const c = data.cache;
  document.getElementById("cacheStatsText").textContent =
    ` записів=${c.entries}, HIT=${c.hits}, MISS=${c.misses}, hit-rate=${c.hit_rate_percent}%, TTL=${c.default_ttl_seconds}s`;

  renderBarChart("authorsChart", data.top_authors.map((a) => a.username), data.top_authors.map((a) => a.posts_count), "Постів", "#38bdf8");
  renderBarChart("categoriesChart", data.categories.map((x) => x.category), data.categories.map((x) => x.posts_count), "Постів", "#818cf8");
  renderBarChart("tagsChart", data.tags.map((t) => `#${t.tag}`), data.tags.map((t) => t.count), "Згадувань", "#34d399");
  renderDoughnutChart("commentsChart", data.comment_statuses.map((s) => s.status), data.comment_statuses.map((s) => s.count));
}

function renderBarChart(id, labels, values, label, color) {
  if (state.charts[id]) state.charts[id].destroy();
  state.charts[id] = new Chart(document.getElementById(id), {
    type: "bar",
    data: { labels, datasets: [{ label, data: values, backgroundColor: color, borderRadius: 6 }] },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(51,65,85,0.4)" } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(51,65,85,0.4)" }, beginAtZero: true }
      }
    }
  });
}

function renderDoughnutChart(id, labels, values) {
  if (state.charts[id]) state.charts[id].destroy();
  const colors = labels.map((l) => l === "approved" ? "#22c55e" : l === "pending" ? "#f59e0b" : "#ef4444");
  state.charts[id] = new Chart(document.getElementById(id), {
    type: "doughnut",
    data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 0 }] },
    options: { responsive: true, plugins: { legend: { labels: { color: "#e2e8f0" } } } }
  });
}

document.getElementById("clearCacheBtn").onclick = async () => {
  await apiFetch("/api/cache/clear", { method: "POST" });
  loadAnalytics();
};

// Moderation
document.querySelectorAll(".mod-filter").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".mod-filter").forEach((b) => { b.classList.remove("btn-primary"); b.classList.add("btn-ghost"); });
    btn.classList.add("btn-primary");
    btn.classList.remove("btn-ghost");
    state.modStatus = btn.dataset.status;
    loadModeration(state.modStatus);
  };
});

async function loadModeration(status) {
  const data = await apiFetch(`/api/moderation/comments?status=${status}`);
  const list = document.getElementById("moderationList");
  if (!data.items.length) {
    list.innerHTML = `<div class="empty-state">Коментарів зі статусом "${esc(status)}" немає.</div>`;
    return;
  }
  list.innerHTML = data.items.map((c) => `
    <div class="list-item">
      <div style="flex:1;">
        <div style="font-size:0.8rem; color:var(--muted); margin-bottom:4px;">
          <span class="status-pill status-${esc(c.status)}">${esc(c.status)}</span>
          &nbsp; <strong>@${esc(c.author)}</strong> • до «${esc(c.post_title)}» • ${fmtDate(c.created_at)}
        </div>
        <p>${esc(c.text)}</p>
      </div>
      <div class="btn-group">
        <button class="btn btn-sm btn-success mod-action" data-pid="${esc(c.post_id)}" data-cid="${esc(c.comment_id)}" data-st="approved">Схвалити</button>
        <button class="btn btn-sm btn-danger mod-action" data-pid="${esc(c.post_id)}" data-cid="${esc(c.comment_id)}" data-st="rejected">Відхилити</button>
      </div>
    </div>
  `).join("");

  list.querySelectorAll(".mod-action").forEach((btn) => {
    btn.onclick = async () => {
      await apiFetch(`/api/posts/${btn.dataset.pid}/comments/${btn.dataset.cid}/moderate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: btn.dataset.st })
      });
      loadModeration(state.modStatus);
    };
  });
}

// Notifications
async function loadNotificationsBadge() {
  const data = await apiFetch("/api/notifications");
  const badge = document.getElementById("notifBadge");
  if (data.unread > 0) {
    badge.textContent = data.unread;
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
  return data;
}

async function loadNotifications() {
  const data = await loadNotificationsBadge();
  const list = document.getElementById("notificationsList");
  if (!data.items.length) {
    list.innerHTML = `<div class="empty-state">Сповіщень поки немає.</div>`;
    return;
  }
  list.innerHTML = data.items.map((n) => `
    <div class="list-item ${n.is_read ? "" : "unread"}">
      <div>
        <div style="font-size:0.8rem; color:var(--muted);">Для <strong>@${esc(n.recipient_username)}</strong> • ${fmtDate(n.created_at)}</div>
        <p>${esc(n.message)}</p>
      </div>
      ${n.is_read ? `<span style="font-size:0.78rem; color:var(--muted);">Прочитано</span>` : `<button class="btn btn-sm btn-ghost mark-read-btn" data-id="${esc(n._id)}">Прочитати</button>`}
    </div>
  `).join("");

  list.querySelectorAll(".mark-read-btn").forEach((btn) => {
    btn.onclick = async () => {
      await apiFetch(`/api/notifications/${btn.dataset.id}/read`, { method: "PATCH" });
      loadNotifications();
    };
  });
}
document.getElementById("refreshNotifBtn").onclick = loadNotifications;

// Boot
(async function init() {
  await loadMeta();
  await loadPosts();
  await loadNotificationsBadge();
})();
