import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useInstrumentMute } from '@/hooks/useInstrumentMute';
import { type MusicScanState, useMusicScan } from '@/hooks/useMusicScan';
import { getSavedChannelStates, saveChannelStates } from '@/lib/storage/channelStates';
import { getSavedInstrumentMute, saveInstrumentMute } from '@/lib/storage/musicScans';
import { loadRomSource } from '@/lib/storage/roms';
import type { CoreOption, GameEmulatorRef } from '@/components/GameEmulator';
import SoundChannelMixer from '@/components/SoundChannelMixer';

const GameEmulator = lazy(() => import('@/components/GameEmulator'));

const NO_INSTRUMENTS: number[] = [];

/** The instruments to silence, for games whose music is muted by instrument instead of by channel. */
function instrumentsToMute(scan: MusicScanState): number[] {
    return scan.status === 'done' && scan.result.muteBy === 'instruments'
        ? scan.result.musicInstruments
        : NO_INSTRUMENTS;
}

const EmulatorLoading = () => (
    <div className="flex h-full min-h-[480px] w-full items-center justify-center bg-[#0c0c1e]">
        <div className="flex flex-col items-center gap-3">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-cyan-400 border-t-transparent" />
            <span className="font-mono text-cyan-400 text-xs tracking-wider">Initializing Core...</span>
        </div>
    </div>
);

