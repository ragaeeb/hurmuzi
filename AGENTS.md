# Agent Development Guide

This document provides guidance for AI agents and developers working on the Hurmuzi SNES emulator project.

## Project Overview

Hurmuzi is a client-side React single-page app (Vite) that embeds EmulatorJS to provide SNES emulation with advanced sound channel control and intelligent music channel detection. The key feature is granular control over the SNES SPC700's 8 audio channels.

## Architecture

### Tech Stack
- **Build**: Vite 8, React Router (client-side routes `/`, `/list`, `/play`)
- **React**: 19.2.0 with React Compiler enabled
- **TypeScript**: Latest (ESNext target)
- **Styling**: Tailwind CSS 4
- **Fonts**: Geist Sans & Geist Mono (`@fontsource-variable`)
- **Testing**: Bun test runner
- **Linting/Formatting**: Biome
- **Deployment**: Cloudflare Workers static assets at snes.al-iyaal.club (`cloudflare.config.ts`, `bun run deploy`)

### Directory Structure

```
src/
├── main.tsx                      # Entry: router, routes & footer
├── worker.ts                     # Cloudflare Worker: /catalog.json (R2) and /api/rom (download + unzip)
├── index.css                     # Global styles & button/equalizer animations
├── components/                   # React components
│   ├── ChannelButton.tsx         # Channel toggle button with tactile & LED effects
│   ├── GameEmulator.tsx          # Emulator iframe management
│   ├── MusicScanPanel.tsx        # Music scan progress, verdicts & "Mute music channels"
│   ├── RomCatalog.tsx            # Library tab: searchable list from the ROM catalog JSON
│   ├── SoundChannelMixer.tsx     # 8-channel audio mixer
│   └── footer.tsx                # Full-width footer component
├── pages/
│   ├── HomePage.tsx              # Segmented compact ROM loader
│   ├── ListPage.tsx              # Virtualized GitHub repository browser
│   └── PlayPage.tsx              # Full-width emulator workspace & controls
├── lib/                          # Business logic
│   ├── catalog/
│   │   └── romCatalog.ts        # Parse/load/filter the ROM catalog JSON
│   ├── emulator/
│   │   ├── types.ts             # Shared type definitions
│   │   ├── utils.ts             # Core parsing & ROM format validation
│   │   ├── channelState.ts      # Channel muting & solo state management
│   │   ├── instrumentMute.ts    # Silences instruments in sound memory
│   │   ├── musicScan.ts         # Deterministic music/effects channel scan
│   │   ├── musicScanWorker.ts   # Web Worker entry point for the scan
│   │   ├── playerSoundMemory.ts # Finds the playing game's sound memory in the core
│   │   ├── voiceProbe.ts        # Wrapper around the headless Snes9x voice probe
│   │   └── __tests__/           # Unit tests
│   └── storage/
│       ├── channelStates.ts     # localStorage operations for audio preferences
│       ├── musicScans.ts        # localStorage music scan results (per ROM)
│       ├── archive.ts           # Zip detection & ROM extraction (fflate)
│       ├── roms.ts              # OPFS & cached ROM management
│       └── __tests__/           # Unit tests
└── hooks/
    ├── useChannelMixer.ts       # Audio channel state management hook
    ├── useInstrumentMute.ts     # Keeps the music instruments silenced while playing
    ├── useMusicScan.ts          # Runs or recalls the music scan for a ROM
    └── useEmulatorSetup.ts      # Emulator initialization & iframe lifecycle
```

## Key Concepts

### EmulatorJS Integration

The emulator runs in an isolated iframe for security and state management:

1. **Iframe Lifecycle**: The iframe is destroyed and recreated on reload to reset emulator state
2. **Window Communication**: Parent window configures `EJS_*` variables on the iframe's window object
3. **State Management**: Game state is extracted before reload and restored after

### Sound Channel Architecture

SNES has 8 audio channels (`snes9x_sndchan_1` through `snes9x_sndchan_8`):

- **Muting**: Works immediately via `menuOptionChanged()` or `setVariable()`
- **Unmuting**: Requires full emulator reload due to EmulatorJS core limitation
- **Persistence**: Channel states saved to localStorage per ROM file

### Music Detection System

Which channels carry music is worked out by a deterministic scan, not by listening to the game the user is playing:

1. **Probe**: `core/snes9x-probe/` is a headless build of the unmodified Snes9x core (prebuilt in `public/snes9x-probe/`). It runs a ROM with no picture or audio output, about 60x faster than real time, and reports the state of the eight DSP voices every frame.
2. **Script**: `lib/emulator/musicScan.ts` runs the ROM from power-on with a fixed input script: wait for the first sound, tap Start to get past the title and menus, then keep going with an occasional Start tap. The same ROM always gives the same result.
3. **Evidence**: every two seconds the scan replays one second of the game several times, each with a different button held, and compares that with the same second left alone. A voice that sounds the same either way is music; a voice that changes when a button is pressed is playing sound effects.
4. **Verdict**: each channel is `music`, `effects`, `shared` (music that effects cut in on) or `unused`. The mixer offers to mute the `music` channels; `shared` ones are left on so effects are not lost.
5. **Instruments**: the same evidence is kept per instrument (a sample, recognised by a fingerprint of its content). When the `music` channels hold less than three quarters of what sounds unprompted, the game shares its channels (Street Fighter II) or has no fixed channels at all (The Lion King gives every note to whichever voice is free). The scan then says `muteBy: 'instruments'` and lists the instruments that only ever played music.
6. **Where it runs**: in a Web Worker (`useMusicScan`), started when a ROM loads. Results are cached per ROM in localStorage and invalidated by bumping `MUSIC_SCAN_VERSION`.

