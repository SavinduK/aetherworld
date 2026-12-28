import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FastForward,
  Zap,
} from 'lucide-react';

interface TouchControlsProps {
  manaExhausted: boolean;
  isCasting: boolean;
  onMoveChange: (x: number, z: number) => void;
  onSprintChange: (active: boolean) => void;
  onActionChange: (active: boolean) => void;
}

type ArrowKey = 'up' | 'down' | 'left' | 'right';

export function TouchControls({
  manaExhausted,
  isCasting,
  onMoveChange,
  onSprintChange,
  onActionChange,
}: TouchControlsProps) {
  const activeArrowsRef = useRef<Set<ArrowKey>>(new Set());
  const [pressedArrows, setPressedArrows] = useState<Record<ArrowKey, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [sprintHeld, setSprintHeld] = useState(false);
  const [actionHeld, setActionHeld] = useState(false);

  const emitMove = () => {
    const s = activeArrowsRef.current;
    const x = (s.has('right') ? 1 : 0) - (s.has('left') ? 1 : 0);
    const z = (s.has('up') ? 1 : 0) - (s.has('down') ? 1 : 0);
    onMoveChange(x, z);
    setPressedArrows({
      up: s.has('up'),
      down: s.has('down'),
      left: s.has('left'),
      right: s.has('right'),
    });
  };

  const bindArrow = (key: ArrowKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      activeArrowsRef.current.add(key);
      emitMove();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      activeArrowsRef.current.delete(key);
      emitMove();
    },
    onPointerCancel: () => {
      activeArrowsRef.current.delete(key);
      emitMove();
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const btnBase =
    'flex h-13 w-13 touch-none select-none items-center justify-center rounded-lg border transition-transform duration-100';
  const arrowIdle =
    'border-white/22 bg-[#132029]/62 text-[#eef5f7] active:scale-95';
  const arrowActive =
    'border-[#f5d080]/80 bg-[#f5c768]/85 text-[#17242b] scale-95';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-15 flex items-end justify-between p-4 md:p-6">
      {/* Left: Four directional arrow keys */}
      <div className="pointer-events-auto grid grid-cols-3 grid-rows-3 gap-1.5">
        <div />
        <button
          type="button"
          aria-label="Move forward"
          className={`${btnBase} ${pressedArrows.up ? arrowActive : arrowIdle}`}
          {...bindArrow('up')}
        >
          <ChevronUp className="h-6 w-6" />
        </button>
        <div />

        <button
          type="button"
          aria-label="Move left"
          className={`${btnBase} ${pressedArrows.left ? arrowActive : arrowIdle}`}
          {...bindArrow('left')}
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="flex items-center justify-center">
          <div className="h-2 w-2 rounded-full bg-white/18" />
        </div>
        <button
          type="button"
          aria-label="Move right"
          className={`${btnBase} ${pressedArrows.right ? arrowActive : arrowIdle}`}
          {...bindArrow('right')}
        >
          <ChevronRight className="h-6 w-6" />
        </button>

        <div />
        <button
          type="button"
          aria-label="Move backward"
          className={`${btnBase} ${pressedArrows.down ? arrowActive : arrowIdle}`}
          {...bindArrow('down')}
        >
          <ChevronDown className="h-6 w-6" />
        </button>
        <div />
      </div>

      {/* Right: Sprint button & Lightning Action button */}
      <div className="pointer-events-auto flex items-end gap-3">
        <button
          type="button"
          aria-label="Sprint"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setSprintHeld(true);
            onSprintChange(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setSprintHeld(false);
            onSprintChange(false);
          }}
          onPointerCancel={() => {
            setSprintHeld(false);
            onSprintChange(false);
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`flex h-14 w-14 touch-none select-none flex-col items-center justify-center rounded-full border text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
            sprintHeld
              ? 'scale-95 border-[#f5d080] bg-[#f5c768]/90 text-[#17242b]'
              : 'border-white/24 bg-[#132029]/66 text-[#eef5f7]'
          }`}
        >
          <FastForward className="h-5 w-5" />
          <span className="mt-0.5">Run</span>
        </button>

        <button
          type="button"
          aria-label="Cast lightning attack"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setActionHeld(true);
            onActionChange(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            setActionHeld(false);
            onActionChange(false);
          }}
          onPointerCancel={() => {
            setActionHeld(false);
            onActionChange(false);
          }}
          onContextMenu={(e) => e.preventDefault()}
          className={`flex h-18 w-18 touch-none select-none flex-col items-center justify-center rounded-full border-2 text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
            isCasting || actionHeld
              ? 'scale-95 border-[#e3f9ff] bg-[#36bfff]/90 text-[#0c1d28] shadow-[0_0_24px_rgba(74,210,255,0.65)]'
              : manaExhausted
                ? 'border-white/18 bg-[#1f2c34]/68 text-[#8ea2ae]'
                : 'border-[#7be2ff]/70 bg-[#132938]/76 text-[#dff7ff]'
          }`}
        >
          <Zap className="h-6 w-6" />
          <span className="mt-0.5">Cast</span>
        </button>
      </div>
    </div>
  );
}
