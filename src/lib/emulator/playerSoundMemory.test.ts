import { describe, expect, it } from 'bun:test';
import { DSP_REGISTER, SOUND_MEMORY_BYTES } from './instrumentMute';
import { locateSoundMemory, soundMemoryAt } from './playerSoundMemory';

const MEMORY_AT = 0x1000;
const REGISTERS_AT = 0x20000;

const noise = (length: number, seed: number) =>
    Uint8Array.from({ length }, (_, index) => (Math.imul(index + seed, 2654435761) >>> 24) & 0xff);

/** A save state laid out like Snes9x does it: other blocks, then sound memory, CPU fields and DSP registers. */
function saveState(soundMemory: Uint8Array, registers: Uint8Array): Uint8Array {
    const header = new TextEncoder().encode('SND:066560:');
    const state = new Uint8Array(500 + header.length + 66560);
    state.set(noise(500, 7));
    state.set(header, 500);
    state.set(soundMemory, 500 + header.length);
    state.set(registers, 500 + header.length + SOUND_MEMORY_BYTES + 41 * 4);
    return state;
}

describe('locateSoundMemory', () => {
    const soundMemory = noise(SOUND_MEMORY_BYTES, 1);
    const registers = noise(128, 2);
    registers[DSP_REGISTER.DIRECTORY] = 0x23;
    const state = saveState(soundMemory, registers);

    it('should find the live sound memory rather than the copy a save state leaves behind', () => {
        const coreMemory = new Uint8Array(0x100000);
        coreMemory.set(soundMemory, MEMORY_AT);
        coreMemory.set(registers, REGISTERS_AT);
        coreMemory.set(state, 0x80000);

        const location = locateSoundMemory(coreMemory, state);

        expect(location).toEqual({ memory: MEMORY_AT, registers: REGISTERS_AT });
        expect(soundMemoryAt(coreMemory, location as NonNullable<typeof location>).directory).toBe(0x2300);
    });

    it('should report nothing when the core keeps no sound memory that matches the save state', () => {
        expect(locateSoundMemory(new Uint8Array(0x100000), state)).toBeNull();
        expect(locateSoundMemory(new Uint8Array(0x100000), noise(4096, 3))).toBeNull();
    });
});
