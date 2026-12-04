export interface CatalogEntry {
    img?: string;
    title: string;
    url: string;
}

function isHttpUrl(value: string): boolean {
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

/** Keeps well-formed `{ title, url, img? }` entries (http/https links only); drops everything else. */
export function parseCatalog(data: unknown): CatalogEntry[] {
    if (!Array.isArray(data)) {
        throw new Error('ROM catalog must be a JSON array');
    }

    const entries: CatalogEntry[] = [];
    for (const item of data) {
        if (typeof item !== 'object' || item === null) {
            continue;
        }
        const { img, title, url } = item as Record<string, unknown>;
        if (typeof title !== 'string' || typeof url !== 'string' || !title.trim() || !isHttpUrl(url)) {
            continue;
        }
        const entry: CatalogEntry = { title: title.trim(), url: url.trim() };
        if (typeof img === 'string' && img.trim()) {
            entry.img = img.trim();
        }
        entries.push(entry);
    }
    return entries;
}

export async function loadCatalog(catalogUrl: string, signal?: AbortSignal): Promise<CatalogEntry[]> {
    const response = await fetch(catalogUrl, { signal });
    if (!response.ok) {
        throw new Error(`Failed to load ROM catalog: ${response.status} ${response.statusText}`);
    }
    return parseCatalog(await response.json());
}

export function filterCatalog(entries: CatalogEntry[], query: string): CatalogEntry[] {
    const needle = query.trim().toLowerCase();
    return needle ? entries.filter((entry) => entry.title.toLowerCase().includes(needle)) : entries;
}

export function isCatalogUrl(entries: CatalogEntry[], url: string): boolean {
    return entries.some((entry) => entry.url === url);
}
