interface PauseModalProps {
  onResume: () => void;
  onResetSpawn: () => void;
}

export function PauseModal({ onResume, onResetSpawn }: PauseModalProps) {
  return (
    <div className="pointer-events-auto fixed inset-0 z-25 flex items-center justify-center bg-[#0d1820]/48 p-6">
      <div className="w-full max-w-xs rounded-lg border border-[#f5d080]/28 bg-[#14212a]/94 p-7 text-[#f2f6f8] shadow-[0_20px_50px_rgba(6,12,18,0.52)]">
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
            className="w-full cursor-pointer rounded-md bg-[#f5c768] px-4 py-2.5 text-sm font-semibold text-[#1a262c] transition-colors hover:bg-[#fad588]"
          >
            Resume
          </button>

          <button
            type="button"
            onClick={onResetSpawn}
            className="w-full cursor-pointer rounded-md border border-white/16 bg-white/6 px-4 py-2.5 text-sm font-medium text-[#e6eef1] transition-colors hover:bg-white/14"
          >
            Return to Start
          </button>
        </div>

        <div className="mt-6 border-t border-white/10 pt-4 text-center text-xs leading-relaxed text-[#a8bcc6]">
          WASD / Arrows Move · Shift Run · Right Click Cast · Q Shield · Space Jump · E Interact
        </div>
      </div>
    </div>
  );
}
