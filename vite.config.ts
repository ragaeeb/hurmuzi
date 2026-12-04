import { cloudflare } from '@cloudflare/vite-plugin';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Dev only: serve ./catalog.json (the local working copy) at /catalog.json; production reads R2 via the worker. */
const localCatalog = (): Plugin => ({
    configureServer(server) {
        server.middlewares.use('/catalog.json', (_request, response) => {
            const body = existsSync('catalog.json') ? readFileSync('catalog.json', 'utf8') : '[]';
            response.setHeader('content-type', 'application/json; charset=utf-8');
            response.setHeader('cache-control', 'no-store');
            response.end(body);
        });
    },
    name: 'local-catalog',
});

export default defineConfig({
    plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), localCatalog(), cloudflare()],
    resolve: { tsconfigPaths: true },
});
