import { Marked } from 'marked';

const ARTICLE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RELATED_HEADING = 'Related Articles';

function articleVariants(articles) {
  return articles.flatMap((article) =>
    article.bundle.article.variants.map((variant) => ({
      article,
      variant
    }))
  );
}

export function containsRawHtml(source) {
  const marked = new Marked({ gfm: true, breaks: false });
  const tokens = marked.lexer(String(source));
  let found = false;
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'html') found = true;
  });
  return found;
}

function inlineText(token) {
  if (Array.isArray(token.tokens) && token.tokens.length > 0) {
    return token.tokens.map(inlineText).join('');
  }
  return String(token.text ?? '');
}

function inlineTextSegments(token) {
  if (Array.isArray(token.tokens) && token.tokens.length > 0) {
    return token.tokens.flatMap(inlineTextSegments);
  }
  return [{ text: String(token.text ?? ''), literal: token.type === 'codespan' }];
}

export function collectMarkdownLinks(source) {
  const marked = new Marked({ gfm: true, breaks: false });
  const tokens = marked.lexer(String(source));
  const links = [];
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'link') {
      links.push({
        href: String(token.href),
        text: inlineText(token),
        textSegments: inlineTextSegments(token)
      });
    }
  });
  return links;
}

// Marked preserves semicolon-terminated character references in href
// attributes. Match the browser-visible ASCII managed route, not its source
// spelling. The HTML named-character-reference table has six semicolon
// names whose values consist solely of managed-route ASCII characters or
// ignored C0 whitespace: sol, num, quest, fjlig, Tab, NewLine.
// Preserve the raw suffix otherwise: reinterpreting its entities a second time
// would change the query/fragment data when Marked renders the projection.
function managedRoutePathAndSuffix(value) {
  let routePath = '';
  let suffix = '';
  const units = /&#([0-9]{1,7});|&#[xX]([0-9a-fA-F]{1,6});|&(sol|num|quest|fjlig|Tab|NewLine);|./gs;
  for (const unit of value.matchAll(units)) {
    let decoded = unit[0];
    if (unit[1] || unit[2]) {
      const code = Number.parseInt(unit[1] ?? unit[2], unit[1] ? 10 : 16);
      // HTML numeric references to NUL or invalid Unicode scalars become
      // replacement characters rather than browser-trimmable controls.
      decoded = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code) : '\uFFFD';
    } else if (unit[3]) {
      decoded = { sol: '/', num: '#', quest: '?', fjlig: 'fj', Tab: '\t', NewLine: '\n' }[unit[3]];
    } else if (/^[\u0000-\u0020]$/.test(decoded)) {
      // Marked percent-encodes literal spaces/controls before rendering href.
      // Unlike character references, these are meaningful URL path bytes.
      decoded = encodeURIComponent(decoded);
    }
    if (decoded === '?' || decoded === '#') {
      suffix = decoded + value.slice(unit.index + unit[0].length);
      break;
    }
    routePath += decoded;
  }
  // URL parsing ignores ASCII tabs/newlines and trims boundary C0 controls/spaces.
  // Before a query or fragment, however, a space belongs to the path. The
  // compiler still enforces its existing control-character restrictions.
  routePath = routePath.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  if (!suffix) routePath = routePath.replace(/[\u0000-\u0020]+$/, '');
  return { routePath, suffix };
}

export function managedArticleRoute(href) {
  if (typeof href !== 'string') return null;
  const { routePath, suffix } = managedRoutePathAndSuffix(href);
  if (!routePath.startsWith('/') || routePath.startsWith('//') || routePath === '/') return null;

  const match = routePath.match(/^\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/?)$/);
  if (!match) return null;
  return {
    slug: match[1],
    canonical: match[2] === '/',
    href: routePath + suffix
  };
}

