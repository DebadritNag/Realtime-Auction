import {monitorEventLoopDelay} from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { WebSocket } from 'ws';
import { ZodError } from 'zod';
import type { AuthContext, Room, ServerEvent } from '../domain/types.js';
import { DomainError, requireThat } from '../domain/errors.js';
import type { RoomManager } from '../modules/rooms/room.manager.js';
import type { AuctionEngine } from '../modules/auction/auction.engine.js';
import { roomState, type TeamPresenceEntry } from '../modules/rooms/room-state.js';
import { MemoryPresenceStore, PresenceTracker, type PresenceStore, type PresenceView } from './presence.js';
import { requireMember } from '../modules/rooms/room.service.js';
import { isUnclaimed } from '../domain/legacy-restore.js';
import { clientMessageSchema, type ClientMessage } from './protocol.js';
import { commandSchema } from '../modules/auction/auction.schemas.js';
import { UserThrottle } from '../utils/throttle.js';

interface Connection {
  id: string; socket: WebSocket; auth: AuthContext; rooms: Set<string>; lastSeen: number;
  alive: boolean; pending: number; chain: Promise<void>; closed?: boolean;
}
export const MAX_CONNECTIONS_PER_USER = 8;
export class RealtimeHub {
  private readonly connections = new Map<string, Connection>();
  private readonly throttle = new UserThrottle();
  private readonly heartbeat: ReturnType<typeof setInterval>;
  private readonly unsubscribe: () => void;
  private readonly lag=monitorEventLoopDelay({resolution:20});
  private readonly tracker: PresenceTracker;
  constructor(private manager: RoomManager, private engine: AuctionEngine, private logger: FastifyBaseLogger, presenceStore: PresenceStore = new MemoryPresenceStore()) {
    this.tracker = new PresenceTracker(presenceStore, () => manager.clock.now());
    this.unsubscribe = manager.subscribe((room, events) => this.broadcast(room, events));
    this.lag.enable();
    this.heartbeat = setInterval(() => {
      this.logger.info({event:'realtime_health',activeWsConnections:this.connections.size,eventLoopLagMs:Number((this.lag.mean/1e6).toFixed(2)),eventLoopLagP99Ms:Number((this.lag.percentile(99)/1e6).toFixed(2)),rssBytes:process.memoryUsage().rss},'Realtime health');this.lag.reset();
      for (const connection of this.connections.values()) {
        if (connection.auth.expiresAt !== undefined && connection.auth.expiresAt <= Date.now()) { this.expire(connection); continue; }
        if (!connection.alive) {
          connection.socket.close(4001, 'Heartbeat or authentication expired');
          connection.socket.terminate();
          continue;
        }
        connection.alive = false;
        connection.socket.ping();
      }
    }, 30_000).unref();
  }
  connectedUsers(code: string): string[] {
    return [...new Set([...this.connections.values()].filter(c => c.rooms.has(code)).map(c => c.auth.userId))];
  }
  /** Per-user connected flag and last-seen time for a room, loading persisted last-seen first. */
  async presenceFor(code: string): Promise<Record<string, PresenceView>> { await this.tracker.ensureLoaded(code); return this.tracker.snapshot(code); }
  /** Per-team presence for the host viewer only; undefined for everyone else. */
  async hostTeamPresence(room: Room, viewerUserId: string): Promise<TeamPresenceEntry[] | undefined> {
    if (room.hostUserId !== viewerUserId) return undefined;
    await this.tracker.ensureLoaded(room.code);
    return this.teamPresence(room);
  }
  private teamPresence(room: Room): TeamPresenceEntry[] {
    const view = this.tracker.snapshot(room.code), names = this.usernames(room.code);
    return room.teams.map(t => ({ teamId: t.id, ...(isUnclaimed(t) ? {} : { userId: t.userId }), managerUsername: names[t.userId] || t.managerUsername || '',
      connected: view[t.userId]?.connected ?? false, lastSeenAt: view[t.userId]?.lastSeenAt ?? null }));
  }
  private expire(connection: Connection): void {
    this.send(connection, this.envelope('ERROR', { reason: 'UNAUTHENTICATED', message: 'Your session expired. Sign in again.' }));
    connection.socket.close(4001, 'Authentication expired');
    setTimeout(() => connection.socket.terminate(), 1000).unref();
  }
  private drop(connection: Connection): void {
    if (connection.closed) return;
    connection.closed = true;
    this.connections.delete(connection.id);
    for (const code of connection.rooms) this.tracker.disconnect(code, connection.auth.userId);
    for (const code of connection.rooms) void this.presence(code);
  }
  /** Map of userId → username for all connections subscribed to a room code. */
  private usernames(code: string): Record<string, string> {
    const map: Record<string, string> = {};
    for (const c of this.connections.values()) {
      if (c.rooms.has(code) && c.auth.username) map[c.auth.userId] = c.auth.username;
    }
    return map;
  }
  private send(connection: Connection, event: ServerEvent): void {
    if (connection.socket.readyState !== 1) return;
    if (connection.socket.bufferedAmount > 1024 * 1024) { connection.socket.close(1013, 'Slow client; reconnect for state'); return; }
    const serialized=JSON.stringify(event);
    connection.socket.send(serialized, error => { if (error) connection.socket.terminate(); });
  }
  private envelope(type: string, payload: unknown, requestId?: string): ServerEvent {
    return { type, sequence: 0, serverTime: this.manager.clock.now(), payload, requestId };
  }
  private sendState(connection: Connection, room: Room, requestId?: string): void {
    this.send(connection, { type: 'ROOM_STATE', roomId: room.id, sequence: room.sequence,
      serverTime: this.manager.clock.now(), requestId,
      payload: roomState(room, connection.auth.userId, this.manager.clock.now(), this.connectedUsers(room.code), this.usernames(room.code),
        room.hostUserId === connection.auth.userId ? this.teamPresence(room) : undefined) });
  }
  private broadcast(room: Room, events: ServerEvent[]): void {
    for (const connection of this.connections.values()) {
      if (!connection.rooms.has(room.code)) continue;
      if (!room.teams.some(t => t.userId === connection.auth.userId)) {
        connection.rooms.delete(room.code);
        this.tracker.disconnect(room.code, connection.auth.userId);
        this.send(connection, this.envelope('ERROR', { reason: 'NOT_ROOM_MEMBER', message: 'Room membership ended.' }));
        continue;
      }
      for (const event of events) this.send(connection, event);
      this.sendState(connection, room);
    }
  }
  private async presence(code: string): Promise<void> {
    try {
      const room = await this.manager.loadRoom(code);
      const connectedUsers = this.connectedUsers(code), teamPresence = this.teamPresence(room);
      for (const connection of this.connections.values()) {
        if (!connection.rooms.has(code)) continue;
        this.send(connection, { type: 'PRESENCE_UPDATED', roomId: room.id, sequence: room.sequence, serverTime: this.manager.clock.now(),
          payload: room.hostUserId === connection.auth.userId ? { connectedUsers, teamPresence } : { connectedUsers } });
      }
    } catch { /* room may have been removed during shutdown */ }
  }
  attach(socket: WebSocket, auth: AuthContext): void {
    const connection: Connection = { id: randomUUID(), socket, auth, rooms: new Set(), lastSeen: Date.now(),
      alive: true, pending: 0, chain: Promise.resolve() };
    const own = [...this.connections.values()].filter(c => c.auth.userId === auth.userId);
    for (const old of own.slice(0, Math.max(0, own.length - (MAX_CONNECTIONS_PER_USER - 1)))) {
      this.send(old, this.envelope('ERROR', { reason: 'CONNECTION_SUPERSEDED', message: 'Too many open connections; this one was closed.' }));
      old.socket.close(4003, 'Superseded');
      this.drop(old);
    }
    this.connections.set(connection.id, connection);
    socket.on('pong', () => { connection.alive = true; connection.lastSeen = Date.now(); });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => this.drop(connection));
    // Handlers are attached synchronously; auth already ran in Fastify preValidation.
    socket.on('message', (raw, binary) => {
      if (connection.pending >= 32) { socket.close(1013, 'Too many pending commands'); return; }
      if (auth.expiresAt !== undefined && auth.expiresAt <= Date.now()) { this.expire(connection); return; }
      connection.pending++;
      connection.chain = connection.chain.then(async () => {
        let command: ClientMessage | undefined;
        try {
          requireThat(!binary, 'INVALID_MESSAGE', 'Binary commands are unsupported.');
          requireThat(auth.expiresAt === undefined || auth.expiresAt > Date.now(), 'UNAUTHENTICATED', 'Token expired.', 401);
          requireThat(this.throttle.allow(auth.userId, Date.now(), 30), 'RATE_LIMITED', 'Maximum 30 commands per second.', 429);
          command = clientMessageSchema.parse(JSON.parse(raw.toString()));
          connection.lastSeen = Date.now();
          await this.handle(connection, command);
        } catch (error) {
          const known = error instanceof DomainError;
          const validation = error instanceof ZodError || error instanceof SyntaxError;
          this.send(connection, this.envelope(command?.type === 'PLACE_BID' || command?.type === 'PLACE_CREST_BID' ? 'BID_REJECTED' : 'ERROR', {
            reason: known ? error.code : validation ? 'INVALID_MESSAGE' : 'INTERNAL_ERROR',
            message: known ? error.message : validation ? 'Malformed or invalid command.' : 'Unable to process command.',
            ...(known ? error.details : {}),
          }, command?.requestId));
          if (!known && !validation) this.logger.error({ eventType: 'COMMAND_FAILED', connectionId: connection.id }, 'Command failed');
        } finally { connection.pending--; }
      });
    });
    this.send(connection, this.envelope('CONNECTED', { connectionId: connection.id, userId: auth.userId, heartbeatIntervalMs: 30_000 }));
  }
  private async handle(connection: Connection, command: ClientMessage): Promise<void> {
    if (command.type === 'PING') { this.send(connection, this.envelope('PONG', {}, command.requestId)); return; }
    const code = command.payload.roomCode;
    if (command.type === 'JOIN_ROOM' || command.type === 'REJOIN_ROOM' || command.type === 'REQUEST_STATE') {
      const room = await this.manager.loadRoom(code);
      requireMember(room, connection.auth.userId);
      await this.tracker.ensureLoaded(code);
      if (!connection.rooms.has(code)) { connection.rooms.add(code); this.tracker.connect(code, connection.auth.userId); }
      this.sendState(connection, room, command.requestId);
      await this.presence(code);
      return;
    }
    requireThat(connection.rooms.has(code), 'NOT_ROOM_MEMBER', 'Subscribe using JOIN_ROOM or REJOIN_ROOM first.', 403);
    const result = await this.engine.execute(code, connection.auth.userId, commandSchema.parse(command));
    this.logger.info({ roomCode: code, userId: connection.auth.userId, eventType: command.type,
      requestId: command.requestId, sequence: result.sequence,
      ...(command.type === 'PLACE_BID' ? { amountCr: command.payload.amountCr } : {}), ...(command.type === 'PLACE_CREST_BID' ? { amountLakhs: command.payload.amountLakhs } : {}) }, 'Auction command accepted');
    this.send(connection, { ...this.envelope('COMMAND_ACK', result, command.requestId), sequence: result.sequence });
    if (result.duplicate) this.sendState(connection, await this.manager.loadRoom(code), command.requestId);
  }
  close(): void {
    this.lag.disable();
    clearInterval(this.heartbeat);
    this.unsubscribe();
    for (const connection of this.connections.values()) connection.socket.terminate();
    this.connections.clear();
  }
}
