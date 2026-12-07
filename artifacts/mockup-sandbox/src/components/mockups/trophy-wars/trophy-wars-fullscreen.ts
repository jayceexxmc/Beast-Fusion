export function trophyWarsFullscreenViewportSize(
  innerWidth: number,
  innerHeight: number,
  visualViewportHeight?: number | null,
) {
  return {
    width: `${Math.max(1, Math.round(innerWidth))}px`,
    height: `${Math.max(1, Math.round(visualViewportHeight ?? innerHeight))}px`,
  };
}
