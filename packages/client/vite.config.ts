import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Utilise les sources TypeScript de @rip/shared (voir son champ exports).
    conditions: ['source', ...defaultClientConditions],
  },
  build: {
    rolldownOptions: {
      // Deux pages : le client (index.html) et l'aperçu de la carte (map.html).
      input: { main: 'index.html', map: 'map.html' },
    },
  },
});
