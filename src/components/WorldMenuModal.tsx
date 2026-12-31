import { useState } from 'react';
import { ArrowLeft, Compass, Dices, Play, Plus, Trash2 } from 'lucide-react';
import { formatRelativeTime, generateRandomSeed, SavedWorld } from '../game/worlds/worldStorage';

interface WorldMenuModalProps {
  worlds: SavedWorld[];
  onCreateWorld: (name: string, seed: string) => void;
  onLoadWorld: (world: SavedWorld) => void;
  onDeleteWorld: (worldId: string) => void;
  onBack: () => void;
}

export function WorldMenuModal({
  worlds,
  onCreateWorld,
  onLoadWorld,
  onDeleteWorld,
  onBack,
}: WorldMenuModalProps) {
  const [name, setName] = useState('');
  const [seed, setSeed] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateWorld(name.trim() || `World ${worlds.length + 1}`, seed.trim());
    setName('');
    setSeed('');
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#08101a]/62 p-4 backdrop-blur-[3px]">
      <div className="flex max-h-[90vh] w-full max-w-[600px] flex-col rounded-xl border border-[#f5d080]/45 bg-[#0f1722]/96 p-5 text-[#f4f1e6] shadow-[0_24px_64px_rgba(4,8,14,0.78)] sm:p-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f5d080]/20 pb-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to main menu"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/6 text-[#e4ecf2] transition-colors hover:bg-white/14"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h2
                className="text-xl font-semibold tracking-wide text-[#fff4d6]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Worlds
              </h2>
              <p className="text-[11px] text-[#9db0be]">
                {worlds.length === 0
                  ? 'Create your first world to begin'
                  : `${worlds.length} saved world${worlds.length === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#f5d080]/30 bg-[#182433] text-[#ffd978]">
            <Compass className="h-4.5 w-4.5" />
          </span>
        </div>

        {/* Create New World Form */}
        <form
          onSubmit={handleSubmit}
          className="mt-4 rounded-lg border border-[#f5d080]/28 bg-[#141f2d] p-3.5"
        >
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-[#ffe29e] uppercase">
            <Plus className="h-3.5 w-3.5" />
            <span>Create New World</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`World ${worlds.length + 1}`}
              maxLength={32}
              className="h-10 rounded-md border border-white/15 bg-[#0c131d] px-3 text-sm text-[#f4f1e6] placeholder-[#6c8090] outline-none transition-colors focus:border-[#f5d080]/65"
              aria-label="World name"
            />

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="Seed (optional)"
                maxLength={36}
                className="h-10 min-w-0 flex-1 rounded-md border border-white/15 bg-[#0c131d] px-3 font-mono text-xs text-[#e6edf2] placeholder-[#6c8090] outline-none transition-colors focus:border-[#f5d080]/65"
                aria-label="World seed"
              />
              <button
                type="button"
                onClick={() => setSeed(generateRandomSeed())}
                title="Random seed"
                aria-label="Random seed"
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-[#1b293b] text-[#ffd978] transition-colors hover:border-[#f5d080]/55 hover:bg-[#24354b]"
              >
                <Dices className="h-4 w-4" />
              </button>
            </div>

            <button
              type="submit"
              className="flex h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#f5c768] px-4 text-xs font-bold tracking-wide text-[#18222a] transition-colors hover:bg-[#fad588] active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>Create</span>
            </button>
          </div>
        </form>

        {/* Saved Worlds List */}
        <div className="aw-scroll mt-4 flex-1 overflow-y-auto pr-1">
          {worlds.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-white/14 bg-[#121c28]/70 px-6 py-10 text-center">
              <Compass className="h-8 w-8 text-[#758898]" />
              <p className="mt-2.5 text-sm font-medium text-[#d8e3eb]">No saved worlds yet</p>
              <p className="mt-1 text-xs text-[#8ea1b0]">
                Name a world above and click Create to start exploring.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {worlds.map((world) => {
                const lifePct = Math.max(0, Math.min(100, (world.life / Math.max(1, world.maxLife)) * 100));
                const hungerPct = Math.max(0, Math.min(100, world.hunger));
                const isConfirming = confirmDeleteId === world.id;

                return (
                  <div
                    key={world.id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-white/12 bg-[#141f2d] p-3.5 transition-colors hover:border-[#f5d080]/40 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-[#fff4d6]">
                          {world.name}
                        </span>
                        <span className="rounded bg-[#1e2d3f] px-1.5 py-0.5 font-mono text-[10px] text-[#9eb4c4]">
                          {world.seed}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#9db0be]">
                        <span>{world.biomeLabel}</span>
                        <span aria-hidden="true" className="opacity-40">·</span>
                        <span className="tabular-nums">{world.clockText}</span>
                        <span aria-hidden="true" className="opacity-40">·</span>
                        <span>{formatRelativeTime(world.lastPlayedAt)}</span>
                      </div>

                      {world.hasPlayerState && (
                        <div className="mt-2 flex max-w-[210px] items-center gap-3">
                          <div className="flex flex-1 items-center gap-1.5" title={`Health ${Math.round(lifePct)}%`}>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e4575d]" />
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#090f16]">
                              <div className="h-full bg-[#e4575d]" style={{ width: `${lifePct}%` }} />
                            </div>
                          </div>
                          <div className="flex flex-1 items-center gap-1.5" title={`Hunger ${Math.round(hungerPct)}%`}>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f0b649]" />
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#090f16]">
                              <div className="h-full bg-[#f0b649]" style={{ width: `${hungerPct}%` }} />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteWorld(world.id);
                            }}
                            className="cursor-pointer rounded-md border border-[#e4575d]/65 bg-[#4a2024] px-2.5 py-2 text-xs font-semibold text-[#ffd1d3] transition-colors hover:bg-[#5e292e]"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="cursor-pointer rounded-md border border-white/15 bg-white/6 px-2.5 py-2 text-xs font-medium text-[#cfdbe4] transition-colors hover:bg-white/14"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(world.id)}
                            aria-label={`Delete ${world.name}`}
                            title="Delete world"
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-white/12 bg-white/5 text-[#9eb0be] transition-colors hover:border-[#e4575d]/55 hover:bg-[#3a1d21] hover:text-[#ff9b9f]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadWorld(world)}
                            className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[#ffe29a]/65 bg-[#362a16] px-4 text-xs font-bold text-[#ffe6a3] transition-colors hover:bg-[#49391e] active:scale-95"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>Play</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
