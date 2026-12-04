import { describe, expect, it } from 'bun:test';
import { filterCatalog, isCatalogUrl, parseCatalog, parseJsonLenient, titleFromUrl } from './romCatalog';

describe('parseCatalog', () => {
    it('should keep valid entries and drop malformed ones', () => {
        const entries = parseCatalog([
            { img: ' https://x.test/a.png ', title: ' Game A ', url: 'https://x.test/a.zip' },
            { title: 'No URL' },
            { title: 42, url: 'https://x.test/c.sfc' },
            { title: 'Bad scheme', url: 'javascript:alert(1)' },
            { title: '  ', url: 'https://x.test/My%20Game%20(USA).zip' },
            null,
            ' https://x.test/Plain%20Url.sfc ',
            'ftp://x.test/nope.sfc',
            { title: 'Game B', url: 'https://x.test/b.sfc' },
            { url: 'https://x.test/dir/Super%20Game.v1.sfc?dl=1' },
        ]);
        expect(entries).toEqual([
            { img: 'https://x.test/a.png', title: 'Game A', url: 'https://x.test/a.zip' },
            { title: 'My Game (USA)', url: 'https://x.test/My%20Game%20(USA).zip' },
            { title: 'Plain Url', url: 'https://x.test/Plain%20Url.sfc' },
            { title: 'Game B', url: 'https://x.test/b.sfc' },
            { title: 'Super Game.v1', url: 'https://x.test/dir/Super%20Game.v1.sfc?dl=1' },
        ]);
    });

    it('should reject non-array JSON', () => {
        expect(() => parseCatalog({})).toThrow('JSON array');
    });
});

describe('titleFromUrl', () => {
    it('should use the decoded filename without extension', () => {
        expect(titleFromUrl('https://x.test/a/Mighty%20Morphin%20Power%20Rangers%20(USA).zip')).toBe(
            'Mighty Morphin Power Rangers (USA)',
        );
        expect(titleFromUrl('https://x.test/noext')).toBe('noext');
        expect(titleFromUrl('https://x.test/bad%ZZ.sfc')).toBe('bad%ZZ');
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
        expect(isCatalogUrl(entries, 'not a url')).toBe(false);
    });

    it('should match entries written with raw spaces and brackets', () => {
        const entries = parseCatalog(['https://x.test/roms/Paperboy 2 (U) [!].zip']);
        expect(entries[0].title).toBe('Paperboy 2 (U) [!]');
        expect(isCatalogUrl(entries, new URL(entries[0].url).href)).toBe(true);
    });
});

describe('parseJsonLenient', () => {
    it('should accept trailing commas but leave commas inside strings alone', () => {
        expect(parseJsonLenient('["https://x.test/a [!].zip",\n]')).toEqual(['https://x.test/a [!].zip']);
        expect(parseJsonLenient('[{"title":"a,]","url":"u",},]')).toEqual([{ title: 'a,]', url: 'u' }]);
    });

    it('should still reject invalid JSON', () => {
        expect(() => parseJsonLenient('[1 2]')).toThrow();
    });
});
