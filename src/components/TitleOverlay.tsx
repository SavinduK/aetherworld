import { Gamepad2, Play, Volume2, VolumeX } from 'lucide-react';

interface TitleOverlayProps {
  muted: boolean;
  onToggleMute: () => void;
  onPlay: () => void;
  onControls: () => void;
}

export function TitleOverlay({ muted, onToggleMute, onPlay, onControls }: TitleOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center p-6 md:p-12">
      {/* Sound toggle anchored top-right on the start screen */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        title={muted ? 'Unmute audio' : 'Mute audio'}
        className="pointer-events-auto fixed top-4 right-4 z-25 flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[#f5d080]/38 bg-[#121d2b]/82 text-[#f4f7f8] shadow-[0_8px_22px_rgba(8,14,22,0.4)] backdrop-blur-[2px] transition-colors hover:border-[#f5d080]/68 hover:bg-[#1a293c]/92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:top-5 md:right-5"
      >
        {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5 text-[#ffd978]" />}
      </button>

      {/* Atmospheric vignette framing the live sunlit 3D world */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 64% 58% at 50% 48%, rgba(10, 18, 28, 0.56) 0%, rgba(10, 18, 28, 0.24) 55%, rgba(8, 14, 22, 0.54) 100%)',
        }}
      />

      <div className="pointer-events-auto flex w-full max-w-md flex-col items-center text-center">
        {/* Arcane Rune Emblem */}
        <div className="mb-5 flex items-center justify-center">
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-[#f5d080]/55 bg-[#0f1824]/65 shadow-[0_0_40px_rgba(74,210,255,0.22),0_12px_32px_rgba(6,12,18,0.5)] backdrop-blur-[2px]">
            <svg width="52" height="52" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <circle cx="24" cy="24" r="20" stroke="#f5d080" strokeWidth="1.4" strokeOpacity="0.85" strokeDasharray="4 3" />
              <circle cx="24" cy="24" r="15.5" stroke="#7be2ff" strokeWidth="1" strokeOpacity="0.4" />
              <path d="M26 9L17 25H24L22 39L32 22H25L26 9Z" fill="#7be2ff" fillOpacity="0.95" />
              <path d="M26 9L17 25H24L22 39L32 22H25L26 9Z" stroke="#fff7e2" strokeWidth="1" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        {/* Title & Divider */}
        <h1
          className="text-5xl font-bold tracking-tight text-[#fffaf0] sm:text-6xl md:text-7xl"
          style={{
            fontFamily: 'var(--font-display)',
            textShadow: '0 6px 32px rgba(8, 16, 26, 0.72)',
          }}
        >
          Aetherworld
        </h1>

        <div className="mt-3 flex items-center gap-3 text-xs font-semibold tracking-[0.26em] text-[#ffe29e]/90 uppercase">
          <span className="h-px w-8 bg-gradient-to-r from-transparent to-[#f5d080]/75" aria-hidden="true" />
          <span>Explore · Survive · Craft</span>
          <span className="h-px w-8 bg-gradient-to-l from-transparent to-[#f5d080]/75" aria-hidden="true" />
        </div>

        {/* Main Menu Buttons */}
        <div className="mt-10 flex w-full max-w-[260px] flex-col gap-3">
          <button
            type="button"
            onClick={onPlay}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#ffe49e]/75 bg-[#f5c768] px-7 py-3.5 text-base font-bold tracking-wide text-[#18222a] shadow-[0_10px_28px_rgba(8,14,22,0.45),0_0_24px_rgba(245,199,104,0.28)] transition-all duration-150 hover:scale-[1.02] hover:bg-[#fad588] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Play className="h-4.5 w-4.5 fill-current" aria-hidden="true" />
            <span>Play</span>
          </button>

          <button
            type="button"
            onClick={onControls}
            className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#f5d080]/38 bg-[#121d2b]/82 px-7 py-3 text-sm font-semibold tracking-wide text-[#f2f4f6] shadow-[0_8px_22px_rgba(8,14,22,0.38)] backdrop-blur-[2px] transition-all duration-150 hover:scale-[1.02] hover:border-[#f5d080]/65 hover:bg-[#1a293c]/92 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Gamepad2 className="h-4.5 w-4.5 text-[#ffd978]" aria-hidden="true" />
            <span>Controls</span>
          </button>
        </div>
      </div>
    </div>
  );
}
