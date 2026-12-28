import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { TerrainEngine } from './game/engine';
import { GameHudState, GameMode } from './game/types';

const INITIAL_HUD: GameHudState = {
  life: 100,
  maxLife: 100,
  mana: 100,
  maxMana: 100,
  isCasting: false,
  manaExhausted: false,
  sprinting: false,
  inWater: false,
  pointerLocked: false,
  logToastSeq: 0,
  logToastText: null,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TerrainEngine | null>(null);

  const [mode, setMode] = useState<GameMode>('title');
  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Mount Three.js engine once inside an isolated container so React updates never disturb WebGL
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new TerrainEngine(mount, {
      onHudUpdate: (state) => setHud(state),
      onModeChange: (nextMode) => setMode(nextMode),
      onContextLost: (lost) => setContextLost(lost),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        engineRef.current?.startExploration();
        return;
      }

      if (e.code === 'Escape' && mode === 'playing') {
        engineRef.current?.setMode('paused');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  const handleStart = useCallback(() => {
    engineRef.current?.startExploration();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeExploration();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.setMode('paused');
  }, []);

  const handleResetSpawn = useCallback(() => {
    engineRef.current?.resetToSpawn();
    engineRef.current?.resumeExploration();
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  }, []);

  const handleTouchMove = useCallback((x: number, z: number) => {
    engineRef.current?.setTouchMove(x, z);
  }, []);

  const handleTouchSprint = useCallback((active: boolean) => {
    engineRef.current?.setTouchSprint(active);
  }, []);

  const handleTouchJump = useCallback((active: boolean) => {
    engineRef.current?.setTouchJump(active);
  }, []);

  const handleTouchAction = useCallback((active: boolean) => {
    engineRef.current?.setTouchAction(active);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#cde3f2]">
      {/* Isolated full-viewport WebGL canvas mount */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142028]/92 p-6 text-center text-white">
          <div className="max-w-sm">
            <h2 className="text-xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              Graphics paused
            </h2>
            <p className="mt-2 text-sm text-[#c5d4dc]">
              Your browser released the WebGL context. Click back into the window to continue.
            </p>
          </div>
        </div>
      )}

      {mode === 'title' && <TitleOverlay onStart={handleStart} />}

      {mode === 'playing' && (
        <>
          <HudOverlay
            hud={hud}
            muted={muted}
            onToggleMute={handleToggleMute}
            onPause={handlePause}
          />
          <TouchControls
            manaExhausted={hud.manaExhausted}
            isCasting={hud.isCasting}
            onMoveChange={handleTouchMove}
            onSprintChange={handleTouchSprint}
            onJumpChange={handleTouchJump}
            onActionChange={handleTouchAction}
          />
        </>
      )}

      {mode === 'paused' && (
        <PauseModal onResume={handleResume} onResetSpawn={handleResetSpawn} />
      )}
    </div>
  );
}
