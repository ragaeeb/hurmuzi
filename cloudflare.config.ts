import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
    worker: {
        assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/catalog.json', '/api/rom'] },
        compatibilityDate: '2026-10-01',
        domains: ['snes.al-iyaal.club'],
        entrypoint: './src/worker.ts',
        env: { CATALOG: bindings.r2({ name: 'hurmuzi-roms' }) },
        name: 'hurmuzi',
        observability: { enabled: true },
    },
});
