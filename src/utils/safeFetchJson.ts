export class ApiRequestError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly isDailyQuota?: boolean;

  constructor(
    message: string,
    status: number,
    retryAfterSeconds?: number,
    isDailyQuota?: boolean
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.isDailyQuota = isDailyQuota;
  }
}

export class NonJsonResponseError extends Error {
  readonly status: number;
  readonly contentType: string;
  readonly isHtml: boolean;

  constructor(message: string, status: number, contentType: string, isHtml: boolean) {
    super(message);
    this.name = 'NonJsonResponseError';
    this.status = status;
    this.contentType = contentType;
    this.isHtml = isHtml;
  }
}

function looksLikeHtml(rawText: string, contentType: string): boolean {
  if (contentType.toLowerCase().includes('text/html')) {
    return true;
  }
  const trimmed = rawText.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body')
  );
}

export async function parseJsonResponseSafe<T>(
  response: Response,
  fallbackError = 'Service returned an invalid response. Please try again.'
): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  const rawText = await response.text();
  const isHtml = looksLikeHtml(rawText, contentType);

  if (isHtml) {
    throw new NonJsonResponseError(
      response.ok
        ? 'The legal service returned an HTML page instead of API data. Please retry or refresh the page.'
        : `The server returned an HTML error page (HTTP ${response.status}). Please retry in a moment.`,
      response.status,
      contentType,
      true
    );
  }

  if (!rawText.trim()) {
    if (!response.ok) {
      throw new ApiRequestError(`${fallbackError} (HTTP ${response.status})`, response.status);
    }
    throw new NonJsonResponseError(fallbackError, response.status, contentType, false);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new NonJsonResponseError(
      response.ok
        ? fallbackError
        : `${fallbackError} (HTTP ${response.status})`,
      response.status,
      contentType,
      false
    );
  }

  if (!response.ok) {
    const errObj =
      parsed && typeof parsed === 'object'
        ? (parsed as {
            error?: unknown;
            retryAfterSeconds?: unknown;
            isDailyQuota?: unknown;
          })
        : null;
    const errMessage =
      errObj && typeof errObj.error === 'string' && errObj.error.trim().length > 0
        ? errObj.error
        : fallbackError;
    const retryAfterSeconds =
      errObj && typeof errObj.retryAfterSeconds === 'number'
        ? errObj.retryAfterSeconds
        : undefined;
    const isDailyQuota =
      errObj && typeof errObj.isDailyQuota === 'boolean' ? errObj.isDailyQuota : undefined;
    throw new ApiRequestError(errMessage, response.status, retryAfterSeconds, isDailyQuota);
  }

  return parsed as T;
}
