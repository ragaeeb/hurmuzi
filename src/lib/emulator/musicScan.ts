import {
    FRAME_BYTES,
    JOYPAD,
    VOICE_COUNT,
    type VoiceProbe,
    voiceEnvelope,
    voicePitch,
    voiceSample,
} from './voiceProbe';

/**
 * Deterministic music-channel scan.
 *
 * The ROM is run from power-on with a fixed input script, so the same ROM always gives the same
 * answer. The script waits for the first sound, taps Start to get past the title and menus, then
 * keeps tapping it now and then while the game sits. Every two seconds it replays one second of the
 * game a few times, each time with a different button held, and compares those with the same
 * second left alone:
 *
 * - a voice that sounds the same either way is not reacting to the player: music;
 * - a voice that changes when a button is pressed is playing sound effects.
 */

/** Bump when the script or the thresholds change, so stored results are scanned again. */
export const MUSIC_SCAN_VERSION = 2;

/** One step of the script: a window that is replayed with buttons, then an optional Start tap. */
const PERIOD_FRAMES = 120;
const WINDOW_FRAMES = 60;
const START_TAP_FRAMES = 6;
const PRESS_FRAMES = 8;

/** Give up waiting for sound after this long and start tapping Start anyway. */
const MAX_SILENT_INTRO_PERIODS = 10;
/** Listen to the title screen for a moment before leaving it. */
const TITLE_PERIODS = 3;
const START_TAP_PERIODS = 15;
const PLAY_PERIODS = 40;
/**
 * While playing, Start is tapped this often. In a game it pauses and unpauses, so either way half of
 * the play time is spent unpaused; on a menu or cutscene it keeps things moving.
 */
const PLAY_START_EVERY_PERIODS = 5;

/** Each window is replayed with the next two action buttons and the next one of the others. */
const ACTION_BUTTONS = [JOYPAD.B, JOYPAD.Y, JOYPAD.A, JOYPAD.X];
const OTHER_BUTTONS = [JOYPAD.R, JOYPAD.RIGHT, JOYPAD.L, JOYPAD.DOWN, JOYPAD.LEFT, JOYPAD.UP];

/**
 * Starting a sound effect keeps the sound driver busy for a moment, which can shift the notes of the
 * music by a frame or two. Two traces count as the same sound when every note has a counterpart
 * within this many frames…
 */
const TIMING_SLACK_FRAMES = 2;
/** …at (nearly) the same pitch: vibrato sampled a frame apart is still the same note. */
const PITCH_SLACK_SHIFT = 5;
/** A voice reacted to a press only if it sounded different for longer than timing slack explains. */
const MIN_REACTION_FRAMES = TIMING_SLACK_FRAMES + 2;

/**
 * A press that changes this share of the playing voices at once did not trigger a sound effect; it
 * changed the scene (new song, pause, fade-out). Such a replay says nothing about single channels.
 */
const SCENE_CHANGE_SHARE = 0.5;
const SCENE_CHANGE_MIN_VOICES = 2;

/** A press that silences this share of what was playing stopped the music: also a scene change. */
const SCENE_CHANGE_LOSS = 0.5;
/** A press that brings in this many instruments at once started a song, not a sound effect. */
const SONG_START_INSTRUMENTS = 3;

/** A voice must react to presses in this many windows before it counts as an effects channel. */
const MIN_EFFECT_RESPONSES = 2;
/** Share of listened-to windows a voice must sound in, unprompted, to count as music. */
const MUSIC_PRESENCE = 0.25;
/** Below this share of windows a voice is treated as never used. */
const USED_PRESENCE = 0.02;

/** An instrument must sound unprompted in this many windows to count as music. */
const MUSIC_INSTRUMENT_WINDOWS = 3;
/**
 * Muting channels is good enough when the music channels hold this share of everything that sounds
 * unprompted. Below it the music is spread over channels that also play effects.
 */
const CHANNEL_MUTE_COVERAGE = 0.75;

/**
 * - `music`: sounds steadily and never reacts to the player.
 * - `effects`: only sounds now and then, or when a button is pressed.
 * - `shared`: carries music, but sound effects cut in on it.
 * - `unused`: silent for the whole scan.
 */
export type ChannelRole = 'music' | 'effects' | 'shared' | 'unused';

export interface ChannelEvidence {
    /** Frames the voice sounded in windows where it did not react to a press. */
    steadyFrames: number;
    /** Windows the voice sounded in without reacting to a press. */
    steadyWindows: number;
    /** Windows where a press made the silent voice sound. */
    addedResponses: number;
    /** Windows where a press changed what the already-sounding voice was playing. */
    changedResponses: number;
}

