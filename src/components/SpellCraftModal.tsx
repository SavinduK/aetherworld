import { Sparkles, X } from 'lucide-react';
import {
  checkSnapshotCanCraft,
  CRAFTING_RECIPES,
  CraftingRecipe,
  InventorySnapshot,
  ITEM_DEFS,
  ItemId,
} from '../game/crafting/inventory';
import { ItemIcon } from './ItemIcon';

interface SpellCraftModalProps {
  snapshot: InventorySnapshot;
  onCraft: (recipeId: CraftingRecipe['id']) => void;
  onClose: () => void;
}

const RUNE_SUMMARY: ReadonlyArray<{ id: ItemId; label: string }> = [
  { id: 'magic_crystal', label: 'Crystal' },
  { id: 'rune_shock', label: 'Shock' },
  { id: 'rune_frost', label: 'Frost' },
  { id: 'rune_flame', label: 'Flame' },
  { id: 'rune_earth', label: 'Earth' },
];

export function SpellCraftModal({ snapshot, onCraft, onClose }: SpellCraftModalProps) {
  const spellRecipes = CRAFTING_RECIPES.filter((r) => r.group === 'spells');

  const countInBag = (id: ItemId) =>
    snapshot.slots.reduce((sum, s) => sum + (s?.id === id ? s.count : 0), 0);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d16]/76 p-4 backdrop-blur-[2px]">
      <div className="relative flex max-h-[90vh] w-full max-w-[540px] flex-col rounded-xl border border-[#9e8cff]/50 bg-[#101325]/96 p-5 text-[#f4f1e6] shadow-[0_22px_58px_rgba(4,6,18,0.8)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#9e8cff]/22 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#9e8cff]/45 bg-[#201c3a] text-[#c7bcff]">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h2
                className="text-lg font-semibold tracking-wide text-[#efeaff]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Spell Crafting Station
              </h2>
              <p className="text-[11px] tracking-wide text-[#a8a4c9]">
                Bind runes into staff spells · {snapshot.counts.freeSlots} free bag slots
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close spell crafting station"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#d4dee6] transition-colors hover:bg-white/12"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Rune & Crystal Summary */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {RUNE_SUMMARY.map((entry) => {
            const count = countInBag(entry.id);
            return (
              <div
                key={entry.id}
                className="flex items-center gap-1.5 rounded-md border border-[#9e8cff]/24 bg-[#171931] px-2.5 py-1"
              >
                <ItemIcon id={entry.id} className="h-4 w-4" />
                <span className="font-medium text-[#e4e0ff] tabular-nums">
                  {entry.label}: {count}
                </span>
              </div>
            );
          })}
        </div>

        {/* Spell Recipes */}
        <div className="aw-scroll mt-3.5 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {spellRecipes.map((recipe) => {
            const check = checkSnapshotCanCraft(snapshot.slots, snapshot.holdingLog, recipe.id);
            const canCraft = check.ok;
            return (
              <div
                key={recipe.id}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-colors ${
                  canCraft
                    ? 'border-[#9e8cff]/55 bg-[#1a1d38]'
                    : 'border-white/12 bg-[#14172a]/85 opacity-85'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#9e8cff]/25 bg-[#0c0e1c]">
                    <ItemIcon id={recipe.outputId} className="h-8 w-8" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#f3efff]">{recipe.name}</div>
                    <p className="mt-0.5 text-[11px] text-[#a8a4c9]">{recipe.description}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {recipe.ingredients.map((ing) => {
                        const ok = countInBag(ing.id) >= ing.count;
                        return (
                          <span
                            key={ing.id}
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                              ok ? 'bg-[#213a25] text-[#8ef096]' : 'bg-[#362022] text-[#f29699]'
                            }`}
                          >
                            {ing.count} {ITEM_DEFS[ing.id].name}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canCraft}
                  onClick={() => onCraft(recipe.id)}
                  className={`shrink-0 rounded-lg border px-4 py-2 text-xs font-bold tracking-wide transition-all ${
                    canCraft
                      ? 'cursor-pointer border-[#b5a3ff]/75 bg-[#2e2458] text-[#efeaff] shadow-[0_0_12px_rgba(141,125,255,0.28)] hover:bg-[#3c2f70] active:scale-95'
                      : 'cursor-not-allowed border-white/10 bg-white/5 text-[#758096]'
                  }`}
                >
                  Craft
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
