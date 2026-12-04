import { describe, expect, it } from 'bun:test';
import { filterCatalog, isCatalogUrl, parseCatalog } from './romCatalog';

describe('parseCatalog', () => {
    it('should keep valid entries and drop malformed ones', () => {
        const entries = parseCatalog([
            { img: ' https://x.test/a.png ', title: ' Game A ', url: 'https://x.test/a.zip' },
            { title: 'No URL' },
            { title: 'Bad scheme', url: 'javascript:alert(1)' },
            { title: '', url: 'https://x.test/b.sfc' },
            null,
            { title: 'Game B', url: 'https://x.test/b.sfc' },
        ]);
        expect(entries).toEqual([
            { img: 'https://x.test/a.png', title: 'Game A', url: 'https://x.test/a.zip' },
            { title: 'Game B', url: 'https://x.test/b.sfc' },
        ]);
    });

    it('should reject non-array JSON', () => {
        expect(() => parseCatalog({})).toThrow('JSON array');
    });
});

describe('filterCatalog', () => {
    it('should match titles case-insensitively', () => {
        const entries = [
            { title: 'Super Mario World', url: 'https://x.test/1' },
            { title: 'Zelda', url: 'https://x.test/2' },
        ];
        expect(filterCatalog(entries, 'MARIO')).toHaveLength(1);
        expect(filterCatalog(entries, '  ')).toHaveLength(2);
    });
});

describe('isCatalogUrl', () => {
    it('should only match exact catalog URLs', () => {
        const entries = [{ title: 'A', url: 'https://x.test/a.zip' }];
        expect(isCatalogUrl(entries, 'https://x.test/a.zip')).toBe(true);
        expect(isCatalogUrl(entries, 'https://x.test/a.zip?x=1')).toBe(false);
    });
});