export interface InstrumentEvidence {
    /** Windows the instrument sounded in while the game was left alone. */
    steadyWindows: number;
    /** Frames it sounded for in those windows, on each voice. */
    voiceFrames: number[];
    /** Windows where a press made it sound more than it does when the game is left alone. */
    responses: number;
}

export interface ScanEvidence {
    channels: ChannelEvidence[];
    /** The same evidence per instrument (sample fingerprint) instead of per channel. */
    instruments: Map<number, InstrumentEvidence>;
    /** Windows that counted towards {@link instruments}. */
    instrumentWindows: number;
    /** Windows with sound in them where at least one press did not change the scene. */
    windows: number;
    /** Windows thrown away because every press changed the scene. */
    sceneChanges: number;
    framesEmulated: number;
}

export interface ChannelVerdict {
    /** 1–8 */
    channel: number;
    role: ChannelRole;
    /** Share of listened-to windows the voice sounded in unprompted (0–1). */
    presence: number;
    /** Share of listened-to time the voice sounded unprompted (0–1). */
    activeRatio: number;
    /** Windows in which a button press made or changed this voice's sound. */
    effectResponses: number;
}

/**
 * - `channels`: the game keeps music and effects on separate channels; mute the `music` ones.
 * - `instruments`: music and effects share channels; silence the music instruments instead.
 * - `none`: the scan found no music it could tell apart from the effects.
 */
export type MuteMethod = 'channels' | 'instruments' | 'none';

export interface MusicScanResult {
    version: number;
    channels: ChannelVerdict[];
    muteBy: MuteMethod;
    /** Fingerprints of the instruments that only ever played music (see instrumentMute.ts). */
    musicInstruments: number[];
    /** False when the game never made a sound during the scan. */
    heardAudio: boolean;
    framesEmulated: number;
}

export interface WindowReport {
    /** Frames each voice sounded while the game was left alone. */
    active: number[];
    /** Voices that sounded different when a button was pressed. */
    reacted: boolean[];
    outcome: 'silent' | 'scene-change' | 'counted';
}

export interface ScanObserver {
    onProgress?: (fraction: number) => void;
    /** Debugging hook: called once per replayed window. */
    onWindow?: (report: WindowReport & { phase: string; tappedStart: boolean }) => void;
}

/** One run of a window: what the voices did, and which instrument each sample number stood for. */
export interface Take {
    trace: Uint8Array;
    /** Sample number → fingerprint, for every sample that sounded. */
    fingerprints: Map<number, number>;
}

function activeFrames(trace: Uint8Array, voice: number): number {
    const frames = trace.length / FRAME_BYTES;
    let active = 0;
    for (let frame = 0; frame < frames; frame++) {
        active += Number(voiceEnvelope(trace, frame, voice) > 0);
    }
    return active;
}

function hasSound(trace: Uint8Array): boolean {
    for (let voice = 0; voice < VOICE_COUNT; voice++) {
        if (activeFrames(trace, voice) > 0) {
            return true;
        }
    }
    return false;
}

/** True when what `voice` plays in `frame` of `trace` also occurs in `other` around the same time. */
function hasCounterpart(trace: Uint8Array, other: Uint8Array, frame: number, voice: number): boolean {
    const active = voiceEnvelope(trace, frame, voice) > 0;
    const sample = voiceSample(trace, frame, voice);
    const pitch = voicePitch(trace, frame, voice);
    const first = Math.max(0, frame - TIMING_SLACK_FRAMES);
    const last = Math.min(other.length / FRAME_BYTES - 1, frame + TIMING_SLACK_FRAMES);

    for (let near = first; near <= last; near++) {
        const otherActive = voiceEnvelope(other, near, voice) > 0;
        if (!active && !otherActive) {
            return true;
        }
        if (
            active &&
            otherActive &&
            voiceSample(other, near, voice) === sample &&
            Math.abs(voicePitch(other, near, voice) - pitch) <= pitch >> PITCH_SLACK_SHIFT
        ) {
            return true;
        }
    }
    return false;
}

/** True when pressing the button made `voice` play something it does not play when left alone. */
function reactedToPress(leftAlone: Uint8Array, pressed: Uint8Array, voice: number): boolean {
    const frames = Math.min(leftAlone.length, pressed.length) / FRAME_BYTES;
    let different = 0;
    for (let frame = 0; frame < frames; frame++) {
        if (!hasCounterpart(pressed, leftAlone, frame, voice) || !hasCounterpart(leftAlone, pressed, frame, voice)) {
            different++;
        }
    }
    return different >= MIN_REACTION_FRAMES;
}

