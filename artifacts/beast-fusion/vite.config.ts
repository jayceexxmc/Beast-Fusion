import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const offlineShellPlugin: Plugin = {
  name: 'beast-fusion-offline-shell',
  apply: 'build' as const,
  generateBundle(_options, bundle) {
    const base = (process.env.BASE_PATH || '/').replace(/\/?$/, '/');
    const chunks = new Map(
      Object.entries(bundle)
        .filter((entry): entry is [string, Extract<(typeof bundle)[string], { type: 'chunk' }>] => entry[1].type === 'chunk')
        .map(([fileName, chunk]) => [fileName, chunk]),
    );
    const precacheFiles = new Set<string>([
      'index.html',
      'manifest.webmanifest',
      'beast-fusion-pwa-latest-180.png',
      'beast-fusion-pwa-latest-192.png',
      'beast-fusion-pwa-latest-512.png',
      'beast-fusion-favicon-latest.png',
    ]);
    const visitedChunks = new Set<string>();
    const includeChunk = (fileName: string) => {
      if (visitedChunks.has(fileName)) return;
      visitedChunks.add(fileName);
      const chunk = chunks.get(fileName);
      if (!chunk) return;
      precacheFiles.add(fileName);
      for (const cssFile of (chunk as typeof chunk & { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata?.importedCss ?? []) {
        precacheFiles.add(cssFile);
      }
      for (const importedFile of chunk.imports) includeChunk(importedFile);
    };
    const entries = [...chunks.entries()];
    for (const [fileName, chunk] of entries) {
      if (chunk.isEntry) includeChunk(fileName);
    }
    // Keep Connect Four available after its first online load, without forcing
    // every unrelated game route and its assets onto the player's data plan.
    for (const [fileName, chunk] of entries) {
      if (chunk.name.toLowerCase() === 'minigames') includeChunk(fileName);
    }
    const precache = [...precacheFiles].map((file) => `${base}${file}`);
    const source = `
const CACHE_NAME = 'beast-fusion-shell-v4';
const BASE_PATH = ${JSON.stringify(base)};
const PRECACHE = ${JSON.stringify(precache)};
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('beast-fusion-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch {}
  const scope = new URL(BASE_PATH, self.location.origin);
  const inbox = new URL('inbox', scope).href;
  event.waitUntil(self.registration.showNotification(message.title || 'Beast Fusion', {
    body: message.body || 'You have a new Inbox message.',
     icon: new URL('beast-fusion-pwa-latest-192.png', scope).href,
     badge: new URL('beast-fusion-favicon-latest.png', scope).href,
    tag: 'beast-fusion-inbox',
    data: { url: inbox },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = new URL(BASE_PATH, self.location.origin);
  const inbox = new URL('inbox', scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === scope.origin
      && new URL(client.url).pathname.startsWith(scope.pathname));
    if (existing) {
      await existing.focus();
      if ('navigate' in existing) await existing.navigate(inbox);
      return;
    }
    await self.clients.openWindow(inbox);
  }));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(BASE_PATH + 'index.html', response.clone()));
      return response;
    }).catch(async () => (await caches.match(BASE_PATH + 'index.html')) || Response.error()));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok && url.pathname.startsWith(BASE_PATH)) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
    return response;
  })));
});
`;
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
};

const rawPort = process.env.PORT;
const offlineBuild = process.env.BUILD_FLAVOR === 'offline';
const offlineTransferConfigured = Boolean(
  process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY,
);

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = offlineBuild ? './' : process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    'BASE_PATH environment variable is required but was not provided.',
  );
}

export default defineConfig({
  define: {
    __BF_OFFLINE_TRANSFER_CONFIGURED__: JSON.stringify(offlineBuild && offlineTransferConfigured),
  },
  // Test fixtures and old build output are not application entry points.
  optimizeDeps: { entries: ['index.html'] },
  base: basePath.endsWith('/') ? basePath : `${basePath}/`,
  publicDir: offlineBuild
    ? path.resolve(import.meta.dirname, 'src/offline-public')
    : path.resolve(import.meta.dirname, 'public'),
  plugins: [
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(!offlineBuild ? [offlineShellPlugin] : []),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    // The generated API hooks must share the app's QueryClient context.
    dedupe: ['react', 'react-dom', '@tanstack/react-query'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, offlineBuild ? 'dist/offline' : 'dist/public'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(import.meta.dirname, offlineBuild ? 'offline.html' : 'index.html'),
    },
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
