import { describe, expect, it } from 'bun:test';
import {
    createInstrumentMute,
    DSP_REGISTER,
    describeSoundMemory,
    muteInstruments,
    SOUND_MEMORY_BYTES,
    type SoundMemory,
    sampleFingerprint,
    unmuteInstruments,
} from './instrumentMute';

const DIRECTORY = 0x1000;
const MUSIC_SAMPLE = 0x2000;
const EFFECT_SAMPLE = 0x2100;

const entryStart = (memory: SoundMemory, sample: number) =>
    memory.bytes[DIRECTORY + sample * 4] | (memory.bytes[DIRECTORY + sample * 4 + 1] << 8);

function writeSample(memory: SoundMemory, address: number, seed: number) {
    for (let offset = 0; offset < 18; offset++) {
        memory.bytes[address + offset] = (seed + offset * 7) | 0x02;
    }
    memory.bytes[address + 9] |= 0x01; // second block is the last one
}

function pointEntry(memory: SoundMemory, sample: number, address: number) {
    memory.bytes.set([address & 0xff, address >> 8, address & 0xff, address >> 8], DIRECTORY + sample * 4);
}

/** Sound memory holding a music sample (number 0) and an effect sample (number 1), the rest unused. */
function soundMemory(filler = 0x00): SoundMemory {
    const bytes = new Uint8Array(SOUND_MEMORY_BYTES).fill(filler);
    const registers: Record<number, number> = {
        [DSP_REGISTER.DIRECTORY]: DIRECTORY >> 8,
        [DSP_REGISTER.ECHO_START]: 0xf0,
        [DSP_REGISTER.ECHO_DELAY]: 1,
    };
    const memory = describeSoundMemory(bytes, (address) => registers[address]);
    writeSample(memory, MUSIC_SAMPLE, 0x30);
    writeSample(memory, EFFECT_SAMPLE, 0x90);
    pointEntry(memory, 0, MUSIC_SAMPLE);
    pointEntry(memory, 1, EFFECT_SAMPLE);
    return memory;
}

/** True when a voice set to `sample` would stop the moment it starts. */
const isSilenced = (memory: SoundMemory, sample: number) => memory.bytes[entryStart(memory, sample)] === 0x01;

describe('muteInstruments', () => {
    it('should silence only the wanted instrument and give it back untouched', () => {
        const memory = soundMemory();
        const before = memory.bytes.slice();
        const mute = createInstrumentMute();

        expect(muteInstruments(mute, memory, new Set([sampleFingerprint(memory, 0)]))).toBe(1);
        expect(isSilenced(memory, 0)).toBe(true);
        expect(entryStart(memory, 1)).toBe(EFFECT_SAMPLE);

        unmuteInstruments(mute, memory);
        expect(memory.bytes).toEqual(before);
    });

    it('should silence the instrument again when the game loads it under another number', () => {
        const memory = soundMemory();
        const music = new Set([sampleFingerprint(memory, 0)]);
        const mute = createInstrumentMute();
        muteInstruments(mute, memory, music);

        writeSample(memory, 0x3000, 0x30);
        pointEntry(memory, 5, 0x3000);

        expect(muteInstruments(mute, memory, music)).toBe(2);
        expect(isSilenced(memory, 5)).toBe(true);
    });

    it('should give a number back when the game loads another sample in its place', () => {
        const memory = soundMemory();
        const music = new Set([sampleFingerprint(memory, 0)]);
        const mute = createInstrumentMute();
        muteInstruments(mute, memory, music);

        writeSample(memory, MUSIC_SAMPLE, 0x60);

        expect(muteInstruments(mute, memory, music)).toBe(0);
        expect(entryStart(memory, 0)).toBe(MUSIC_SAMPLE);
    });

    it('should move the silent sample when the game takes its space', () => {
        const memory = soundMemory();
        const music = new Set([sampleFingerprint(memory, 0)]);
        const mute = createInstrumentMute();
        muteInstruments(mute, memory, music);
        const taken = entryStart(memory, 0);

        memory.bytes.fill(0x55, taken - 0x100, taken + 0x100);

        expect(muteInstruments(mute, memory, music)).toBe(1);
        expect(entryStart(memory, 0)).not.toBe(taken);
        expect(isSilenced(memory, 0)).toBe(true);
    });

    it('should keep out of the echo buffer, which only looks unused', () => {
        const memory = soundMemory(0x55);
        memory.bytes.fill(0x00, memory.echoStart, memory.echoStart + memory.echoBytes);
        const before = memory.bytes.slice();

        expect(muteInstruments(createInstrumentMute(), memory, new Set([sampleFingerprint(memory, 0)]))).toBe(0);
        expect(memory.bytes).toEqual(before);
    });
});
