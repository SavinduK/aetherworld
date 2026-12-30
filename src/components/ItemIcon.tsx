import { ITEM_DEFS, ItemId } from '../game/crafting/inventory';

interface ItemIconProps {
  id: ItemId;
  className?: string;
}

export function ItemIcon({ id, className = 'h-7 w-7' }: ItemIconProps) {
  const def = ITEM_DEFS[id];

  if (id === 'log') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M5 13.5L19.5 7.5C21.5 7 24.5 9.5 25.5 13C26.5 16.5 25.5 20 23.5 20.8L9 26.8C7 27.3 4.2 24.5 3.4 21C2.6 17.5 3.2 14.3 5 13.5Z"
          fill="#8c613c"
          stroke="#472e1b"
          strokeWidth="1.5"
        />
        <ellipse cx="22.5" cy="14" rx="3.8" ry="6.2" transform="rotate(-22 22.5 14)" fill="#c9a278" stroke="#472e1b" strokeWidth="1.3" />
        <ellipse cx="22.5" cy="14" rx="1.6" ry="2.8" transform="rotate(-22 22.5 14)" fill="#8c613c" opacity="0.55" />
        <path d="M8 17.5L16.5 14" stroke="#5e3e24" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M9.5 21.5L17.5 18.2" stroke="#5e3e24" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'stick') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M7 25L24.5 7.5" stroke="#a3784a" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M7 25L24.5 7.5" stroke="#d0a875" strokeWidth="1.2" strokeLinecap="round" transform="translate(-0.8 -0.8)" />
        <path d="M16 16L22 14" stroke="#7d5630" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M12.5 19.5L11.5 13.5" stroke="#7d5630" strokeWidth="2.0" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'stone_shard') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M16 4L25 13L21 27L10 26L6 15L16 4Z"
          fill="#8c96a2"
          stroke="#3e4650"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M16 4L14 17L21 27" stroke="#c3ccd6" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M6 15L14 17L25 13" stroke="#555f6b" strokeWidth="1.1" strokeLinejoin="round" />
        <path d="M16 4L19 13L14 17L10 11L16 4Z" fill="#b7c2cf" opacity="0.55" />
      </svg>
    );
  }

  if (id === 'flint_knife') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M6 26L14 18" stroke="#9e7045" strokeWidth="4.2" strokeLinecap="round" />
        <path d="M12.5 19.5L15 17" stroke="#472e1b" strokeWidth="4.6" strokeLinecap="round" />
        <path
          d="M13.5 16.5L26 6C26 6 24.5 15 18 20L13.5 16.5Z"
          fill="#6e7782"
          stroke="#2f363e"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M16.5 17.5L24.5 8.5" stroke="#c9d4e0" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'flint_axe') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M7 26L22 10" stroke="#9e7045" strokeWidth="4.0" strokeLinecap="round" />
        <path
          d="M14.5 6.5L21 4.5C24.5 8 27 12.5 27.5 17.5L21 18.5C19.2 14.2 17.2 10.2 14.5 6.5Z"
          fill="#636d78"
          stroke="#2f363e"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M21 5.5C24 9 25.8 12.8 26.5 17" stroke="#c5d0dc" strokeWidth="1.2" strokeLinecap="round" />
        <rect x="16.5" y="10" width="5.5" height="5.5" rx="1" transform="rotate(-46 16.5 10)" fill="#4d3624" />
      </svg>
    );
  }

  // Cone / catkin shapes
  if (id === 'fruit_pinecone' || id === 'fruit_fir_cone' || id === 'fruit_spruce_cone' || id === 'fruit_catkin') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M16 4V8" stroke="#593c24" strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M16 7C21.5 9.5 23.5 15.5 21.5 21.5C20 25.5 18 27 16 28C14 27 12 25.5 10.5 21.5C8.5 15.5 10.5 9.5 16 7Z"
          fill={def.color}
          stroke="#3b2615"
          strokeWidth="1.4"
        />
        <path d="M12 13L16 15.5L20 13M11.5 18L16 20.5L20.5 18M13 22.8L16 24.5L19 22.8" stroke={def.accentColor ?? '#c9a278'} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  // Acorn
  if (id === 'fruit_acorn') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M16 4V8" stroke="#4f331c" strokeWidth="2.4" strokeLinecap="round" />
        <path
          d="M9.5 14C9.5 21 12.5 25.8 16 27.5C19.5 25.8 22.5 21 22.5 14H9.5Z"
          fill={def.color}
          stroke="#3b2615"
          strokeWidth="1.4"
        />
        <path
          d="M7.5 14C7.5 9.8 11.2 7.5 16 7.5C20.8 7.5 24.5 9.8 24.5 14H7.5Z"
          fill="#614023"
          stroke="#3b2615"
          strokeWidth="1.4"
        />
        <circle cx="13.5" cy="18.5" r="1.4" fill="#d9a870" opacity="0.55" />
      </svg>
    );
  }

  // Date
  if (id === 'fruit_date') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M16 4V9" stroke="#755226" strokeWidth="2.2" strokeLinecap="round" />
        <ellipse cx="16" cy="18" rx="6.8" ry="9.5" fill={def.color} stroke="#633c10" strokeWidth="1.4" />
        <ellipse cx="13.5" cy="15.5" rx="2" ry="4.2" fill={def.accentColor ?? '#ffe08a'} opacity="0.55" />
      </svg>
    );
  }

  // Round fruit (Apple, Prickly Pear, Snow Berry)
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
      <path d="M16 5C16.5 7 16.5 9 16 10.5" stroke="#593c24" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M16.5 8.5C19 5.5 22.5 5.8 23.5 7.5C21.5 9.2 19 9.5 16.5 8.5Z" fill={def.accentColor ?? '#76ab3c'} />
      <path
        d="M16 10.5C19.5 9 25 11.2 25 17.5C25 23.5 20.8 27 17.6 26.8C16.8 26.8 16.4 26.2 16 26.2C15.6 26.2 15.2 26.8 14.4 26.8C11.2 27 7 23.5 7 17.5C7 11.2 12.5 9 16 10.5Z"
        fill={def.color}
        stroke="#42181a"
        strokeWidth="1.4"
      />
      <ellipse cx="12.5" cy="15.5" rx="2.1" ry="3.4" transform="rotate(-18 12.5 15.5)" fill="#ffffff" opacity="0.34" />
    </svg>
  );
}
