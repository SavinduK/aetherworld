interface TitleOverlayProps {
  onStart: () => void;
}

export function TitleOverlay({ onStart }: TitleOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14">
      {/* Subtle scrim so crisp ivory title pops warmly over sunlit sky */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 68% 54% at 24% 38%, rgba(14, 24, 34, 0.36) 0%, rgba(14, 24, 34, 0) 72%), linear-gradient(to top, rgba(12, 20, 28, 0.36) 0%, rgba(12, 20, 28, 0) 24%)',
        }}
      />

      <div className="pointer-events-auto mt-10 max-w-xl md:mt-20">
        <div className="mb-4 flex items-center gap-3">
          <svg
            width="46"
            height="46"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
            className="shrink-0 drop-shadow-[0_2px_10px_rgba(10,20,30,0.4)]"
          >
            <circle cx="24" cy="24" r="21" stroke="#f5d080" strokeWidth="1.6" strokeOpacity="0.9" />
            <path d="M26 9L17 25H24L22 39L32 22H25L26 9Z" fill="#7be2ff" fillOpacity="0.95" />
            <path d="M26 9L17 25H24L22 39L32 22H25L26 9Z" stroke="#fff7e2" strokeWidth="1" strokeLinejoin="round" />
          </svg>
        </div>

        <h1
          className="text-5xl font-bold tracking-tight text-[#fffaf0] md:text-7xl"
          style={{
            fontFamily: 'var(--font-display)',
            textShadow: '0 4px 26px rgba(12, 24, 36, 0.45)',
            textWrap: 'balance',
          }}
        >
          Aetherworld
        </h1>

        <div className="mt-8">
          <button
            type="button"
            onClick={onStart}
            className="whitespace-nowrap shrink-0 cursor-pointer rounded-md bg-[#f5c768] px-9 py-3.5 text-base font-semibold text-[#1a262c] shadow-[0_8px_24px_rgba(12,22,30,0.34)] transition-transform duration-150 ease-out hover:bg-[#fad588] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Play
          </button>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] font-medium text-[#f2f7f9]/90"
        style={{ textShadow: '0 1px 6px rgba(10, 18, 26, 0.65)' }}
      >
        <span>WASD Move</span>
        <span aria-hidden="true" className="opacity-55">·</span>
        <span>Shift Sprint</span>
        <span aria-hidden="true" className="opacity-55">·</span>
        <span>Right Click Cast</span>
        <span aria-hidden="true" className="opacity-55">·</span>
        <span>Space Jump</span>
      </div>
    </div>
  );
}
