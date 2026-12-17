import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AvatarId,
  GameMode,
  LiveRoomPlayer,
  LiveRoomSnapshot,
  TeamId,
  VirtualNode,
} from './src/types/arena.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface RoomStateInternal extends LiveRoomSnapshot {
  timerHandle: NodeJS.Timeout | null;
  lastTagByActor: Record<string, number>;
}

interface ClientSession {
  ws: WebSocket;
  uid: string | null;
  username: string | null;
  roomId: string | null;
}

const rooms = new Map<string, RoomStateInternal>();
const clients = new Set<ClientSession>();
const onlineUids = new Map<string, Set<ClientSession>>();

function offsetLatLng(
  centerLat: number,
  centerLng: number,
  dxMeters: number,
  dzMeters: number
): { lat: number; lng: number } {
  const latDelta = dzMeters / 111320;
  const lngDelta = dxMeters / (111320 * Math.cos((centerLat * Math.PI) / 180));
  return {
    lat: centerLat + latDelta,
    lng: centerLng + lngDelta,
  };
}

function generateInitialNodes(
  mode: GameMode,
  centerLat: number,
  centerLng: number,
  radiusMeters: number
): VirtualNode[] {
  const nodes: VirtualNode[] = [];
  const scale = Math.min(Math.max(radiusMeters * 0.28, 10), 45);

  // 6 virtual energy orbs distributed in an octagonal ring around the arena
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI * 2) / 6;
    const dist = scale * (0.45 + (i % 2) * 0.35);
    const arenaX = Math.cos(angle) * dist;
    const arenaZ = Math.sin(angle) * dist;
    const coords = offsetLatLng(centerLat, centerLng, arenaX, arenaZ);
    nodes.push({
      id: `orb_${i + 1}`,
      kind: 'energy_orb',
      label: `Energy Cell ${i + 1}`,
      lat: coords.lat,
      lng: coords.lng,
      arenaX,
      arenaY: 1.35 + (i % 2) * 0.4,
      arenaZ,
      ownerTeam: null,
      ownerUid: null,
      active: true,
      respawnAt: 0,
      points: 25,
    });
  }

  // 3 capture / territory beacons
  const beaconCount = mode === 'energy_rush' ? 1 : 3;
  const beaconNames = ['Alpha Spire', 'Nexus Core', 'Omega Relay'];
  for (let i = 0; i < beaconCount; i++) {
    const angle = (i * Math.PI * 2) / beaconCount + Math.PI / 6;
    const dist = i === 1 && beaconCount === 3 ? 4 : scale * 0.7;
    const arenaX = Math.cos(angle) * dist;
    const arenaZ = Math.sin(angle) * dist;
    const coords = offsetLatLng(centerLat, centerLng, arenaX, arenaZ);
    nodes.push({
      id: `beacon_${i + 1}`,
      kind: mode === 'team_territory' ? 'territory_beacon' : 'capture_marker',
      label: beaconNames[i] || `Beacon ${i + 1}`,
      lat: coords.lat,
      lng: coords.lng,
      arenaX,
      arenaY: 1.8,
      arenaZ,
      ownerTeam: null,
      ownerUid: null,
      active: true,
      respawnAt: 0,
      points: 100,
    });
  }

  // 2 hidden AR relic markers
  for (let i = 0; i < 2; i++) {
    const angle = i * Math.PI + 0.85;
    const dist = scale * 0.55;
    const arenaX = Math.cos(angle) * dist;
    const arenaZ = Math.sin(angle) * dist;
    const coords = offsetLatLng(centerLat, centerLng, arenaX, arenaZ);
    nodes.push({
      id: `relic_${i + 1}`,
      kind: 'hidden_relic',
      label: i === 0 ? 'Prism Shard' : 'Quantum Sigil',
      lat: coords.lat,
      lng: coords.lng,
      arenaX,
      arenaY: 1.6,
      arenaZ,
      ownerTeam: null,
      ownerUid: null,
      active: true,
      respawnAt: 0,
      points: 80,
    });
  }

  return nodes;
}