It is a best-effort guess: the script only reaches the first minutes of a game, and an instrument that a game uses for both music and effects is left on.

### Muting by Instrument

The core's channel options cannot mute an instrument, so `lib/emulator/instrumentMute.ts` does it in the game's own sound memory: the sound chip looks every sample up in a directory, and pointing an entry at a silent sample mutes that instrument on all channels. Putting the entry back unmutes it, with no reload.

- **Reaching sound memory**: EmulatorJS has no call for it. `lib/emulator/playerSoundMemory.ts` takes a save state, which holds a copy of sound memory and of the DSP registers, and finds the originals by content in the core's memory (`gameManager.Module.HEAPU8`). This depends on the Snes9x save state layout; when it fails the panel says the instruments could not be reached.
- **Staying muted**: games load new samples as they go, so `useInstrumentMute` re-applies the mute ten times a second. It needs a few unused bytes of sound memory for the silent sample and moves it if the game takes them back.
- **Preference**: whether the music is muted this way is saved per ROM (`snes-music-muted-<rom>`).

`bun run scan <rom>` runs the same scan from the command line, prints the evidence per channel, and measures on the real audio output how much unprompted sound each way of muting removes and how much button-press sound it keeps (`--timeline`, `--instruments`, `--screens=<dir>` and `--mute=1,2` help when a verdict looks wrong). Snes9x is licensed for non-commercial use only; see `core/snes9x-probe/README.md`.

### State Management Pattern

```
UI State (what user wants) → Effective State (what's actually playing)
```

- Muting: UI → Effective (immediate)
- Unmuting: UI ≠ Effective until reload (shows pending indicator)

### Design & Visual Polish Conventions

1. **Compact & Full-Width**: Layouts adapt to wide screens with maximum space efficiency.
2. **Typography**: Clean Geist Sans for primary UI, Geist Mono for badges and `<kbd>` shortcuts.
3. **Button Eyecandy**:
   - Animated light sheen (`animate-shimmer`)
   - Tactile press feedback (`active:scale-[0.98]`)
   - Halo LED indicators & glowing borders on hover (`shadow-[0_0_15px_rgba(...)]`)
   - Equalizer animation bars on active playing channels

### ROM Catalog (Library tab)

The home page opens on a **Library** tab listing games from a JSON array of `{ title?, url, img? }` or just URL strings. The catalog lives in
R2 (bucket `hurmuzi-roms`, key `catalog.json`), separate from deployments, and is served at `/catalog.json` by
`src/worker.ts` (`Cache-Control: public, max-age=300, s-maxage=31536000`; the edge copy is purged on push). In `bun dev`, vite serves your local `./catalog.json` at `/catalog.json` instead (see `vite.config.ts`); `bun install`
prompts to pull it when missing (`scripts/postinstall.ts`, skipped in CI/non-interactive). Override the URL with
`VITE_ROM_CATALOG_URL`.
Maintain it with `bun run catalog:pull` / `bun run catalog:push` (uses the authenticated `cf` CLI, edits
`./catalog.json`, gitignored; push validates, creates the bucket if missing, uploads and purges). `url` may be a direct ROM link or a zip. Catalog
ROMs load through the worker (`/api/rom?url=`, `src/worker.ts`): it downloads, unzips (largest SNES ROM inside wins)
and returns the ROM, so third-party CORS never applies. It only fetches URLs listed in the catalog (the allowlist is
skipped in `bun dev`, where the catalog is a local file). The browser caches the ROM in OPFS keyed by source URL, so
later loads skip the download. Limits: 48 MB download, 16 MB ROM. Pasted URLs (Direct URL tab) still download in the
browser and need CORS; `loadRomSource(url, { viaWorker: true })` is the worker path (`?via=worker` on `/play`).

### ROM Library Browser

The `/list` page allows users to browse ROMs from GitHub repositories with virtual scrolling (3000+ items at 60fps).

## Development Conventions

### Code Organization

1. **Business Logic → lib/**: Pure functions that don't depend on React or DOM
2. **React Logic → components/**: UI components and React-specific logic
3. **Reusable React Logic → hooks/**: Custom hooks
4. **Types → lib/*/types.ts**: Shared TypeScript interfaces

### Testing Strategy

- **Test**: Pure utility functions in `lib/`
- **Don't Test**: React components, DOM interactions, hooks
- **Convention**: `it('should...')` test descriptions
- **Location**: Adjacent `*.test.ts` files in `lib/`

