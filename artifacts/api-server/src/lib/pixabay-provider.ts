export function pixabayProviderFailure(status: number, body: string) {
  if (status === 429) {
    return {
      status: 429,
      code: "rate_limit",
      message: "Pixabay search limit reached. Wait a moment and try again.",
    };
  }
  if ([400, 401, 403].includes(status) &&
      /(?:invalid|missing).{0,40}(?:api[\s_-]*)?key|(?:api[\s_-]*)?key.{0,40}(?:invalid|missing)/i.test(body)) {
    return {
      status: 503,
      code: "invalid_key",
      message: "Pixabay rejected the saved API key. Update PIXABAY_API_KEY in project Secrets and try again.",
    };
  }
  return {
    status: 503,
    code: "provider_error",
    message: "Pixabay search is temporarily unavailable. Try again shortly.",
  };
}
