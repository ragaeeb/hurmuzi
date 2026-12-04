/**
 * Muting by instrument instead of by channel.
 *
 * Some games have no music channels: every note, music or effect, goes to whichever voice happens
 * to be free. What stays apart in those games is the recordings ("samples") the notes are played
 * with. The sound chip looks every sample up in a directory in sound memory, so pointing a
 * directory entry at a silent sample mutes that instrument on all channels, and putting the entry
 * back unmutes it. Nothing else about the game changes.
 */

export const SOUND_MEMORY_BYTES = 0x10000;

/** DSP registers that say where things are in sound memory. */
export const DSP_REGISTER = { DIRECTORY: 0x5d, ECHO_DELAY: 0x7d, ECHO_START: 0x6d } as const;

const SAMPLE_COUNT = 256;
const ENTRY_BYTES = 4;
const BLOCK_BYTES = 9;
/** Samples are told apart by their first blocks; later ones are not needed to tell two apart. */
const FINGERPRINT_BLOCKS = 16;
const LAST_BLOCK_FLAG = 0x01;
/** "Last block, no loop" at the quietest setting: the voice falls silent as soon as it starts. */
const SILENT_HEADER = 0x01;

/** Unused memory is looked for above the sound driver's own variables and stack… */
const FREE_SPACE_START = 0x0200;
/** …and below the boot ROM. */
const FREE_SPACE_END = 0xffc0;
/** The silent sample only goes into a stretch of unused memory at least this long. */
const MIN_FREE_RUN = 32;

export interface SoundMemory {
    /** The 64 KB the sound chip plays from. Writes reach the running game. */
    bytes: Uint8Array;
    /** Address of the sample directory. */
    directory: number;
    /** The echo buffer, which the sound chip keeps writing over. */
    echoStart: number;
    echoBytes: number;
}

/** Describes sound memory from the DSP registers that point into it. */
export function describeSoundMemory(bytes: Uint8Array, readRegister: (address: number) => number): SoundMemory {
    const delay = readRegister(DSP_REGISTER.ECHO_DELAY) & 0x0f;
    return {
        bytes,
        directory: readRegister(DSP_REGISTER.DIRECTORY) << 8,
        echoBytes: delay ? delay * 0x800 : 4,
        echoStart: readRegister(DSP_REGISTER.ECHO_START) << 8,
    };
}

const readWord = (bytes: Uint8Array, address: number) => bytes[address & 0xffff] | (bytes[(address + 1) & 0xffff] << 8);

function writeWord(bytes: Uint8Array, address: number, value: number) {
    bytes[address & 0xffff] = value & 0xff;
    bytes[(address + 1) & 0xffff] = value >> 8;
}

/** Identifies the sample stored at `address` by its content, so it is recognised wherever it is loaded. */
function fingerprintAt(bytes: Uint8Array, address: number): number {
    let hash = 0x811c9dc5;
    for (let block = 0; block < FINGERPRINT_BLOCKS; block++) {
        const start = address + block * BLOCK_BYTES;
        for (let offset = 0; offset < BLOCK_BYTES; offset++) {
            hash = Math.imul(hash ^ bytes[(start + offset) & 0xffff], 0x01000193);
        }
        if (bytes[start & 0xffff] & LAST_BLOCK_FLAG) {
            break;
        }
    }
    return hash >>> 0;
}

/** Fingerprint of the sample a voice set to `sample` plays right now. */
export function sampleFingerprint(memory: SoundMemory, sample: number): number {
    return fingerprintAt(memory.bytes, readWord(memory.bytes, memory.directory + sample * ENTRY_BYTES));
}

/** Middle of the longest stretch of `filler` bytes that nothing seems to use, or null. */
function findFreeSpace(memory: SoundMemory, filler: number): number | null {
    const echoEnd = memory.echoStart + memory.echoBytes;
    const directoryEnd = memory.directory + SAMPLE_COUNT * ENTRY_BYTES;
    let best = 0;
    let bestStart = 0;
    let run = 0;
    for (let address = FREE_SPACE_START; address < FREE_SPACE_END; address++) {
        // Empty directory entries and a quiet echo buffer look unused but are not.
        const taken =
            (address >= memory.echoStart && address < echoEnd) ||
            (address >= memory.directory && address < directoryEnd);
        run = memory.bytes[address] === filler && !taken ? run + 1 : 0;
        if (run > best) {
            best = run;
            bestStart = address - run + 1;
        }
    }
    return best >= MIN_FREE_RUN ? bestStart + ((best - BLOCK_BYTES) >> 1) : null;
}