### File Naming

- Components: PascalCase (e.g., `GameEmulator.tsx`)
- Utilities: camelCase (e.g., `channelState.ts`)
- Tests: `*.test.ts` in `__tests__/` directories
- Hooks: `use*` prefix (e.g., `useEmulatorSetup.ts`)

### Import Conventions

```typescript
// Use path aliases
import { CoreOption } from "@/lib/emulator/types";
import { parseCoreOptions } from "@/lib/emulator/utils";

// Group imports
// 1. External libraries
// 2. Internal modules (@/)
// 3. Relative imports
```

## Common Development Tasks

### Adding a New Utility Function

1. Add function to appropriate `lib/` module
2. Export from module
3. Create test file in `__tests__/`
4. Add comprehensive tests using `bun test`

Example:
```typescript
// lib/emulator/utils.ts
export function newFunction(input: string): boolean {
  // implementation
}

// lib/emulator/__tests__/utils.test.ts
import { describe, it, expect } from "bun:test";
import { newFunction } from "../utils";

describe("newFunction", () => {
  it("should return true for valid input", () => {
    expect(newFunction("valid")).toBe(true);
  });
});
```

### Adding a New Component

1. Create component in `src/components/`
2. Extract any business logic to `lib/`
3. Use existing utilities from `lib/`
4. Keep component focused on UI/interaction

### Modifying Channel Logic

Channel state logic is centralized in `lib/emulator/channelState.ts`. Common operations:

- `needsReload()`: Check if unmuting requires reload
- `createPendingSettings()`: Build settings for reload
- `updateEffectiveStateOnMute()`: Handle immediate muting

### Working with localStorage

Use functions from `lib/storage/channelStates.ts`:

```typescript
import { getSavedChannelStates, saveChannelStates } from "@/lib/storage/channelStates";

// Load
const states = getSavedChannelStates(romName);

// Save
saveChannelStates(romName, channelStates);
```

## Testing

```bash
# All tests
bun test

# Watch mode
bun test --watch

# Specific test file
bun test src/lib/emulator/channelState.test.ts
```

## Build & Quality Commands

```bash
bun dev          # Start dev server
bun run lint     # Run Biome checks
bun run format   # Format with Biome
bun test         # Run test suite
bun run build    # Production build
bun run deploy   # Build and deploy to Cloudflare
bun run catalog:pull  # Download the live ROM catalog to ./catalog.json
bun run catalog:push  # Validate, upload & purge cache (no redeploy needed)
```

## Deployment

- Hosted on Cloudflare Workers static assets at `snes.al-iyaal.club`; config in `cloudflare.config.ts`
  (domain, SPA fallback, observability). `vite.config.ts` includes `@cloudflare/vite-plugin`.
- Workers Builds (managed with `cf builds ...`) watches `main`: build command `bun test`, deploy command
  `bun run deploy` (`cf deploy`). Work happens on `next`; merging to `main` ships to production.
- Manual deploy: `bun run deploy` (needs an authenticated `cf` CLI).
- Optional build-time env: `VITE_DEFAULT_ROM_URL`, `VITE_DEFAULT_REPO_URL`, `VITE_ROM_CATALOG_URL` (read via `import.meta.env`).

## Troubleshooting

### Emulator Not Loading

Check:
1. ROM file is valid SNES format (.smc, .sfc, etc.)
2. Browser console for errors
3. Iframe sandbox attributes
4. EmulatorJS CDN availability

### Channel Muting Not Working

- **Muting fails**: Check if game is started (`gameStarted` state)
- **Unmuting fails**: This requires reload - check if reload button appears
- **State not persisting**: Check localStorage and ROM name consistency

### Build Errors

- Clear build output: `rm -rf dist .cloudflare`
- Clear node_modules: `rm -rf node_modules && bun install`
- Check TypeScript errors: `bun run build`

## Performance Considerations

1. **Iframe Destruction**: Properly cleanup blob URLs when unmounting
2. **State Management**: Use refs for emulator instance access (avoid re-renders)
3. **Channel State**: Debounce localStorage writes (500ms)
4. **React Compiler**: Enabled - avoid manual memoization unless necessary

## Security

- ROMs processed locally (never uploaded)
- Iframe sandbox: `allow-scripts allow-same-origin allow-pointer-lock`
- No external data collection
- localStorage only for channel preferences and music scan results

## Contributing

1. Fork repository
2. Create feature branch
3. Write tests for new logic
4. Update types if needed
5. Run linter and tests
6. Submit PR with clear description

## Additional Resources

- [Vite Docs](https://vite.dev)
- [Cloudflare Workers static assets](https://developers.cloudflare.com/workers/static-assets/)
- [EmulatorJS Documentation](https://emulatorjs.org)
- [Bun Test Runner](https://bun.sh/docs/cli/test)
- [Tailwind CSS v4](https://tailwindcss.com/docs)

---

For questions or issues, open a GitHub issue at https://github.com/ragaeeb/hurmuzi
