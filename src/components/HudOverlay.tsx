import { Backpack, Moon, Pause, Sun, Sunrise, Sunset, Volume2, VolumeX } from 'lucide-react';
import { GameHudState } from '../game/types';

interface HudOverlayProps {
  hud: GameHudState;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onOpenInventory: () => void;
  onInteract: () => void;
}

export function HudOverlay({
  hud,
  muted,
  onToggleMute,
  onPause,
  onOpenInventory,
  onInteract,
}: HudOverlayProps) {
  const lifePct = Math.max(0, Math.min(100, (hud.life / hud.maxLife) * 100));
  const manaPct = Math.max(0, Math.min(100, (hud.mana / hud.maxMana) * 100));
  const hungerPct = Math.max(0, Math.min(100, (hud.hunger / hud.maxHunger) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-5">
      {/* Crisp subtle static targeting reticle at center */}
      <div className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className={`h-2 w-2 rounded-full border transition-transform duration-100 ${
            hud.isBlocking
              ? 'scale-125 border-[#fff0a6] bg-[#f5b82e]'
              : hud.isCasting
                ? 'scale-125 border-white/95 bg-[#6be0ff]'
                : 'border-[#16222a]/55 bg-white/80'
          }`}
        />
      </div>

      {/* Transient "+1 log" / chamber notification */}
      {hud.logToastText && (
        <div
          key={hud.logToastSeq}
          className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 rounded-md border border-[#f5d080]/55 bg-[#132029]/88 px-3.5 py-1.5 text-sm font-semibold tracking-wide text-[#ffe4a0] shadow-[0_4px_14px_rgba(8,14,20,0.42)]"
        >
          {hud.logToastText}
        </div>
      )}

      {/* Contextual interact button/prompt when inside secret chamber near bed, chest, or crystal */}
      {hud.interactPrompt && (
        <button
          type="button"
          onClick={onInteract}
          className="pointer-events-auto fixed bottom-36 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-2 rounded-lg border border-[#f5d080]/65 bg-[#132029]/90 px-4 py-2 text-sm font-medium text-[#fff4d6] shadow-[0_6px_18px_rgba(6,12,18,0.48)] transition-transform hover:scale-105 hover:bg-[#1c2e3b]/95 active:scale-95"
        >
          {hud.interactKey && (
            <span className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#f5d080]/70 bg-[#f5c768]/20 text-xs font-bold text-[#ffe29e]">
              {hud.interactKey}
            </span>
          )}
          <span>{hud.interactPrompt}</span>
        </button>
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

          {/* Hunger Bar */}
          <div className="flex items-center gap-2.5" aria-label="Hunger">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path d="M12 4.2C12.3 5.4 12.2 6.5 12 7.5" stroke="#c89a64" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M12.5 5.8C14.2 3.8 16.5 4 17 5.2C15.6 6.4 14 6.6 12.5 5.8Z" fill="#77bd4a" />
              <path
                d="M12 7.5C14.5 6.4 18.6 8 18.6 12.8C18.6 17.5 15.6 20.5 13.2 20.3C12.6 20.3 12.3 19.9 12 19.9C11.7 19.9 11.4 20.3 10.8 20.3C8.4 20.5 5.4 17.5 5.4 12.8C5.4 8 9.5 6.4 12 7.5Z"
                fill={hungerPct < 20 ? '#d9483b' : '#f0b649'}
                stroke="#ffe9a8"
                strokeWidth="1.1"
              />
            </svg>
            <div className="relative h-3 flex-1 overflow-hidden rounded-sm border border-white/16 bg-[#0b1318]">
              <div
                className="h-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${hungerPct}%`,
                  background:
                    hungerPct < 20
                      ? 'linear-gradient(90deg, #a82820 0%, #e05348 100%)'
                      : 'linear-gradient(90deg, #c77d24 0%, #f0b649 100%)',
                }}
              />
            </div>
          </div>

          {(hud.heldLog || hud.heldToolName) && (
            <div className="mt-0.5 flex flex-col gap-1 rounded border border-[#f5d080]/30 bg-[#0b1318]/90 px-2.5 py-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-[#ffe4a0]">
                  {hud.heldLog ? 'Wood Log' : hud.heldToolName}
                </span>
                {hud.heldLog ? (
                  <span className="shrink-0 rounded border border-[#f5d080]/40 bg-[#f5c768]/15 px-1 text-[9px] font-bold text-[#ffe29e]">
                    G Drop
                  </span>
                ) : hud.heldToolDurPct !== null ? (
                  <div className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full transition-[width] duration-150"
                      style={{
                        width: `${Math.max(0, Math.min(100, hud.heldToolDurPct))}%`,
                        backgroundColor:
                          hud.heldToolDurPct > 55
                            ? '#5fd368'
                            : hud.heldToolDurPct > 25
                              ? '#f0b649'
                              : '#e4575d',
                      }}
                    />
                  </div>
                ) : null}
              </div>
              {hud.holdingStaff && hud.activeSpellName && (
                <div className="flex items-center justify-between text-[10px] text-[#cfc6ff]">
                  <span className="truncate">{hud.activeSpellName}</span>
                  <span className="rounded bg-[#262049] px-1 text-[9px] font-bold text-[#d8d1ff]">
                    {(hud.activeSpellSlot ?? 0) + 1}
                  </span>
                </div>
              )}
            </div>
          )}

          {hud.crouching && (
            <div
              className="pointer-events-none flex w-fit items-center gap-1.5 rounded border border-[#7be3f5]/35 bg-[#0b1720]/88 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-[#aeefff] uppercase"
              aria-label="Crouching"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#7be3f5]" aria-hidden="true" />
              <span>Stealth</span>
            </div>
          )}

          {hud.shieldUnlocked && (
            <div
              className="pointer-events-none mt-0.5 flex items-center justify-between gap-2 rounded border border-white/14 bg-[#0b1318]/90 px-2.5 py-1"
              aria-label="Equipped hand spells"
            >
              <div className="flex items-center gap-1.5" aria-label={`Off Hand: ${hud.offHandSpell}`}>
                <svg viewBox="0 0 28 28" className="h-3.5 w-3.5 text-[#a8bcc6]" fill="none" aria-hidden="true">
                  <path
                    d="M9 14V7.5a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.7 7-6.5 7H12c-3.1 0-5.5-2.1-6.6-5.2L3.8 14a1.6 1.6 0 0 1 2.9-1.2L9 16"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {hud.offHandSpell === 'shield' ? (
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="#f5b82e" aria-hidden="true">
                    <path d="M12 2L4 5.6V11.2C4 16.5 7.4 20.8 12 22.5C16.6 20.8 20 16.5 20 11.2V5.6L12 2Z" stroke="#fff0a6" strokeWidth="1" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="#2fc6f6" aria-hidden="true">
                    <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" stroke="#9beeff" strokeWidth="1" />
                  </svg>
                )}
              </div>

              <span className="h-3 w-px bg-white/18" aria-hidden="true" />

              <div className="flex items-center gap-1.5" aria-label="Main Hand: shock">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="#2fc6f6" aria-hidden="true">
                  <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" stroke="#9beeff" strokeWidth="1" />
                </svg>
                <svg viewBox="0 0 28 28" className="h-3.5 w-3.5 -scale-x-100 text-[#a8bcc6]" fill="none" aria-hidden="true">
                  <path
                    d="M9 14V7.5a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.7 7-6.5 7H12c-3.1 0-5.5-2.1-6.6-5.2L3.8 14a1.6 1.6 0 0 1 2.9-1.2L9 16"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <div
            className="flex h-10 items-center gap-2 rounded-md border border-[#f5d080]/26 bg-[#14212a]/80 px-3 text-xs font-semibold tracking-wider text-[#f4f1e6] shadow-[0_4px_12px_rgba(8,14,20,0.28)]"
            aria-label={`Time ${hud.clockText} (${hud.timePhase})`}
          >
            {hud.timePhase === 'night' ? (
              <Moon className="h-3.5 w-3.5 text-[#a9c8ff]" aria-hidden="true" />
            ) : hud.timePhase === 'dawn' ? (
              <Sunrise className="h-3.5 w-3.5 text-[#ffbe85]" aria-hidden="true" />
            ) : hud.timePhase === 'dusk' ? (
              <Sunset className="h-3.5 w-3.5 text-[#ff9b70]" aria-hidden="true" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-[#ffd978]" aria-hidden="true" />
            )}
            <span className="tabular-nums">{hud.clockText}</span>
          </div>

          <button
            type="button"
            onClick={onOpenInventory}
            aria-label="Open inventory"
            title="Inventory (I)"
            className="flex h-10 items-center gap-1.5 rounded-md border border-[#f5d080]/28 bg-[#14212a]/80 px-2.5 text-xs font-semibold text-[#f4f1e6] transition-colors hover:bg-[#1e313e]/92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Backpack className="h-4 w-4 text-[#ffd978]" />
            <span className="tabular-nums text-[11px] text-[#dce4e8]">
              {hud.bagUsedSlots}/{hud.bagTotalSlots}
            </span>
          </button>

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
