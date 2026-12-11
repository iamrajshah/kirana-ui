export function isValidUnitCost(raw: string): boolean {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 99_999_999.99;
}
