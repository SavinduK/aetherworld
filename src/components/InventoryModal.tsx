import { useState } from 'react';
import { Backpack, Shield, Sparkles, X } from 'lucide-react';
import {
  ARMOR_SLOT_KEYS,
  ArmorSlotKey,
  InventorySnapshot,
  ITEM_DEFS,
} from '../game/crafting/inventory';
import { ItemIcon } from './ItemIcon';

interface InventoryModalProps {
  snapshot: InventorySnapshot;
  onEatSlot: (slotIndex: number) => void;
  onEquipSlot: (slotIndex: number) => void;
  onEquipArmor: (slotIndex: number) => void;
  onUnequipArmor: (part: ArmorSlotKey) => void;
  onSelectSpellSlot: (slot: 0 | 1 | 2) => void;
  onEquipSpell: (slotIndex: number) => void;
  onUnequipSpell: (slot: 0 | 1 | 2) => void;
  onDropSlotOne: (slotIndex: number) => void;
  onDropLog: () => void;
  onClose: () => void;
}

const ARMOR_LABELS: Record<ArmorSlotKey, string> = {
  head: 'Head',
  chest: 'Chest',
  hands: 'Hands',
  legs: 'Legs',
  boots: 'Boots',
};

function durabilityColor(pct: number): string {
  if (pct > 55) return '#5fd368';
  if (pct > 25) return '#f0b649';
  return '#e4575d';
}

function EmptyArmorGlyph({ part }: { part: ArmorSlotKey }) {
  if (part === 'head') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-35" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M5 17C5 11 8 5.5 12 5C16 5.5 19 11 19 17L16.5 19.5H7.5L5 17Z" strokeLinejoin="round" />
      </svg>
    );
  }
  if (part === 'chest') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-35" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M8.5 5L12 7L15.5 5L19.5 7.5L18.2 11.5L16 11V19.5H8V11L5.8 11.5L4.5 7.5L8.5 5Z" strokeLinejoin="round" />
      </svg>
    );
  }
  if (part === 'hands') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-35" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M8.5 19V11M11 10.5V7M13.5 10.5V6.5M16 11V8.5M8.5 19H15.5C16.5 17.5 17 15.5 17 13V10.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (part === 'legs') {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-35" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M7 5H17L17.8 19.5H13.5L12 11L10.5 19.5H6.2L7 5Z" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-35" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M8 5.5H13.5V14L19 15.5C19.8 15.8 20 16.5 20 18.5H7.5V14.5L8 5.5Z" strokeLinejoin="round" />
    </svg>
  );
}

