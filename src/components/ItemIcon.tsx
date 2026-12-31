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

  if (id === 'raw_meat') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M7 18.5C5.5 13 10.5 7 17.5 6.5C23.5 6 27 10.5 25.5 16.5C24.2 22 18.8 26 13.2 25.5C9.5 25.2 7.8 21.8 7 18.5Z"
          fill="#c44945"
          stroke="#4f1c1a"
          strokeWidth="1.5"
        />
        <ellipse cx="16.5" cy="15.5" rx="5.2" ry="4.2" transform="rotate(-18 16.5 15.5)" fill="#e87a73" opacity="0.55" />
        <ellipse cx="13.5" cy="17.5" rx="2.7" ry="2.2" fill="#f5e6d8" stroke="#855a47" strokeWidth="1.2" />
        <path d="M18.5 10.5C21.5 10.8 23 13 22.8 15.5" stroke="#f2d3c4" strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }

  if (id === 'small_meat') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M8.5 23.5L13 19" stroke="#f0e4d2" strokeWidth="4.2" strokeLinecap="round" />
        <circle cx="7.5" cy="24.5" r="2.2" fill="#f0e4d2" stroke="#7d6854" strokeWidth="1.2" />
        <path
          d="M12 16.5C11.5 11.5 16.5 6.5 22 7C26.2 7.5 26.8 12.8 23.5 17C20.5 20.8 15.2 21.2 12 16.5Z"
          fill="#d46b5c"
          stroke="#592620"
          strokeWidth="1.5"
        />
        <ellipse cx="19" cy="11.8" rx="2.6" ry="1.8" transform="rotate(-30 19 11.8)" fill="#f4dfd4" opacity="0.45" />
      </svg>
    );
  }

  if (id === 'hide') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M9 6L12.5 8.5H19.5L23 6L26 10L23.5 14L25 21L21 26L16 23.5L11 26L7 21L8.5 14L6 10L9 6Z"
          fill="#8f6743"
          stroke="#422c19"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M12 12C14.5 11 17.5 11 20 12" stroke="#c9a47a" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
        <path d="M11 17C14 16 18 16 21 17" stroke="#614328" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M13 20.5C15 19.8 17 19.8 19 20.5" stroke="#c9a47a" strokeWidth="1.2" strokeLinecap="round" opacity="0.6" />
      </svg>
    );
  }

  if (id === 'wolf_fang') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M11 7.5C14.5 6 19 7.2 21.5 10.5C20 15 17 21 11.5 26.5C12.5 20 12.2 13.5 11 7.5Z"
          fill="#f0eadb"
          stroke="#5e5546"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M13.5 9.2C16.2 8.8 18.4 9.7 19.6 11.6" stroke="#b5ab98" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M13 13.5L18.2 14.5" stroke="#c9bfad" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'antler') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M8 26C10 21 13.5 17 18.5 13C21.5 10.5 23.5 8 24.5 5.5"
          stroke="#a68b67"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        <path d="M13.5 18L11 11" stroke="#a68b67" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M17.5 14L24.5 14.5" stroke="#a68b67" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M21 10.5L19.5 5.5" stroke="#a68b67" strokeWidth="2.2" strokeLinecap="round" />
        <path
          d="M9 24.5C11 20 14.5 16.5 19.2 12.5"
          stroke="#d9c4a3"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (id === 'moss_core') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <circle cx="16" cy="16" r="10.5" fill="#235c36" opacity="0.45" />
        <path
          d="M16 5.5L23.5 12L21 23L16 26.5L11 23L8.5 12L16 5.5Z"
          fill="#3eb867"
          stroke="#1b4d2b"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M16 8.5L20.2 13L18.5 20.5L16 22.8L13.5 20.5L11.8 13L16 8.5Z" fill="#98ffad" opacity="0.72" />
        <path d="M10.5 14C12 10 14 9 16 9" stroke="#e4ffea" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
      </svg>
    );
  }

  if (id === 'frost_shard') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M16 3.5L23.5 12.5L19.5 28L16 29L12.5 28L8.5 12.5L16 3.5Z"
          fill="#63d2f5"
          stroke="#1e5e7a"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M16 3.5L16 29" stroke="#d4f7ff" strokeWidth="1.4" />
        <path d="M8.5 12.5L16 14.5L23.5 12.5" stroke="#ccf5ff" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M16 3.5L12.5 13.5L16 14.5L16 3.5Z" fill="#e8fbff" opacity="0.72" />
      </svg>
    );
  }

  if (id === 'feather') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M8 26C9 18 14 10 24.5 6C24 14.5 18.5 21 10.5 22.5"
          fill="#5a94d6"
          stroke="#213d5e"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M10.5 22.5C15 19.5 19.5 14.5 23 8.5" stroke="#e8eef5" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7 27L11.5 21.5" stroke="#e8eef5" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M13 15L16 15.5M16.5 11.5L19.5 12" stroke="#2f5885" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'hide_helm') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M7 22C6.8 14.5 9.8 7.5 16 6.5C22.2 7.5 25.2 14.5 25 22L22 25.5H10L7 22Z"
          fill="#8f6743"
          stroke="#422c19"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M11 16C11 12.8 13.2 11 16 11C18.8 11 21 12.8 21 16C21 19 19.5 21 16 21C12.5 21 11 19 11 16Z"
          fill="#261b12"
          stroke="#c9a47a"
          strokeWidth="1.3"
        />
        <path d="M16 6.8V10.6" stroke="#d1ad84" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'hide_chest') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M11 6.5L16 9.5L21 6.5L26 9.5L24.5 15L21.5 14.2V25.5H10.5V14.2L7.5 15L6 9.5L11 6.5Z"
          fill="#845b39"
          stroke="#422c19"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M16 9.5V25" stroke="#c9a47a" strokeWidth="1.4" strokeDasharray="2.5 2" />
        <path d="M10.8 19.5H21.2" stroke="#573920" strokeWidth="2.1" strokeLinecap="round" />
        <rect x="14.5" y="18.2" width="3" height="2.6" rx="0.5" fill="#d9b775" />
      </svg>
    );
  }

  if (id === 'hide_gloves') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M11.5 25V13.5C11.5 11.8 12.6 10.6 13.8 10.6V8.5C13.8 7.3 15.6 7.3 15.6 8.5V10.5V7.8C15.6 6.6 17.5 6.6 17.5 7.8V10.8V8.8C17.5 7.6 19.3 7.6 19.3 8.8V11.8V10.6C19.3 9.4 21.1 9.4 21.1 10.6V19.5C21.1 22 19.4 24 18.2 25H11.5Z"
          fill="#996f49"
          stroke="#422c19"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M11.5 17.5L8.2 15.2C7.4 14.6 6.5 15.6 7.1 16.5L11.2 21.5"
          fill="#996f49"
          stroke="#422c19"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M11.5 22H18.8" stroke="#d8b78e" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'hide_legs') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M9.5 6.5H22.5L23.5 25.5H17.8L16 14.5L14.2 25.5H8.5L9.5 6.5Z"
          fill="#7d5636"
          stroke="#422c19"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M9.8 9.5H22.2" stroke="#c49d72" strokeWidth="2" strokeLinecap="round" />
        <path d="M11 16.5H14.4M17.6 16.5H21" stroke="#52361f" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'hide_boots') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path
          d="M10.5 7.5H17.5V19.5L24.5 21.5C25.6 21.8 26 23 25.8 24.5V25.5H9.5V20L10.5 7.5Z"
          fill="#6b472b"
          stroke="#3b2615"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M10.5 9.5H17.5" stroke="#d9bc94" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M9.5 23.5H25.8" stroke="#3b2615" strokeWidth="1.4" />
      </svg>
    );
  }

  if (id === 'wooden_spear') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M5.5 26.5L21 11" stroke="#8c613c" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M18.5 13.5L20.5 11.5" stroke="#4f331c" strokeWidth="3.8" strokeLinecap="round" />
        <path
          d="M19 11L27 5L21 13L19 11Z"
          fill="#8c96a2"
          stroke="#2f363e"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M21 11L26 6" stroke="#d4dde6" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    );
  }

  if (id === 'ice_core' || id === 'fire_core' || id === 'rock_core') {
    const outer = id === 'ice_core' ? '#5ad2ff' : id === 'fire_core' ? '#ff6321' : '#d49a3a';
    const inner = id === 'ice_core' ? '#d9f8ff' : id === 'fire_core' ? '#ffe078' : '#ffe8a8';
    const ring = id === 'ice_core' ? '#1c6d94' : id === 'fire_core' ? '#7a1f0a' : '#573c18';
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <circle cx="16" cy="16" r="11" fill={outer} opacity="0.24" />
        <polygon
          points="16,4 25,10 25,22 16,28 7,22 7,10"
          fill={outer}
          stroke={ring}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <polygon points="16,8 21.5,12 21.5,20 16,24 10.5,20 10.5,12" fill={inner} opacity="0.78" />
        <circle cx="16" cy="16" r="3.2" fill="#ffffff" opacity="0.7" />
      </svg>
    );
  }

  if (id === 'magic_crystal') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <circle cx="16" cy="16" r="11" fill="#8d7dff" opacity="0.22" />
        <polygon
          points="16,3 24,13 19,29 13,29 8,13"
          fill="#8d7dff"
          stroke="#2f216e"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <polygon points="16,6 20.5,13 17.5,25 14.5,25 11.5,13" fill="#cfc7ff" opacity="0.78" />
        <path d="M16 4V28" stroke="#f0ecff" strokeWidth="1" opacity="0.65" />
      </svg>
    );
  }

  if (id === 'magic_staff') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M6 27L20.5 12.5" stroke="#7d5333" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M18 11.5C20 9 23.5 9.5 25 12M19 14.5C22 15.5 24 14 25.5 11" stroke="#e6bc65" strokeWidth="1.8" strokeLinecap="round" />
        <polygon
          points="24.5,4 28,8.5 24,13 20.5,8.5"
          fill="#8d7dff"
          stroke="#2f216e"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="24.2" cy="8.4" r="1.6" fill="#ebe6ff" />
      </svg>
    );
  }

  if (id === 'ruin_staff') {
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <path d="M6 27L20 13" stroke="#4e5b68" strokeWidth="3.6" strokeLinecap="round" />
        <path d="M12.5 20.5L15 23" stroke="#7d8c9a" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="22.8" cy="9.4" r="5.4" stroke="#73808c" strokeWidth="1.8" />
        <polygon
          points="22.8,4.6 26.2,9.4 22.8,14.2 19.4,9.4"
          fill="#7be3f5"
          stroke="#1d5b6e"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <circle cx="22.8" cy="8.8" r="1.3" fill="#e6fbff" />
      </svg>
    );
  }

  if (id === 'rune_shock' || id === 'rune_frost' || id === 'rune_flame' || id === 'rune_earth') {
    const col =
      id === 'rune_shock'
        ? '#2fc6f6'
        : id === 'rune_frost'
          ? '#7ce0ff'
          : id === 'rune_flame'
            ? '#ff6e24'
            : '#d49a3a';
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <polygon
          points="16,4 25,8 26,22 16,28 6,22 7,8"
          fill="#2d3442"
          stroke="#151922"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {id === 'rune_shock' && (
          <path d="M17.5 8L11.5 17H16L14.5 24L20.5 15H16L17.5 8Z" fill={col} stroke="#dffaff" strokeWidth="0.8" />
        )}
        {id === 'rune_frost' && (
          <path d="M16 8V24M10 12L22 20M22 12L10 20" stroke={col} strokeWidth="2.2" strokeLinecap="round" />
        )}
        {id === 'rune_flame' && (
          <path d="M16 8C19 12 21 15 20.5 19C20 22 18 24 16 24C14 24 12 22 11.5 19C11 16 13 13 16 8Z" fill={col} stroke="#ffe49e" strokeWidth="0.9" />
        )}
        {id === 'rune_earth' && (
          <path d="M16 9L22 16L16 23L10 16Z" fill={col} stroke="#ffe8b0" strokeWidth="1" strokeLinejoin="round" />
        )}
      </svg>
    );
  }

  if (id === 'spell_shock' || id === 'spell_frost' || id === 'spell_fireball' || id === 'spell_quake') {
    const col =
      id === 'spell_shock'
        ? '#2fc6f6'
        : id === 'spell_frost'
          ? '#64dcff'
          : id === 'spell_fireball'
            ? '#ff6321'
            : '#d49a3a';
    const hi =
      id === 'spell_shock'
        ? '#ccf5ff'
        : id === 'spell_frost'
          ? '#e8fbff'
          : id === 'spell_fireball'
            ? '#ffe082'
            : '#ffebb3';
    return (
      <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
        <rect x="6" y="5" width="20" height="22" rx="3" fill="#231c38" stroke="#f0ca75" strokeWidth="1.5" />
        <rect x="9" y="8" width="14" height="16" rx="1.5" fill={col} opacity="0.26" />
        {id === 'spell_shock' && (
          <path d="M17.5 9L11.5 17H16L14.5 23L20.5 15H16L17.5 9Z" fill={col} stroke={hi} strokeWidth="0.9" />
        )}
        {id === 'spell_frost' && (
          <polygon points="16,8 20,16 16,24 12,16" fill={col} stroke={hi} strokeWidth="1" />
        )}
        {id === 'spell_fireball' && (
          <circle cx="16" cy="16" r="5.5" fill={col} stroke={hi} strokeWidth="1.2" />
        )}
        {id === 'spell_quake' && (
          <path d="M9 19L16 11L23 19M11.5 21.5H20.5" stroke={hi} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        )}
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
