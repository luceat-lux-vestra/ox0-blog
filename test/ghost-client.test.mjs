import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAdminToken, GhostAdminClient } from '../src/ghost-client.mjs';

function decode(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

function rejectWhenAborted(signal) {
  return new Promise((_resolve, reject) => {
    const guard = setTimeout(() => reject(new Error('timeout signal did not abort')), 1000);
    const onAbort = () => {
      clearTimeout(guard);
      reject(signal.reason);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function tempPng() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ox0-ghost-client-'));
  const file = path.join(dir, 'cover.png');
  await writeFile(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return { file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('creates Ghost-compatible five-minute HS256 token', () => {
  const key = `abc123:${'11'.repeat(32)}`;
  const token = createAdminToken(key, 1_700_000_000);
  const [headerPart, payloadPart, signature] = token.split('.');
  assert.deepEqual(decode(headerPart), { alg: 'HS256', kid: 'abc123', typ: 'JWT' });
  assert.deepEqual(decode(payloadPart), { iat: 1_700_000_000, exp: 1_700_000_300, aud: '/admin/' });
  const expected = createHmac('sha256', Buffer.from('11'.repeat(32), 'hex'))
    .update(`${headerPart}.${payloadPart}`).digest('base64url');
  assert.equal(signature, expected);
});

test('Ghost Admin URL requires credential-free HTTPS base without query/fragment', () => {
  const key = `abc:${'10'.repeat(32)}`;
  const fetchImpl = async () => new Response('{}');
  assert.throws(
    () => new GhostAdminClient({ url: 'http://blog.example', key, fetchImpl }),
    /must use https/
  );
  assert.throws(
    () => new GhostAdminClient({ url: 'https://user:password@blog.example', key, fetchImpl }),
    /must not contain URL credentials/
  );
  assert.throws(
    () => new GhostAdminClient({ url: 'https://blog.example?x=1', key, fetchImpl }),
    /must not contain query or fragment/
  );
  assert.throws(
    () => new GhostAdminClient({ url: 'https://blog.example#fragment', key, fetchImpl }),
    /must not contain query or fragment/
  );
});

test('GET by slug turns 404 into null, pins API version header and explicitly requests tags', async () => {
  let seen;
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'22'.repeat(32)}`,
    fetchImpl: async (url, options) => {
      seen = { url: String(url), options };
      return new Response(JSON.stringify({ errors: [{ message: 'Not found' }] }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  });
  assert.equal(await client.getPostBySlug('some-post'), null);
  assert.match(seen.url, /\/ghost\/api\/admin\/posts\/slug\/some-post\//);
  assert.equal(new URL(seen.url).searchParams.get('include'), 'tags');
  assert.equal(seen.options.headers['Accept-Version'], 'v6.0');
  assert.match(seen.options.headers.Authorization, /^Ghost /);
  assert.ok(seen.options.signal instanceof AbortSignal);
});

test('Ghost Admin requests fail closed when the request timeout expires', async () => {
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'77'.repeat(32)}`,
    timeoutMs: 20,
    fetchImpl: async (_url, options) => rejectWhenAborted(options.signal)
  });

  await assert.rejects(client.getPostBySlug('slow-post'), /timed out after 20ms/);
});

test('Ghost Admin response-body reads use the same request timeout contract', async () => {
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'99'.repeat(32)}`,
    timeoutMs: 20,
    fetchImpl: async (_url, options) => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => rejectWhenAborted(options.signal)
    })
  });

  await assert.rejects(client.request('slow-body/'), /timed out after 20ms/);
});

test('Ghost Admin request timeout must be a positive integer', () => {
  for (const timeoutMs of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => new GhostAdminClient({
      url: 'https://blog.example',
      key: `abc:${'88'.repeat(32)}`,
      timeoutMs,
      fetchImpl: async () => new Response('{}')
    }), /request timeout must be a positive integer/);
  }
});

test('browse by internal source tag uses a bounded filter and explicitly includes tags', async () => {
  let seen;
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'33'.repeat(32)}`,
    fetchImpl: async (url) => {
      seen = String(url);
      return new Response(JSON.stringify({ posts: [{ id: '1' }] }), { status: 200 });
    }
  });
  const posts = await client.getPostsByTagSlug('hash-ox0-source-abc');
  assert.equal(posts.length, 1);
  const parsed = new URL(seen);
  assert.equal(parsed.searchParams.get('filter'), 'tag:hash-ox0-source-abc');
  assert.equal(parsed.searchParams.get('limit'), '2');
  assert.equal(parsed.searchParams.get('include'), 'tags');
});

test('source identity resolves its current Ghost tag slug by exact tag name', async () => {
  const sourceTag = `#ox0-source-${'a'.repeat(64)}`;
  const seen = [];
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'44'.repeat(32)}`,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      seen.push(parsed);
      if (parsed.pathname.endsWith('/tags/')) {
        return new Response(JSON.stringify({ tags: [{ name: sourceTag, slug: 'manually-renamed-source-tag' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ posts: [{ id: 'post-1' }] }), { status: 200 });
    }
  });

  const posts = await client.getPostsBySourceTag(sourceTag);
  assert.equal(posts.length, 1);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].searchParams.get('filter'), `name:'${sourceTag}'`);
  assert.doesNotMatch(seen[0].searchParams.get('filter'), /^tags\.name:/);
  assert.equal(seen[0].searchParams.get('limit'), '2');
  assert.equal(seen[1].searchParams.get('filter'), 'tag:manually-renamed-source-tag');
  assert.equal(seen[1].searchParams.get('limit'), '2');
  assert.equal(seen[1].searchParams.get('include'), 'tags');
});

test('source identity lookup ignores non-exact tag-name results and does not browse posts', async () => {
  const sourceTag = `#ox0-source-${'b'.repeat(64)}`;
  let calls = 0;
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'55'.repeat(32)}`,
    fetchImpl: async () => {
      calls += 1;
      return new Response(JSON.stringify({ tags: [{ name: `${sourceTag}-other`, slug: 'other' }] }), { status: 200 });
    }
  });

  assert.deepEqual(await client.getPostsBySourceTag(sourceTag), []);
  assert.equal(calls, 1);
});

test('image upload accepts a bounded absolute credential-free HTTPS URL', async () => {
  const temp = await tempPng();
  try {
    const client = new GhostAdminClient({
      url: 'https://blog.example',
      key: `abc:${'aa'.repeat(32)}`,
      fetchImpl: async () => new Response(JSON.stringify({
        images: [{ url: 'https://cdn.example/content/images/cover.png', ref: 'assets/cover.png' }]
      }), { status: 200 })
    });
    const image = await client.uploadImage(temp.file, 'assets/cover.png');
    assert.equal(image.url, 'https://cdn.example/content/images/cover.png');
    assert.equal(image.ref, 'assets/cover.png');
  } finally {
    await temp.cleanup();
  }
});

test('image upload rejects malformed or unsafe returned URLs before post mutation', async () => {
  const temp = await tempPng();
  let returnedImage;
  const client = new GhostAdminClient({
    url: 'https://blog.example',
    key: `abc:${'bb'.repeat(32)}`,
    fetchImpl: async () => new Response(JSON.stringify({ images: [returnedImage] }), { status: 200 })
  });

  try {
    const cases = [
      [{ url: 123 }, /valid images\[0\]\.url string/],
      [{ url: 'relative/content/images/cover.png' }, /valid absolute URL/],
      [{ url: 'http://cdn.example/cover.png' }, /must use https/],
      [{ url: 'https://user:password@cdn.example/cover.png' }, /must not contain URL credentials/],
      [{ url: `https://cdn.example/${'a'.repeat(2000)}` }, /at most 2000 characters/]
    ];
    for (const [image, pattern] of cases) {
      returnedImage = image;
      await assert.rejects(client.uploadImage(temp.file, 'assets/cover.png'), pattern);
    }
  } finally {
    await temp.cleanup();
  }
});

test('publication site origin comes from the documented site response, not the Admin host', async () => {
  const seen = [];
  const client = new GhostAdminClient({
    url: 'https://admin.example', key: `abc:${'11'.repeat(32)}`,
    fetchImpl: async (url, options) => {
      seen.push([String(url), options.method]);
      return Response.json({ site: { url: 'https://public.example/' } });
    }
  });
  assert.equal(await client.getPublicationSiteOrigin(), 'https://public.example');
  assert.deepEqual(seen, [['https://admin.example/ghost/api/admin/site/', 'GET']]);
  const invalid = new GhostAdminClient({
    url: 'https://admin.example', key: `abc:${'11'.repeat(32)}`,
    fetchImpl: async () => Response.json({ site: {} })
  });
  await assert.rejects(invalid.getPublicationSiteOrigin(), /credential-free HTTPS root URL/);
});
