import { ApiError } from '@/lib/api/errors';
import type { ApiResponse } from '@/lib/api/types';
import type { Uploader } from './types';

export const xhrUploader: Uploader = (
  path: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
): Promise<ApiResponse> => {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    xhr.open('POST', `/api/store${cleanPath}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(event.loaded / event.total);
        }
      };
    }

    xhr.onload = () => {
      let body: unknown = null;
      if (xhr.responseText) {
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = xhr.responseText;
        }
      }
      resolve({
        status: xhr.status,
        body,
        headers: {},
      });
    };

    xhr.onerror = () => {
      reject(new ApiError(0, 'NETWORK_ERROR', 'Network request failed'));
    };

    xhr.send(form);
  });
};