export default function PlayPage() {
    const [searchParams] = useSearchParams();
    const emulatorRef = useRef<GameEmulatorRef>(null);

    const [drawerOpen, setDrawerOpen] = useState(true);
    const [gameStarted, setGameStarted] = useState(false);
    const [coreOptions, setCoreOptions] = useState<CoreOption[]>([]);
    const [savedChannelStates, setSavedChannelStates] = useState<boolean[] | null>(null);
    const [romError, setRomError] = useState<string | null>(null);
    const [romLoading, setRomLoading] = useState(true);
    const [romSource, setRomSource] = useState('');
    const [romBlob, setRomBlob] = useState<Blob | null>(null);
    const [romName, setRomName] = useState<string>('Unknown Game');
    const source = searchParams.get('source');
    const viaWorker = searchParams.get('via') === 'worker';
    const musicScan = useMusicScan(romSource, romBlob);
    const [musicMuteWanted, setMusicMuteWanted] = useState(false);
    const musicInstruments = instrumentsToMute(musicScan);
    const instrumentMuteStatus = useInstrumentMute(emulatorRef, gameStarted && musicMuteWanted, musicInstruments);

    useEffect(() => {
        let cancelled = false;
        setGameStarted(false);
        setCoreOptions([]);
        setSavedChannelStates(null);
        setRomSource('');
        setMusicMuteWanted(false);
        setRomBlob(null);
        setRomError(null);
        setRomLoading(Boolean(source));

        if (!source) {
            return;
        }

        loadRomSource(source, { viaWorker })
            .then((rom) => {
                if (cancelled) {
                    return;
                }

                setRomBlob(rom.blob);
                setRomName(rom.name);
                setRomSource(rom.source);
                setSavedChannelStates(getSavedChannelStates(rom.source));
                setMusicMuteWanted(getSavedInstrumentMute(rom.source));
            })
            .catch((error) => {
                if (!cancelled) {
                    console.error('Failed to load ROM:', error);
                    setRomError(error instanceof Error ? error.message : 'Failed to load ROM');
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setRomLoading(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [source, viaWorker]);

    const handleGameReady = (options: CoreOption[]) => {
        setGameStarted(true);
        setCoreOptions(options);
    };

    const handleSetVariable = (key: string, value: string): boolean => {
        if (emulatorRef.current) {
            return emulatorRef.current.setVariable(key, value);
        }
        return false;
    };

    const handleReloadEmulator = async (pendingSettings: Record<string, string>): Promise<void> => {
        if (emulatorRef.current) {
            setGameStarted(false);
            await emulatorRef.current.reloadEmulator(pendingSettings);
        }
    };

    const handleToggleMusicMute = () => {
        saveInstrumentMute(romSource, !musicMuteWanted);
        setMusicMuteWanted(!musicMuteWanted);
    };

    const handleSaveChannelStates = (states: boolean[]) => {
        if (romSource) {
            saveChannelStates(romSource, states);
        }
    };

    // Prevent arrow keys from scrolling
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const activeElement = document.activeElement;
            const isIframeFocused = activeElement?.tagName === 'IFRAME';
            const gameContainer = document.querySelector('.game-container');
            const isGameAreaFocused = gameContainer?.contains(activeElement as Node);

            if (isIframeFocused || isGameAreaFocused) {
                const gameKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Space'];
                if (gameKeys.includes(e.key) || gameKeys.includes(e.code)) {
                    e.preventDefault();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown, { capture: true });
        return () => {
            window.removeEventListener('keydown', handleKeyDown, { capture: true });
        };
    }, []);

    if (!romBlob) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-[#070712] px-4">
                <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#0f0f24] p-8 text-center shadow-2xl">
                    <div className="mb-4 text-4xl">{romLoading ? '⏳' : '⚠️'}</div>
                    <h1 className="mb-2 font-semibold text-lg text-zinc-100">
                        {romLoading ? 'Loading ROM…' : romError || 'No ROM loaded'}
                    </h1>
                    <p className="mb-6 text-xs text-zinc-400">
                        {romLoading ? 'Retrieving and verifying game data...' : 'Could not launch the requested game.'}
                    </p>
                    <Link
                        to="/"
                        className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-purple-600 to-blue-600 px-6 py-2.5 font-semibold text-white text-xs shadow-[0_0_15px_rgba(99,102,241,0.3)] transition-all duration-200 hover:shadow-[0_0_25px_rgba(99,102,241,0.5)] active:scale-95"
                    >
                        <span>← Back to Home</span>
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-h-screen flex-col bg-[#070712]">
            {/* Scanline overlay */}
            <div className="pointer-events-none fixed inset-0 z-50 opacity-[0.02]">
                <div
                    className="h-full w-full"
                    style={{
                        backgroundImage:
                            'repeating-linear-gradient(0deg, transparent, transparent 1px, rgba(0,0,0,0.4) 1px, rgba(0,0,0,0.4) 2px)',
                    }}
                />
            </div>

            {/* Top Bar Header */}
            <header className="sticky top-0 z-40 w-full border-white/10 border-b bg-[#090918]/80 backdrop-blur-md">
                <div className="flex w-full items-center justify-between px-3 py-1.5">
                    <div className="flex min-w-0 items-center gap-3">
                        <Link
                            to="/"
                            className="group flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#121226] px-3 py-1.5 font-medium text-xs text-zinc-300 transition-all duration-150 hover:border-white/20 hover:bg-[#181832] hover:text-white active:scale-95"
                        >
                            <span>←</span>
                            <span>Home</span>
                        </Link>

                        <div className="flex items-center gap-2 truncate">
                            <span className="text-base">🎮</span>
                            <h1 className="truncate font-semibold text-sm text-zinc-100 md:text-base">{romName}</h1>
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setDrawerOpen((open) => !open)}
                            aria-expanded={drawerOpen}
                            aria-controls="side-drawer"
                            className={`rounded-lg border px-2.5 py-1 font-medium text-xs transition-all duration-150 active:scale-95 ${
                                drawerOpen
                                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                                    : 'border-white/10 bg-[#121226] text-zinc-300 hover:border-white/20 hover:text-white'
                            }`}
                        >
                            🎛️ Audio
                        </button>
                        <div
                            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                                gameStarted
                                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                                    : 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                            }`}
                        >
                            <span
                                className={`h-2 w-2 rounded-full ${
                                    gameStarted
                                        ? 'animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                                        : 'bg-amber-400'
                                }`}
                            />
                            <span className="font-medium font-mono text-[10px] uppercase tracking-wider">
                                {gameStarted ? 'Running' : 'Loading'}
                            </span>
                        </div>
                    </div>
                </div>
            </header>

            {/* Main Game Workspace (Full-Width Responsive Dashboard) */}
            <main className="flex w-full flex-1 justify-center px-3 py-2">
                {/* Game screen: the largest 4:3 box that fits the window */}
                <div
                    className="game-container relative w-full self-start overflow-hidden rounded-xl border border-white/10 bg-[#0a0a1a] shadow-2xl"
                    style={{ maxWidth: 'calc((100vh - 4.25rem) * 4 / 3)' }}
                >
                    <div className="relative aspect-[4/3] w-full bg-[#05050d]">
                        <Suspense fallback={<EmulatorLoading />}>
                            <GameEmulator key={romSource} ref={emulatorRef} game={romBlob} onReady={handleGameReady} />
                        </Suspense>
                    </div>
                </div>

                {/* Side drawer: audio mixer + keyboard help */}
                <aside
                    id="side-drawer"
                    aria-hidden={!drawerOpen}
                    inert={!drawerOpen}
                    className={`fixed top-12 right-0 bottom-0 z-30 flex w-64 flex-col gap-2 overflow-y-auto border-white/10 border-l bg-[#090918]/95 p-2 shadow-2xl backdrop-blur-md transition-transform duration-200 motion-reduce:transition-none ${
                        drawerOpen ? 'translate-x-0' : 'translate-x-full'
                    }`}
                >
                        <button
                            type="button"
                            onClick={() => setDrawerOpen(false)}
                            aria-label="Close side drawer"
                            className="-mb-1 self-end rounded px-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-200"
                        >
                            ✕
                        </button>
                        <SoundChannelMixer
                            key={romSource}
                            musicScan={musicScan}
                            instrumentMute={{
                                onToggle: handleToggleMusicMute,
                                status: instrumentMuteStatus,
                                wanted: musicMuteWanted,
                            }}
                            onSetVariable={handleSetVariable}
                            onReloadEmulator={handleReloadEmulator}
                            onSaveStates={handleSaveChannelStates}
                            disabled={!gameStarted}
                            coreOptions={coreOptions}
                            initialStates={savedChannelStates}
                            romName={romSource}
                        />

                        <details className="group rounded-xl border border-white/10 bg-[#101024]/80 px-2.5 py-1.5 text-[10px] text-zinc-400">
                            <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-zinc-300 text-xs">
                                <span>⌨️ Keyboard</span>
                                <span className="font-mono text-[9px] text-zinc-500 group-open:hidden">show</span>
                            </summary>
                            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono">
                                <dt>D-Pad</dt>
                                <dd className="text-zinc-200">Arrow keys</dd>
                                <dt>Start / Select</dt>
                                <dd className="text-zinc-200">Enter / Shift</dd>
                                <dt>A / B</dt>
                                <dd className="text-zinc-200">S / A</dd>
                                <dt>X / Y</dt>
                                <dd className="text-zinc-200">W / Q</dd>
                                <dt>L / R</dt>
                                <dd className="text-zinc-200">Z / X</dd>
                                <dt>Fast-forward</dt>
                                <dd className="text-zinc-200">Space</dd>
                                <dt>Fullscreen</dt>
                                <dd className="text-zinc-200">F11</dd>
                            </dl>
                        </details>
                </aside>
            </main>
        </div>
    );
}
