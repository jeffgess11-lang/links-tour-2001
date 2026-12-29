/**
 * Pure Node WebSocket turn-based multiplayer room relay for Links Tour 2001.
 * Mounted inside Vite dev server (/ws) AND usable standalone via server/roomServer.mjs!
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateCode(existing) {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!existing.has(c)) return c;
  }
  return 'GOLF';
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachRoomServer(wss) {
  /** @type {Map<string, { code: string, holeCount: number, seed: number, started: boolean, hostId: string, players: Array<{ id: string, name: string, color: string, ws: any }> }>} */
  const rooms = new Map();
  let nextClientId = 1;

  function broadcastRoom(room, payload, excludeId = null) {
    for (const p of room.players) {
      if (excludeId && p.id === excludeId) continue;
      sendJson(p.ws, payload);
    }
  }

  function emitRoomState(room) {
    const publicPlayers = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isHost: p.id === room.hostId,
      connected: true,
    }));
    broadcastRoom(room, {
      type: 'room_state',
      code: room.code,
      holeCount: room.holeCount,
      seed: room.seed,
      started: room.started,
      hostId: room.hostId,
      players: publicPlayers,
    });
  }

  function leaveCurrentRoom(client) {
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    client.roomCode = null;
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== client.id);
    if (room.players.length === 0) {
      rooms.delete(room.code);
      return;
    }
    if (room.hostId === client.id) {
      room.hostId = room.players[0].id;
    }
    emitRoomState(room);
  }

  wss.on('connection', (ws) => {
    const client = {
      id: `u${nextClientId++}_${Math.random().toString(36).slice(2, 6)}`,
      roomCode: null,
      ws,
    };

    sendJson(ws, { type: 'welcome', clientId: client.id });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      if (msg.type === 'create') {
        leaveCurrentRoom(client);
        const code = generateCode(rooms);
        const holeCount = msg.holeCount === 3 || msg.holeCount === 18 ? msg.holeCount : 9;
        const room = {
          code,
          holeCount,
          seed: Math.floor(Math.random() * 1000000) + 1,
          started: false,
          hostId: client.id,
          players: [
            {
              id: client.id,
              name: String(msg.player?.name || 'Player 1').slice(0, 12),
              color: String(msg.player?.color || '#d62828'),
              ws,
            },
          ],
        };
        rooms.set(code, room);
        client.roomCode = code;
        emitRoomState(room);
        return;
      }

      if (msg.type === 'join') {
        leaveCurrentRoom(client);
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z]/g, '');
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', message: `ROOM ${code} NOT FOUND` });
          return;
        }
        if (room.started) {
          sendJson(ws, { type: 'error', message: 'ROUND ALREADY IN PROGRESS' });
          return;
        }
        if (room.players.length >= 4) {
          sendJson(ws, { type: 'error', message: 'ROOM IS FULL (4/4)' });
          return;
        }
        room.players.push({
          id: client.id,
          name: String(msg.player?.name || `Player ${room.players.length + 1}`).slice(0, 12),
          color: String(msg.player?.color || '#1f5fd1'),
          ws,
        });
        client.roomCode = code;
        emitRoomState(room);
        return;
      }

      const room = client.roomCode ? rooms.get(client.roomCode) : null;
      if (!room) return;

      if (msg.type === 'start' && room.hostId === client.id) {
        room.started = true;
        room.seed = Math.floor(Math.random() * 1000000) + 1;
        emitRoomState(room);
        broadcastRoom(room, {
          type: 'round_start',
          code: room.code,
          holeCount: room.holeCount,
          seed: room.seed,
          players: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            isHost: p.id === room.hostId,
          })),
        });
        return;
      }

      if (msg.type === 'shot') {
        // Relay deterministic shot packet to every other player in the room
        broadcastRoom(
          room,
          {
            type: 'shot',
            fromId: client.id,
            packet: msg.packet,
          },
          client.id,
        );
        return;
      }

      if (msg.type === 'rematch' && room.hostId === client.id) {
        room.seed = Math.floor(Math.random() * 1000000) + 1;
        broadcastRoom(room, {
          type: 'round_start',
          code: room.code,
          holeCount: room.holeCount,
          seed: room.seed,
          players: room.players.map((p) => ({
            id: p.id,
            name: p.name,
            color: p.color,
            isHost: p.id === room.hostId,
          })),
        });
        return;
      }

      if (msg.type === 'leave') {
        leaveCurrentRoom(client);
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
    });
  });
}
