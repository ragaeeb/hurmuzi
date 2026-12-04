/**
 * Serves the ROM catalog (`catalog.json` in the R2 bucket) at /catalog.json. Everything else is static assets.
 * The catalog changes rarely, so the edge keeps it for a year (purged by `bun run catalog:push`) while browsers
 * revalidate after 5 minutes via ETag.
 */
interface CatalogObject {
    httpEtag: string;
    text(): Promise<string>;
}

interface Env {
    CATALOG: { get(key: string): Promise<CatalogObject | null> };
}

const CATALOG_KEY = 'catalog.json';
const CACHE_CONTROL = 'public, max-age=300, s-maxage=31536000';

export default {
    async fetch(request: Request, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response('Method not allowed', { headers: { allow: 'GET, HEAD' }, status: 405 });
        }

        const cache = (caches as unknown as { default: Cache }).default;
        const cached = await cache.match(request);
        if (cached) {
            return cached;
        }

        const object = await env.CATALOG.get(CATALOG_KEY);
        if (!object) {
            return new Response('Catalog not found', { headers: { 'cache-control': 'no-store' }, status: 404 });
        }

        const response = new Response(await object.text(), {
            headers: {
                'access-control-allow-origin': '*',
                'cache-control': CACHE_CONTROL,
                'content-type': 'application/json; charset=utf-8',
                etag: object.httpEtag,
            },
        });
        ctx.waitUntil(cache.put(request, response.clone()));
        return response;
    },
};