export function InventoryModal({
  snapshot,
  onEatSlot,
  onEquipSlot,
  onEquipArmor,
  onUnequipArmor,
  onSelectSpellSlot,
  onEquipSpell,
  onUnequipSpell,
  onDropSlotOne,
  onDropLog,
  onClose,
}: InventoryModalProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [selectedArmor, setSelectedArmor] = useState<ArmorSlotKey | null>(null);

  const selectedSlot = selectedIndex !== null ? snapshot.slots[selectedIndex] : null;
  const selectedArmorSlot = selectedArmor !== null ? snapshot.armor[selectedArmor] : null;
  const activeItem = selectedArmorSlot ?? selectedSlot;
  const activeDef = activeItem ? ITEM_DEFS[activeItem.id] : null;
  const hungerPct = Math.max(0, Math.min(100, (snapshot.hunger / snapshot.maxHunger) * 100));

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d16]/72 p-4 backdrop-blur-[2px]">
      <div className="relative flex max-h-[92vh] w-full max-w-[650px] flex-col rounded-xl border border-[#f5d080]/45 bg-[#0f1722]/96 p-5 text-[#f4f1e6] shadow-[0_20px_54px_rgba(4,8,14,0.72)]">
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
                {16 - snapshot.counts.freeSlots} / 16 bag slots · {snapshot.armorDefense}% defense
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

        <div className="aw-scroll mt-3 flex-1 overflow-y-auto pr-0.5">
          {/* Main Hand + Hunger Bar */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
              <div className="mt-1 text-[10px] text-[#9db0be]">Click fruit or meat to eat</div>
            </div>
          </div>

          {/* 3 Staff Spell Slots */}
          <div className="mt-3 rounded-lg border border-[#9e8cff]/30 bg-[#14172b] p-2.5">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#cfc6ff] uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Staff Spell Slots (Keys 1–3)</span>
              </div>
              <span className="text-[10px] text-[#9db0be]">Click spell in bag to equip</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([0, 1, 2] as const).map((slotIdx) => {
                const sp = snapshot.spellSlots[slotIdx];
                const active = snapshot.activeSpellSlot === slotIdx;
                return (
                  <div
                    key={slotIdx}
                    className={`flex items-center gap-2 rounded-md border px-2 py-1.5 transition-all ${
                      active
                        ? 'border-[#b4a3ff] bg-[#262049] shadow-[0_0_12px_rgba(141,125,255,0.28)]'
                        : 'border-white/12 bg-[#0e1120] hover:border-[#9e8cff]/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSpellSlot(slotIdx)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-white/12 bg-[#090b16]">
                        {sp ? (
                          <ItemIcon id={sp.id} className="h-6 w-6" />
                        ) : (
                          <span className="text-xs font-bold text-[#6e6b8f]">{slotIdx + 1}</span>
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[9px] font-bold tracking-wider text-[#a8a4c9] uppercase">
                          Slot {slotIdx + 1}{active ? ' · Active' : ''}
                        </div>
                        <div className={`truncate text-[11px] font-medium ${sp ? 'text-[#f2ecff]' : 'text-[#6e6b8f]'}`}>
                          {sp ? ITEM_DEFS[sp.id].name.replace(' Spell', '') : 'Storm (Default)'}
                        </div>
                      </div>
                    </button>
                    {sp && (
                      <button
                        type="button"
                        onClick={() => onUnequipSpell(slotIdx)}
                        title="Unequip spell"
                        aria-label={`Unequip spell slot ${slotIdx + 1}`}
                        className="shrink-0 cursor-pointer rounded p-1 text-[#a8a4c9] hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Separate Armor Section + 16-Slot Bag Grid */}
          <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-[190px_1fr]">
            {/* Armor Equipment Panel */}
            <div className="rounded-lg border border-[#8cf0a4]/26 bg-[#131d29] p-2.5">
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[#9cf2b2] uppercase">
                  <Shield className="h-3.5 w-3.5" />
                  <span>Armor</span>
                </div>
                <span className="rounded bg-[#1f3328] px-1.5 py-0.5 text-[10px] font-bold text-[#9cf2b2] tabular-nums">
                  {snapshot.armorDefense}% DEF
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-1 sm:gap-1.5">
                {ARMOR_SLOT_KEYS.map((part) => {
                  const piece = snapshot.armor[part];
                  const pieceDef = piece ? ITEM_DEFS[piece.id] : null;
                  const isSel = selectedArmor === part;
                  const durPct =
                    piece && piece.durability !== undefined && piece.maxDurability
                      ? (piece.durability / piece.maxDurability) * 100
                      : null;

                  return (
                    <button
                      key={part}
                      type="button"
                      onClick={() => {
                        setSelectedIndex(null);
                        if (isSel && piece) {
                          onUnequipArmor(part);
                          setSelectedArmor(null);
                        } else {
                          setSelectedArmor(part);
                        }
                      }}
                      className={`relative flex flex-col items-center justify-center gap-1 rounded-md border px-1.5 py-1.5 text-left transition-all sm:flex-row sm:justify-start sm:gap-2.5 sm:px-2 ${
                        isSel
                          ? 'border-[#8cf0a4] bg-[#1e312c] shadow-[0_0_10px_rgba(140,240,164,0.2)]'
                          : piece
                            ? 'border-[#f5d080]/38 bg-[#1b242f] hover:border-[#f5d080]/65'
                            : 'cursor-default border-white/10 bg-[#0d141e]/80 text-[#7d91a3]'
                      }`}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-white/10 bg-[#0a1018]">
                        {piece ? (
                          <ItemIcon id={piece.id} className="h-7 w-7" />
                        ) : (
                          <EmptyArmorGlyph part={part} />
                        )}
                      </div>

                      <div className="hidden min-w-0 flex-1 sm:block">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-semibold tracking-wider text-[#9db0be] uppercase">
                            {ARMOR_LABELS[part]}
                          </span>
                          {pieceDef?.defense !== undefined && (
                            <span className="text-[10px] font-semibold text-[#9cf2b2] tabular-nums">
                              +{pieceDef.defense}%
                            </span>
                          )}
                        </div>
                        <div className={`truncate text-[11px] font-medium ${piece ? 'text-[#fff4d6]' : 'text-[#637688]'}`}>
                          {pieceDef ? pieceDef.name : 'Empty'}
                        </div>
                        {durPct !== null && (
                          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#090e14]">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.max(0, Math.min(100, durPct))}%`,
                                backgroundColor: durabilityColor(durPct),
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <span className="text-[9px] font-semibold text-[#9db0be] uppercase sm:hidden">
                        {ARMOR_LABELS[part]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 16-Slot Bag Grid */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-[#f5d080]/85 uppercase">
                  Bag (16 Slots)
                </span>
                <span className="text-[10px] text-[#9db0be]">Max 8 per stack</span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {snapshot.slots.map((slot, idx) => {
                  const isSelected = selectedIndex === idx && selectedArmor === null;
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
                        setSelectedArmor(null);
                        setSelectedIndex(idx);
                        if (!slot) return;
                        const def = ITEM_DEFS[slot.id];
                        if (def.hungerRestore) {
                          onEatSlot(idx);
                        } else if (def.category === 'armor') {
                          onEquipArmor(idx);
                          setSelectedIndex(null);
                        } else if (def.category === 'spell') {
                          onEquipSpell(idx);
                          setSelectedIndex(null);
                        } else if (def.category === 'tool' && isSelected) {
                          onEquipSlot(idx);
                        }
                      }}
                      onDoubleClick={() => {
                        if (!slot) return;
                        const def = ITEM_DEFS[slot.id];
                        if (def.category === 'tool') onEquipSlot(idx);
                        else if (def.category === 'armor') onEquipArmor(idx);
                        else if (def.category === 'spell') onEquipSpell(idx);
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
            </div>
          </div>
        </div>

        {/* Selected Item Detail Footer */}
        <div className="mt-3.5 flex min-h-[64px] items-center justify-between gap-3 rounded-lg border border-white/12 bg-[#131e2b] px-3.5 py-2.5">
          {activeItem && activeDef ? (
            <>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#fff4d6]">{activeDef.name}</span>
                  {activeDef.defense !== undefined && (
                    <span className="text-xs font-semibold text-[#9cf2b2] tabular-nums">
                      +{activeDef.defense}% DEF
                    </span>
                  )}
                  {activeItem.durability !== undefined && activeItem.maxDurability && (
                    <span className="text-xs font-medium text-[#b8c7d4] tabular-nums">
                      {activeItem.durability}/{activeItem.maxDurability} dur
                    </span>
                  )}
                  {activeDef.maxStack > 1 && (
                    <span className="text-xs text-[#9db0be] tabular-nums">
                      x{activeItem.count}/{activeDef.maxStack}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#9db0be]">{activeDef.description}</p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {selectedArmor !== null && selectedArmorSlot ? (
                  <button
                    type="button"
                    onClick={() => {
                      onUnequipArmor(selectedArmor);
                      setSelectedArmor(null);
                    }}
                    className="cursor-pointer rounded-md border border-[#8cf0a4]/55 bg-[#1b3027] px-3 py-1.5 text-xs font-semibold text-[#a5f5b9] transition-colors hover:bg-[#244034]"
                  >
                    Unequip
                  </button>
                ) : (
                  <>
                    {activeDef.hungerRestore && selectedIndex !== null && (
                      <button
                        type="button"
                        onClick={() => onEatSlot(selectedIndex)}
                        className="cursor-pointer rounded-md border border-[#f0b649]/65 bg-[#362815] px-3 py-1.5 text-xs font-semibold text-[#ffe08a] transition-colors hover:bg-[#49361c]"
                      >
                        Eat
                      </button>
                    )}
                    {activeDef.category === 'tool' && selectedIndex !== null && (
                      <button
                        type="button"
                        onClick={() => onEquipSlot(selectedIndex)}
                        className="cursor-pointer rounded-md border border-[#f5d080]/65 bg-[#292318] px-3 py-1.5 text-xs font-semibold text-[#ffe4a0] transition-colors hover:bg-[#3a3121]"
                      >
                        {snapshot.equippedSlot === selectedIndex && !snapshot.holdingLog ? 'Unequip' : 'Equip'}
                      </button>
                    )}
                    {activeDef.category === 'armor' && selectedIndex !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          onEquipArmor(selectedIndex);
                          setSelectedIndex(null);
                        }}
                        className="cursor-pointer rounded-md border border-[#8cf0a4]/60 bg-[#1b3027] px-3 py-1.5 text-xs font-semibold text-[#a5f5b9] transition-colors hover:bg-[#244034]"
                      >
                        Equip
                      </button>
                    )}
                    {activeDef.category === 'spell' && selectedIndex !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          onEquipSpell(selectedIndex);
                          setSelectedIndex(null);
                        }}
                        className="cursor-pointer rounded-md border border-[#b4a3ff]/65 bg-[#262049] px-3 py-1.5 text-xs font-semibold text-[#e6e0ff] transition-colors hover:bg-[#332b61]"
                      >
                        Equip Spell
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
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-[#8ea1b0]">
              Click armor in your bag to wear it · Click worn armor to unequip · Press <span className="font-semibold text-[#ffe29e]">I</span> or <span className="font-semibold text-[#ffe29e]">Esc</span> to close
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