function serializeRoom(room: RoomStateInternal): LiveRoomSnapshot {
  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    name: room.name,
    hostUid: room.hostUid,
    mode: room.mode,
    isPrivate: room.isPrivate,
    status: room.status,
    centerLat: room.centerLat,
    centerLng: room.centerLng,
    radiusMeters: room.radiusMeters,
    roundDurationSec: room.roundDurationSec,
    remainingSec: room.remainingSec,
    alphaScore: room.alphaScore,
    omegaScore: room.omegaScore,
    winnerText: room.winnerText,
    players: room.players,
    nodes: room.nodes,
    recentEvents: room.recentEvents,
  };
}

function pushRoomEvent(room: RoomStateInternal, text: string, actorUid?: string) {
  room.recentEvents.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    text,
    timestamp: Date.now(),
    actorUid,
  });
  if (room.recentEvents.length > 14) {
    room.recentEvents.length = 14;
  }
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, payload: unknown, excludeSession?: ClientSession) {
  for (const session of clients) {
    if (session.roomId === roomId && session !== excludeSession) {
      sendJson(session.ws, payload);
    }
  }
}

function recomputeTeamScores(room: RoomStateInternal) {
  let alpha = 0;
  let omega = 0;
  for (const p of room.players) {
    if (p.team === 'alpha') alpha += p.score;
    else omega += p.score;
  }
  room.alphaScore = alpha;
  room.omegaScore = omega;
}

function startRoomTimer(room: RoomStateInternal) {
  if (room.timerHandle) {
    clearInterval(room.timerHandle);
    room.timerHandle = null;
  }

  room.timerHandle = setInterval(() => {
    const now = Date.now();
    let changed = false;

    // Respawn inactive orbs
    for (const node of room.nodes) {
      if (!node.active && node.respawnAt > 0 && now >= node.respawnAt) {
        node.active = true;
        node.respawnAt = 0;
        changed = true;
      }
    }

    // Territory passive tick every 3 seconds
    if (room.status === 'active' && room.mode === 'team_territory' && room.remainingSec % 3 === 0) {
      for (const node of room.nodes) {
        if (node.kind === 'territory_beacon' && node.ownerTeam) {
          if (node.ownerTeam === 'alpha') room.alphaScore += 15;
          else room.omegaScore += 15;
          changed = true;
        }
      }
    }

    if (room.status === 'active') {
      room.remainingSec = Math.max(0, room.remainingSec - 1);
      changed = true;

      if (room.remainingSec === 0) {
        room.status = 'finished';
        if (room.timerHandle) {
          clearInterval(room.timerHandle);
          room.timerHandle = null;
        }
        const sorted = [...room.players].sort((a, b) => b.score - a.score);
        if (room.mode === 'team_territory') {
          if (room.alphaScore > room.omegaScore) {
            room.winnerText = `Team Alpha Victory (${room.alphaScore} - ${room.omegaScore})`;
          } else if (room.omegaScore > room.alphaScore) {
            room.winnerText = `Team Omega Victory (${room.omegaScore} - ${room.alphaScore})`;
          } else {
            room.winnerText = `Draw Match (${room.alphaScore} - ${room.omegaScore})`;
          }
        } else if (sorted.length > 0) {
          room.winnerText = `${sorted[0].username} Wins (${sorted[0].score} pts)`;
        } else {
          room.winnerText = 'Round Completed';
        }
        pushRoomEvent(room, `Match ended: ${room.winnerText}`);
        broadcastToRoom(room.roomId, {
          type: 'room:ended',
          snapshot: serializeRoom(room),
        });
        return;
      }
    }

    if (changed) {
      broadcastToRoom(room.roomId, {
        type: 'room:state',
        snapshot: serializeRoom(room),
      });
    }
  }, 1000);
}

