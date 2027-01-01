import { useState } from 'react';
import { ArrowLeft, Monitor, Smartphone } from 'lucide-react';

interface ControlsModalProps {
  onBack: () => void;
}

interface ControlBinding {
  input: string;
  action: string;
  detail?: string;
}

const PC_CONTROLS: readonly ControlBinding[] = [
  { input: 'W A S D / Arrows', action: 'Move', detail: 'Walk in all directions' },
  { input: 'Mouse', action: 'Look Around', detail: 'Click the game to lock cursor' },
  { input: 'Shift', action: 'Sprint', detail: 'Hold while moving to run faster' },
  { input: 'C', action: 'Crouch', detail: 'Toggle stealth · harder for predators to spot you' },
  { input: 'Space', action: 'Jump', detail: 'Leap over terrain & obstacles' },
  { input: 'Left / Right Click', action: 'Cast / Use Tool', detail: 'Cast active spell or swing equipped weapon' },
  { input: '1 2 3', action: 'Switch Spell', detail: 'Pick one of your 3 equipped staff spells' },
  { input: 'Q', action: 'Shield Spell', detail: 'Hold to block (when equipped in off hand)' },
  { input: 'E', action: 'Interact', detail: 'Enter, Exit, Sleep, Craft, Spells, Skills, Chest, Pick up' },
  { input: 'I / Tab', action: 'Inventory', detail: 'Open 16-slot bag to eat fruits, equip armor, tools & spells' },
  { input: 'G', action: 'Drop / Stow', detail: 'Drop carried Wood Log or stow equipped tool' },
  { input: 'Esc', action: 'Pause / Back', detail: 'Pause game or close open menus' },
];

const ANDROID_CONTROLS: readonly ControlBinding[] = [
  { input: 'Arrow Pad', action: 'Move', detail: 'Bottom-left 4-direction touch pad' },
  { input: 'Swipe Screen', action: 'Look Around', detail: 'Drag anywhere on the open screen' },
  { input: 'Crouch Button', action: 'Crouch', detail: 'Tap to toggle stealth · lowers visibility to predators' },
  { input: 'Jump Button', action: 'Jump', detail: 'Tap or hold bottom-right circle' },
  { input: 'Run Button', action: 'Sprint', detail: 'Hold while moving to sprint' },
  { input: 'Cast Button', action: 'Cast / Use Tool', detail: 'Hold to cast spell or swing equipped tool' },
  { input: 'Shield Button', action: 'Shield Spell', detail: 'Hold to block when unlocked & equipped' },
  { input: 'Prompt Button', action: 'Interact', detail: 'Tap popup button to Enter, Craft, Sleep, or pick up' },
  { input: 'Bag Button', action: 'Inventory', detail: 'Top-right icon · tap fruit to eat or gear to equip' },
];

export function ControlsModal({ onBack }: ControlsModalProps) {
  const [platform, setPlatform] = useState<'pc' | 'android'>(() => {
    if (typeof navigator !== 'undefined' && /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) {
      return 'android';
    }
    return 'pc';
  });

  const bindings = platform === 'pc' ? PC_CONTROLS : ANDROID_CONTROLS;

  return (
    <div className="pointer-events-auto fixed inset-0 z-35 flex items-center justify-center bg-[#08101a]/68 p-4 backdrop-blur-[3px]">
      <div className="flex max-h-[90vh] w-full max-w-[600px] flex-col rounded-xl border border-[#f5d080]/45 bg-[#0f1722]/96 p-5 text-[#f4f1e6] shadow-[0_24px_64px_rgba(4,8,14,0.78)] sm:p-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f5d080]/20 pb-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/6 text-[#e4ecf2] transition-colors hover:bg-white/14"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h2
                className="text-xl font-semibold tracking-wide text-[#fff4d6]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Controls
              </h2>
              <p className="text-[11px] text-[#9db0be]">
                Choose your platform to view bindings
              </p>
            </div>
          </div>

          {/* Platform Switcher Tabs */}
          <div className="flex rounded-lg border border-white/14 bg-[#0b121b] p-1">
            <button
              type="button"
              onClick={() => setPlatform('pc')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                platform === 'pc'
                  ? 'bg-[#f5c768] text-[#18222a]'
                  : 'text-[#9db0be] hover:text-[#f4f1e6]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>PC</span>
            </button>
            <button
              type="button"
              onClick={() => setPlatform('android')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                platform === 'android'
                  ? 'bg-[#f5c768] text-[#18222a]'
                  : 'text-[#9db0be] hover:text-[#f4f1e6]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Android</span>
            </button>
          </div>
        </div>

        {/* Control Grid */}
        <div className="aw-scroll mt-4 grid grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {bindings.map((b) => (
            <div
              key={b.input}
              className="flex flex-col justify-between rounded-lg border border-white/12 bg-[#141f2d] px-3.5 py-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold text-[#fff4d6]">{b.action}</span>
                <span className="shrink-0 rounded border border-[#f5d080]/45 bg-[#262016] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#ffe29e]">
                  {b.input}
                </span>
              </div>
              {b.detail && (
                <p className="mt-1 text-[11px] leading-snug text-[#9db0be]">{b.detail}</p>
              )}
            </div>
          ))}
        </div>

        {/* Tip Footer */}
        <div className="mt-4 rounded-lg border border-[#f5d080]/20 bg-[#131e2b] px-3.5 py-2.5 text-center text-[11px] text-[#a9bac7]">
          Carry logs one at a time in your main hand to the ruin&apos;s crafting station · Eating any fruit fills 1/10 of your hunger bar.
        </div>
      </div>
    </div>
  );
}
