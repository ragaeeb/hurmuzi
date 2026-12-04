import { describeSoundMemory, SOUND_MEMORY_BYTES, type SoundMemory } from './instrumentMute';

/**
 * Finds the sound memory of the game the user is playing.
 *
 * EmulatorJS has no call for this, but everything the Snes9x core holds lives in one big array, and
 * a save state contains a copy of sound memory and of the DSP registers. Looking for the content of
 * those copies in the array leads to the originals.
 */

/** Name and size of the sound block in a Snes9x save state. */
const SOUND_BLOCK_HEADER = 'SND:066560:';
/** In that block the DSP registers come after sound memory and 41 four-byte sound CPU fields. */
const REGISTERS_OFFSET = SOUND_MEMORY_BYTES + 41 * 4;
const REGISTER_BYTES = 128;
const NEARBY_BYTES = 16 * 1024 * 1024;

export interface SoundMemoryLocation {
    /** Offset of the 64 KB of sound memory in the core's memory. */
    memory: number;
    /** Offset of the 128 DSP registers. */
    registers: number;
}

/**
 * First place `needle` occurs in `haystack`, or -1. The core keeps its own data below everything it
 * allocates later (save states included), so the first occurrence is the original.
 */
function findBytes(haystack: Uint8Array, needle: Uint8Array): number {
    // Empty memory is full of 0x00 and 0xff, so search for a byte that is neither where possible.
    let anchor = needle.findIndex((byte) => byte !== 0x00 && byte !== 0xff);
    anchor = Math.max(anchor, 0);
    const last = haystack.length - needle.length;

    for (let at = haystack.indexOf(needle[anchor], anchor); at !== -1; at = haystack.indexOf(needle[anchor], at + 1)) {
        const start = at - anchor;
        if (start > last) {
            break;
        }
        let offset = 0;
        while (offset < needle.length && haystack[start + offset] === needle[offset]) {
            offset++;
        }
        if (offset === needle.length) {
            return start;
        }
    }
    return -1;
}

/**
 * @param coreMemory the core's whole memory (Emscripten's HEAPU8)
 * @param saveState a save state taken just now, before the game ran on
 * @returns where the live sound memory is, or null when it cannot be found
 */
export function locateSoundMemory(coreMemory: Uint8Array, saveState: Uint8Array): SoundMemoryLocation | null {
    const header = findBytes(saveState, new TextEncoder().encode(SOUND_BLOCK_HEADER));
    const block = header + SOUND_BLOCK_HEADER.length;
    if (header === -1 || block + REGISTERS_OFFSET + REGISTER_BYTES > saveState.length) {
        return null;
    }

    const memory = findBytes(coreMemory, saveState.subarray(block, block + SOUND_MEMORY_BYTES));
    if (memory === -1) {
        return null;
    }
    // The registers belong to the same part of the core, so they are never far from sound memory.
    const nearbyStart = Math.max(0, memory - NEARBY_BYTES);
    const registers = findBytes(
        coreMemory.subarray(nearbyStart, memory + NEARBY_BYTES),
        saveState.subarray(block + REGISTERS_OFFSET, block + REGISTERS_OFFSET + REGISTER_BYTES),
    );
    return registers === -1 ? null : { memory, registers: nearbyStart + registers };
}

/** The live sound memory at `location`. Take a fresh one every time: the core's memory can move. */
export function soundMemoryAt(coreMemory: Uint8Array, location: SoundMemoryLocation): SoundMemory {
    return describeSoundMemory(
        coreMemory.subarray(location.memory, location.memory + SOUND_MEMORY_BYTES),
        (address) => coreMemory[location.registers + address],
    );
}
