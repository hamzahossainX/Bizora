import { createHttpTransport } from '@/lib/api/transport-http';
import { createAdminApi } from './create-admin-api';
import { xhrUploader } from './upload';

export const adminApi = createAdminApi(createHttpTransport('/api/store'), xhrUploader);
