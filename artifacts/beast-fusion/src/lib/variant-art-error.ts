import { playerErrorMessage } from './player-message';

export class VariantArtworkGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VariantArtworkGenerationError';
  }
}

export function variantArtworkErrorMessage(error: unknown): string {
  if (error instanceof VariantArtworkGenerationError) return error.message;
  return playerErrorMessage(error);
}
