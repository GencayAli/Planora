export const DESIGN_IDS = ['modern-minimal', 'elegant-planner', 'digital-workspace'] as const;

export type DesignId = (typeof DESIGN_IDS)[number];

export const DEFAULT_DESIGN: DesignId = 'modern-minimal';

export function isDesignId(value: unknown): value is DesignId {
  return typeof value === 'string' && DESIGN_IDS.some((id) => id === value);
}
