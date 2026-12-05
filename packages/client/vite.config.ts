import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';

/** Précharge tous les fichiers construits, y compris le moteur solo chargé à la demande. */
function offlineClient(): Plugin {
  let outDir = '';
  return {
    name: 'offline-client',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      async function collect(directory: string): Promise<string[]> {
        const entries = await readdir(directory, { withFileTypes: true });
        const nested = await Promise.all(
          entries.map(async (entry) => {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) return collect(path);
            return entry.isFile() && entry.name !== 'offline-worker.js'
              ? [relative(outDir, path).replaceAll('\\', '/')]
              : [];
          }),
        );
        return nested.flat();
      }
      const files = (await collect(outDir)).sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(file).update(await readFile(join(outDir, file)));
      const version = hash.digest('hex').slice(0, 16);
      const source = `
const CACHE = 'rip-client-${version}';
const FILES = ${JSON.stringify(files)};
const url = (file) => new URL(file, self.registration.scope).href;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map(url))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('rip-client-') && key !== CACHE).map((key) => caches.delete(key)))));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const target = new URL(request.url);
  if (request.method !== 'GET' || target.origin !== self.location.origin || !target.href.startsWith(self.registration.scope) || target.pathname.includes('/socket.io/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match(url('index.html')))));
  } else {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(request, { ignoreVary: true })).then((cached) => cached || fetch(request)));
  }
});
`;
      await writeFile(join(outDir, 'offline-worker.js'), source);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offlineClient()],
  resolve: {
    // Utilise les sources TypeScript de @rip/shared (voir son champ exports).
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    // Le navigateur ne parle qu'au serveur Vite : `/socket.io` est relayé vers le serveur de jeu
    // (variable RIP_SERVER_URL, par défaut le serveur local sur le port 3000).
    proxy: {
      '/socket.io': {
        target: process.env.RIP_SERVER_URL ?? 'http://localhost:3000',
        ws: true,
      },
    },
  },
  build: {
    rolldownOptions: {
      // Une seule page : le client (index.html).
      input: { main: 'index.html' },
    },
  },
});
