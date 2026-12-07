/** Hard Chess uses 20% less search time and node budget than its previous limits. */
export const CHESS_HARD_BOT_SEARCH = {
  timeMs: 520,
  maxNodes: 9_600,
  maxDepth: 3,
} as const;
