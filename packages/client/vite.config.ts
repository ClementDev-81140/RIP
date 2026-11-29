import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
      // Deux pages : le client (index.html) et l'aperçu de la carte (map.html).
      input: { main: 'index.html', map: 'map.html' },
    },
  },
});
