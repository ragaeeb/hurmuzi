import { useEffect, useState } from 'react';
import { type CatalogEntry, filterCatalog, loadCatalog } from '@/lib/catalog/romCatalog';

// The local dev R2 is empty, so dev reads the production catalog (the worker allows cross-origin reads).
const CATALOG_URL =
    import.meta.env.VITE_ROM_CATALOG_URL ||
    (import.meta.env.DEV ? 'https://snes.al-iyaal.club/catalog.json' : '/catalog.json');

interface RomCatalogProps {
    onSelect: (url: string) => void;
}

export function RomCatalog({ onSelect }: RomCatalogProps) {
    const [entries, setEntries] = useState<CatalogEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');

    useEffect(() => {
        const controller = new AbortController();
        loadCatalog(CATALOG_URL, controller.signal)
            .then(setEntries)
            .catch((e) => {
                if (!controller.signal.aborted) {
                    setError(e instanceof Error ? e.message : 'Failed to load ROM catalog');
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });
        return () => controller.abort();
    }, []);

    const visible = filterCatalog(entries, query);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-12">
                <div className="mb-3 h-8 w-8 animate-spin rounded-full border-3 border-cyan-400 border-t-transparent" />
                <p className="font-mono text-xs text-zinc-400">Loading ROM library...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
                <p className="font-medium text-red-300 text-sm">❌ {error}</p>
            </div>
        );
    }

    return (
        <div className="space-y-3">
            <div className="flex items-center gap-3">
                <input
                    type="search"
                    aria-label="Search ROM library"
                    placeholder="Search games..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="flex-1 rounded-xl border border-white/10 bg-[#121228] px-4 py-2.5 text-xs text-zinc-200 placeholder-zinc-600 transition-colors focus:border-purple-400/60 focus:bg-[#161632] focus:outline-none"
                />
                <span className="font-mono text-xs text-zinc-400">
                    <span className="font-semibold text-cyan-400">{visible.length}</span> ROMs
                </span>
            </div>

            <div className="max-h-[420px] overflow-y-auto rounded-2xl border border-white/10 bg-[#0c0c1e] shadow-inner">
                {visible.map((entry) => (
                    <button
                        type="button"
                        key={entry.url}
                        onClick={() => onSelect(entry.url)}
                        className="group flex w-full items-center gap-3 border-white/5 border-b px-4 py-2.5 text-left transition-all duration-150 hover:bg-[#151532] active:scale-[0.99]"
                    >
                        {entry.img ? (
                            <img
                                src={entry.img}
                                alt=""
                                loading="lazy"
                                className="h-10 w-10 shrink-0 rounded-lg border border-white/10 object-cover"
                            />
                        ) : (
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.03] text-zinc-500 transition-colors group-hover:text-cyan-400">
                                🎮
                            </span>
                        )}
                        <span className="min-w-0 flex-1 truncate font-medium text-xs text-zinc-200 transition-colors group-hover:text-cyan-300">
                            {entry.title}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 transition-colors group-hover:text-cyan-400">
                            Play →
                        </span>
                    </button>
                ))}

                {visible.length === 0 && (
                    <div className="py-12 text-center text-xs text-zinc-500">
                        {entries.length === 0 ? 'No ROMs in the library yet' : `No ROMs matching "${query}"`}
                    </div>
                )}
            </div>
        </div>
    );
}
