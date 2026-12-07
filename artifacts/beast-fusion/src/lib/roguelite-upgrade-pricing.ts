export type RogueliteUpgradeKind = 'power' | 'ability' | 'rarity' | 'element';

export const ROGUELITE_UPGRADE_BASE_COSTS: Record<RogueliteUpgradeKind, number> = {
  power: 10,
  ability: 10,
  rarity: 50,
  element: 70,
};

export function rogueliteUpgradeCost(
  upgrade: RogueliteUpgradeKind,
  completedPowerUpgradePurchases: number = 0,
) {
  if (upgrade !== 'power') return ROGUELITE_UPGRADE_BASE_COSTS[upgrade];
  const completed = Number.isFinite(completedPowerUpgradePurchases)
    ? Math.max(0, Math.floor(completedPowerUpgradePurchases))
    : 0;
  return ROGUELITE_UPGRADE_BASE_COSTS.power * (completed + 1);
}
