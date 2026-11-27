import { ApiError, isApiError, toUserMessage } from '@/lib/api/errors';
import { ErrorEnvelopeSchema } from '@/lib/api/schemas';
import { formatBytes } from './format';

export { toUserMessage };

export const ADMIN_USER_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'Please sign in.',
  FORBIDDEN: 'You have view-only access.',
  STALE_WRITE: 'Someone else changed this while you were editing. Review the latest version.',
  INVALID_TRANSITION: "This change isn't allowed from the current status.",
  SLUG_TAKEN: 'This URL slug is already used.',
  SKU_TAKEN: 'This SKU is already used.',
  CATEGORY_NOT_EMPTY: 'Move or archive its products first.',
  MEDIA_IN_USE: 'This image is used by other items. Remove it from them first.',
  LAST_SHIPPING_METHOD: 'Keep at least one active delivery method.',
  LAST_PAYMENT_METHOD: 'Keep at least one payment method enabled.',
  FILE_TOO_LARGE: 'This file is too large.',
  UNSUPPORTED_FILE_TYPE: 'Use a JPG, PNG or WebP image.',
};

export function toAdminMessage(e: unknown): string {
  if (!isApiError(e)) {
    return 'Something went wrong. Please try again.';
  }

  if (e.code === 'FILE_TOO_LARGE') {
    const maxBytes =
      typeof e.details?.maxUploadBytes === 'number' ? e.details.maxUploadBytes : 5242880;
    return `This file is larger than ${formatBytes(maxBytes)}.`;
  }

  if (e.code === 'CATEGORY_NOT_EMPTY') {
    const count = typeof e.details?.productCount === 'number' ? e.details.productCount : 0;
    return `Move or archive its ${count} products first.`;
  }

  if (Object.hasOwn(ADMIN_USER_MESSAGES, e.code)) {
    return ADMIN_USER_MESSAGES[e.code];
  }

  return toUserMessage(e);
}

export function throwFromResponse(status: number, body: unknown): never {
  const errorParsed = ErrorEnvelopeSchema.safeParse(body);
  if (errorParsed.success) {
    const err = errorParsed.data.error;
    throw new ApiError(status, err.code, err.message, err.fields, err.details, err.requestId);
  }
  throw new ApiError(
    status,
    'UNKNOWN',
    typeof body === 'string' && body.trim() ? body : 'Unexpected error response',
  );
}
