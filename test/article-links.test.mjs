import test from 'node:test';
import { Marked } from 'marked';
import assert from 'node:assert/strict';
import {
  collectMarkdownLinks,
  managedArticleRoute,
  requireRootPublicationSiteOrigin,
  resolveManagedArticlePublicationLink,
  relatedArticlesSection,
  validateArticleLinks
} from '../src/article-links.mjs';

function article({
  repositoryPath,
  articleId,
  locale = 'en',
  variantId,
  slug,
  body
}) {
  return {
    repositoryPath,
    bundle: {
      article: {
        articleId,
        requiredLocales: [locale],
        variants: [{
          variantId,
          locale,
          slug,
          body,
          title: slug,
          excerpt: null,
          sourcePath: null
        }]
      }
    }
  };
}

test('collectMarkdownLinks finds normal links but not images', () => {
  assert.deepEqual(
    collectMarkdownLinks('[A](/alpha/)\n![image](https://example.com/a.png)\n[B](https://example.com)'),
    [
      { href: '/alpha/', text: 'A', textSegments: [{ text: 'A', literal: false }] },
      { href: 'https://example.com', text: 'B', textSegments: [{ text: 'B', literal: false }] }
    ]
  );
});

test('managedArticleRoute reserves only root single-slug paths', () => {
  assert.deepEqual(managedArticleRoute('/alpha/'), {
    slug: 'alpha',
    canonical: true,
    href: '/alpha/'
  });
  assert.equal(managedArticleRoute('/tag/engineering/'), null);
  assert.equal(managedArticleRoute('/'), null);
  assert.equal(managedArticleRoute('https://example.com/alpha/'), null);
});

test('Related Articles section is optional and uniquely identified', () => {
  assert.equal(relatedArticlesSection('# A\n\nText\n'), null);
  assert.match(
    relatedArticlesSection('# A\n\n## Related Articles\n\n- [B](/beta/)\n\n## Sources\n'),
    /\/beta\//
  );
  assert.throws(
    () => relatedArticlesSection('## Related Articles\n\n## Related Articles\n'),
    /duplicate/
  );
});

test('managed Article links resolve by slug and preserve locale', () => {
  const articles = [
    article({
      repositoryPath: 'posts/a/article.json',
      articleId: 'a',
      variantId: 'a-en',
      slug: 'alpha',
      body: '# A\n\nSee [B](/beta/).\n\n## Related Articles\n\n- [B](/beta/)\n'
    }),
    article({
      repositoryPath: 'posts/b/article.json',
      articleId: 'b',
      variantId: 'b-en',
      slug: 'beta',
      body: '# B\n'
    })
  ];
  assert.equal(validateArticleLinks(articles), articles);
});

test('broken and non-canonical managed Article routes fail closed', () => {
  const target = article({
    repositoryPath: 'posts/b/article.json',
    articleId: 'b',
    variantId: 'b-en',
    slug: 'beta',
    body: '# B\n'
  });

  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        variantId: 'a-en',
        slug: 'alpha',
        body: '# A\n\n[Missing](/missing/)\n'
      }),
      target
    ]),
    /broken managed Article link/
  );

  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        variantId: 'a-en',
        slug: 'alpha',
        body: '# A\n\n[B](/beta)\n'
      }),
      target
    ]),
    /canonical trailing-slash route/
  );
});

test('managed Article links cannot silently cross locale variants', () => {
  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        locale: 'ko-KR',
        variantId: 'a-ko',
        slug: 'alpha',
        body: '# A\n\n[English B](/beta-en/)\n'
      }),
      article({
        repositoryPath: 'posts/b/article.json',
        articleId: 'b',
        locale: 'en',
        variantId: 'b-en',
        slug: 'beta-en',
        body: '# B\n'
      })
    ]),
    /locale mismatch/
  );
});