export function relatedArticlesSection(source) {
  const lines = String(source).replace(/\r\n/g, '\n').split('\n');
  const starts = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() === `## ${RELATED_HEADING}`) starts.push(index);
  }
  if (starts.length === 0) return null;
  if (starts.length > 1) throw new Error(`duplicate ## ${RELATED_HEADING} section`);

  const start = starts[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^#{1,2}\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

function relatedArticleEntries(source) {
  const section = relatedArticlesSection(source);
  if (section == null) return [];

  const entries = [];
  for (const rawLine of section.split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    const bullet = line.match(/^-\s+(.+)$/);
    if (!bullet) {
      throw new Error(`## ${RELATED_HEADING} must contain only Markdown bullet links`);
    }
    const links = collectMarkdownLinks(bullet[1]);
    if (links.length !== 1) {
      throw new Error(`## ${RELATED_HEADING} entries must contain exactly one Markdown link`);
    }
    entries.push(links[0]);
  }
  return entries;
}

function ownerLabel(article, variant) {
  return `${article.repositoryPath}#${variant.locale}`;
}

function validateManagedRoute({ route, sourceArticle, sourceVariant, bySlug, relationship }) {
  const source = ownerLabel(sourceArticle, sourceVariant);
  if (!route.canonical) {
    throw new Error(
      `${source}: managed Article link must use canonical trailing-slash route: /${route.slug}/`
    );
  }

  const target = bySlug.get(route.slug);
  if (!target) {
    throw new Error(`${source}: broken managed Article link: /${route.slug}/`);
  }
  if (target.variant.locale !== sourceVariant.locale) {
    throw new Error(
      `${source}: managed Article link locale mismatch: /${route.slug}/ targets ${target.variant.locale}`
    );
  }
  if (relationship === 'related' && target.variant.variantId === sourceVariant.variantId) {
    throw new Error(`${source}: Related Articles must not link to the current variant`);
  }
}

export function validateArticleLinks(articles, { sources = articles } = {}) {
  if (!Array.isArray(articles)) throw new Error('articles must be an array');

  const bySlug = new Map();
  for (const { article, variant } of articleVariants(articles)) {
    if (bySlug.has(variant.slug)) {
      throw new Error(`duplicate slug while validating Article links: ${variant.slug}`);
    }
    bySlug.set(variant.slug, { article, variant });
  }

  for (const { article, variant } of articleVariants(sources)) {
    for (const link of collectMarkdownLinks(variant.body)) {
      const route = managedArticleRoute(link.href);
      if (!route) continue;
      validateManagedRoute({
        route,
        sourceArticle: article,
        sourceVariant: variant,
        bySlug,
        relationship: 'contextual'
      });
    }

    let related;
    try {
      related = relatedArticleEntries(variant.body);
    } catch (error) {
      throw new Error(`${ownerLabel(article, variant)}: ${error.message}`);
    }
    for (const link of related) {
      const route = managedArticleRoute(link.href);
      if (!route) {
        throw new Error(
          `${ownerLabel(article, variant)}: ## ${RELATED_HEADING} entries must use managed Article routes`
        );
      }
      validateManagedRoute({
        route,
        sourceArticle: article,
        sourceVariant: variant,
        bySlug,
        relationship: 'related'
      });
    }
  }

  return articles;
}

// Ghost stores root-relative managed article links as absolute public-site URLs.
// Use the configured public site, never the (potentially different) admin host.
export function requireRootPublicationSiteOrigin(siteUrl) {
  if (typeof siteUrl !== 'string' || siteUrl.trim() !== siteUrl || !/^https:\/\//i.test(siteUrl)) {
    throw new Error('Ghost public site URL must be a credential-free HTTPS root URL');
  }
  let parsed;
  try { parsed = new URL(siteUrl); } catch {
    throw new Error('Ghost public site URL must be a credential-free HTTPS root URL');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password
    || parsed.pathname !== '/' || parsed.search || parsed.hash
    || !/^https:\/\/[^/?#\\@\s]+\/?$/i.test(siteUrl)) {
    throw new Error('Ghost public site URL must be a credential-free HTTPS root URL');
  }
  return parsed.origin;
}

export function resolveManagedArticlePublicationLink(href, publicSiteOrigin) {
  const route = managedArticleRoute(href);
  if (!route?.canonical) return href;
  // Preserve the authored query and fragment exactly; the validated route starts
  // with one slash and an ASCII slug. Do not reinterpret external or relative links.
  return requireRootPublicationSiteOrigin(publicSiteOrigin) + route.href;
}
