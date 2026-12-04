import { describe, expect, it } from 'bun:test';
import { strToU8, zipSync } from 'fflate';
import { extractRomFromZip, isZip } from './archive';

describe('isZip', () => {
    it('should detect the zip signature', () => {
        expect(isZip(zipSync({ 'a.sfc': strToU8('rom') }))).toBe(true);
        expect(isZip(strToU8('plain rom bytes'))).toBe(false);
    });
});

describe('extractRomFromZip', () => {
    it('should extract the largest ROM and ignore other files', () => {
        const zip = zipSync({
            'readme.txt': strToU8('hello'),
            'roms/Big.sfc': strToU8('0123456789'),
            'roms/Small.smc': strToU8('01'),
        });
        const rom = extractRomFromZip(zip, 1024);
        expect(rom.name).toBe('Big.sfc');
        expect(new TextDecoder().decode(rom.bytes)).toBe('0123456789');
    });

    it('should reject zips without a ROM', () => {
        expect(() => extractRomFromZip(zipSync({ 'readme.txt': strToU8('x') }), 1024)).toThrow('does not contain');
    });

    it('should skip ROMs over the size limit', () => {
        expect(() => extractRomFromZip(zipSync({ 'Huge.sfc': strToU8('0123456789') }), 4)).toThrow('does not contain');
    });
});