test('Related Articles is a managed navigation list, not arbitrary prose', () => {
  const target = article({
    repositoryPath: 'posts/b/article.json',
    articleId: 'b',
    variantId: 'b-en',
    slug: 'beta',
    body: '# B\n'
  });
  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        variantId: 'a-en',
        slug: 'alpha',
        body: '# A\n\n## Related Articles\n\nBeta\n'
      }),
      target
    ]),
    /must contain only Markdown bullet links/
  );
  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        variantId: 'a-en',
        slug: 'alpha',
        body: '# A\n\n## Related Articles\n\n- [External](https://example.com)\n'
      }),
      target
    ]),
    /must use managed Article routes/
  );
  assert.throws(
    () => validateArticleLinks([
      article({
        repositoryPath: 'posts/a/article.json',
        articleId: 'a',
        variantId: 'a-en',
        slug: 'alpha',
        body: '# A\n\n## Related Articles\n\n- [Self](/alpha/)\n'
      }),
      target
    ]),
    /must not link to the current variant/
  );
});

test('non-Article routes and external links remain outside the managed Article namespace', () => {
  const articles = [
    article({
      repositoryPath: 'posts/a/article.json',
      articleId: 'a',
      variantId: 'a-en',
      slug: 'alpha',
      body: [
        '# A',
        '',
        '[Home](/)',
        '[Tag](/tag/engineering/)',
        '[External](https://example.com/path)',
        '[Fragment](#details)'
      ].join('\n')
    })
  ];
  assert.equal(validateArticleLinks(articles), articles);
});

test('managed publication links use the trusted site origin only for canonical managed routes', () => {
  const origin = requireRootPublicationSiteOrigin('https://public.example:8443/');
  assert.equal(origin, 'https://public.example:8443');
  assert.equal(resolveManagedArticlePublicationLink('/target/?a=1&b=2#anchor', origin),
    'https://public.example:8443/target/?a=1&b=2#anchor');
  for (const href of ['#section', 'https://external.example/target/', 'https://public.example:8443/target/',
    '/tag/topic/', '/', 'relative/path', '/target', 'mailto:team@example.com']) {
    assert.equal(resolveManagedArticlePublicationLink(href, origin), href);
  }
  for (const url of [null, 'public.example', 'http://public.example/', 'https://user@public.example/',
    'https://@public.example/', 'https://public.example/subdir/', 'https://public.example/?q=1',
    'https://public.example/#', 'https://public.example/../', 'https://public.example/\\', 'https://public.example/?']) {
    assert.throws(() => requireRootPublicationSiteOrigin(url), /credential-free HTTPS root URL/);
  }
});

test('managed route classification uses browser-visible semicolon-terminated character references exactly once', () => {
  for (const href of ['&#47;alpha/', '&#x2f;alpha&#47;', '&#X2F;alpha/', '&sol;alpha&sol;', '/&#97;lpha/', '/al&#112;ha/']) {
    assert.deepEqual(managedArticleRoute(href), { slug: 'alpha', canonical: true, href: '/alpha/' }, href);
  }
  assert.deepEqual(managedArticleRoute('&sol;alpha&quest;a=1&amp;b=2'), {
    slug: 'alpha', canonical: false, href: '/alpha?a=1&amp;b=2'
  });
  assert.equal(resolveManagedArticlePublicationLink('&sol;alpha&sol;&quest;q=&amp;sol;&num;part', 'https://public.example/'),
    'https://public.example/alpha/?q=&amp;sol;&num;part');
  for (const href of ['&amp;#47;alpha/', '&#38;#47;alpha/', '&#47alpha/', '&#00000047;alpha/', '&SOL;alpha/',
    'https://other.example/&#97;lpha/', '&sol;tag&sol;topic&sol;', '&#47;&#47;other.example/']) {
    assert.equal(managedArticleRoute(href), null, href);
    assert.equal(resolveManagedArticlePublicationLink(href, 'https://public.example/'), href);
  }
});

test('entity-spelled root-relative managed routes cannot bypass target or locale validation', () => {
  const target = article({
    repositoryPath: 'posts/b/article.json', articleId: 'b', variantId: 'b-en', slug: 'beta', body: '# B\n'
  });
  for (const [href, locale, error] of [
    ['&#47;missing/', 'en', /broken managed Article link/],
    ['&sol;beta&sol;', 'ko-KR', /locale mismatch/],
    ['&#x2f;beta', 'en', /canonical trailing-slash/]
  ]) {
    const source = article({
      repositoryPath: 'posts/a/article.json', articleId: 'a', variantId: 'a', slug: 'alpha', locale, body: `# A\n\n[Link](${href})\n`
    });
    assert.throws(() => validateArticleLinks([source, target]), error, href);
  }
});

