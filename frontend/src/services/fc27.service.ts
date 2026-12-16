import type { Fc27StatusDTO } from '@/types/backend';
import { api } from './api';

/** FC27 catalog status. The dataset location and prices are server-side; the client only reads counts. */
export const fc27Service = {
  status: (minSquadSize?: number) =>
    api.get<Fc27StatusDTO>('/fc27/status' + (minSquadSize ? '?minSquadSize=' + encodeURIComponent(String(minSquadSize)) : '')),
};
