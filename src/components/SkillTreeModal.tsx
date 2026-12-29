import { useState } from 'react';
import {
  OffHandSpell,
  SHIELD_TREE_COLOR,
  SHOCK_TREE_COLOR,
  SKILL_NODE_BY_ID,
  SKILL_NODES,
  SkillIconKind,
  SkillNodeDef,
  SkillNodeId,
  SkillTreeSnapshot,
} from '../game/skills/skillTree';

interface SkillTreeModalProps {
  snapshot: SkillTreeSnapshot;
  shieldJustUnlocked: boolean;
  onUnlock: (id: SkillNodeId) => boolean;
  onSetOffHand: (spell: OffHandSpell) => void;
  onClose: () => void;
}

function SkillIcon({ icon, color, core }: { icon: SkillIconKind; color: string; core: string }) {
  switch (icon) {
    case 'shield':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M18 4L6 9.2V17.4C6 24.5 11.1 30.2 18 32.5C24.9 30.2 30 24.5 30 17.4V9.2L18 4Z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M18 7.6L9.2 11.4V17.2C9.2 22.6 12.9 27 18 28.9C23.1 27 26.8 22.6 26.8 17.2V11.4L18 7.6Z"
            fill={color}
            fillOpacity="0.65"
          />
          <path d="M18 11.5L19.8 16.2L24.5 18L19.8 19.8L18 24.5L16.2 19.8L11.5 18L16.2 16.2L18 11.5Z" fill={core} />
        </svg>
      );
    case 'shield_mana':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M16 4.5L6 8.8V16.2C6 22.5 10.3 27.6 16 29.7C21.7 27.6 26 22.5 26 16.2V8.8L16 4.5Z"
            fill={color}
            fillOpacity="0.68"
            stroke={core}
            strokeWidth="1.6"
          />
          <path
            d="M27.5 13V24M27.5 24L23.5 19.8M27.5 24L31.5 19.8"
            stroke={core}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'heart_parry':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M17.5 29.5L15.4 27.6C8.5 21.4 4.5 17.7 4.5 12.9C4.5 9.1 7.5 6.2 11.2 6.2C13.4 6.2 15.6 7.3 17.5 9.2C19.4 7.3 21.6 6.2 23.8 6.2C27.5 6.2 30.5 9.1 30.5 12.9C30.5 17.7 26.5 21.4 19.6 27.6L17.5 29.5Z"
            fill="#e4575d"
            stroke="#ffd4d6"
            strokeWidth="1.4"
          />
          <circle cx="25.5" cy="24.5" r="6.2" fill="#0d1224" stroke={core} strokeWidth="1.6" />
          <path d="M25.5 21V28M22 24.5H29" stroke={core} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'aegis':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M18 3L21.5 7L26.5 6.2L27.5 11.2L32 13.8L30 18.6L32 23.4L27.2 25.8L25.8 30.5L21 29.8L18 33.2L15 29.8L10.2 30.5L8.8 25.8L4 23.4L6 18.6L4 13.8L8.5 11.2L9.5 6.2L14.5 7L18 3Z"
            fill={color}
            fillOpacity="0.28"
            stroke={core}
            strokeWidth="1.6"
          />
          <path
            d="M18 7.5L9.5 11.2V17.4C9.5 22.8 13 27 18 28.8C23 27 26.5 22.8 26.5 17.4V11.2L18 7.5Z"
            fill={color}
            stroke={core}
            strokeWidth="1.8"
          />
        </svg>
      );
    case 'bolt':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M20.5 3.5L7.5 20.5H17.2L14.8 32.5L28.5 15.5H18.8L20.5 3.5Z"
            fill={color}
            stroke={core}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'paralyse':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <circle cx="18" cy="14" r="5.5" fill={color} fillOpacity="0.82" />
          <path d="M9 28.5C9.8 23.4 13.4 20.5 18 20.5C22.6 20.5 26.2 23.4 27 28.5" fill={color} fillOpacity="0.78" />
          <path
            d="M7 10L10.5 12L8.2 14.8M29 10L25.5 12L27.8 14.8M6 19.5L9.5 18.5M30 19.5L26.5 18.5M18 4V7"
            stroke={core}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'chain':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <circle cx="8.5" cy="14" r="3.4" fill={color} />
          <path d="M3.5 25.5C4 21.8 6 19.8 8.5 19.8C11 19.8 13 21.8 13.5 25.5" fill={color} fillOpacity="0.85" />
          <circle cx="27.5" cy="14" r="3.4" fill={color} />
          <path d="M22.5 25.5C23 21.8 25 19.8 27.5 19.8C30 19.8 32 21.8 32.5 25.5" fill={color} fillOpacity="0.85" />
          <path
            d="M11.5 18L15.5 15L17.2 19.5L21 15.8L24.5 18"
            stroke={core}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'overcharge':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M18 4L21 12.2L29.5 7.5L24.5 15L32.5 18.2L24 20.8L27.5 28.5L20 23.5L18 32L15.5 23.5L8.2 28L12 20.5L3.5 18L11.5 14.8L6.8 7.2L15.2 12L18 4Z"
            fill={color}
            stroke={core}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="18" cy="18" r="3.8" fill={core} />
        </svg>
      );
    case 'conduit':
      return (
        <svg viewBox="0 0 36 36" className="h-8 w-8 sm:h-9 sm:w-9" fill="none" aria-hidden="true">
          <path
            d="M17.5 4.5L6.5 19H14.5L12.5 30.5L23.5 15.5H15.5L17.5 4.5Z"
            fill={color}
            stroke={core}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M27.5 29V18M27.5 18L23.5 22M27.5 18L31.5 22"
            stroke={core}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function SkillTreeModal({
  snapshot,
  shieldJustUnlocked,
  onUnlock,
  onSetOffHand,
  onClose,
}: SkillTreeModalProps) {
  const [selectedShield, setSelectedShield] = useState<SkillNodeId>('shield_base');
  const [selectedShock, setSelectedShock] = useState<SkillNodeId>('shock_base');
  const [focusedTree, setFocusedTree] = useState<'shield' | 'shock'>('shield');

  const unlockedSet = new Set<SkillNodeId>(snapshot.unlocked);
  const shieldNodes = SKILL_NODES.filter((n) => n.tree === 'shield');
  const shockNodes = SKILL_NODES.filter((n) => n.tree === 'shock');

  const activeNodeId = focusedTree === 'shield' ? selectedShield : selectedShock;
  const activeNode = SKILL_NODE_BY_ID[activeNodeId];

  const getNodeState = (node: SkillNodeDef): 'unlocked' | 'available' | 'locked_xp' | 'locked_parent' | 'locked_event' => {
    if (unlockedSet.has(node.id)) return 'unlocked';
    if (node.unlockMethod === 'event') return 'locked_event';
    if (node.parentId && !unlockedSet.has(node.parentId)) return 'locked_parent';
    if (snapshot.xp >= node.xpCost) return 'available';
    return 'locked_xp';
  };

  const handleNodeClick = (node: SkillNodeDef) => {
    setFocusedTree(node.tree);
    if (node.tree === 'shield') {
      if (selectedShield === node.id && getNodeState(node) === 'available') {
        onUnlock(node.id);
        return;
      }
      setSelectedShield(node.id);
    } else {
      if (selectedShock === node.id && getNodeState(node) === 'available') {
        onUnlock(node.id);
        return;
      }
      setSelectedShock(node.id);
    }
  };

  const renderTreeNodes = (nodes: SkillNodeDef[], palette: typeof SHIELD_TREE_COLOR | typeof SHOCK_TREE_COLOR) => (
    <>
      {nodes.map((node) => {
        const state = getNodeState(node);
        const isSelected = (node.tree === 'shield' ? selectedShield : selectedShock) === node.id;
        const ringColor =
          state === 'unlocked'
            ? palette.primary
            : state === 'available'
              ? palette.core
              : '#3c4868';
        const bgColor =
          state === 'unlocked'
            ? palette.surface
            : state === 'available'
              ? 'rgba(20, 26, 48, 0.94)'
              : 'rgba(13, 17, 32, 0.88)';

        return (
          <button
            key={node.id}
            type="button"
            onClick={() => handleNodeClick(node)}
            style={{
              left: `${node.posX}%`,
              top: `${node.posY}%`,
              borderColor: ringColor,
              backgroundColor: bgColor,
              boxShadow:
                state === 'unlocked'
                  ? `0 0 20px ${palette.glow}${isSelected ? `, 0 0 0 3px ${palette.core}55` : ''}`
                  : isSelected
                    ? `0 0 0 3px ${palette.primary}66, 0 0 14px ${palette.glow}`
                    : state === 'available'
                      ? `0 0 14px ${palette.primary}44`
                      : 'none',
            }}
            className="group absolute flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:h-[72px] sm:w-[72px]"
            aria-label={`${node.name} (${node.tierLabel})`}
          >
            <div className={state === 'unlocked' || state === 'available' ? 'opacity-100' : 'opacity-45 grayscale-[35%]'}>
              <SkillIcon icon={node.icon} color={palette.primary} core={palette.core} />
            </div>

            {/* Chamfered tier ribbon label beneath circle, matching reference layout */}
            <span
              style={{
                borderColor: state === 'unlocked' ? palette.primary : isSelected ? palette.core : '#46547a',
                color: state === 'unlocked' ? '#fff8e8' : state === 'available' ? palette.core : '#9fb0d4',
              }}
              className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm border bg-[#0b1021] px-2.5 py-0.5 text-[10px] font-semibold tracking-wide"
            >
              {node.tierLabel}
            </span>

            {/* Small lock indicator dot when unavailable */}
            {state !== 'unlocked' && state !== 'available' && (
              <span className="pointer-events-none absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#4a577a] bg-[#0b1021] text-[10px] text-[#8f9ec2]">
                <svg viewBox="0 0 16 16" className="h-3 w-3" fill="currentColor" aria-hidden="true">
                  <path d="M8 2a3 3 0 0 0-3 3v2H4a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-1V5a3 3 0 0 0-3-3zm-1.5 5V5a1.5 1.5 0 1 1 3 0v2h-3z" />
                </svg>
              </span>
            )}
          </button>
        );
      })}
    </>
  );

  const renderDetailCard = (nodeId: SkillNodeId, palette: typeof SHIELD_TREE_COLOR | typeof SHOCK_TREE_COLOR) => {
    const node = SKILL_NODE_BY_ID[nodeId];
    const state = getNodeState(node);
    const isFocused = activeNode.id === node.id;

    return (
      <div
        onClick={() => setFocusedTree(node.tree)}
        style={{
          borderColor: isFocused ? `${palette.primary}aa` : `${palette.primary}44`,
        }}
        className="flex cursor-pointer items-center gap-4 rounded-md border bg-[#0e1326]/92 px-4 py-3.5 transition-colors sm:px-5 sm:py-4"
      >
        <div
          style={{
            borderColor: palette.primary,
            boxShadow: `0 0 14px ${palette.glow}`,
            backgroundColor: palette.surface,
          }}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2"
        >
          <SkillIcon icon={node.icon} color={palette.primary} core={palette.core} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3
              style={{ color: palette.core, fontFamily: 'var(--font-display)' }}
              className="text-lg font-semibold leading-tight"
            >
              {node.name}
            </h3>
            <span className="text-xs font-medium text-[#9fb0d4] tabular-nums">
              {state === 'unlocked'
                ? 'Learned'
                : node.unlockMethod === 'event'
                  ? 'Event Unlock'
                  : `${node.xpCost} XP`}
            </span>
          </div>

          <div className="my-1.5 h-px w-full bg-white/10" />

          <p className="text-xs leading-relaxed text-[#cfd7eb] sm:text-[13px]">{node.shortDesc}</p>
          <p className="mt-1 text-xs text-[#9cb0d8]">
            {state === 'locked_event' && node.eventRequirement ? node.eventRequirement : node.effectText}
          </p>

          {state === 'available' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUnlock(node.id);
              }}
              style={{
                backgroundColor: palette.primary,
                color: '#0c1220',
              }}
              className="mt-2.5 cursor-pointer rounded px-4 py-1.5 text-xs font-bold tracking-wide transition-transform hover:brightness-110 active:scale-95"
            >
              Learn ({node.xpCost} XP)
            </button>
          )}
          {state === 'locked_parent' && node.parentId && (
            <p className="mt-1.5 text-[11px] text-[#7f8fb5]">
              Requires {SKILL_NODE_BY_ID[node.parentId].name}
            </p>
          )}
          {state === 'locked_xp' && (
            <p className="mt-1.5 text-[11px] text-[#e8a87c] tabular-nums">
              Need {node.xpCost - snapshot.xp} more XP
            </p>
          )}
        </div>
      </div>
    );
  };

  const activeCanLearn = getNodeState(activeNode) === 'available';

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060914]/88 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Skill Tree"
    >
      <div className="aw-scroll relative flex max-h-[96vh] w-full max-w-[1060px] flex-col overflow-y-auto rounded-md border border-[#3e4e7a]/85 bg-[#0a0f1f]/98 p-4 text-[#eef2fb] shadow-[0_28px_80px_rgba(0,0,0,0.75)] sm:p-6">
        {/* Decorative inner hairline border */}
        <div className="pointer-events-none absolute inset-1.5 rounded-sm border border-[#2a3659]/70" />

        {/* Header Bar */}
        <header className="relative flex flex-wrap items-center justify-between gap-4 border-b border-[#3a4974]/70 pb-3.5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 rotate-45 items-center justify-center rounded-sm border border-[#7288c4] bg-[#141d38]">
              <svg viewBox="0 0 24 24" className="h-5 w-5 -rotate-45" fill="#9beeff" aria-hidden="true">
                <path d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z" />
              </svg>
            </div>
            <h2
              className="text-2xl font-semibold tracking-wide text-[#f2f4fa] sm:text-3xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Skill Tree
            </h2>
          </div>

          <div className="flex items-center gap-2.5 rounded-sm border border-[#4a5c8f] bg-[#11172c] px-4 py-1.5">
            <svg viewBox="0 0 20 20" className="h-4 w-4 text-[#9beeff]" fill="currentColor" aria-hidden="true">
              <path d="M10 1.5L16.5 10L10 18.5L3.5 10L10 1.5Z" />
            </svg>
            <span className="text-sm font-medium text-[#c8d2ec]">XP</span>
            <span className="text-lg font-bold text-[#ffe69a] tabular-nums">{snapshot.xp}</span>
          </div>
        </header>

        {/* First-time Shield Spell unlock banner */}
        {shieldJustUnlocked && (
          <div className="relative mt-3 rounded-sm border border-[#f5b82e]/70 bg-[#2a200d]/85 px-4 py-2 text-center text-xs font-medium text-[#fff0b3] sm:text-sm">
            Shield Spell unlocked — hold Q (or tap Shield) to block &amp; parry.
          </div>
        )}

        {/* Icon-based Hand Loadout selector */}
        <div
          className="relative mt-3 flex items-center justify-center gap-4 rounded-md border border-[#324068]/80 bg-[#0d1224]/92 px-4 py-2.5 sm:gap-8"
          aria-label="Hand spell slots"
        >
          {/* Left / Off Hand */}
          <div className="flex items-center gap-2.5" role="group" aria-label="Off Hand spell">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#4a5c8f]/70 bg-[#121933] text-[#c7d4f0]">
              <svg viewBox="0 0 28 28" className="h-6 w-6" fill="none" aria-hidden="true">
                <path
                  d="M9 14V7.5a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.7 7-6.5 7H12c-3.1 0-5.5-2.1-6.6-5.2L3.8 14a1.6 1.6 0 0 1 2.9-1.2L9 16"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <button
              type="button"
              onClick={() => onSetOffHand('shock')}
              aria-label="Equip Shock to Off Hand"
              title="Off Hand: Shock"
              aria-pressed={snapshot.offHand === 'shock'}
              style={
                snapshot.offHand === 'shock'
                  ? {
                      borderColor: SHOCK_TREE_COLOR.primary,
                      backgroundColor: SHOCK_TREE_COLOR.surface,
                      boxShadow: `0 0 16px ${SHOCK_TREE_COLOR.glow}`,
                    }
                  : undefined
              }
              className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-2 transition-all hover:scale-105 ${
                snapshot.offHand === 'shock'
                  ? ''
                  : 'border-[#334066] bg-[#10162c] opacity-55 hover:opacity-90'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill={SHOCK_TREE_COLOR.primary} aria-hidden="true">
                <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" stroke={SHOCK_TREE_COLOR.core} strokeWidth="0.9" strokeLinejoin="round" />
              </svg>
            </button>

            <button
              type="button"
              disabled={!unlockedSet.has('shield_base')}
              onClick={() => onSetOffHand('shield')}
              aria-label="Equip Shield to Off Hand"
              title="Off Hand: Shield"
              aria-pressed={snapshot.offHand === 'shield'}
              style={
                snapshot.offHand === 'shield' && unlockedSet.has('shield_base')
                  ? {
                      borderColor: SHIELD_TREE_COLOR.primary,
                      backgroundColor: SHIELD_TREE_COLOR.surface,
                      boxShadow: `0 0 16px ${SHIELD_TREE_COLOR.glow}`,
                    }
                  : undefined
              }
              className={`relative flex h-11 w-11 items-center justify-center rounded-full border-2 transition-all ${
                !unlockedSet.has('shield_base')
                  ? 'cursor-not-allowed border-[#2a3452] bg-[#0d1222] opacity-35'
                  : snapshot.offHand === 'shield'
                    ? 'cursor-pointer hover:scale-105'
                    : 'cursor-pointer border-[#334066] bg-[#10162c] opacity-55 hover:scale-105 hover:opacity-90'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill={SHIELD_TREE_COLOR.primary} aria-hidden="true">
                <path d="M12 2L4 5.6V11.2C4 16.5 7.4 20.8 12 22.5C16.6 20.8 20 16.5 20 11.2V5.6L12 2Z" stroke={SHIELD_TREE_COLOR.core} strokeWidth="0.9" strokeLinejoin="round" />
              </svg>
              {!unlockedSet.has('shield_base') && (
                <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#4a577a] bg-[#0b1021] text-[#8f9ec2]">
                  <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="currentColor" aria-hidden="true">
                    <path d="M8 2a3 3 0 0 0-3 3v2H4a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-1V5a3 3 0 0 0-3-3zm-1.5 5V5a1.5 1.5 0 1 1 3 0v2h-3z" />
                  </svg>
                </span>
              )}
            </button>
          </div>

          <div className="h-8 w-px bg-[#2f3d63]" aria-hidden="true" />

          {/* Right / Main Hand */}
          <div className="flex items-center gap-2.5" role="group" aria-label="Main Hand spell">
            <div
              title="Main Hand: Shock"
              aria-label="Shock equipped to Main Hand"
              style={{
                borderColor: SHOCK_TREE_COLOR.primary,
                backgroundColor: SHOCK_TREE_COLOR.surface,
                boxShadow: `0 0 16px ${SHOCK_TREE_COLOR.glow}`,
              }}
              className="flex h-11 w-11 items-center justify-center rounded-full border-2"
            >
              {snapshot.offHand === 'shock' ? (
                <svg viewBox="0 0 28 24" className="h-6 w-6" fill={SHOCK_TREE_COLOR.primary} aria-hidden="true">
                  <path d="M11 2L4.5 12H9.2L8.2 21L14.5 10.5H9.8L11 2Z" stroke={SHOCK_TREE_COLOR.core} strokeWidth="0.7" strokeLinejoin="round" />
                  <path d="M20.5 3L14 13H18.7L17.7 22L24 11.5H19.3L20.5 3Z" stroke={SHOCK_TREE_COLOR.core} strokeWidth="0.7" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="h-6 w-6 opacity-85" fill={SHOCK_TREE_COLOR.primary} aria-hidden="true">
                  <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" stroke={SHOCK_TREE_COLOR.core} strokeWidth="0.9" strokeLinejoin="round" />
                </svg>
              )}
            </div>

            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#4a5c8f]/70 bg-[#121933] text-[#c7d4f0]">
              <svg viewBox="0 0 28 28" className="h-6 w-6 -scale-x-100" fill="none" aria-hidden="true">
                <path
                  d="M9 14V7.5a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.7 7-6.5 7H12c-3.1 0-5.5-2.1-6.6-5.2L3.8 14a1.6 1.6 0 0 1 2.9-1.2L9 16"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Two side-by-side mini skill tree panels */}
        <div className="relative mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-5">
          {/* Left Panel: Shield Spell (Yellow) */}
          <section className="relative flex flex-col">
            <div
              style={{ borderColor: SHIELD_TREE_COLOR.primary }}
              className="absolute -top-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-sm border bg-[#0e1528] px-5 py-1 shadow-[0_4px_14px_rgba(0,0,0,0.5)]"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill={SHIELD_TREE_COLOR.primary} aria-hidden="true">
                <path d="M12 2L4 5.6V11.2C4 16.5 7.4 20.8 12 22.5C16.6 20.8 20 16.5 20 11.2V5.6L12 2Z" />
              </svg>
              <span
                className="whitespace-nowrap text-base font-semibold text-[#ffe8a3] sm:text-lg"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Shield Spell
              </span>
            </div>

            <div
              style={{ borderColor: `${SHIELD_TREE_COLOR.primary}66` }}
              className="relative h-[340px] w-full rounded-md border bg-[#0d1224]/92 sm:h-[365px]"
            >
              {/* Connector lines (Base -> T1 & T2, T1 -> T3) */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path
                  d="M 50 20 L 50 32 L 28 32 L 28 45"
                  fill="none"
                  stroke={unlockedSet.has('shield_base') ? SHIELD_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d="M 50 20 L 50 32 L 72 32 L 72 45"
                  fill="none"
                  stroke={unlockedSet.has('shield_base') ? SHIELD_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d="M 28 54 L 28 76"
                  fill="none"
                  stroke={unlockedSet.has('shield_t1') ? SHIELD_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {renderTreeNodes(shieldNodes, SHIELD_TREE_COLOR)}
            </div>
          </section>

          {/* Right Panel: Shock Spell (Blue / Elemental) */}
          <section className="relative flex flex-col">
            <div
              style={{ borderColor: SHOCK_TREE_COLOR.primary }}
              className="absolute -top-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-sm border bg-[#0e1528] px-5 py-1 shadow-[0_4px_14px_rgba(0,0,0,0.5)]"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill={SHOCK_TREE_COLOR.primary} aria-hidden="true">
                <path d="M13.5 2L5.5 13H11.5L10.2 22L18.5 10.6H12.5L13.5 2Z" />
              </svg>
              <span
                className="whitespace-nowrap text-base font-semibold text-[#9beeff] sm:text-lg"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Shock Spell
              </span>
            </div>

            <div
              style={{ borderColor: `${SHOCK_TREE_COLOR.primary}66` }}
              className="relative h-[340px] w-full rounded-md border bg-[#0d1224]/92 sm:h-[365px]"
            >
              {/* Connector lines (Base -> T1 -> T2 -> T3 Damage & T3 Mana) */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path
                  d="M 50 18 L 50 33"
                  fill="none"
                  stroke={unlockedSet.has('shock_base') ? SHOCK_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d="M 50 42 L 50 56"
                  fill="none"
                  stroke={unlockedSet.has('shock_t1') ? SHOCK_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d="M 50 65 L 50 72 L 28 72 L 28 79"
                  fill="none"
                  stroke={unlockedSet.has('shock_t2') ? SHOCK_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d="M 50 65 L 50 72 L 72 72 L 72 79"
                  fill="none"
                  stroke={unlockedSet.has('shock_t2') ? SHOCK_TREE_COLOR.primary : '#3b476b'}
                  strokeWidth="1.2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {renderTreeNodes(shockNodes, SHOCK_TREE_COLOR)}
            </div>
          </section>
        </div>

        {/* Bottom Description Cards matching reference layout */}
        <div className="relative mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
          {renderDetailCard(selectedShield, SHIELD_TREE_COLOR)}
          {renderDetailCard(selectedShock, SHOCK_TREE_COLOR)}
        </div>

        {/* Footer Controls */}
        <footer className="relative mt-4 flex items-center justify-between border-t border-[#2e3b60]/70 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-2 rounded border border-white/20 bg-white/5 px-3 py-1.5 text-sm font-medium text-[#e4e9f7] transition-colors hover:bg-white/12"
          >
            <span className="rounded border border-white/30 bg-[#0b1021] px-1.5 py-0.5 text-xs font-semibold text-white">
              Esc
            </span>
            <span>Back</span>
          </button>

          <button
            type="button"
            disabled={!activeCanLearn}
            onClick={() => activeCanLearn && onUnlock(activeNode.id)}
            className={`flex items-center gap-2 rounded px-4 py-1.5 text-sm font-semibold transition-all ${
              activeCanLearn
                ? 'cursor-pointer border border-[#ffe4a0]/70 bg-[#f5c768] text-[#111827] hover:brightness-110'
                : 'cursor-default border border-white/12 bg-white/4 text-[#7c8cb2]'
            }`}
          >
            <span>Learn Skill</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