test('managed route classification matches browser-ignored encoded ASCII whitespace without dropping meaningful path spaces', () => {
  for (const href of ['&#9;/alpha/', '&#10;/alpha/', '&#11;/alpha/', '&#12;/alpha/', '&#13;/alpha/', '&Tab;/alpha/', '&NewLine;/alpha/',
    '/alpha/&#9;', '/alpha/&#10;', '/alpha/&#11;', '/alpha/&#12;', '/alpha/&#13;', '/alpha/&Tab;', '/alpha/&NewLine;']) {
    assert.deepEqual(managedArticleRoute(href), { slug: 'alpha', canonical: true, href: '/alpha/' }, href);
  }
  assert.equal(new URL('\t/alpha/\r\n', 'https://public.example/').href, 'https://public.example/alpha/');
  assert.equal(new URL('\v\f/alpha/\v\f', 'https://public.example/').href, 'https://public.example/alpha/');
  assert.equal(managedArticleRoute('&#0;/alpha/'), null);
  assert.equal(managedArticleRoute('&#xD800;/alpha/'), null);
  assert.equal(resolveManagedArticlePublicationLink('&Tab;/alpha/&quest;q=one%20two&amp;x=3', 'https://public.example/'),
    'https://public.example/alpha/?q=one%20two&amp;x=3');
  assert.equal(managedArticleRoute('/alpha/&#32;&quest;q=1'), null);
  assert.equal(managedArticleRoute('&Tab;//other.example/'), null);
});

test('pinned Marked escapes overlong references rather than rendering a browser-visible slash', () => {
  const marked = new Marked({ gfm: true, breaks: false });
  for (const href of ['&#00000047;missing/', '&#x000002f;missing/', '&#47missing/']) {
    assert.ok(marked.parse(`[Link](${href})`).includes(`href="&amp;${href.slice(1)}"`), href);
    assert.equal(managedArticleRoute(href), null);
  }
});

test('all HTML named references yielding managed ASCII path characters are supported', () => {
  assert.deepEqual(managedArticleRoute('/&fjlig;alpha/'), { slug: 'fjalpha', canonical: true, href: '/fjalpha/' });
  assert.equal(resolveManagedArticlePublicationLink('/&fjlig;alpha/?q=x ', 'https://public.example/'),
    'https://public.example/fjalpha/?q=x ');
  assert.equal(resolveManagedArticlePublicationLink('/&amp;fjlig;alpha/', 'https://public.example/'), '/&amp;fjlig;alpha/');
});

test('literal path and suffix whitespace retain actual Marked-rendered URL data', () => {
  const marked = new Marked({ gfm: true, breaks: false });
  const origin = 'https://public.example';
  for (const [href, expected] of [
    ['/alpha/?q=value ', '/alpha/?q=value%20'],
    ['/alpha/#part ', '/alpha/#part%20'],
    ['/alpha/?q=value\u00a0', '/alpha/?q=value%C2%A0']
  ]) {
    assert.ok(marked.parse(`[Link](<${href}>)`).includes(`href="${expected}"`), href);
    const resolved = resolveManagedArticlePublicationLink(href, origin);
    assert.equal(resolved, origin + href);
    assert.ok(marked.parse(`[Link](<${resolved}>)`).includes(`href="${origin + expected}"`));
  }
  for (const [href, expected] of [
    [' /alpha/', '%20/alpha/'], ['/alpha/ ', '/alpha/%20'],
    ['/alpha/\u00a0', '/alpha/%C2%A0'], ['/alpha/\t', '/alpha/%09']
  ]) {
    assert.ok(marked.parse(`[Link](<${href}>)`).includes(`href="${expected}"`), href);
    assert.equal(managedArticleRoute(href), null, href);
    assert.equal(resolveManagedArticlePublicationLink(href, origin), href);
  }
});
