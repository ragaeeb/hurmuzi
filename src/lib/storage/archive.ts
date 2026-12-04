import { unzipSync } from 'fflate';
import { isValidRomFile } from '@/lib/emulator/utils';

export function isZip(bytes: Uint8Array): boolean {
    return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Extracts the largest SNES ROM from a zip, inflating only matching entries. */
export function extractRomFromZip(bytes: Uint8Array, maxRomSize: number): { bytes: Uint8Array; name: string } {
    const files = unzipSync(bytes, {
        filter: (file) => isValidRomFile(file.name) && file.originalSize <= maxRomSize,
    });

    let best: { bytes: Uint8Array; name: string } | null = null;
    for (const [path, data] of Object.entries(files)) {
        const name = path.split('/').pop() || '';
        if (name && !name.startsWith('.') && (!best || data.length > best.bytes.length)) {
            best = { bytes: data, name };
        }
    }
    if (!best) {
        throw new Error('The zip does not contain a SNES ROM');
    }
    return best;
}
