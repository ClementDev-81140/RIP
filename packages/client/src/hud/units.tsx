/** Les cinq types d'unités et leur forme (GDD § Unités, § Bataillons). */
import type { BattalionType } from '@rip/shared';

export const UNIT_TYPES = [
  { type: 'infantry', short: 'INF', name: 'Infanterie', shape: 'circle' },
  { type: 'cavalry', short: 'CAV', name: 'Cavalerie', shape: 'triangle' },
  { type: 'scouts', short: 'ÉCL', name: 'Éclaireurs', shape: 'diamond' },
  { type: 'engineers', short: 'GÉN', name: 'Génie', shape: 'hexagon' },
  { type: 'artillery', short: 'ART', name: 'Artillerie', shape: 'square' },
] as const satisfies readonly {
  type: BattalionType;
  short: string;
  name: string;
  shape: string;
}[];

export type UnitShape = (typeof UNIT_TYPES)[number]['shape'];

export function UnitIcon({ shape, small = false }: { shape: UnitShape; small?: boolean }) {
  const fill = 'var(--hud-unit-icon)';
  return (
    <svg
      viewBox="-13 -13 26 26"
      className={small ? 'h-[14px] w-[14px] shrink-0' : 'h-6 w-6'}
      aria-hidden="true"
    >
      {shape === 'circle' && <circle r="11" fill={fill} />}
      {shape === 'triangle' && <polygon points="0,-12 -12,10 12,10" fill={fill} />}
      {shape === 'diamond' && <polygon points="0,-13 -11,0 0,13 11,0" fill={fill} />}
      {shape === 'hexagon' && <polygon points="-6,-11 6,-11 12,0 6,11 -6,11 -12,0" fill={fill} />}
      {shape === 'square' && <rect x="-10" y="-10" width="20" height="20" fill={fill} />}
    </svg>
  );
}

/** Cadenas des types verrouillés sans atelier (GDD § Interface : « grisés et cadenassés »). */
export function LockIcon() {
  return (
    <svg viewBox="0 0 12 14" className="inline-block h-[12px] w-[10px]" aria-label="verrouillé">
      <path d="M3 6V4a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="1" y="6" width="10" height="8" rx="1.5" fill="currentColor" />
    </svg>
  );
}
