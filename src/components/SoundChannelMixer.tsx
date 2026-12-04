import { useCallback, useState } from 'react';
import { useChannelMixer } from '@/hooks/useChannelMixer';
import type { MusicScanState } from '@/hooks/useMusicScan';
import type { CoreOption } from '@/lib/emulator/types';
import { SNES_CHANNELS } from '@/lib/emulator/types';
import { getAudioOptions } from '@/lib/emulator/utils';
import ChannelButton from './ChannelButton';
import MusicScanPanel, { type InstrumentMuteControl } from './MusicScanPanel';

interface SoundChannelMixerProps {
    musicScan?: MusicScanState;
    instrumentMute?: InstrumentMuteControl;
    onSetVariable: (key: string, value: string) => boolean;
    onReloadEmulator?: (pendingSettings: Record<string, string>) => Promise<void>;
    onSaveStates?: (states: boolean[]) => void;
    disabled?: boolean;
    coreOptions?: CoreOption[];
    initialStates?: boolean[] | null;
    romName?: string;
}

/** Channel roles mean nothing in a game that moves its music from channel to channel. */
function channelRolesOf(scan: MusicScanState) {
    return scan.status === 'done' && scan.result.muteBy !== 'instruments' ? scan.result.channels : null;
}

export default function SoundChannelMixer({
    musicScan = { status: 'idle' },
    instrumentMute,
    onSetVariable,
    onReloadEmulator,
    onSaveStates,
    disabled = false,
    coreOptions = [],
    initialStates = null,
    romName = '',
}: SoundChannelMixerProps) {
    const [showOptions, setShowOptions] = useState(false);
    const channelRoles = channelRolesOf(musicScan);

    const {
        channels,
        effectiveAudioState,
        hasChannelSupport,
        needsReload,
        allEnabled,
        isApplying,
        handleToggle,
        handleToggleAll,
        handleMute,
        handleSolo,
        applyWithReload,
    } = useChannelMixer({ coreOptions, initialStates, onReloadEmulator, onSaveStates, onSetVariable, romName });

    const audioOptions = getAudioOptions(coreOptions);
    const controlsDisabled = disabled || isApplying;

    const handleAudioOptionChange = useCallback(
        (key: string, value: string) => {
            onSetVariable(key, value);
        },
        [onSetVariable],
    );

    return (
        <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#101024]/90 p-2 shadow-xl backdrop-blur-md">
            {/* Header */}
            <div className="mb-1.5 flex items-center justify-between">
                <h3 className="font-semibold text-xs text-zinc-200 tracking-tight">🎛️ Audio</h3>

                <button
                    type="button"
                    onClick={handleToggleAll}
                    disabled={controlsDisabled}
                    className={`rounded-full px-2 py-0.5 font-medium text-[10px] tracking-tight transition-all duration-150 active:scale-95 ${
                        controlsDisabled
                            ? 'cursor-not-allowed border border-white/5 bg-zinc-900 text-zinc-600'
                            : allEnabled
                              ? 'border border-red-500/30 bg-red-500/15 text-red-300 hover:border-red-500/50 hover:bg-red-500/25'
                              : 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:border-emerald-500/50 hover:bg-emerald-500/25'
                    }`}
                >
                    {allEnabled ? 'Mute All' : 'Enable All'}
                </button>
            </div>

            {disabled && (
                <p className="mb-1.5 text-center text-[10px] text-zinc-500">
                    Start the game to enable controls
                </p>
            )}

            {!disabled && hasChannelSupport === false && (
                <div className="mb-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1">
                    <p className="text-[10px] text-amber-400">⚠️ Sound channel options not found in this core.</p>
                </div>
            )}

            {hasChannelSupport !== false && (
                <MusicScanPanel
                    scan={musicScan}
                    channels={channels}
                    disabled={controlsDisabled}
                    onMute={handleMute}
                    instrumentMute={instrumentMute}
                />
            )}

            {/* Channel matrix */}
            <div className="grid grid-cols-4 gap-1">
                {SNES_CHANNELS.map((channel, index) => {
                    const isUIEnabled = channels[index];
                    const isEffectivelyPlaying = effectiveAudioState[index];
                    const needsReloadForThis = isUIEnabled && !isEffectivelyPlaying;

                    return (
                        <ChannelButton
                            key={channel.id}
                            channel={channel}
                            isUIEnabled={isUIEnabled}
                            isEffectivelyPlaying={isEffectivelyPlaying}
                            needsReloadForThis={needsReloadForThis}
                            role={channelRoles?.[index].role}
                            disabled={controlsDisabled}
                            onToggle={() => handleToggle(index)}
                            onSolo={() => handleSolo(index)}
                        />
                    );
                })}
            </div>

            {/* Pending reload alert & button */}
            {!disabled && needsReload && (
                <div className="mt-2 border-white/10 border-t pt-2">
                    <button
                        type="button"
                        onClick={applyWithReload}
                        disabled={isApplying || !onReloadEmulator}
                        className={`group relative w-full overflow-hidden rounded-lg border px-2 py-1.5 font-bold text-[11px] tracking-tight transition-all duration-200 active:scale-[0.98] ${
                            isApplying
                                ? 'cursor-wait border-cyan-500/20 bg-cyan-950/30 text-cyan-400'
                                : 'animate-pulse-glow border-cyan-400/60 bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-[0_0_20px_rgba(6,182,212,0.4)] hover:brightness-110'
                        }`}
                    >
                        <div className="pointer-events-none absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/20 to-transparent motion-reduce:animate-none" />
                        <span className="relative flex items-center justify-center gap-2">
                            {isApplying ? (
                                <>
                                    <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                    <span>Reloading Emulator...</span>
                                </>
                            ) : (
                                <>
                                    <span>🔊</span>
                                    <span>Apply (keeps game state)</span>
                                </>
                            )}
                        </span>
                    </button>
                    <p className="mt-1 text-center font-mono text-[9px] text-amber-400/80">
                        Unmuting restarts audio; game state is restored.
                    </p>
                </div>
            )}

            {/* Core audio options dropdown */}
            {!disabled && audioOptions.length > 0 && (
                <div className="mt-2 border-white/5 border-t pt-1.5">
                    <button
                        type="button"
                        onClick={() => setShowOptions(!showOptions)}
                        className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400 transition-colors hover:text-cyan-400"
                    >
                        <span className="text-[8px]">{showOptions ? '▼' : '▶'}</span>
                        Audio Options ({audioOptions.length})
                    </button>

                    {showOptions && (
                        <div className="mt-2 space-y-2 rounded-xl border border-white/5 bg-[#141428] p-2.5">
                            {audioOptions.map((opt) => (
                                <div key={opt.key} className="flex flex-col gap-1">
                                    <label
                                        htmlFor={`audio-opt-${opt.key}`}
                                        className="font-mono text-[10px] text-zinc-400"
                                    >
                                        {opt.displayName}
                                    </label>
                                    <select
                                        id={`audio-opt-${opt.key}`}
                                        value={opt.currentValue}
                                        onChange={(e) => handleAudioOptionChange(opt.key, e.target.value)}
                                        className="rounded-lg border border-white/10 bg-[#0d0d1b] px-2 py-1 font-mono text-base text-zinc-200 focus:border-cyan-400/50 focus:outline-none sm:text-[10px]"
                                    >
                                        {opt.values.map((val) => (
                                            <option key={val} value={val}>
                                                {val}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
