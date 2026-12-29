import type { HoleCount, PlayerSetup } from '../ui/golfUI';
import type { ShotPacket } from './types';

export interface RoomPlayerInfo {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  connected?: boolean;
}

export interface RoomStatePayload {
  code: string;
  holeCount: HoleCount;
  seed: number;
  started: boolean;
  hostId: string;
  players: RoomPlayerInfo[];
}

export interface RoundStartPayload {
  code: string;
  holeCount: HoleCount;
  seed: number;
  players: RoomPlayerInfo[];
}

export interface NetworkCallbacks {
  onRoomState(state: RoomStatePayload, localId: string): void;
  onRoundStart(payload: RoundStartPayload, localId: string): void;
  onRemoteShot(packet: ShotPacket): void;
  onError(message: string): void;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function randomCode(): string {
  let c = '';
  for (let i = 0; i < 4; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return c;
}

/**
 * Dual-transport turn-based multiplayer client:
 * 1) Real WebSocket (`/ws` on same host — powered automatically by Vite dev server or roomServer.mjs)
 *    so phones on Wi-Fi or online friends join with a 4-letter code!
 * 2) Seamless BroadcastChannel fallback so static builds still allow instant multi-tab rooms!
 */
export class GolfNetwork {
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private mode: 'none' | 'ws' | 'bc' = 'none';
  private localId = `p_${Math.random().toString(36).slice(2, 8)}`;
  private cb: NetworkCallbacks;

  // Local BroadcastChannel host state (used only if WS server is unavailable)
  private bcRoom: RoomStatePayload | null = null;
  private bcIsHost = false;

  constructor(callbacks: NetworkCallbacks) {
    this.cb = callbacks;
  }

  getLocalId(): string {
    return this.localId;
  }

  async createRoom(holeCount: HoleCount, player: PlayerSetup): Promise<void> {
    this.disconnect();
    const wsOk = await this.tryConnectWs();
    if (wsOk && this.ws) {
      this.ws.send(JSON.stringify({ type: 'create', holeCount, player }));
      return;
    }

    // Fallback: BroadcastChannel multi-tab room host
    this.initBroadcastChannel();
    const code = randomCode();
    this.bcIsHost = true;
    this.bcRoom = {
      code,
      holeCount,
      seed: Math.floor(Math.random() * 1000000) + 1,
      started: false,
      hostId: this.localId,
      players: [{ id: this.localId, name: player.name, color: player.color, isHost: true, connected: true }],
    };
    this.cb.onRoomState(this.bcRoom, this.localId);
  }

  async joinRoom(code: string, player: PlayerSetup): Promise<void> {
    this.disconnect();
    const clean = code.toUpperCase().replace(/[^A-Z]/g, '');
    const wsOk = await this.tryConnectWs();
    if (wsOk && this.ws) {
      this.ws.send(JSON.stringify({ type: 'join', code: clean, player }));
      return;
    }

    // Fallback: BroadcastChannel join request across open tabs
    this.initBroadcastChannel();
    this.bcIsHost = false;
    this.bcRoom = null;
    this.bc?.postMessage({ type: 'bc_join', code: clean, id: this.localId, player });
    window.setTimeout(() => {
      if (this.mode === 'bc' && !this.bcRoom) {
        this.cb.onError(`ROOM ${clean} NOT FOUND`);
      }
    }, 1200);
  }

  startRound(): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'start' }));
    } else if (this.mode === 'bc' && this.bcIsHost && this.bcRoom) {
      this.bcRoom.started = true;
      this.bcRoom.seed = Math.floor(Math.random() * 1000000) + 1;
      const payload: RoundStartPayload = {
        code: this.bcRoom.code,
        holeCount: this.bcRoom.holeCount,
        seed: this.bcRoom.seed,
        players: this.bcRoom.players,
      };
      this.bc?.postMessage({ type: 'bc_start', code: this.bcRoom.code, payload });
      this.cb.onRoundStart(payload, this.localId);
    }
  }

  sendShot(packet: ShotPacket): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'shot', packet }));
    } else if (this.mode === 'bc' && this.bcRoom) {
      this.bc?.postMessage({ type: 'bc_shot', code: this.bcRoom.code, fromId: this.localId, packet });
    }
  }

  rematch(): void {
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'rematch' }));
    } else if (this.mode === 'bc' && this.bcIsHost && this.bcRoom) {
      this.startRound();
    }
  }

  disconnect(): void {
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.bc) {
      if (this.bcRoom) {
        this.bc.postMessage({ type: 'bc_leave', code: this.bcRoom.code, id: this.localId });
      }
      this.bc.close();
      this.bc = null;
    }
    this.bcRoom = null;
    this.bcIsHost = false;
    this.mode = 'none';
  }

  private tryConnectWs(): Promise<boolean> {
    return new Promise((resolve) => {
      if (typeof WebSocket === 'undefined') {
        resolve(false);
        return;
      }
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const customUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL;
      const url = customUrl || `${proto}//${location.host}/ws`;

      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        resolve(false);
        return;
      }

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(false);
        }
      }, 1500);

      ws.onopen = () => {
        // Wait briefly for welcome message to assign clientId
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'welcome' && typeof msg.clientId === 'string') {
          this.localId = msg.clientId;
          this.ws = ws;
          this.mode = 'ws';
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(true);
          }
          return;
        }
        if (msg.type === 'room_state') {
          this.cb.onRoomState(msg as unknown as RoomStatePayload, this.localId);
        } else if (msg.type === 'round_start') {
          this.cb.onRoundStart(msg as unknown as RoundStartPayload, this.localId);
        } else if (msg.type === 'shot' && msg.packet) {
          this.cb.onRemoteShot(msg.packet as ShotPacket);
        } else if (msg.type === 'error' && typeof msg.message === 'string') {
          this.cb.onError(msg.message);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      };

      ws.onclose = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      };
    });
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    this.mode = 'bc';
    this.bc = new BroadcastChannel('links-tour-2001-rooms');
    this.bc.onmessage = (ev) => {
      const msg = ev.data as Record<string, unknown>;
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'bc_join' && this.bcIsHost && this.bcRoom && msg.code === this.bcRoom.code) {
        if (this.bcRoom.started || this.bcRoom.players.length >= 4) return;
        const p = msg.player as PlayerSetup;
        const id = String(msg.id);
        if (!this.bcRoom.players.some((x) => x.id === id)) {
          this.bcRoom.players = [
            ...this.bcRoom.players,
            { id, name: p.name, color: p.color, isHost: false, connected: true },
          ];
        }
        this.bc?.postMessage({ type: 'bc_state', room: this.bcRoom });
        this.cb.onRoomState(this.bcRoom, this.localId);
      } else if (msg.type === 'bc_state' && !this.bcIsHost) {
        const room = msg.room as RoomStatePayload;
        if (room.players.some((p) => p.id === this.localId)) {
          this.bcRoom = room;
          this.cb.onRoomState(room, this.localId);
        }
      } else if (msg.type === 'bc_start' && this.bcRoom && msg.code === this.bcRoom.code) {
        this.cb.onRoundStart(msg.payload as RoundStartPayload, this.localId);
      } else if (msg.type === 'bc_shot' && this.bcRoom && msg.code === this.bcRoom.code && msg.fromId !== this.localId) {
        this.cb.onRemoteShot(msg.packet as ShotPacket);
      } else if (msg.type === 'bc_leave' && this.bcIsHost && this.bcRoom && msg.code === this.bcRoom.code) {
        this.bcRoom.players = this.bcRoom.players.filter((p) => p.id !== msg.id);
        this.bc?.postMessage({ type: 'bc_state', room: this.bcRoom });
        this.cb.onRoomState(this.bcRoom, this.localId);
      }
    };
  }
}
