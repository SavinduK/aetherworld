interface PauseModalProps {
  onResume: () => void;
  onControls: () => void;
  onResetSpawn: () => void;
  onMainMenu: () => void;
}

export function PauseModal({
  onResume,
  onControls,
  onResetSpawn,
  onMainMenu,
}: PauseModalProps) {
  return (
    <div className="pointer-events-auto fixed inset-0 z-25 flex items-center justify-center bg-[#0d1820]/54 p-6 backdrop-blur-[2px]">
      <div className="w-full max-w-xs rounded-xl border border-[#f5d080]/34 bg-[#14212a]/95 p-7 text-[#f2f6f8] shadow-[0_20px_50px_rgba(6,12,18,0.58)]">
        <h2
          className="text-center text-3xl font-semibold text-[#fffaf0]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Paused
        </h2>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full cursor-pointer rounded-lg bg-[#f5c768] px-4 py-2.5 text-sm font-semibold text-[#1a262c] transition-colors hover:bg-[#fad588]"
          >
            Resume
          </button>

          <button
            type="button"
            onClick={onControls}
            className="w-full cursor-pointer rounded-lg border border-white/16 bg-white/6 px-4 py-2.5 text-sm font-medium text-[#e6eef1] transition-colors hover:bg-white/14"
          >
            Controls
          </button>

          <button
            type="button"
            onClick={onResetSpawn}
            className="w-full cursor-pointer rounded-lg border border-white/16 bg-white/6 px-4 py-2.5 text-sm font-medium text-[#e6eef1] transition-colors hover:bg-white/14"
          >
            Return to Start
          </button>

          <button
            type="button"
            onClick={onMainMenu}
            className="w-full cursor-pointer rounded-lg border border-[#f5d080]/30 bg-[#1a2835] px-4 py-2.5 text-sm font-medium text-[#ffe4a0] transition-colors hover:bg-[#243647]"
          >
            Save &amp; Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
