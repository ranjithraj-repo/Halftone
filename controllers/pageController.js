import { config } from '../config/env.js';
import { getStoreData, toEmbeddedJson } from '../services/storeData.js';
import {
  blogTopicSlug,
  blogTopicPath,
  blogPostPath,
  findBlogTopicBySlug,
  findPublishedBlogBySlug,
} from '../services/blogUrls.js';

function sanitizePublicStoreData(data) {
  const settings = data?.settings && typeof data.settings === 'object'
    ? { ...data.settings, orderNotifyEmail: '' }
    : { orderNotifyEmail: '' };
  const products = Array.isArray(data?.products)
    ? data.products.map((prod) => {
        if (!prod || typeof prod !== 'object') return prod;
        const { costPrice: _c, ...publicProd } = prod;
        if (Array.isArray(publicProd.variants)) {
          publicProd.variants = publicProd.variants.map((variant) => {
            if (!variant || typeof variant !== 'object') return variant;
            const { costPrice: _vc, ...publicVariant } = variant;
            return publicVariant;
          });
        }
        return publicProd;
      })
    : [];
  return {
    ...data,
    settings,
    coupons: [],
    products,
  };
}

const PAGES = {
  home: {
    view: 'pages/home',
    title: (s) => s.homeTitle || 'Halftoned.in | Leave Your Mark — Paper Stationery & Memory Keepsakes',
    description: (s) =>
      s.homeMetaDesc ||
      'Half Tone (Halftoned.in) crafts tactile calendars, daily memory journals, and photo stickers designed for Half-Toned People to write, sketch, explore, and leave their mark.',
  },
  shop: {
    view: 'pages/shop',
    title: (s) => `Shop — ${s.brandName || 'Halftoned.in'}`,
    description: (s) =>
      s.shopMetaDesc ||
      'Shop Half Tone weekly calendars, trip-based calendars, daily memory journals, hand screen-printed desk calendars, and photo stickers.',
  },
  about: {
    view: 'pages/about',
    title: () => 'About Us — Half Tone (Halftoned.in) · Umamaheswari Prints (Est. 1995)',
    description: () =>
      'The story of Half Tone (Halftoned.in) and Umamaheswari Prints, Choolaimedu, Chennai — paper stationery built to help Half-Toned People ink their moments and leave their mark.',
  },
  blogs: {
    view: 'pages/blogs',
    title: (s, data, req) => {
      const base = data?.blogSettings?.pageTitle || 'Half Tone Blogs';
      const brand = s.brandName || 'Halftoned.in';
      const topicParam = req?.params?.topic;
      if (topicParam) {
        const matched = findBlogTopicBySlug(data, topicParam);
        if (matched) return `${matched} · ${base} — ${brand}`;
      }
      return `${base} — ${brand}`;
    },
    description: (_s, data) =>
      data?.blogSettings?.pageDesc ||
      'Stories from our Chennai pressroom — screen printing, tactile papers, travel cards, and community discussions.',
  },
  blogPost: {
    view: 'pages/blog-post',
    title: (s, data, req) => {
      const post = findPublishedBlogBySlug(data, req?.params?.slug || req?.params?.topic);
      if (post) return `${post.title} — ${s.brandName || 'Halftoned.in'}`;
      return `Article Not Found — ${s.brandName || 'Halftoned.in'}`;
    },
    description: (_s, data, req) => {
      const post = findPublishedBlogBySlug(data, req?.params?.slug || req?.params?.topic);
      if (post?.excerpt) return post.excerpt;
      return (
        data?.blogSettings?.pageDesc ||
        'Stories from our Chennai pressroom — screen printing, tactile papers, travel cards, and community discussions.'
      );
    },
  },
  editor: {
    view: 'pages/editor',
    title: () => 'Halftoned.in — Storefront Editor',
    description: () => '',
  },
  oms: {
    view: 'pages/oms',
    title: () => 'Halftoned.in — Order Management (OMS)',
    description: () => '',
  },
  crm: {
    view: 'pages/crm',
    title: () => 'Halftoned.in — Customer & Revenue CRM',
    description: () => '',
  },
};

export const renderPage = (key) => async (req, res) => {
  const page = PAGES[key];
  const data = await getStoreData();
  const settings = data.settings || {};
  const isAdminPage = ['editor', 'oms', 'crm'].includes(key);

  if (key === 'blogs') {
    const queryPostSlug = typeof req.query?.post === 'string' ? req.query.post.trim() : '';
    if (queryPostSlug) {
      const post = findPublishedBlogBySlug(data, queryPostSlug);
      if (post) return res.redirect(301, blogPostPath(post));
    }
    if (req.params?.topic) {
      const postByTopicParam = findPublishedBlogBySlug(data, req.params.topic);
      if (postByTopicParam) return res.redirect(301, blogPostPath(postByTopicParam));
    } else if (typeof req.query?.topic === 'string' && req.query.topic.trim()) {
      const qTopic = req.query.topic.trim();
      const target = qTopic.toLowerCase() === 'all'
        ? '/blogs'
        : blogTopicPath(findBlogTopicBySlug(data, qTopic) || qTopic);
      return res.redirect(301, target);
    }
  }

  if (key === 'blogPost') {
    const slug = String(req.params?.slug || '').trim();
    const post = findPublishedBlogBySlug(data, slug);
    if (post) {
      if (req.params?.topic && blogTopicSlug(post.topic) !== blogTopicSlug(req.params.topic)) {
        return res.redirect(301, blogPostPath(post));
      }
    } else {
      res.status(404);
    }
  }

  const embeddedData = isAdminPage ? data : sanitizePublicStoreData(data);
  if (isAdminPage) {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
  } else {
    res.set('Cache-Control', 'no-cache');
  }
  res.render(page.view, {
    title: page.title(settings, data, req),
    description: page.description(settings, data, req),
    storeDataJson: toEmbeddedJson(embeddedData),
    adminPaths: isAdminPage ? config.admin.paths : null,
  });
};
