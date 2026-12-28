import { Pause, Volume2, VolumeX } from 'lucide-react';
import { GameHudState } from '../game/types';

interface HudOverlayProps {
  hud: GameHudState;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
}

export function HudOverlay({ hud, muted, onToggleMute, onPause }: HudOverlayProps) {
  const lifePct = Math.max(0, Math.min(100, (hud.life / hud.maxLife) * 100));
  const manaPct = Math.max(0, Math.min(100, (hud.mana / hud.maxMana) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-5">
      {/* Crisp subtle static targeting reticle at center */}
      <div className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className={`h-2 w-2 rounded-full border transition-transform duration-100 ${
            hud.isCasting
              ? 'scale-125 border-white/95 bg-[#6be0ff]'
              : 'border-[#16222a]/55 bg-white/80'
          }`}
        />
      </div>

      {/* Transient "+1 log" pickup notification (no inventory panel) */}
      {hud.logToastText && (
        <div
          key={hud.logToastSeq}
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 rounded-md border border-[#f5d080]/55 bg-[#132029]/88 px-3.5 py-1.5 text-sm font-semibold tracking-wide text-[#ffe4a0] shadow-[0_4px_14px_rgba(8,14,20,0.42)]"
        >
          {hud.logToastText}
        </div>
      )}

      {/* Top row: Life & Mana bars cleanly anchored top-left (no numbers), Mute/Pause top-right */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex w-[168px] flex-col gap-2 rounded-lg border border-[#f5d080]/28 bg-[#132029]/80 px-3 py-2.5 shadow-[0_6px_18px_rgba(8,14,20,0.34)] md:w-[198px]">
          {/* Life Bar */}
          <div className="flex items-center gap-2.5" aria-label="Life">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                d="M12 20.4L10.55 19.08C5.4 14.41 2 11.33 2 7.55C2 4.46 4.42 2.05 7.5 2.05C9.24 2.05 10.91 2.86 12 4.14C13.09 2.86 14.76 2.05 16.5 2.05C19.58 2.05 22 4.46 22 7.55C22 11.33 18.6 14.41 13.45 19.09L12 20.4Z"
                fill="#e4575d"
                stroke="#ffd5d6"
                strokeWidth="1.2"
              />
            </svg>
            <div className="relative h-3 flex-1 overflow-hidden rounded-sm border border-white/16 bg-[#0b1318]">
              <div
                className="h-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${lifePct}%`,
                  background: 'linear-gradient(90deg, #b92b37 0%, #ea5d63 100%)',
                }}
              />
            </div>
          </div>

          {/* Mana Bar */}
          <div className="flex items-center gap-2.5" aria-label="Mana">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z"
                fill={hud.manaExhausted ? '#688396' : '#4ad2ff'}
                stroke={hud.manaExhausted ? '#a3bac7' : '#e6f9ff'}
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
            <div className="relative h-3 flex-1 overflow-hidden rounded-sm border border-white/16 bg-[#0b1318]">
              <div
                className="h-full transition-[width] duration-100 ease-out"
                style={{
                  width: `${manaPct}%`,
                  background: hud.manaExhausted
                    ? 'linear-gradient(90deg, #4b6170 0%, #6f899c 100%)'
                    : 'linear-gradient(90deg, #1b78d6 0%, #4bd4ff 100%)',
                }}
              />
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-[#f5d080]/22 bg-[#14212a]/76 text-[#f4f7f8] transition-colors hover:bg-[#1e313e]/92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            title="Pause"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-[#f5d080]/22 bg-[#14212a]/76 text-[#f4f7f8] transition-colors hover:bg-[#1e313e]/92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
