export const VISUAL_STYLES = ['bazaar', 'classic', 'sand'] as const;
export type VisualStyle = (typeof VISUAL_STYLES)[number];
export const isStyle = (value: unknown): value is VisualStyle =>
  VISUAL_STYLES.some((style) => style === value);
