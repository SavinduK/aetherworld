import { useRef, useState } from 'react';
import {
  ArrowUpToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FastForward,
  Shield,
  Zap,
} from 'lucide-react';

interface TouchControlsProps {
  manaExhausted: boolean;
  isCasting: boolean;
  shieldUnlocked: boolean;
  offHandSpell: 'shock' | 'shield';
  isBlocking: boolean;
  crouching?: boolean;
  onMoveChange: (x: number, z: number) => void;
  onSprintChange: (active: boolean) => void;
  onJumpChange: (active: boolean) => void;
  onActionChange: (active: boolean) => void;
  onBlockChange: (active: boolean) => void;
  onCrouchChange?: (active: boolean) => void;
}

type ArrowKey = 'up' | 'down' | 'left' | 'right';

export function TouchControls({
  manaExhausted,
  isCasting,
  shieldUnlocked,
  offHandSpell,
  isBlocking,
  crouching = false,
  onMoveChange,
  onSprintChange,
  onJumpChange,
  onActionChange,
  onBlockChange,
  onCrouchChange,
}: TouchControlsProps) {
  const arrowPointersRef = useRef<Record<ArrowKey, Set<number>>>({
    up: new Set(),
    down: new Set(),
    left: new Set(),
    right: new Set(),
  });
  const sprintPointersRef = useRef<Set<number>>(new Set());
  const jumpPointersRef = useRef<Set<number>>(new Set());
  const actionPointersRef = useRef<Set<number>>(new Set());
  const blockPointersRef = useRef<Set<number>>(new Set());

  const [pressedArrows, setPressedArrows] = useState<Record<ArrowKey, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [sprintHeld, setSprintHeld] = useState(false);
  const [jumpHeld, setJumpHeld] = useState(false);
  const [actionHeld, setActionHeld] = useState(false);
  const [blockHeld, setBlockHeld] = useState(false);

  const emitMove = () => {
    const p = arrowPointersRef.current;
    const up = p.up.size > 0;
    const down = p.down.size > 0;
    const left = p.left.size > 0;
    const right = p.right.size > 0;
    onMoveChange((right ? 1 : 0) - (left ? 1 : 0), (up ? 1 : 0) - (down ? 1 : 0));
    setPressedArrows({ up, down, left, right });
  };

  const bindArrow = (key: ArrowKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      arrowPointersRef.current[key].add(e.pointerId);
      emitMove();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      arrowPointersRef.current[key].delete(e.pointerId);
      emitMove();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      arrowPointersRef.current[key].delete(e.pointerId);
      emitMove();
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (arrowPointersRef.current[key].delete(e.pointerId)) {
        emitMove();
      }
    },
    onTouchStart: (e: React.TouchEvent<HTMLButtonElement>) => e.stopPropagation(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const bindHoldButton = (
    setRef: React.MutableRefObject<Set<number>>,
    setVisual: (active: boolean) => void,
    emit: (active: boolean) => void,
  ) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const wasActive = setRef.current.size > 0;
      setRef.current.add(e.pointerId);
      if (!wasActive) {
        setVisual(true);
        emit(true);
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setRef.current.delete(e.pointerId);
      if (setRef.current.size === 0) {
        setVisual(false);
        emit(false);
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      setRef.current.delete(e.pointerId);
      if (setRef.current.size === 0) {
        setVisual(false);
        emit(false);
      }
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (setRef.current.delete(e.pointerId) && setRef.current.size === 0) {
        setVisual(false);
        emit(false);
      }
    },
    onTouchStart: (e: React.TouchEvent<HTMLButtonElement>) => e.stopPropagation(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const btnBase =
    'flex h-14 w-14 sm:h-16 sm:w-16 touch-none select-none items-center justify-center rounded-xl border transition-transform duration-100';
  const arrowIdle =
    'border-white/24 bg-[#132029]/66 text-[#eef5f7] active:scale-95';
  const arrowActive =
    'border-[#f5d080]/85 bg-[#f5c768]/88 text-[#17242b] scale-95';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-15 flex items-end justify-between p-3 sm:p-4 md:p-6">
      {/* Left: Enlarged four directional movement controls */}
      <div className="pointer-events-auto grid grid-cols-3 grid-rows-3 gap-1.5 sm:gap-2">
        <div />
        <button
          type="button"
          aria-label="Move forward"
          className={`${btnBase} ${pressedArrows.up ? arrowActive : arrowIdle}`}
          {...bindArrow('up')}
        >
          <ChevronUp className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>
        <div />

        <button
          type="button"
          aria-label="Move left"
          className={`${btnBase} ${pressedArrows.left ? arrowActive : arrowIdle}`}
          {...bindArrow('left')}
        >
          <ChevronLeft className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>
        <div className="flex items-center justify-center">
          <div className="h-2.5 w-2.5 rounded-full bg-white/20" />
        </div>
        <button
          type="button"
          aria-label="Move right"
          className={`${btnBase} ${pressedArrows.right ? arrowActive : arrowIdle}`}
          {...bindArrow('right')}
        >
          <ChevronRight className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>

        <div />
        <button
          type="button"
          aria-label="Move backward"
          className={`${btnBase} ${pressedArrows.down ? arrowActive : arrowIdle}`}
          {...bindArrow('down')}
        >
          <ChevronDown className="h-7 w-7 sm:h-8 sm:w-8" />
        </button>
        <div />
      </div>

      {/* Right: Run & Crouch stacked along the right edge with Jump, Shield & Cast */}
      <div className="pointer-events-auto flex items-end gap-2.5 sm:gap-3">
        <div className="flex items-end gap-2 sm:gap-2.5">
          <button
            type="button"
            aria-label="Jump"
            {...bindHoldButton(jumpPointersRef, setJumpHeld, onJumpChange)}
            className={`flex h-13 w-13 sm:h-15 sm:w-15 touch-none select-none flex-col items-center justify-center rounded-full border text-[9px] sm:text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
              jumpHeld
                ? 'scale-95 border-[#f5d080] bg-[#f5c768]/90 text-[#17242b]'
                : 'border-white/24 bg-[#132029]/66 text-[#eef5f7]'
            }`}
          >
            <ArrowUpToLine className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            <span className="mt-0.5">Jump</span>
          </button>

          {shieldUnlocked && offHandSpell === 'shield' && (
            <button
              type="button"
              aria-label="Raise shield"
              {...bindHoldButton(blockPointersRef, setBlockHeld, onBlockChange)}
              className={`flex h-14 w-14 sm:h-16 sm:w-16 touch-none select-none flex-col items-center justify-center rounded-full border-2 text-[9px] sm:text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
                isBlocking || blockHeld
                  ? 'scale-95 border-[#fff0a6] bg-[#f5b82e]/90 text-[#1b1608] shadow-[0_0_22px_rgba(245,184,46,0.68)]'
                  : manaExhausted
                    ? 'border-white/18 bg-[#1f2c34]/68 text-[#8ea2ae]'
                    : 'border-[#f5b82e]/75 bg-[#282112]/78 text-[#fff0a6]'
              }`}
            >
              <Shield className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              <span className="mt-0.5">Shield</span>
            </button>
          )}
        </div>

        {/* Far-right vertical column: Crouch, Run, and Cast */}
        <div className="flex flex-col items-center gap-2 sm:gap-2.5">
          {onCrouchChange && (
            <button
              type="button"
              aria-label="Toggle crouch"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onCrouchChange(!crouching);
              }}
              onTouchStart={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              className={`flex h-13 w-13 sm:h-14 sm:w-14 touch-none select-none flex-col items-center justify-center rounded-full border text-[9px] sm:text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
                crouching
                  ? 'scale-95 border-[#7be3f5] bg-[#36bfff]/85 text-[#0c1d28]'
                  : 'border-white/24 bg-[#132029]/66 text-[#eef5f7]'
              }`}
            >
              <ChevronDown className="h-4.5 w-4.5" />
              <span className="mt-0.5 leading-none">Crouch</span>
            </button>
          )}

          <button
            type="button"
            aria-label="Sprint"
            {...bindHoldButton(sprintPointersRef, setSprintHeld, onSprintChange)}
            className={`flex h-13 w-13 sm:h-14 sm:w-14 touch-none select-none flex-col items-center justify-center rounded-full border text-[9px] sm:text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
              sprintHeld
                ? 'scale-95 border-[#f5d080] bg-[#f5c768]/90 text-[#17242b]'
                : 'border-white/24 bg-[#132029]/66 text-[#eef5f7]'
            }`}
          >
            <FastForward className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            <span className="mt-0.5 leading-none">Run</span>
          </button>

          <button
            type="button"
            aria-label="Cast lightning attack"
            {...bindHoldButton(actionPointersRef, setActionHeld, onActionChange)}
            className={`flex h-16 w-16 sm:h-18 sm:w-18 touch-none select-none flex-col items-center justify-center rounded-full border-2 text-[9px] sm:text-[10px] font-semibold tracking-wide transition-transform duration-100 ${
              isCasting || actionHeld
                ? 'scale-95 border-[#e3f9ff] bg-[#36bfff]/90 text-[#0c1d28] shadow-[0_0_24px_rgba(74,210,255,0.65)]'
                : manaExhausted
                  ? 'border-white/18 bg-[#1f2c34]/68 text-[#8ea2ae]'
                  : 'border-[#7be2ff]/70 bg-[#132938]/76 text-[#dff7ff]'
            }`}
          >
            <Zap className="h-5 w-5 sm:h-6 sm:w-6" />
            <span className="mt-0.5">Cast</span>
          </button>
        </div>
      </div>
    </div>
  );
}