/** Book-keeping for {@link muteInstruments}; keep one per running game. */
export interface InstrumentMute {
    /** Where the silent sample was put, or null while there is none. */
    silentBlock: number | null;
    /** What was at {@link silentBlock} before. */
    replacedBytes: number[];
    /** Redirected directory entries: address of the entry → what the game had written there. */
    redirected: Map<number, { start: number; loop: number }>;
}

export function createInstrumentMute(): InstrumentMute {
    return { redirected: new Map(), replacedBytes: [], silentBlock: null };
}

function silentBlockIntact(mute: InstrumentMute, memory: SoundMemory): boolean {
    const block = mute.silentBlock;
    if (block === null || memory.bytes[block] !== SILENT_HEADER) {
        return false;
    }
    for (let offset = 1; offset < BLOCK_BYTES; offset++) {
        if (memory.bytes[block + offset] !== 0) {
            return false;
        }
    }
    return block + BLOCK_BYTES <= memory.echoStart || block >= memory.echoStart + memory.echoBytes;
}

/** Gives redirected entries back to the game, as long as the game has not rewritten them itself. */
function restoreEntries(mute: InstrumentMute, memory: SoundMemory, entries: Iterable<number>) {
    for (const entry of [...entries]) {
        const original = mute.redirected.get(entry);
        if (original && readWord(memory.bytes, entry) === mute.silentBlock) {
            writeWord(memory.bytes, entry, original.start);
            writeWord(memory.bytes, entry + 2, original.loop);
        }
        mute.redirected.delete(entry);
    }
}

/** Makes sure the silent sample exists. Returns false when sound memory has no room for it. */
function placeSilentBlock(mute: InstrumentMute, memory: SoundMemory): boolean {
    if (silentBlockIntact(mute, memory)) {
        return true;
    }
    // The game took the space back: nothing may keep pointing at it.
    restoreEntries(mute, memory, mute.redirected.keys());
    mute.silentBlock = findFreeSpace(memory, 0x00) ?? findFreeSpace(memory, 0xff);
    if (mute.silentBlock === null) {
        return false;
    }
    mute.replacedBytes = [...memory.bytes.subarray(mute.silentBlock, mute.silentBlock + BLOCK_BYTES)];
    memory.bytes.fill(0, mute.silentBlock, mute.silentBlock + BLOCK_BYTES);
    memory.bytes[mute.silentBlock] = SILENT_HEADER;
    return true;
}

/**
 * Silences every loaded sample whose fingerprint is in `fingerprints`. Games load new samples as
 * they go, so call this a few times a second for as long as the mute should hold.
 *
 * @returns how many instruments are silenced right now
 */
export function muteInstruments(mute: InstrumentMute, memory: SoundMemory, fingerprints: ReadonlySet<number>): number {
    if (!placeSilentBlock(mute, memory)) {
        return 0;
    }
    const silentBlock = mute.silentBlock as number;
    const directoryEnd = memory.directory + SAMPLE_COUNT * ENTRY_BYTES;

    for (const [entry, original] of [...mute.redirected]) {
        const inDirectory = entry >= memory.directory && entry < directoryEnd;
        const stillMusic = fingerprints.has(fingerprintAt(memory.bytes, original.start));
        if (!inDirectory || !stillMusic || readWord(memory.bytes, entry) !== silentBlock) {
            restoreEntries(mute, memory, [entry]);
        }
    }

    for (let entry = memory.directory; entry < directoryEnd; entry += ENTRY_BYTES) {
        const start = readWord(memory.bytes, entry);
        if (mute.redirected.has(entry) || !fingerprints.has(fingerprintAt(memory.bytes, start))) {
            continue;
        }
        mute.redirected.set(entry, { loop: readWord(memory.bytes, entry + 2), start });
        writeWord(memory.bytes, entry, silentBlock);
        writeWord(memory.bytes, entry + 2, silentBlock);
    }
    return mute.redirected.size;
}

/** Undoes {@link muteInstruments}: every instrument sounds again from its next note on. */
export function unmuteInstruments(mute: InstrumentMute, memory: SoundMemory) {
    const intact = silentBlockIntact(mute, memory);
    restoreEntries(mute, memory, mute.redirected.keys());
    if (intact && mute.silentBlock !== null) {
        memory.bytes.set(mute.replacedBytes, mute.silentBlock);
    }
    mute.silentBlock = null;
    mute.replacedBytes = [];
}
