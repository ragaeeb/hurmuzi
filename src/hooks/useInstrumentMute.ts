import { type RefObject, useEffect, useState } from 'react';
import { createInstrumentMute, muteInstruments, unmuteInstruments } from '@/lib/emulator/instrumentMute';
import { locateSoundMemory, type SoundMemoryLocation, soundMemoryAt } from '@/lib/emulator/playerSoundMemory';
import type { EmulatorInstance } from '@/lib/emulator/types';

/** Games load new instruments as they go, so the mute is re-applied this often. */
const REAPPLY_EVERY_MS = 100;
/** Sound memory can only be found once the game runs; stop looking after this many tries. */
const MAX_LOCATE_ATTEMPTS = 20;

/**
 * - `off`: nothing is muted.
 * - `on`: the music instruments are silenced.
 * - `unavailable`: this core does not let the page reach the game's sound memory.
 */
export type InstrumentMuteStatus = 'off' | 'on' | 'unavailable';

/**
 * Keeps the given instruments silent in the game the user is playing, for as long as `active` holds.
 * Turning it off gives every instrument back from its next note on; no reload is needed.
 */
export function useInstrumentMute(
    emulator: RefObject<{ getEmulator: () => EmulatorInstance | null } | null>,
    active: boolean,
    fingerprints: number[],
): InstrumentMuteStatus {
    const [status, setStatus] = useState<InstrumentMuteStatus>('off');

    useEffect(() => {
        if (!active || fingerprints.length === 0) {
            setStatus('off');
            return;
        }

        const wanted = new Set(fingerprints);
        const mute = createInstrumentMute();
        // The module the sound memory was found in: after a reload the emulator has a new one.
        let core: { HEAPU8?: Uint8Array } | null = null;
        let location: SoundMemoryLocation | null = null;
        let attempts = 0;

        const locate = () => {
            const manager = emulator.current?.getEmulator()?.gameManager;
            const memory = manager?.Module?.HEAPU8;
            const saveState = manager?.getState?.();
            if (!manager?.Module || !memory || !saveState) {
                return;
            }
            location = locateSoundMemory(memory, saveState);
            core = location ? manager.Module : null;
        };

        const timer = setInterval(() => {
            if (!location) {
                if (attempts++ >= MAX_LOCATE_ATTEMPTS) {
                    clearInterval(timer);
                    setStatus('unavailable');
                    return;
                }
                try {
                    locate();
                } catch (error) {
                    console.warn('Could not look for the sound memory:', error);
                }
            }
            if (location && core?.HEAPU8) {
                muteInstruments(mute, soundMemoryAt(core.HEAPU8, location), wanted);
                setStatus('on');
            }
        }, REAPPLY_EVERY_MS);

        return () => {
            clearInterval(timer);
            if (location && core?.HEAPU8) {
                unmuteInstruments(mute, soundMemoryAt(core.HEAPU8, location));
            }
        };
    }, [active, fingerprints, emulator]);

    return status;
}
