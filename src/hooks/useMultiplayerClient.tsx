import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GameMode,
  LiveRoomSnapshot,
  PlayerProfile,
} from '../types/arena.ts';

interface JoinRoomParams {
  roomId: string;
  roomCode: string;
  roomName: string;
  hostUid: string;
  mode: GameMode;
  isPrivate: boolean;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  roundDurationSec: number;
  lat?: number;
  lng?: number;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function useMultiplayerClient(profile: PlayerProfile | null) {
  const wsRef = useRef<WebSocket | null>(null);
  const peerConnsRef = useRef<Record<string, RTCPeerConnection>>({});
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudiosRef = useRef<Record<string, HTMLAudioElement>>({});

  const [wsConnected, setWsConnected] = useState(false);
  const [onlineUids, setOnlineUids] = useState<string[]>([]);
  const [roomSnapshot, setRoomSnapshot] = useState<LiveRoomSnapshot | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [rtcPeerCount, setRtcPeerCount] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const cleanupPeer = useCallback((peerUid: string) => {
    const pc = peerConnsRef.current[peerUid];
    if (pc) {
      pc.close();
      delete peerConnsRef.current[peerUid];
    }
    const audio = remoteAudiosRef.current[peerUid];
    if (audio) {
      audio.srcObject = null;
      delete remoteAudiosRef.current[peerUid];
    }
    setRtcPeerCount(Object.keys(peerConnsRef.current).length);
  }, []);

  const createPeerConnection = useCallback(
    (peerUid: string): RTCPeerConnection => {
      if (peerConnsRef.current[peerUid]) {
        return peerConnsRef.current[peerUid];
      }
      const pc = new RTCPeerConnection(ICE_CONFIG);
      peerConnsRef.current[peerUid] = pc;
      setRtcPeerCount(Object.keys(peerConnsRef.current).length);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs({
            type: 'webrtc:ice',
            targetUid: peerUid,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (!stream) return;
        let audio = remoteAudiosRef.current[peerUid];
        if (!audio) {
          audio = new Audio();
          audio.autoplay = true;
          remoteAudiosRef.current[peerUid] = audio;
        }
        audio.srcObject = stream;
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.connectionState === 'disconnected'
        ) {
          cleanupPeer(peerUid);
        }
      };

      return pc;
    },
    [cleanupPeer, sendWs]
  );

  // Maintain persistent WebSocket connection
  useEffect(() => {
    if (!profile) {
      setWsConnected(false);
      setRoomSnapshot(null);
      return;
    }

    let closedByUser = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'presence:hello',
            uid: profile.uid,
            username: profile.username,
          })
        );
      };

      ws.onmessage = async (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const msgType = String(data.type || '');

        if (msgType === 'presence:ack') {
          if (Array.isArray(data.onlineUids)) {
            setOnlineUids(data.onlineUids as string[]);
          }
          return;
        }

        if (msgType === 'room:state' || msgType === 'room:ended') {
          if (data.snapshot) {
            setRoomSnapshot(data.snapshot as LiveRoomSnapshot);
          }
          return;
        }

        if (msgType === 'webrtc:peer_joined') {
          const peerUid = String(data.uid || '');
          if (!peerUid || peerUid === profile.uid || !localStreamRef.current) return;
          try {
            const pc = createPeerConnection(peerUid);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendWs({
              type: 'webrtc:offer',
              targetUid: peerUid,
              sdp: offer,
            });
          } catch {
            // Peer negotiation fallback
          }
          return;
        }

        if (msgType === 'webrtc:offer') {
          const fromUid = String(data.fromUid || '');
          const sdp = data.sdp as RTCSessionDescriptionInit | undefined;
          if (!fromUid || !sdp) return;
          try {
            const pc = createPeerConnection(fromUid);
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWs({
              type: 'webrtc:answer',
              targetUid: fromUid,
              sdp: answer,
            });
          } catch {
            // Ignore stale offer
          }
          return;
        }

        if (msgType === 'webrtc:answer') {
          const fromUid = String(data.fromUid || '');
          const sdp = data.sdp as RTCSessionDescriptionInit | undefined;
          const pc = peerConnsRef.current[fromUid];
          if (pc && sdp) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            } catch {
              // Ignore
            }
          }
          return;
        }

        if (msgType === 'webrtc:ice') {
          const fromUid = String(data.fromUid || '');
          const candidate = data.candidate as RTCIceCandidateInit | undefined;
          const pc = peerConnsRef.current[fromUid];
          if (pc && candidate) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // Ignore
            }
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      Object.keys(peerConnsRef.current).forEach(cleanupPeer);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [cleanupPeer, createPeerConnection, profile?.uid, profile?.username, sendWs]);

  const joinRoom = useCallback(
    (params: JoinRoomParams) => {
      if (!profile) return;
      sendWs({
        type: 'room:join',
        ...params,
        uid: profile.uid,
        username: profile.username,
        avatarId: profile.avatarId,
      });
    },
    [profile, sendWs]
  );

  const leaveRoom = useCallback(() => {
    Object.keys(peerConnsRef.current).forEach(cleanupPeer);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setVoiceActive(false);
    sendWs({ type: 'room:leave' });
    setRoomSnapshot(null);
  }, [cleanupPeer, sendWs]);

  const startRound = useCallback(() => sendWs({ type: 'room:start' }), [sendWs]);
  const resetRound = useCallback(() => sendWs({ type: 'room:reset' }), [sendWs]);
  const switchTeam = useCallback(() => sendWs({ type: 'room:switch_team' }), [sendWs]);

  const sendPosition = useCallback(
    (pos: { lat?: number; lng?: number; arenaX?: number; arenaZ?: number; heading?: number }) => {
      sendWs({ type: 'player:move', ...pos });
    },
    [sendWs]
  );

  const collectEnergyNode = useCallback(
    (nodeId: string) => sendWs({ type: 'action:collect_energy', nodeId }),
    [sendWs]
  );

  const captureMarkerNode = useCallback(
    (nodeId: string) => sendWs({ type: 'action:capture_marker', nodeId }),
    [sendWs]
  );

  const virtualTagPlayer = useCallback(
    (targetUid: string) => sendWs({ type: 'action:virtual_tag', targetUid }),
    [sendWs]
  );

  const toggleSquadVoice = useCallback(async () => {
    setVoiceError(null);
    if (voiceActive) {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      Object.keys(peerConnsRef.current).forEach(cleanupPeer);
      setVoiceActive(false);
      sendWs({ type: 'webrtc:voice_toggle', enabled: false });
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('WebRTC microphone is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setVoiceActive(true);
      sendWs({ type: 'webrtc:voice_toggle', enabled: true });

      if (roomSnapshot && profile) {
        for (const p of roomSnapshot.players) {
          if (p.uid !== profile.uid && p.connected) {
            const pc = createPeerConnection(p.uid);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendWs({
              type: 'webrtc:offer',
              targetUid: p.uid,
              sdp: offer,
            });
          }
        }
      }
    } catch {
      setVoiceError('Microphone permission denied or unavailable.');
    }
  }, [cleanupPeer, createPeerConnection, profile, roomSnapshot, sendWs, voiceActive]);

  return {
    wsConnected,
    onlineUids,
    roomSnapshot,
    voiceActive,
    rtcPeerCount,
    voiceError,
    joinRoom,
    leaveRoom,
    startRound,
    resetRound,
    switchTeam,
    sendPosition,
    collectEnergyNode,
    captureMarkerNode,
    virtualTagPlayer,
    toggleSquadVoice,
  };
}
