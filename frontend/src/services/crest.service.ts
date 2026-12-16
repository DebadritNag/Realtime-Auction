import type { CrestPreviewDTO } from '@/types/backend';
import { api } from './api';

export const crestService = {
  /** Editable crest inventory for the setup and lobby preview. The server freezes the first `crestCount` entries when the auction starts. */
  manifest: () => api.get<CrestPreviewDTO>('/crests/manifest'),
};