/** Calls `visit` for every voice in every frame that sounds, with the instrument it plays. */
function forEachSoundingVoice(take: Take, visit: (voice: number, fingerprint: number, frame: number) => void) {
    const frames = take.trace.length / FRAME_BYTES;
    for (let frame = 0; frame < frames; frame++) {
        for (let voice = 0; voice < VOICE_COUNT; voice++) {
            if (voiceEnvelope(take.trace, frame, voice) > 0) {
                visit(voice, take.fingerprints.get(voiceSample(take.trace, frame, voice)) ?? 0, frame);
            }
        }
    }
}

/** How many voices sound each instrument, frame by frame. */
function instrumentActivity(take: Take): Map<number, Uint8Array> {
    const activity = new Map<number, Uint8Array>();
    forEachSoundingVoice(take, (_voice, fingerprint, frame) => {
        let counts = activity.get(fingerprint);
        if (!counts) {
            counts = new Uint8Array(take.trace.length / FRAME_BYTES);
            activity.set(fingerprint, counts);
        }
        counts[frame]++;
    });
    return activity;
}

/** How much more of an instrument `counts` holds than `other` does around the same time. */
function surplus(counts: Uint8Array, other: Uint8Array | undefined) {
    let frames = 0;
    let amount = 0;
    for (let frame = 0; frame < counts.length; frame++) {
        let most = 0;
        if (other) {
            const last = Math.min(other.length - 1, frame + TIMING_SLACK_FRAMES);
            for (let near = Math.max(0, frame - TIMING_SLACK_FRAMES); near <= last; near++) {
                most = Math.max(most, other[near]);
            }
        }
        if (counts[frame] > most) {
            frames++;
            amount += counts[frame] - most;
        }
    }
    return { amount, frames };
}

/**
 * The instruments a press set off, or null when the press changed the scene instead: it stopped
 * the music, or started a song.
 */
function instrumentsSetOff(alone: Map<number, Uint8Array>, playing: number, replay: Take): number[] | null {
    const pressed = instrumentActivity(replay);
    let lost = 0;
    for (const [fingerprint, counts] of alone) {
        lost += surplus(counts, pressed.get(fingerprint)).amount;
    }
    const gained = [...pressed.keys()].filter(
        (fingerprint) =>
            surplus(pressed.get(fingerprint) as Uint8Array, alone.get(fingerprint)).frames >= MIN_REACTION_FRAMES,
    );
    const stoppedMusic = playing > 0 && lost >= playing * SCENE_CHANGE_LOSS;
    return stoppedMusic || gained.length >= SONG_START_INSTRUMENTS ? null : gained;
}

/**
 * The instrument side of {@link recordWindow}. Unlike a voice, an instrument sounds the same
 * whichever voice the game happens to play it on.
 */
function recordInstruments(evidence: ScanEvidence, leftAlone: Take, replays: Take[]) {
    const alone = instrumentActivity(leftAlone);
    let playing = 0;
    for (const counts of alone.values()) {
        playing += counts.reduce((sum, voices) => sum + voices, 0);
    }

    const usableReplays = replays
        .map((replay) => instrumentsSetOff(alone, playing, replay))
        .filter((setOff) => setOff !== null);
    const triggered = new Set(usableReplays.flat());
    if (usableReplays.length === 0 || (playing === 0 && triggered.size === 0)) {
        return;
    }

    const instrument = (fingerprint: number) => {
        let entry = evidence.instruments.get(fingerprint);
        if (!entry) {
            entry = { responses: 0, steadyWindows: 0, voiceFrames: new Array<number>(VOICE_COUNT).fill(0) };
            evidence.instruments.set(fingerprint, entry);
        }
        return entry;
    };
    evidence.instrumentWindows++;
    for (const fingerprint of alone.keys()) {
        instrument(fingerprint).steadyWindows++;
    }
    for (const fingerprint of triggered) {
        instrument(fingerprint).responses++;
    }
    forEachSoundingVoice(leftAlone, (voice, fingerprint) => {
        instrument(fingerprint).voiceFrames[voice]++;
    });
}

/**
 * Adds what one window shows to the evidence: the window left alone, and the same window replayed
 * once per pressed button.
 */
