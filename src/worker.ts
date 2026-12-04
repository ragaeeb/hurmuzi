/**
 * Worker routes (everything else is static assets):
 *  - /catalog.json  the ROM catalog from R2. The edge keeps it for a year (purged by `bun run catalog:push`);
 *                   browsers revalidate after 5 minutes via ETag.
 *  - /api/rom?url=  downloads a catalog ROM (direct file or zip), unzips it and returns the ROM bytes, so the
 *                   browser never hits third-party CORS limits. Only URLs listed in the catalog are fetched.
 */
import { isCatalogUrl, parseCatalog, parseJsonLenient } from '@/lib/catalog/romCatalog';
import { extractRomFromZip, isZip } from '@/lib/storage/archive';
import { isValidRomFile } from '@/lib/emulator/utils';

interface CatalogObject {
    httpEtag: string;
    text(): Promise<string>;
}

interface Env {
    CATALOG: { get(key: string): Promise<CatalogObject | null> };
}

interface Context {
    waitUntil(promise: Promise<unknown>): void;
}

const CATALOG_KEY = 'catalog.json';
const CATALOG_CACHE_CONTROL = 'public, max-age=300, s-maxage=31536000';
const MAX_DOWNLOAD_BYTES = 48 * 1024 * 1024;
const MAX_ROM_BYTES = 16 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 60000;
const ROM_CACHE_CONTROL = 'public, max-age=86400, s-maxage=86400';

const edgeCache = () => (caches as unknown as { default: Cache }).default;

function fail(message: string, status: number): Response {
    return new Response(message, { headers: { 'cache-control': 'no-store' }, status });
}

async function readLimited(response: Response, limit: number): Promise<Uint8Array> {
    const reader = response.body?.getReader();
    if (!reader) {
        return new Uint8Array();
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) {
            break;
        }
        total += value.byteLength;
        if (total > limit) {
            await reader.cancel();
            throw new Error('Download exceeds the size limit');
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

async function serveCatalog(request: Request, env: Env, ctx: Context): Promise<Response> {
    const cached = await edgeCache().match(request);
    if (cached) {
        return cached;
    }

    const object = await env.CATALOG.get(CATALOG_KEY);
    if (!object) {
        return fail('Catalog not found', 404);
    }

    const response = new Response(await object.text(), {
        headers: {
            'access-control-allow-origin': '*',
            'cache-control': CATALOG_CACHE_CONTROL,
            'content-type': 'application/json; charset=utf-8',
            etag: object.httpEtag,
        },
    });
    ctx.waitUntil(edgeCache().put(request, response.clone()));
    return response;
}

async function serveRom(request: Request, env: Env, ctx: Context): Promise<Response> {
    const target = new URL(request.url).searchParams.get('url') ?? '';
    try {
        if (!['http:', 'https:'].includes(new URL(target).protocol)) {
            return fail('Only http(s) URLs are supported', 400);
        }
    } catch {
        return fail('Missing or invalid url', 400);
    }

    // Local dev has no R2 data (the catalog is a local file), so the allowlist only applies when deployed.
    if (!import.meta.env.DEV) {
        const object = await env.CATALOG.get(CATALOG_KEY);
        const entries = object ? parseCatalog(parseJsonLenient(await object.text())) : [];
        if (!isCatalogUrl(entries, target)) {
            return fail('URL is not in the ROM catalog', 403);
        }
    }

    const cached = await edgeCache().match(request);
    if (cached) {
        return cached;
    }

    try {
        const upstream = await fetch(target, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!upstream.ok) {
            return fail(`Upstream responded ${upstream.status} ${upstream.statusText}`, 502);
        }
        if (Number(upstream.headers.get('content-length') || 0) > MAX_DOWNLOAD_BYTES) {
            return fail('Download exceeds the size limit', 413);
        }

        let bytes = await readLimited(upstream, MAX_DOWNLOAD_BYTES);
        let name = decodeURIComponent(new URL(target).pathname.split('/').pop() || '');
        if (isZip(bytes)) {
            const rom = extractRomFromZip(bytes, MAX_ROM_BYTES);
            bytes = rom.bytes;
            name = rom.name;
        } else if (!isValidRomFile(name)) {
            return fail('The download is not a zip and its name is not a SNES ROM', 422);
        }
        if (bytes.byteLength > MAX_ROM_BYTES) {
            return fail('ROM exceeds the size limit', 413);
        }

        const response = new Response(bytes as BodyInit, {
            headers: {
                'access-control-expose-headers': 'x-rom-name',
                'cache-control': ROM_CACHE_CONTROL,
                'content-type': 'application/octet-stream',
                'x-rom-name': encodeURIComponent(name),
            },
        });
        ctx.waitUntil(edgeCache().put(request, response.clone()));
        return response;
    } catch (error) {
        return fail(error instanceof Error ? error.message : 'Download failed', 502);
    }
}

export default {
    async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response('Method not allowed', { headers: { allow: 'GET, HEAD' }, status: 405 });
        }

        const { pathname } = new URL(request.url);
        if (pathname === '/api/rom') {
            return serveRom(request, env, ctx);
        }
        return serveCatalog(request, env, ctx);
    },
};
