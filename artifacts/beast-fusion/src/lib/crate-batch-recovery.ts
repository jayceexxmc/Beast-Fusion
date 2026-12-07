export type StoredOpenCrateRequest = {
  id: string;
  quantity: number;
  skipAnimation: boolean;
  crate: string;
  requestIds?: string[];
};

export type ParsedOpenCrateRequest =
  | { ok: true; request: StoredOpenCrateRequest }
  | { ok: false; reason: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseStoredOpenCrateRequest(
  stored: string,
  defaultCrate: string,
): ParsedOpenCrateRequest {
  if (!stored.trim()) return { ok: false, reason: 'The saved pack-opening request is empty.' };

  let value: unknown;
  if (stored.trimStart().startsWith('{')) {
    try {
      value = JSON.parse(stored) as unknown;
    } catch {
      return { ok: false, reason: 'The saved pack-opening request could not be read.' };
    }
  } else {
    value = {
      id: stored,
      quantity: 1,
      skipAnimation: false,
      crate: defaultCrate,
      requestIds: [stored],
    };
  }

  if (!isRecord(value)) return { ok: false, reason: 'The saved pack-opening request has an invalid format.' };
  const { id, quantity, crate, requestIds } = value;
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
    return { ok: false, reason: 'The saved pack-opening request is missing a valid ID.' };
  }
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 11) {
    return { ok: false, reason: 'The saved pack-opening quantity is invalid.' };
  }
  if (typeof crate !== 'string' || !crate.trim()) {
    return { ok: false, reason: 'The saved pack type is missing.' };
  }

  if (requestIds !== undefined) {
    if (!Array.isArray(requestIds) || requestIds.length !== quantity
      || !requestIds.every((requestId) => typeof requestId === 'string' && UUID_PATTERN.test(requestId))
      || new Set(requestIds).size !== requestIds.length) {
      return { ok: false, reason: 'The saved pack-opening batch is incomplete.' };
    }
  }

  return {
    ok: true,
    request: {
      id,
      quantity: quantity as number,
      skipAnimation: value.skipAnimation === true,
      crate,
      ...(Array.isArray(requestIds) ? { requestIds: requestIds as string[] } : {}),
    },
  };
}
