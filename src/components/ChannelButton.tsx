import type { ChannelRole } from '@/lib/emulator/musicScan';
import type { SnesChannel } from '@/lib/emulator/types';

interface ChannelButtonProps {
    channel: SnesChannel;
    isUIEnabled: boolean;
    isEffectivelyPlaying: boolean;
    /** What the music scan found on this channel, once it has finished. */
    role?: ChannelRole;
    needsReloadForThis: boolean;
    disabled: boolean;
    onToggle: () => void;
    onSolo: () => void;
}

const ROLE_BADGES: Partial<Record<ChannelRole, { text: string; description: string; className: string }>> = {
    effects: { className: 'text-emerald-300', description: 'sound effects', text: 'FX' },
    music: { className: 'text-purple-300', description: 'music', text: '♪' },
    shared: { className: 'text-sky-300', description: 'music and sound effects', text: '♪+FX' },
};

const EQ_ANIMATIONS = [
    'animate-eq-1',
    'animate-eq-2',
    'animate-eq-3',
    'animate-eq-4',
    'animate-eq-2',
    'animate-eq-1',
    'animate-eq-3',
];

export default function ChannelButton({
    channel,
    isUIEnabled,
    isEffectivelyPlaying,
    role,
    needsReloadForThis,
    disabled,
    onToggle,
    onSolo,
}: ChannelButtonProps) {
    const isLive = isEffectivelyPlaying && !disabled;
    const isLikelyMusic = role === 'music';
    const badge = role ? ROLE_BADGES[role] : undefined;
    const roleNote = badge ? ` (${badge.description})` : '';
    const toggleLabel = needsReloadForThis
        ? `${channel.name} - Pending reload to unmute`
        : isUIEnabled
          ? `Mute ${channel.name}${roleNote}`
          : `Unmute ${channel.name}${roleNote}`;

    const stateColor = !isUIEnabled
        ? 'text-red-400/70'
        : needsReloadForThis
          ? 'text-amber-400'
          : isLikelyMusic
            ? 'text-purple-300'
            : 'text-zinc-300';

    return (
        <div className="group/channel relative">
            <button
                type="button"
                onClick={onToggle}
                disabled={disabled}
                aria-label={toggleLabel}
                className={`relative flex h-9 w-full items-end justify-center overflow-hidden rounded-md border pb-1 transition-all duration-150 active:scale-95 ${
                    disabled
                        ? 'cursor-not-allowed border-white/5 bg-[#141424] opacity-50'
                        : isUIEnabled
                          ? needsReloadForThis
                              ? 'border-amber-500/40 bg-amber-500/10 hover:border-amber-400/60'
                              : isLikelyMusic
                                ? 'border-purple-500/50 bg-purple-900/25 hover:border-purple-400'
                                : 'border-white/10 bg-[#181830] hover:border-cyan-400/40'
                          : 'border-red-500/20 bg-[#0d0d1a] opacity-70 hover:border-red-500/40 hover:opacity-90'
                }`}
                title={toggleLabel}
            >
                {/* Channel number + scan verdict */}
                <span
                    className={`absolute top-0.5 left-1 flex items-center gap-0.5 font-medium font-mono text-[9px] leading-none ${stateColor}`}
                >
                    {channel.id}
                    {badge && <span className={`text-[7px] ${badge.className}`}>{badge.text}</span>}
                </span>

                {/* LED indicator */}
                <span
                    className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full transition-all duration-300"
                    style={{
                        backgroundColor: isLive
                            ? channel.color
                            : needsReloadForThis
                              ? '#f59e0b'
                              : isUIEnabled
                                ? '#3a3a5a'
                                : '#ef4444',
                        boxShadow: isLive ? `0 0 6px ${channel.color}` : 'none',
                    }}
                />

                {/* Muted X indicator */}
                {!isUIEnabled && !disabled && (
                    <span className="absolute inset-0 flex items-center justify-center font-bold text-red-400/40 text-sm">
                        ✕
                    </span>
                )}

                {/* Equalizer */}
                <span
                    className={`flex h-3 items-end gap-[1.5px] transition-opacity ${
                        !isUIEnabled ? 'opacity-15' : needsReloadForThis ? 'opacity-40' : 'opacity-90'
                    }`}
                >
                    {[0.35, 0.7, 1, 0.55, 0.85].map((height, idx) => (
                        <span
                            key={height}
                            className={`w-[2px] rounded-full ${isLive ? EQ_ANIMATIONS[idx % EQ_ANIMATIONS.length] : ''}`}
                            style={{
                                backgroundColor: isLive
                                    ? channel.color
                                    : needsReloadForThis
                                      ? '#f59e0b'
                                      : isUIEnabled
                                        ? isLikelyMusic
                                            ? '#a855f7'
                                            : '#555577'
                                        : '#33334d',
                                height: isLive ? undefined : `${height * 100}%`,
                                minHeight: '2px',
                            }}
                        />
                    ))}
                </span>
            </button>

            {/* Solo */}
            <button
                type="button"
                onClick={onSolo}
                disabled={disabled}
                aria-label={`Solo ${channel.name}`}
                className={`absolute right-0.5 bottom-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-sm font-mono font-semibold text-[8px] leading-none transition-all duration-150 active:scale-90 ${
                    disabled
                        ? 'cursor-not-allowed text-zinc-700'
                        : 'text-zinc-500 hover:bg-amber-500/15 hover:text-amber-300'
                }`}
                title={`Solo ${channel.name}`}
            >
                S
            </button>
        </div>
    );
}