export function recordWindow(evidence: ScanEvidence, take: Take, pressedTakes: Take[]): WindowReport {
    recordInstruments(evidence, take, pressedTakes);

    const leftAlone = take.trace;
    const replays = pressedTakes.map((pressed) => pressed.trace);
    const active = Array.from({ length: VOICE_COUNT }, (_, voice) => activeFrames(leftAlone, voice));
    const playing = active.filter((frames) => frames > 0).length;
    const reacted = new Array<boolean>(VOICE_COUNT).fill(false);
    let usableReplays = 0;
    let anyReaction = false;

    for (const pressed of replays) {
        const changes = active.map((_, voice) => reactedToPress(leftAlone, pressed, voice));
        anyReaction ||= changes.some(Boolean);
        const changedPlaying = changes.filter((changed, voice) => changed && active[voice] > 0).length;
        if (changedPlaying >= Math.max(SCENE_CHANGE_MIN_VOICES, playing * SCENE_CHANGE_SHARE)) {
            continue;
        }
        usableReplays++;
        changes.forEach((changed, voice) => {
            reacted[voice] ||= changed;
        });
    }

    if (playing === 0 && !anyReaction) {
        return { active, outcome: 'silent', reacted };
    }
    if (usableReplays === 0) {
        evidence.sceneChanges++;
        return { active, outcome: 'scene-change', reacted };
    }

    evidence.windows++;
    for (let voice = 0; voice < VOICE_COUNT; voice++) {
        const channel = evidence.channels[voice];
        if (!reacted[voice]) {
            channel.steadyFrames += active[voice];
            channel.steadyWindows += Number(active[voice] > 0);
        } else if (active[voice] > 0) {
            channel.changedResponses++;
        } else {
            channel.addedResponses++;
        }
    }
    return { active, outcome: 'counted', reacted };
}

type Phase = 'intro' | 'title' | 'start' | 'play';

/** The script moves on once a phase has run its course; the intro ends as soon as there is sound. */
function nextPhase(phase: Phase, periodsInPhase: number, heardSound: boolean): Phase {
    if (phase === 'intro') {
        if (heardSound) {
            return 'title';
        }
        return periodsInPhase >= MAX_SILENT_INTRO_PERIODS ? 'start' : 'intro';
    }
    if (phase === 'title' && periodsInPhase >= TITLE_PERIODS) {
        return 'start';
    }
    if (phase === 'start' && periodsInPhase >= START_TAP_PERIODS) {
        return 'play';
    }
    return phase;
}

/** Runs the scripted scan and collects the per-channel evidence. */
export function collectScanEvidence(probe: VoiceProbe, observer: ScanObserver = {}): ScanEvidence {
    const evidence: ScanEvidence = {
        channels: Array.from({ length: VOICE_COUNT }, () => ({
            addedResponses: 0,
            changedResponses: 0,
            steadyFrames: 0,
            steadyWindows: 0,
        })),
        framesEmulated: 0,
        instruments: new Map(),
        instrumentWindows: 0,
        sceneChanges: 0,
        windows: 0,
    };

    const run = (frames: number, joypad: number) => {
        evidence.framesEmulated += frames;
        return probe.run(frames, joypad);
    };
    /** Names the samples in a trace while the game still has them loaded. */
    const take = (trace: Uint8Array): Take => {
        const fingerprints = new Map<number, number>();
        for (let frame = 0; frame < trace.length / FRAME_BYTES; frame++) {
            for (let voice = 0; voice < VOICE_COUNT; voice++) {
                const sample = voiceSample(trace, frame, voice);
                if (voiceEnvelope(trace, frame, voice) > 0 && !fingerprints.has(sample)) {
                    fingerprints.set(sample, probe.sampleFingerprint(sample));
                }
            }
        }
        return { fingerprints, trace };
    };
    const replayPressing = (button: number) => {
        probe.restore();
        const pressed = new Uint8Array(WINDOW_FRAMES * FRAME_BYTES);
        pressed.set(run(PRESS_FRAMES, button));
        pressed.set(run(WINDOW_FRAMES - PRESS_FRAMES, 0), PRESS_FRAMES * FRAME_BYTES);
        return take(pressed);
    };
    /** Plays the coming window once per button, then rewinds so it can be played left alone. */
    const replayWindow = (windowIndex: number) => {
        probe.save();
        const replays = [
            ACTION_BUTTONS[(windowIndex * 2) % ACTION_BUTTONS.length],
            ACTION_BUTTONS[(windowIndex * 2 + 1) % ACTION_BUTTONS.length],
            OTHER_BUTTONS[windowIndex % OTHER_BUTTONS.length],
        ].map(replayPressing);
        probe.restore();
        return replays;
    };

    const maxPeriods = MAX_SILENT_INTRO_PERIODS + TITLE_PERIODS + START_TAP_PERIODS + PLAY_PERIODS;
    let phase: Phase = 'intro';
    let periodsInPhase = 0;
    let windows = 0;
    let periods = 0;

    while (phase !== 'play' || periodsInPhase < PLAY_PERIODS) {
        const listening = phase !== 'intro';
        const tapStart = phase === 'start' || (phase === 'play' && periodsInPhase % PLAY_START_EVERY_PERIODS === 0);
        const replays = listening ? replayWindow(windows++) : [];
        const leftAlone = take(run(WINDOW_FRAMES, 0));
        // Start goes after the window, so a pause jingle has faded before the next window listens.
        const rest = tapStart
            ? [run(START_TAP_FRAMES, JOYPAD.START), run(PERIOD_FRAMES - WINDOW_FRAMES - START_TAP_FRAMES, 0)]
            : [run(PERIOD_FRAMES - WINDOW_FRAMES, 0)];

        if (listening) {
            const report = recordWindow(evidence, leftAlone, replays);
            observer.onWindow?.({ ...report, phase, tappedStart: tapStart });
        }

        const next = nextPhase(phase, periodsInPhase + 1, hasSound(leftAlone.trace) || rest.some(hasSound));
        periodsInPhase = next === phase ? periodsInPhase + 1 : 0;
        phase = next;
        observer.onProgress?.(Math.min(1, ++periods / maxPeriods));
    }

    return evidence;
}

