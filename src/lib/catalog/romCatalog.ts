export interface CatalogEntry {
    img?: string;
    /** Falls back to the URL's filename without its extension. */
    title: string;
    url: string;
}

/** Last path segment of the URL, percent-decoded, without its extension. */
export function titleFromUrl(url: string): string {
    const segment = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    let name = segment;
    try {
        name = decodeURIComponent(segment);
    } catch {
        // keep the raw segment when it is not valid percent-encoding
    }
    const dot = name.lastIndexOf('.');
    return (dot > 0 ? name.slice(0, dot) : name).trim();
}

function isHttpUrl(value: string): boolean {
    try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
    } catch {
        return false;
    }
}

/** Keeps well-formed entries (`{ title?, url, img? }` or a bare URL string; http/https only); drops everything else. */
export function parseCatalog(data: unknown): CatalogEntry[] {
    if (!Array.isArray(data)) {
        throw new Error('ROM catalog must be a JSON array');
    }

    const entries: CatalogEntry[] = [];
    for (const item of data) {
        if (typeof item !== 'string' && (typeof item !== 'object' || item === null)) {
            continue;
        }
        // A bare string is shorthand for { url }.
        const { img, title, url } = (typeof item === 'string' ? { url: item } : item) as Record<string, unknown>;
        if (typeof url !== 'string' || !isHttpUrl(url.trim()) || (title !== undefined && typeof title !== 'string')) {
            continue;
        }
        const cleanUrl = url.trim();
        const cleanTitle = (title as string | undefined)?.trim() || titleFromUrl(cleanUrl);
        if (!cleanTitle) {
            continue;
        }
        const entry: CatalogEntry = { title: cleanTitle, url: cleanUrl };
        if (typeof img === 'string' && img.trim()) {
            entry.img = img.trim();
        }
        entries.push(entry);
    }
    return entries;
}

/** JSON.parse that also tolerates trailing commas (a common hand-editing slip). */
export function parseJsonLenient(text: string): unknown {
    let out = '';
    let inString = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (inString) {
            out += char;
            if (char === '\\') {
                out += text[++i] ?? '';
            } else if (char === '"') {
                inString = false;
            }
        } else if (char === '"') {
            inString = true;
            out += char;
        } else if (char === ',' && /^\s*[\]}]/.test(text.slice(i + 1))) {
            // drop a comma that directly precedes a closing bracket
        } else {
            out += char;
        }
    }
    return JSON.parse(out);
}

export async function loadCatalog(catalogUrl: string, signal?: AbortSignal): Promise<CatalogEntry[]> {
    const response = await fetch(catalogUrl, { signal });
    if (!response.ok) {
        throw new Error(`Failed to load ROM catalog: ${response.status} ${response.statusText}`);
    }
    return parseCatalog(parseJsonLenient(await response.text()));
}

export function filterCatalog(entries: CatalogEntry[], query: string): CatalogEntry[] {
    const needle = query.trim().toLowerCase();
    return needle ? entries.filter((entry) => entry.title.toLowerCase().includes(needle)) : entries;
}

/** Compares normalized URLs, so an entry with raw spaces matches its percent-encoded form. */
export function isCatalogUrl(entries: CatalogEntry[], url: string): boolean {
    try {
        const target = new URL(url).href;
        return entries.some((entry) => new URL(entry.url).href === target);
    } catch {
        return false;
    }
}
