/**
 * Shared blog topic/article URL builders and lookup helpers (server-side).
 * Mirrors public/js/store-core.js URL helpers so server routes and client links agree.
 */

export function blogTopicSlug(topic) {
  const raw = String(topic || 'pressroom')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return raw || 'pressroom';
}

export function blogTopicPath(topic) {
  const t = String(topic || '').trim();
  if (!t || t.toLowerCase() === 'all') return '/blogs';
  return `/blogs/${blogTopicSlug(t)}`;
}

export function blogPostPath(post) {
  if (!post || !post.id) return '/blogs';
  return `/blogs/${blogTopicSlug(post.topic)}/${encodeURIComponent(String(post.id))}`;
}

export function getPublishedBlogs(data) {
  return (Array.isArray(data?.blogs) ? data.blogs : []).filter(
    (b) => b && b.published !== false && String(b.title || '').trim(),
  );
}

export function findBlogTopicBySlug(data, topicSlug) {
  const target = blogTopicSlug(topicSlug);
  const posts = getPublishedBlogs(data);
  const match = posts.find((b) => blogTopicSlug(b.topic) === target);
  return match ? String(match.topic).trim() : null;
}

export function findPublishedBlogBySlug(data, slug) {
  const target = String(slug || '').trim();
  if (!target) return null;
  return getPublishedBlogs(data).find((b) => b.id === target) || null;
}
