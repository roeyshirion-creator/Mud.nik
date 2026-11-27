// Original editorial vector illustrations: 2px rounded strokes, mint/coral/ink, house motif, abstract figures (no faces, no real people).
import type { ReactNode } from 'react';
const S = { stroke: '#202C2B', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
function Frame({ w, h, children, label }: { w: number; h: number; children: ReactNode; label?: string }) {
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ maxWidth: '100%', height: 'auto' }}>
      <defs><filter id="paper"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" /><feColorMatrix values="0 0 0 0 0.13  0 0 0 0 0.17  0 0 0 0 0.17  0 0 0 0.06 0" /></filter></defs>
      {children}
      <rect width={w} height={h} filter="url(#paper)" opacity=".22" style={{ pointerEvents: 'none' }} />
    </svg>
  );
}
const Person = ({ x, y, c, s = 1 }: { x: number; y: number; c: string; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><circle cx="0" cy="-22" r="8" fill="#F8F7F3" {...S} /><path d="M-11 12v-10a11 11 0 0 1 22 0v10Z" fill={c} {...S} /></g>
);
export function HouseHero({ label }: { label?: string }) { // onboarding 250x200
  return (
    <Frame w={250} h={200} label={label}>
      <ellipse cx="125" cy="182" rx="98" ry="8" fill="#DDEFE6" />
      <path d="M45 98 125 34l80 64v78a4 4 0 0 1-4 4H49a4 4 0 0 1-4-4Z" fill="#DDEFE6" {...S} />
      <path d="M33 104 125 28l92 76" {...S} stroke="#246B60" strokeWidth="3" />
      <rect x="98" y="118" width="54" height="62" rx="27" fill="#F28C76" {...S} />
      <rect x="62" y="84" width="34" height="30" rx="6" fill="#F8F7F3" {...S} /><path d="M79 84v30M62 99h34" {...S} />
      <rect x="154" y="84" width="34" height="30" rx="6" fill="#F8F7F3" {...S} /><path d="M171 84v30M154 99h34" {...S} />
      <Person x={36} y={158} c="#F4C96B" s={0.9} /><Person x={214} y={160} c="#DCEAF4" s={0.8} /><path d="M117 62h16" {...S} />
    </Frame>
  );
}
export function EmptyTasks({ label }: { label?: string }) { // tidy room 144x112
  return (
    <Frame w={144} h={112} label={label}>
      <rect x="14" y="22" width="116" height="74" rx="8" fill="#DDEFE6" {...S} />
      <path d="M14 78h116" {...S} /><rect x="26" y="34" width="34" height="26" rx="4" fill="#F8F7F3" {...S} /><path d="M43 34v26" {...S} />
      <rect x="80" y="54" width="40" height="24" rx="5" fill="#F28C76" {...S} /><path d="M86 54v-6h28v6" {...S} />
      <path d="M30 96h84" {...S} /><path d="M66 70l5 5 9-10" {...S} stroke="#246B60" strokeWidth="3" />
    </Frame>
  );
}
export function EmptyChat({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <path d="M20 24h74v42H52l-16 14V66H20Z" fill="#DDEFE6" {...S} /><path d="M60 52h64v38H112v14L94 90H60Z" fill="#F4C96B" {...S} />
      <path d="M32 40h40M32 52h24M72 68h40M72 78h28" {...S} />
    </Frame>
  );
}
export function EmptyGifts({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <rect x="30" y="50" width="84" height="50" rx="6" fill="#F28C76" {...S} /><rect x="24" y="36" width="96" height="18" rx="5" fill="#DDEFE6" {...S} />
      <path d="M72 36v64" {...S} /><path d="M72 36c-8-20-30-18-24-6 3 6 14 6 24 6ZM72 36c8-20 30-18 24-6-3 6-14 6-24 6Z" fill="#F4C96B" {...S} />
    </Frame>
  );
}
export function EmptyCalendar({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <rect x="22" y="20" width="100" height="76" rx="10" fill="#F8F7F3" {...S} /><path d="M22 44h100" {...S} /><rect x="22" y="20" width="100" height="24" rx="10" fill="#DDEFE6" {...S} />
      <path d="M48 12v16M96 12v16" {...S} /><circle cx="58" cy="66" r="7" fill="#F28C76" {...S} /><path d="M80 62h24M80 72h16" {...S} />
    </Frame>
  );
}
export function Offline({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <path d="M26 74a46 46 0 0 1 92 0" {...S} /><path d="M44 74a28 28 0 0 1 56 0" {...S} /><circle cx="72" cy="74" r="6" fill="#F28C76" {...S} /><path d="M30 96 114 30" {...S} stroke="#F28C76" strokeWidth="3" />
    </Frame>
  );
}
export function Success({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <circle cx="72" cy="56" r="38" fill="#DDEFE6" {...S} /><path d="M54 58l13 13 24-28" {...S} stroke="#246B60" strokeWidth="4" />
      <path d="M22 28l8 4M122 30l-8 4M20 84l8-4M124 86l-8-4" {...S} stroke="#F28C76" />
    </Frame>
  );
}
export function Locked({ label }: { label?: string }) {
  return (
    <Frame w={144} h={112} label={label}>
      <path d="M22 62 72 22l50 40v38H22Z" fill="#DCEAF4" {...S} /><rect x="56" y="62" width="32" height="28" rx="6" fill="#F4C96B" {...S} /><path d="M62 62v-6a10 10 0 0 1 20 0v6" {...S} />
    </Frame>
  );
}