/** Turns the collected evidence into a role per channel. */
export function classifyChannels(evidence: ScanEvidence): ChannelVerdict[] {
    return evidence.channels.map((channel, index) => {
        const presence = evidence.windows ? channel.steadyWindows / evidence.windows : 0;
        const activeRatio = evidence.windows ? channel.steadyFrames / (evidence.windows * WINDOW_FRAMES) : 0;
        const effectResponses = channel.addedResponses + channel.changedResponses;
        const playsMusic = presence >= MUSIC_PRESENCE;
        const playsEffects = effectResponses >= MIN_EFFECT_RESPONSES;

        let role: ChannelRole = 'unused';
        if (playsMusic && playsEffects) {
            role = 'shared';
        } else if (playsMusic) {
            role = 'music';
        } else if (playsEffects || presence >= USED_PRESENCE) {
            // Sounds now and then without being a steady part of the mix: effects.
            role = 'effects';
        }

        return { activeRatio, channel: index + 1, effectResponses, presence, role };
    });
}

/** The instruments that sounded unprompted again and again and that no button press set off. */
export function findMusicInstruments(evidence: ScanEvidence): number[] {
    return [...evidence.instruments]
        .filter(
            ([, instrument]) =>
                instrument.steadyWindows >= MUSIC_INSTRUMENT_WINDOWS && instrument.responses < MIN_EFFECT_RESPONSES,
        )
        .map(([fingerprint]) => fingerprint);
}

/** Picks the way of muting that takes the most music away without touching the effects. */
export function chooseMuteMethod(
    evidence: ScanEvidence,
    channels: ChannelVerdict[],
    musicInstruments: number[],
): MuteMethod {
    const framesOf = (items: number[][]) => items.flat().reduce((sum, frames) => sum + frames, 0);
    const unprompted = framesOf(evidence.channels.map((channel) => [channel.steadyFrames]));
    const onMusicChannels = framesOf(
        channels
            .filter((verdict) => verdict.role === 'music')
            .map((v) => [evidence.channels[v.channel - 1].steadyFrames]),
    );
    const allInstruments = framesOf([...evidence.instruments.values()].map((instrument) => instrument.voiceFrames));
    const onMusicInstruments = framesOf(
        musicInstruments.map((fingerprint) => evidence.instruments.get(fingerprint)?.voiceFrames ?? []),
    );

    const byChannel = unprompted ? onMusicChannels / unprompted : 0;
    const byInstrument = allInstruments ? onMusicInstruments / allInstruments : 0;
    if (byChannel < CHANNEL_MUTE_COVERAGE && byInstrument > byChannel) {
        return 'instruments';
    }
    return byChannel > 0 ? 'channels' : 'none';
}

export function scanForMusic(probe: VoiceProbe, onProgress?: (fraction: number) => void): MusicScanResult {
    const evidence = collectScanEvidence(probe, { onProgress });
    const channels = classifyChannels(evidence);
    const musicInstruments = findMusicInstruments(evidence);
    return {
        channels,
        framesEmulated: evidence.framesEmulated,
        heardAudio: evidence.windows + evidence.sceneChanges > 0,
        musicInstruments,
        muteBy: chooseMuteMethod(evidence, channels, musicInstruments),
        version: MUSIC_SCAN_VERSION,
    };
}
