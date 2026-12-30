import { useState } from 'react';
import { Backpack, X } from 'lucide-react';
import { InventorySnapshot, ITEM_DEFS } from '../game/crafting/inventory';
import { ItemIcon } from './ItemIcon';

interface InventoryModalProps {
  snapshot: InventorySnapshot;
  onEatSlot: (slotIndex: number) => void;
  onEquipSlot: (slotIndex: number) => void;
  onDropSlotOne: (slotIndex: number) => void;
  onDropLog: () => void;
  onClose: () => void;
}

function durabilityColor(pct: number): string {
  if (pct > 55) return '#5fd368';
  if (pct > 25) return '#f0b649';
  return '#e4575d';
}

export function InventoryModal({
  snapshot,
  onEatSlot,
  onEquipSlot,
  onDropSlotOne,
  onDropLog,
  onClose,
}: InventoryModalProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selectedSlot = selectedIndex !== null ? snapshot.slots[selectedIndex] : null;
  const selectedDef = selectedSlot ? ITEM_DEFS[selectedSlot.id] : null;
  const hungerPct = Math.max(0, Math.min(100, (snapshot.hunger / snapshot.maxHunger) * 100));

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d16]/72 p-4 backdrop-blur-[2px]">
      <div className="relative w-full max-w-[490px] rounded-xl border border-[#f5d080]/45 bg-[#0f1722]/96 p-5 text-[#f4f1e6] shadow-[0_20px_54px_rgba(4,8,14,0.72)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f5d080]/20 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#f5d080]/40 bg-[#1a2636] text-[#ffd978]">
              <Backpack className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-wide text-[#fff4d6]" style={{ fontFamily: 'var(--font-display)' }}>
                Inventory
              </h2>
              <p className="text-[11px] tracking-wide text-[#9db0be]">
                {16 - snapshot.counts.freeSlots} / 16 slots · max 8 per stack
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close inventory"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#d4dee6] transition-colors hover:bg-white/12"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Hand + Hunger Bar */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2.5 rounded-lg border border-[#f5d080]/24 bg-[#141f2d] px-3 py-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-white/12 bg-[#0c131d]">
                {snapshot.mainHand.kind === 'log' ? (
                  <ItemIcon id="log" className="h-8 w-8" />
                ) : snapshot.mainHand.kind === 'tool' ? (
                  <ItemIcon id={snapshot.mainHand.id} className="h-7 w-7" />
                ) : (
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#2fc6f6" aria-hidden="true">
                    <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" stroke="#9beeff" strokeWidth="1" />
                  </svg>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold tracking-wider text-[#f5d080]/80 uppercase">
                  Main Hand
                </div>
                <div className="truncate text-sm font-medium text-[#fff4d6]">
                  {snapshot.mainHand.kind === 'log'
                    ? 'Wood Log'
                    : snapshot.mainHand.kind === 'tool'
                      ? ITEM_DEFS[snapshot.mainHand.id].name
                      : 'Shock Spell'}
                </div>
              </div>
            </div>

            {snapshot.mainHand.kind === 'log' && (
              <button
                type="button"
                onClick={onDropLog}
                className="cursor-pointer rounded border border-[#f5d080]/45 bg-[#2a2219] px-2.5 py-1 text-xs font-semibold text-[#ffe29e] transition-colors hover:bg-[#3c3021]"
              >
                Drop
              </button>
            )}
            {snapshot.mainHand.kind === 'tool' && (
              <button
                type="button"
                onClick={() => onEquipSlot(snapshot.mainHand.kind === 'tool' ? snapshot.mainHand.slotIndex : 0)}
                className="cursor-pointer rounded border border-white/20 bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#dce7ef] transition-colors hover:bg-white/15"
              >
                Stow
              </button>
            )}
          </div>

          <div className="flex flex-col justify-center rounded-lg border border-[#f5d080]/20 bg-[#141f2d] px-3 py-2">
            <div className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-[#f0c76b]">
              <span>Hunger</span>
              <span className="tabular-nums">{Math.round(hungerPct)}%</span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-sm border border-white/15 bg-[#0b1318]">
              <div
                className="h-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${hungerPct}%`,
                  background: 'linear-gradient(90deg, #c77d24 0%, #f0b649 100%)',
                }}
              />
            </div>
            <div className="mt-1 text-[10px] text-[#9db0be]">Each fruit fills 1/10 of the bar</div>
          </div>
        </div>

        {/* 16-Slot Grid (4 x 4) */}
        <div className="mt-3.5 grid grid-cols-4 gap-2">
          {snapshot.slots.map((slot, idx) => {
            const isSelected = selectedIndex === idx;
            const isEquipped = snapshot.equippedSlot === idx && !snapshot.holdingLog;
            const durPct =
              slot && slot.durability !== undefined && slot.maxDurability
                ? (slot.durability / slot.maxDurability) * 100
                : null;

            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSelectedIndex(idx);
                  if (!slot) return;
                  const def = ITEM_DEFS[slot.id];
                  if (def.category === 'fruit') {
                    onEatSlot(idx);
                  } else if (def.category === 'tool' && isSelected) {
                    onEquipSlot(idx);
                  }
                }}
                onDoubleClick={() => {
                  if (!slot) return;
                  const def = ITEM_DEFS[slot.id];
                  if (def.category === 'tool') onEquipSlot(idx);
                }}
                className={`relative flex aspect-square cursor-pointer flex-col items-center justify-center rounded-lg border transition-all ${
                  isEquipped
                    ? 'border-[#ffe28a] bg-[#2a271c] shadow-[0_0_12px_rgba(245,208,128,0.28)]'
                    : isSelected
                      ? 'border-[#7ec4ff] bg-[#1a293a]'
                      : 'border-white/12 bg-[#121c29] hover:border-[#f5d080]/45 hover:bg-[#192638]'
                }`}
              >
                {slot ? (
                  <>
                    <ItemIcon id={slot.id} className="h-9 w-9 sm:h-10 sm:w-10" />
                    {slot.count > 1 && (
                      <span className="absolute right-1.5 bottom-1 rounded bg-[#0a1018]/85 px-1 text-[11px] font-bold text-[#fff4d6] tabular-nums">
                        {slot.count}
                      </span>
                    )}
                    {isEquipped && (
                      <span className="absolute top-1 left-1 rounded bg-[#f5c768]/90 px-1 text-[9px] font-bold tracking-tight text-[#1a150b]">
                        HAND
                      </span>
                    )}
                    {durPct !== null && (
                      <div className="absolute right-1.5 bottom-1.5 left-1.5 h-1.5 overflow-hidden rounded-full bg-[#090e14]">
                        <div
                          className="h-full transition-[width] duration-150"
                          style={{
                            width: `${Math.max(0, Math.min(100, durPct))}%`,
                            backgroundColor: durabilityColor(durPct),
                          }}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-white/10" />
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Item Detail Footer */}
        <div className="mt-3.5 flex min-h-[68px] items-center justify-between gap-3 rounded-lg border border-white/12 bg-[#131e2b] px-3.5 py-2.5">
          {selectedSlot && selectedDef ? (
            <>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#fff4d6]">{selectedDef.name}</span>
                  {selectedSlot.durability !== undefined && selectedSlot.maxDurability && (
                    <span className="text-xs font-medium text-[#b8c7d4] tabular-nums">
                      {selectedSlot.durability}/{selectedSlot.maxDurability} dur
                    </span>
                  )}
                  {selectedDef.maxStack > 1 && (
                    <span className="text-xs text-[#9db0be] tabular-nums">
                      x{selectedSlot.count}/{selectedDef.maxStack}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#9db0be]">{selectedDef.description}</p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {selectedDef.category === 'fruit' && selectedIndex !== null && (
                  <button
                    type="button"
                    onClick={() => onEatSlot(selectedIndex)}
                    className="cursor-pointer rounded-md border border-[#f0b649]/65 bg-[#362815] px-3 py-1.5 text-xs font-semibold text-[#ffe08a] transition-colors hover:bg-[#49361c]"
                  >
                    Eat
                  </button>
                )}
                {selectedDef.category === 'tool' && selectedIndex !== null && (
                  <button
                    type="button"
                    onClick={() => onEquipSlot(selectedIndex)}
                    className="cursor-pointer rounded-md border border-[#f5d080]/65 bg-[#292318] px-3 py-1.5 text-xs font-semibold text-[#ffe4a0] transition-colors hover:bg-[#3a3121]"
                  >
                    {snapshot.equippedSlot === selectedIndex && !snapshot.holdingLog ? 'Unequip' : 'Equip'}
                  </button>
                )}
                {selectedIndex !== null && (
                  <button
                    type="button"
                    onClick={() => onDropSlotOne(selectedIndex)}
                    className="cursor-pointer rounded-md border border-white/18 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-[#cfdbe4] transition-colors hover:bg-white/14"
                  >
                    Drop
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-[#8ea1b0]">
              Click a fruit to eat (+10% hunger) · Click a flint tool to equip · Press <span className="font-semibold text-[#ffe29e]">I</span> or <span className="font-semibold text-[#ffe29e]">Esc</span> to close
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