async function createAppServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      onlinePlayers: onlineUids.size,
      activeRooms: rooms.size,
      timestamp: Date.now(),
    });
  });

  app.get('/api/rooms/active', (_req, res) => {
    const publicRooms = Array.from(rooms.values())
      .filter((r) => !r.isPrivate)
      .map((r) => ({
        roomId: r.roomId,
        roomCode: r.roomCode,
        name: r.name,
        hostUsername: r.players.find((p) => p.uid === r.hostUid)?.username || 'Host',
        mode: r.mode,
        status: r.status,
        playerCount: r.players.filter((p) => p.connected).length,
        remainingSec: r.remainingSec,
      }));
    res.json({ rooms: publicRooms });
  });

  const server = http.createServer(app);

  // Attach WebSocket Server on /ws
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const session: ClientSession = {
      ws,
      uid: null,
      username: null,
      roomId: null,
    };
    clients.add(session);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'presence:hello') {
        const uid = typeof msg.uid === 'string' ? msg.uid.slice(0, 128) : '';
        const username = typeof msg.username === 'string' ? msg.username.slice(0, 20) : 'Player';
        if (!uid) return;
        session.uid = uid;
        session.username = username;
        if (!onlineUids.has(uid)) {
          onlineUids.set(uid, new Set());
        }
        onlineUids.get(uid)!.add(session);
        sendJson(ws, {
          type: 'presence:ack',
          onlineUids: Array.from(onlineUids.keys()),
        });
        return;
      }

      if (type === 'room:join') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId.slice(0, 128) : '';
        const uid = typeof msg.uid === 'string' ? msg.uid.slice(0, 128) : session.uid || '';
        const username =
          typeof msg.username === 'string' ? msg.username.slice(0, 20) : session.username || 'Player';
        const avatarId = (typeof msg.avatarId === 'string' ? msg.avatarId : 'striker') as AvatarId;
        if (!roomId || !uid) return;

        // Leave prior room if switching
        if (session.roomId && session.roomId !== roomId) {
          const prev = rooms.get(session.roomId);
          if (prev) {
            const existingP = prev.players.find((p) => p.uid === uid);
            if (existingP) existingP.connected = false;
            broadcastToRoom(prev.roomId, {
              type: 'room:state',
              snapshot: serializeRoom(prev),
            });
          }
        }

        session.uid = uid;
        session.username = username;
        session.roomId = roomId;

        let room = rooms.get(roomId);
        if (!room) {
          const mode = (typeof msg.mode === 'string' ? msg.mode : 'capture_marker') as GameMode;
          const centerLat = typeof msg.centerLat === 'number' ? msg.centerLat : 37.7749;
          const centerLng = typeof msg.centerLng === 'number' ? msg.centerLng : -122.4194;
          const radiusMeters = typeof msg.radiusMeters === 'number' ? msg.radiusMeters : 120;
          const roundDurationSec =
            typeof msg.roundDurationSec === 'number' ? msg.roundDurationSec : 180;

          room = {
            roomId,
            roomCode: typeof msg.roomCode === 'string' ? msg.roomCode : roomId.slice(0, 6).toUpperCase(),
            name: typeof msg.roomName === 'string' ? msg.roomName : 'Arena Session',
            hostUid: typeof msg.hostUid === 'string' ? msg.hostUid : uid,
            mode,
            isPrivate: Boolean(msg.isPrivate),
            status: 'lobby',
            centerLat,
            centerLng,
            radiusMeters,
            roundDurationSec,
            remainingSec: roundDurationSec,
            alphaScore: 0,
            omegaScore: 0,
            winnerText: '',
            players: [],
            nodes: generateInitialNodes(mode, centerLat, centerLng, radiusMeters),
            recentEvents: [],
            timerHandle: null,
            lastTagByActor: {},
          };
          rooms.set(roomId, room);
        }

        let player = room.players.find((p) => p.uid === uid);
        if (!player) {
          const team: TeamId = room.players.length % 2 === 0 ? 'alpha' : 'omega';
          const spawnAngle = room.players.length * 1.4;
          const spawnDist = 5 + room.players.length * 1.5;
          const arenaX = Math.cos(spawnAngle) * spawnDist;
          const arenaZ = Math.sin(spawnAngle) * spawnDist;
          const gps = offsetLatLng(room.centerLat, room.centerLng, arenaX, arenaZ);

          player = {
            uid,
            username,
            avatarId,
            team,
            score: 0,
            energyCollected: 0,
            tagsScored: 0,
            markersCaptured: 0,
            lat: typeof msg.lat === 'number' ? msg.lat : gps.lat,
            lng: typeof msg.lng === 'number' ? msg.lng : gps.lng,
            arenaX,
            arenaZ,
            heading: 0,
            shieldUntil: 0,
            voiceEnabled: false,
            connected: true,
          };
          room.players.push(player);
          pushRoomEvent(room, `${username} entered the arena`, uid);
        } else {
          player.connected = true;
          player.avatarId = avatarId;
          player.username = username;
        }

        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        // Notify other peers so WebRTC mesh can negotiate if voice is active
        broadcastToRoom(
          room.roomId,
          {
            type: 'webrtc:peer_joined',
            uid,
            username,
          },
          session
        );
        return;
      }

      if (type === 'room:leave') {
        const roomId = session.roomId;
        if (roomId && session.uid) {
          const room = rooms.get(roomId);
          if (room) {
            const p = room.players.find((pl) => pl.uid === session.uid);
            if (p) {
              p.connected = false;
              p.voiceEnabled = false;
              pushRoomEvent(room, `${p.username} left the arena`, p.uid);
            }
            broadcastToRoom(roomId, {
              type: 'room:state',
              snapshot: serializeRoom(room),
            });
          }
        }
        session.roomId = null;
        return;
      }

      if (type === 'room:start') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || room.hostUid !== session.uid) return;
        room.status = 'active';
        room.remainingSec = room.roundDurationSec;
        room.winnerText = '';
        room.nodes = generateInitialNodes(room.mode, room.centerLat, room.centerLng, room.radiusMeters);
        for (const p of room.players) {
          p.score = 0;
          p.energyCollected = 0;
          p.tagsScored = 0;
          p.markersCaptured = 0;
          p.shieldUntil = 0;
        }
        room.alphaScore = 0;
        room.omegaScore = 0;
        pushRoomEvent(room, `Match started by ${session.username || 'Host'}`, session.uid || undefined);
        startRoomTimer(room);
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      if (type === 'room:reset') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || room.hostUid !== session.uid) return;
        if (room.timerHandle) {
          clearInterval(room.timerHandle);
          room.timerHandle = null;
        }
        room.status = 'lobby';
        room.remainingSec = room.roundDurationSec;
        room.winnerText = '';
        room.nodes = generateInitialNodes(room.mode, room.centerLat, room.centerLng, room.radiusMeters);
        for (const p of room.players) {
          p.score = 0;
          p.energyCollected = 0;
          p.tagsScored = 0;
          p.markersCaptured = 0;
        }
        room.alphaScore = 0;
        room.omegaScore = 0;
        pushRoomEvent(room, 'Arena reset to lobby');
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      if (type === 'room:switch_team') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid) return;
        const p = room.players.find((pl) => pl.uid === session.uid);
        if (!p) return;
        p.team = p.team === 'alpha' ? 'omega' : 'alpha';
        recomputeTeamScores(room);
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      if (type === 'player:move') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid) return;
        const p = room.players.find((pl) => pl.uid === session.uid);
        if (!p) return;
        if (typeof msg.lat === 'number' && typeof msg.lng === 'number') {
          p.lat = msg.lat;
          p.lng = msg.lng;
          // Compute relative arena meters from room center
          p.arenaZ = (msg.lat - room.centerLat) * 111320;
          p.arenaX =
            (msg.lng - room.centerLng) * 111320 * Math.cos((room.centerLat * Math.PI) / 180);
        }
        if (typeof msg.arenaX === 'number' && typeof msg.arenaZ === 'number') {
          p.arenaX = msg.arenaX;
          p.arenaZ = msg.arenaZ;
          const coords = offsetLatLng(room.centerLat, room.centerLng, msg.arenaX, msg.arenaZ);
          p.lat = coords.lat;
          p.lng = coords.lng;
        }
        if (typeof msg.heading === 'number') {
          p.heading = msg.heading;
        }
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      if (type === 'action:collect_energy') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid || room.status !== 'active') return;
        const p = room.players.find((pl) => pl.uid === session.uid);
        const nodeId = typeof msg.nodeId === 'string' ? msg.nodeId : '';
        const node = room.nodes.find((n) => n.id === nodeId);
        if (!p || !node || !node.active) return;

        if (node.kind === 'energy_orb' || node.kind === 'hidden_relic') {
          node.active = false;
          node.respawnAt = node.kind === 'energy_orb' ? Date.now() + 12000 : Date.now() + 25000;
          p.score += node.points;
          p.energyCollected += node.points;
          recomputeTeamScores(room);
          pushRoomEvent(room, `${p.username} collected ${node.label} (+${node.points})`, p.uid);
          broadcastToRoom(room.roomId, {
            type: 'room:state',
            snapshot: serializeRoom(room),
          });
        }
        return;
      }

      if (type === 'action:capture_marker') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid || room.status !== 'active') return;
        const p = room.players.find((pl) => pl.uid === session.uid);
        const nodeId = typeof msg.nodeId === 'string' ? msg.nodeId : '';
        const node = room.nodes.find((n) => n.id === nodeId);
        if (!p || !node || (node.kind !== 'capture_marker' && node.kind !== 'territory_beacon')) return;
        if (node.ownerUid === p.uid && room.mode !== 'team_territory') return;
        if (room.mode === 'team_territory' && node.ownerTeam === p.team) return;

        node.ownerUid = p.uid;
        node.ownerTeam = p.team;
        p.score += node.points;
        p.markersCaptured += 1;
        recomputeTeamScores(room);
        pushRoomEvent(room, `${p.username} captured ${node.label} (+${node.points})`, p.uid);
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      if (type === 'action:virtual_tag') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid || room.status !== 'active') return;
        const actor = room.players.find((pl) => pl.uid === session.uid);
        const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
        const target = room.players.find((pl) => pl.uid === targetUid);
        if (!actor || !target || actor.uid === target.uid) return;
        if (room.mode === 'team_territory' && actor.team === target.team) return;

        const now = Date.now();
        const lastTag = room.lastTagByActor[actor.uid] || 0;
        if (now - lastTag < 2500 || now < target.shieldUntil) return;

        room.lastTagByActor[actor.uid] = now;
        target.shieldUntil = now + 4000;
        actor.score += 75;
        actor.tagsScored += 1;
        recomputeTeamScores(room);
        pushRoomEvent(room, `${actor.username} AR-tagged ${target.username} (+75)`, actor.uid);
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
        return;
      }

      // Real WebRTC Signaling Relay (Offer / Answer / ICE / Voice Status)
      if (
        type === 'webrtc:offer' ||
        type === 'webrtc:answer' ||
        type === 'webrtc:ice'
      ) {
        const roomId = session.roomId;
        const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
        if (!roomId || !session.uid || !targetUid) return;
        for (const peer of clients) {
          if (peer.roomId === roomId && peer.uid === targetUid) {
            sendJson(peer.ws, {
              type,
              fromUid: session.uid,
              fromUsername: session.username,
              sdp: msg.sdp,
              candidate: msg.candidate,
            });
          }
        }
        return;
      }

      if (type === 'webrtc:voice_toggle') {
        const room = session.roomId ? rooms.get(session.roomId) : undefined;
        if (!room || !session.uid) return;
        const p = room.players.find((pl) => pl.uid === session.uid);
        if (!p) return;
        p.voiceEnabled = Boolean(msg.enabled);
        broadcastToRoom(room.roomId, {
          type: 'room:state',
          snapshot: serializeRoom(room),
        });
      }
    });

    ws.on('close', () => {
      clients.delete(session);
      if (session.uid && onlineUids.has(session.uid)) {
        const set = onlineUids.get(session.uid)!;
        set.delete(session);
        if (set.size === 0) {
          onlineUids.delete(session.uid);
        }
      }
      if (session.roomId && session.uid) {
        const room = rooms.get(session.roomId);
        if (room) {
          const p = room.players.find((pl) => pl.uid === session.uid);
          if (p) {
            p.connected = false;
            p.voiceEnabled = false;
          }
          broadcastToRoom(room.roomId, {
            type: 'room:state',
            snapshot: serializeRoom(room),
          });
        }
      }
    });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`REAL ARENA server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start REAL ARENA server:', err);
  process.exit(1);
});
