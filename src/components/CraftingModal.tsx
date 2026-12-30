import { Hammer, X } from 'lucide-react';
import {
  checkSnapshotCanCraft,
  CRAFTING_RECIPES,
  CraftingRecipe,
  InventorySnapshot,
  ITEM_DEFS,
} from '../game/crafting/inventory';
import { ItemIcon } from './ItemIcon';

interface CraftingModalProps {
  snapshot: InventorySnapshot;
  onCraft: (recipeId: CraftingRecipe['id']) => void;
  onClose: () => void;
}

export function CraftingModal({ snapshot, onCraft, onClose }: CraftingModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d16]/76 p-4 backdrop-blur-[2px]">
      <div className="relative w-full max-w-[520px] rounded-xl border border-[#f5d080]/50 bg-[#0f1722]/96 p-5 text-[#f4f1e6] shadow-[0_22px_58px_rgba(4,8,14,0.75)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f5d080]/22 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#f5d080]/45 bg-[#241e16] text-[#ffd978]">
              <Hammer className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-wide text-[#fff4d6]" style={{ fontFamily: 'var(--font-display)' }}>
                Crafting Station
              </h2>
              <p className="text-[11px] tracking-wide text-[#9db0be]">
                {snapshot.counts.freeSlots} free slots · Main hand:{' '}
                <span className={snapshot.holdingLog ? 'font-semibold text-[#ffe29e]' : 'text-[#b8c7d4]'}>
                  {snapshot.holdingLog ? '1 Wood Log' : 'Empty'}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close crafting station"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[#d4dee6] transition-colors hover:bg-white/12"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Materials Summary */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-md border border-white/12 bg-[#141f2d] px-2.5 py-1">
            <ItemIcon id="log" className="h-4 w-4" />
            <span className={snapshot.holdingLog ? 'font-semibold text-[#ffe29e]' : 'text-[#9db0be]'}>
              Log: {snapshot.holdingLog ? 1 : 0}
            </span>
          </div>
          <div className="flex items-center gap-1.5 rounded-md border border-white/12 bg-[#141f2d] px-2.5 py-1">
            <ItemIcon id="stone_shard" className="h-4 w-4" />
            <span className="font-medium text-[#e4ecf2] tabular-nums">
              Shards: {snapshot.counts.stone_shard}
            </span>
          </div>
          <div className="flex items-center gap-1.5 rounded-md border border-white/12 bg-[#141f2d] px-2.5 py-1">
            <ItemIcon id="stick" className="h-4 w-4" />
            <span className="font-medium text-[#e4ecf2] tabular-nums">
              Sticks: {snapshot.counts.stick}
            </span>
          </div>
        </div>

        {/* Craftable Recipes */}
        <div className="mt-4 flex flex-col gap-2.5">
          {CRAFTING_RECIPES.map((recipe) => {
            const outDef = ITEM_DEFS[recipe.outputId];
            const check = checkSnapshotCanCraft(snapshot.slots, snapshot.holdingLog, recipe.id);
            const canCraft = check.ok;

            return (
              <div
                key={recipe.id}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-3 transition-colors ${
                  canCraft
                    ? 'border-[#f5d080]/45 bg-[#162230]'
                    : 'border-white/12 bg-[#121a26]/85 opacity-85'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-white/14 bg-[#0b121b]">
                    <ItemIcon id={recipe.outputId} className="h-9 w-9" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#fff4d6]">
                        {recipe.name}
                        {recipe.outputCount > 1 ? ` ×${recipe.outputCount}` : ''}
                      </span>
                      {outDef.maxDurability && (
                        <span className="rounded bg-[#1e2c3e] px-1.5 py-0.5 text-[10px] font-semibold text-[#9ed0ff]">
                          {outDef.maxDurability} DUR
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#9db0be]">{recipe.description}</p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                      {recipe.requiresMainHandLog && (
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                            snapshot.holdingLog
                              ? 'bg-[#213a25] text-[#8ef096]'
                              : 'bg-[#362022] text-[#f29699]'
                          }`}
                        >
                          1 Log (Main Hand)
                        </span>
                      )}
                      {recipe.ingredients.map((ing) => {
                        const have =
                          ing.id === 'stick' ? snapshot.counts.stick : snapshot.counts.stone_shard;
                        const ok = have >= ing.count;
                        return (
                          <span
                            key={ing.id}
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                              ok
                                ? 'bg-[#213a25] text-[#8ef096]'
                                : 'bg-[#362022] text-[#f29699]'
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
                      ? 'cursor-pointer border-[#f5d080]/75 bg-[#3a2d18] text-[#ffe6a3] shadow-[0_0_12px_rgba(245,208,128,0.22)] hover:bg-[#4e3b1f] active:scale-95'
                      : 'cursor-not-allowed border-white/10 bg-white/5 text-[#758696]'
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
