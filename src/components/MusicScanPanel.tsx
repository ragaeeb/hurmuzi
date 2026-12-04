import type { InstrumentMuteStatus } from '@/hooks/useInstrumentMute';
import type { MusicScanState } from '@/hooks/useMusicScan';
import type { ChannelRole } from '@/lib/emulator/musicScan';

interface MusicScanPanelProps {
    scan: MusicScanState;
    /** Which of the eight channels are currently switched on in the mixer. */
    channels: boolean[];
    disabled: boolean;
    /** Mutes the given channels (zero-based). */
    onMute: (channelIndexes: number[]) => void;
    /** For games whose music is muted by instrument instead of by channel. */
    instrumentMute?: InstrumentMuteControl;
}

export interface InstrumentMuteControl {
    /** Whether the user asked for the music instruments to be muted. */
    wanted: boolean;
    status: InstrumentMuteStatus;
    onToggle: () => void;
}

const ACTION_BUTTON = 'mt-1 w-full rounded-md border px-2 py-1 font-semibold text-[11px] transition-all duration-150';
const ACTION_BUTTON_ON =
    'border-purple-500/30 bg-purple-600/25 text-purple-200 hover:border-purple-400/60 hover:bg-purple-600/40 active:scale-[0.98]';
const ACTION_BUTTON_OFF = 'cursor-not-allowed border-white/5 bg-[#18182e] text-zinc-500';

/** Shown when music and effects share channels: one switch that silences the music instruments. */
function InstrumentMutePanel({ control, disabled }: { control: InstrumentMuteControl; disabled: boolean }) {
    const unavailable = control.status === 'unavailable';
    return (
        <div
            className="mb-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2 py-1.5"
            title="Best guess from a scripted playthrough • saved per ROM"
        >
            <p className="text-[10px] text-zinc-400">
                {unavailable
                    ? 'Music and effects share channels in this game, and its instruments could not be reached to mute them.'
                    : 'Music and effects share channels in this game, so the music is muted by instrument instead.'}
            </p>
            <button
                type="button"
                onClick={control.onToggle}
                disabled={disabled || unavailable}
                aria-pressed={control.wanted}
                className={`${ACTION_BUTTON} ${disabled || unavailable ? ACTION_BUTTON_OFF : ACTION_BUTTON_ON}`}
            >
                {control.wanted && !unavailable ? 'Unmute music' : 'Mute music'}
            </button>
        </div>
    );
}

const ROLE_ROWS: { role: ChannelRole; label: string; className: string }[] = [
    { className: 'text-purple-300', label: 'Music', role: 'music' },
    { className: 'text-sky-300', label: 'Music + effects', role: 'shared' },
    { className: 'text-emerald-300', label: 'Effects', role: 'effects' },
];

export default function MusicScanPanel({ scan, channels, disabled, onMute, instrumentMute }: MusicScanPanelProps) {
    if (scan.status === 'idle') {
        return null;
    }

    if (scan.status === 'scanning') {
        const percent = Math.round(scan.progress * 100);
        return (
            <div
                role="status"
                title="A silent copy of the game is being played in the background"
                className="mb-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2 py-1.5"
            >
                <div className="flex items-center justify-between font-semibold text-[11px] text-purple-200">
                    <span className="flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border-2 border-purple-300 border-t-transparent motion-reduce:animate-none" />
                        Finding music channels…
                    </span>
                    <span className="font-mono tabular-nums">{percent}%</span>
                </div>
                <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/10">
                    <div
                        className="h-full rounded-full bg-purple-400 transition-[width] duration-200"
                        style={{ width: `${percent}%` }}
                    />
                </div>
            </div>
        );
    }

    if (scan.status === 'error') {
        return (
            <p
                role="alert"
                className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] text-red-300"
            >
                Music scan failed: {scan.message}
            </p>
        );
    }

    if (!scan.result.heardAudio) {
        return <p className="mb-2 px-1 text-[10px] text-zinc-500">The music scan heard no sound from this game.</p>;
    }

    if (scan.result.muteBy === 'instruments' && instrumentMute) {
        return <InstrumentMutePanel control={instrumentMute} disabled={disabled} />;
    }

    const musicIndexes = scan.result.channels.filter((c) => c.role === 'music').map((c) => c.channel - 1);
    const stillPlaying = musicIndexes.filter((index) => channels[index]);

    return (
        <div
            className="mb-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2 py-1.5"
            title="Best guess from a scripted playthrough • saved per ROM"
        >
            <dl className="flex flex-wrap gap-x-2.5 gap-y-0.5">
                {ROLE_ROWS.map(({ role, label, className }) => {
                    const found = scan.result.channels.filter((c) => c.role === role);
                    return found.length === 0 ? null : (
                        <div key={role} className="flex items-baseline gap-1 text-[10px]">
                            <dt className={`font-semibold ${className}`}>{label}</dt>
                            <dd className="font-mono text-zinc-300">{found.map((c) => c.channel).join(' ')}</dd>
                        </div>
                    );
                })}
            </dl>

            {musicIndexes.length === 0 ? (
                <p className="mt-1 text-[10px] text-zinc-400">
                    Music and effects share every channel here, so none can be muted without losing effects.
                </p>
            ) : (
                <button
                    type="button"
                    onClick={() => onMute(stillPlaying)}
                    disabled={disabled || stillPlaying.length === 0}
                    className={`${ACTION_BUTTON} ${disabled || stillPlaying.length === 0 ? ACTION_BUTTON_OFF : ACTION_BUTTON_ON}`}
                >
                    {stillPlaying.length === 0 ? 'Music channels muted' : 'Mute music channels'}
                </button>
            )}
        </div>
    );
}
