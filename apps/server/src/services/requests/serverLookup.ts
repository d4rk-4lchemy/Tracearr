import { and, eq, inArray } from 'drizzle-orm';
import type { ServerType } from '@tracearr/shared';
import { db } from '../../db/client.js';
import { servers } from '../../db/schema.js';
import { liveServerCondition } from '../liveServers.js';

const SEERR_SERVER_TYPES = ['plex', 'jellyfin', 'emby'] as const;
type SeerrServerType = (typeof SEERR_SERVER_TYPES)[number];

function supportsSeerr(type: ServerType): type is SeerrServerType {
  return SEERR_SERVER_TYPES.some((supported) => supported === type);
}

export async function findServerByMachineId(
  machineId: string
): Promise<{ id: string; type: ServerType } | null> {
  const rows = await db
    .select({ id: servers.id, type: servers.type })
    .from(servers)
    .where(and(eq(servers.machineIdentifier, machineId), inArray(servers.type, SEERR_SERVER_TYPES)))
    .limit(1);
  const row = rows[0];
  return row && supportsSeerr(row.type) ? { id: row.id, type: row.type } : null;
}

export async function serverTypeById(id: string): Promise<ServerType | null> {
  const rows = await db
    .select({ type: servers.type })
    .from(servers)
    .where(eq(servers.id, id))
    .limit(1);
  const type = rows[0]?.type;
  return type && supportsSeerr(type) ? type : null;
}

export async function findServerById(
  id: string
): Promise<{ id: string; name: string; machineIdentifier: string | null } | null> {
  const rows = await db
    .select({
      id: servers.id,
      name: servers.name,
      machineIdentifier: servers.machineIdentifier,
      type: servers.type,
    })
    .from(servers)
    .where(eq(servers.id, id))
    .limit(1);
  const row = rows[0];
  return row && supportsSeerr(row.type) ? row : null;
}

export interface LiveServer {
  id: string;
  type: ServerType;
  url: string;
  token: string;
}

/** The address and key of a server Tracearr still monitors; null once it is removed or historical */
export async function liveServerConnection(id: string): Promise<LiveServer | null> {
  const rows = await db
    .select({ id: servers.id, type: servers.type, url: servers.url, token: servers.token })
    .from(servers)
    .where(and(eq(servers.id, id), liveServerCondition))
    .limit(1);
  return rows[0] ?? null;
}
