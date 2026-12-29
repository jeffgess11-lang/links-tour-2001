import { defineConfig, type Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import { attachRoomServer } from './server/roomLogic.mjs';

/**
 * Mounts the real turn-based multiplayer WebSocket room server directly on `/ws`
 * inside `vite dev` and `vite preview`, so phones on the same Wi-Fi (or multiple tabs)
 * can immediately create & join 4-letter rooms without launching a separate process!
 */
function linksTourMultiplayerPlugin(): Plugin {
  const attach = (httpServer: import('node:http').Server | import('node:http2').Http2SecureServer | null) => {
    if (!httpServer) return;
    const wss = new WebSocketServer({ noServer: true });
    attachRoomServer(wss);

    httpServer.on('upgrade', (req, socket, head) => {
      if (req.url && req.url.split('?')[0] === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    });
  };

  return {
    name: 'links-tour-2001-ws',
    configureServer(server) {
      attach(server.httpServer);
    },
    configurePreviewServer(server) {
      attach(server.httpServer);
    },
  };
}

export default defineConfig({
  plugins: [linksTourMultiplayerPlugin()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
