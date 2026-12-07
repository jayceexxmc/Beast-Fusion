import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import express from 'express';
import router from './beast-fuse-art';
import { logger } from '../lib/logger';
import { buildFusionPrompt, fusionArtCacheKey, prepareFusionReferenceImage } from '../lib/fusion-art-generation';

test('Cloudflare fusion art requires owned ingredients and stores art before fusion creation', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const parentIds = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
  const artRequestId = '44444444-4444-4444-8444-444444444444';
  process.env.VITE_SUPABASE_URL = 'https://fusion-art-fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-service-role';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'fixture-account';
  process.env.CLOUDFLARE_API_TOKEN = 'fixture-token';
  let ownsIngredients = false;
  let cacheExists = false;
  let includeIngredientArt = false;
  let variantIngredient = false;
  let cloudflareCalls = 0;
  const uploadedPaths: string[] = [];
  const cachePaths: string[] = [];
  const referencePaths: string[] = [];
  const generatedPrompts: string[] = [];
  const referenceImage = await sharp({
    create: { width: 12, height: 8, channels: 3, background: '#747f69' },
  }).png().toBuffer();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    if (url.hostname === 'api.cloudflare.com') {
      cloudflareCalls += 1;
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-token');
      assert.ok(init?.signal instanceof AbortSignal, 'Cloudflare requests must have a bounded timeout');
      let prompt = '';
      if (url.pathname.endsWith('/@cf/black-forest-labs/flux-2-klein-4b')) {
        assert.equal(new Headers(init?.headers).get('Content-Type'), null, 'Fetch supplies the multipart boundary header');
        const payload = init?.body as FormData;
        assert.ok(payload instanceof FormData);
        prompt = String(payload.get('prompt') ?? '');
        assert.ok(payload.get('input_image_0') instanceof Blob);
        assert.ok(payload.get('input_image_1') instanceof Blob);
        assert.equal(payload.get('input_image_2'), null);
      } else {
        assert.match(url.pathname, /\/accounts\/fixture-account\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
        const payload = JSON.parse(String(init?.body)) as { prompt?: string };
        prompt = payload.prompt ?? '';
      }
      assert.match(prompt, /River Otter/);
      assert.match(prompt, /exactly one fused animal/i);
      assert.match(prompt, /Do not show separate ingredient animals, a group, collage/i);
      generatedPrompts.push(prompt);
      return Response.json({ result: { image: Buffer.from('fixture-image').toString('base64') } });
    }
    assert.equal(url.hostname, 'fusion-art-fixture.invalid', 'This test must never contact a live service');
    const json = (value: unknown, status = 200) => Response.json(value, { status });

    if (url.pathname === '/auth/v1/user') {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-player-token');
      return json({ id: userId });
    }
    if (url.pathname === '/rest/v1/cards') {
      assert.equal(url.searchParams.get('id'), `in.(${parentIds.join(',')})`);
      assert.equal(url.searchParams.get('owner_id'), `eq.${userId}`);
      assert.equal(url.searchParams.get('category'), 'in.(Animal,Fusion)');
      assert.match(url.searchParams.get('select') ?? '', /shared_image_path/);
      assert.doesNotMatch(url.searchParams.get('select') ?? '', /image_path,/);
      return json(ownsIngredients ? [
        {
          id: parentIds[0], name: 'River Otter', category: 'Animal', owner_id: userId, copies: 2,
          standalone_variant_id: null, image_path: `${userId}/private/river-otter.png`,
          shared_image_path: includeIngredientArt ? 'shared/river-otter.png' : null,
        },
        {
          id: parentIds[1], name: 'Red Fox', category: 'Fusion', owner_id: userId, copies: 2,
          standalone_variant_id: variantIngredient ? '88888888-8888-4888-8888-888888888888' : null,
          image_path: `${userId}/private/red-fox.png`,
          shared_image_path: includeIngredientArt ? 'shared/red-fox.png' : null,
        },
      ] : []);
    }
    if (url.pathname.startsWith('/storage/v1/object/card-art/')) {
      const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/card-art/'.length));
      if (init?.method === 'POST') {
        uploadedPaths.push(path);
        assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer fixture-service-role');
        assert.equal(new Headers(init.headers).get('x-upsert'), 'true');
        return new Response(null, { status: 200 });
      }
      if (path.startsWith('fusions/')) {
        cachePaths.push(path);
        if (path.startsWith('fusions/') && cacheExists) {
          return new Headers(init?.headers).has('Range')
            ? new Response(new Uint8Array([1]), { status: 206 })
            : new Response(new Uint8Array([1, 2, 3]), { status: 200 });
        }
        return new Response('missing', { status: 404 });
      }
      if (path.startsWith('shared/')) {
        referencePaths.push(path);
        return new Response(referenceImage, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (path.includes('/private/')) throw new Error('Private player art must never be sent as a Cloudflare reference');
    }
    throw new Error(`Unexpected fixture request: ${url.href}`);
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const endpoint = `http://127.0.0.1:${address.port}/api/beast/fuse-art`;
  const request = (authenticated = true, customPrompt?: string) => realFetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authenticated ? { Authorization: 'Bearer fixture-player-token' } : {}),
    },
    body: JSON.stringify({
      parent_card_ids: parentIds,
      art_request_id: artRequestId,
      ...(customPrompt === undefined ? {} : { custom_prompt: customPrompt }),
    }),
  });

  try {
    assert.equal((await request(false)).status, 401);
    assert.equal((await request()).status, 403, 'A player cannot generate art from ingredients they do not own');
    assert.equal(cloudflareCalls, 0);

    ownsIngredients = true;
    cacheExists = true;
    const cached = await request();
    assert.equal(cached.status, 200);
    assert.deepEqual(await cached.json(), {
      image_path: `${userId}/fusions/generated/${artRequestId}.jpg`,
      cached: true,
    });
    assert.equal(cloudflareCalls, 0, 'A cache hit should not consume a generation request');
    assert.deepEqual(uploadedPaths, [`${userId}/fusions/generated/${artRequestId}.jpg`]);

    cacheExists = false;
    const generated = await request();
    assert.equal(generated.status, 200);
    assert.deepEqual(await generated.json(), {
      image_path: `${userId}/fusions/generated/${artRequestId}.jpg`,
      cached: false,
    });
    assert.equal(cloudflareCalls, 1);
    assert.deepEqual(uploadedPaths, [
      `${userId}/fusions/generated/${artRequestId}.jpg`,
      `fusions/${fusionArtCacheKey(['River Otter', 'Red Fox'])}`,
      `${userId}/fusions/generated/${artRequestId}.jpg`,
    ]);
    assert.match(generatedPrompts[0] ?? '', /A single new species, realistic wildlife photograph/);
    assert.match(generatedPrompts[0] ?? '', /Keep River Otter's shape; give it Red Fox's most recognizable traits/);

    const legacyPrompt = 'moonlit teal feathers and gold accents';
    includeIngredientArt = true;
    const customGenerated = await request(true, legacyPrompt);
    assert.equal(customGenerated.status, 200);
    assert.equal(cloudflareCalls, 2);
    assert.match(generatedPrompts[1] ?? '', /input image 0 is shared card art of River Otter/);
    assert.match(generatedPrompts[1] ?? '', /input image 1 is shared card art of Red Fox/);
    assert.doesNotMatch(generatedPrompts[1] ?? '', /moonlit teal feathers and gold accents/);
    const preparedReference = await prepareFusionReferenceImage(referenceImage);
    const expectedKey = fusionArtCacheKey(['River Otter', 'Red Fox'], [
      { animalName: 'River Otter', bytes: preparedReference },
      { animalName: 'Red Fox', bytes: preparedReference },
    ]);
    assert.equal(cachePaths.at(-1), `fusions/${expectedKey}`);
    assert.deepEqual(uploadedPaths.slice(-2), [
      `fusions/${expectedKey}`,
      `${userId}/fusions/generated/${artRequestId}.jpg`,
    ]);
    assert.match(expectedKey, /\+prompt-v3\+refs-[a-f0-9]{24}$/);
    assert.deepEqual(referencePaths, ['shared/river-otter.png', 'shared/red-fox.png']);

    cacheExists = true;
    const legacyCustomPrompt = await request(true, 'x'.repeat(501));
    assert.equal(legacyCustomPrompt.status, 200, 'Legacy custom prompt fields are ignored rather than applied');
    assert.equal(cloudflareCalls, 2);

    const threePrompt = buildFusionPrompt(
      ['Aardvark', 'Snowy Owl', 'Sea Turtle'],
      [
        { animalName: 'Aardvark', bytes: preparedReference },
        { animalName: 'Snowy Owl', bytes: preparedReference },
        { animalName: 'Sea Turtle', bytes: preparedReference },
      ],
    );
    assert.match(threePrompt, /A single newly discovered animal species, realistic wildlife photograph/);
    assert.match(threePrompt, /one head, one body, the natural number of limbs for a Aardvark/);
    assert.match(threePrompt, /choose one clearly visible body region from Snowy Owl/);
    assert.match(threePrompt, /choose one distinctive anatomical region from Sea Turtle/);
    assert.match(threePrompt, /Make all three ingredients recognizable/);
    assert.match(threePrompt, /one anatomically coherent, real evolved species/);
    assert.match(threePrompt, /input image 2 is shared card art of Sea Turtle/);

    variantIngredient = true;
    const variantRejected = await request();
    assert.equal(variantRejected.status, 400, 'Variants must not be used to create fusions');
    assert.equal(cloudflareCalls, 2);
  } finally {
    globalThis.fetch = realFetch;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
