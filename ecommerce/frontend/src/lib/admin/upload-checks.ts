import { formatBytes } from '@/lib/admin/format';
import type { AdminMeta } from '@/lib/admin/types';

export interface UploadMetaCheck {
  maxUploadBytes: number;
  allowedImageTypes: string[];
}

export function checkFile(
  file: File,
  meta: UploadMetaCheck | AdminMeta,
): string | null {
  if (file.size > meta.maxUploadBytes) {
    return `This file is larger than ${formatBytes(meta.maxUploadBytes)}.`;
  }
  if (!meta.allowedImageTypes.includes(file.type)) {
    return 'Use a JPG, PNG or WebP image.';
  }
  return null;
}
