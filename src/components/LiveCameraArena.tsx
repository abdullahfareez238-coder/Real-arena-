import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  Compass,
  Crosshair,
  Mic,
  MicOff,
  Play,
  Radio,
  RotateCcw,
  Shield,
  Users,
  Zap,
} from 'lucide-react';
import { getAvatarOption } from '../lib/avatars.ts';
import type { LiveRoomSnapshot, PlayerProfile, VirtualNode } from '../types/arena.ts';

interface Props {
  profile: PlayerProfile;
  roomSnapshot: LiveRoomSnapshot | null;
  soundEnabled: boolean;
  arQuality: 'high' | 'balanced';
  voiceActive: boolean;
  rtcPeerCount: number;
  voiceError: string | null;
  onCameraConsentGranted: () => void;
  onToggleVoice: () => Promise<void>;
  onStartRound: () => void;
  onResetRound: () => void;
  onSwitchTeam: () => void;
  onMovePlayer: (pos: { arenaX: number; arenaZ: number; heading: number }) => void;
  onCollectEnergy: (nodeId: string) => void;
  onCaptureMarker: (nodeId: string) => void;
  onVirtualTag: (targetUid: string) => void;
  onMissionAction: (kind: 'energy' | 'marker' | 'tag' | 'relic') => void;
  onExitArena: () => void;
}

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();

function playSynthCue(type: 'energy' | 'capture' | 'tag', enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    if (type === 'energy') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, now);
      osc.frequency.exponentialRampToValueAtTime(1080, now + 0.14);
    } else if (type === 'capture') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.16);
    }
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.start(now);
    osc.stop(now + 0.29);
    setTimeout(() => void ctx.close(), 350);
  } catch {
    // Ignore audio context block
  }
}

export function LiveCameraArena({
  profile,
  roomSnapshot,
  soundEnabled,
  arQuality,
  voiceActive,
  rtcPeerCount,
  voiceError,
  onCameraConsentGranted,
  onToggleVoice,
  onStartRound,
  onResetRound,
  onSwitchTeam,
  onMovePlayer,
  onCollectEnergy,
  onCaptureMarker,
  onVirtualTag,
  onMissionAction,
  onExitArena,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const threeMountRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'active' | 'fallback'>(
    'idle'
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hudAlert, setHudAlert] = useState<string | null>(null);

  // Local yaw/pitch for AR camera orientation (combines DeviceOrientation + touch drag)
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const localPosRef = useRef({ x: 0, z: 0 });
  const dragStateRef = useRef({ active: false, lastX: 0, lastY: 0 });

  const roomRef = useRef<LiveRoomSnapshot | null>(roomSnapshot);
  roomRef.current = roomSnapshot;

  const myLivePlayer = roomSnapshot?.players.find((p) => p.uid === profile.uid) || null;
  useEffect(() => {
    if (myLivePlayer) {
      localPosRef.current = { x: myLivePlayer.arenaX, z: myLivePlayer.arenaZ };
    }
  }, [myLivePlayer?.arenaX, myLivePlayer?.arenaZ]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      setCameraStatus('requesting');
      setCameraError(null);

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('fallback');
        setCameraError('Camera API unavailable in this browser. Running AR tactical grid mode.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraStatus('active');
        onCameraConsentGranted();
      } catch {
        setCameraStatus('fallback');
        setCameraError(
          'Camera permission denied or no hardware camera detected. AR objects remain interactive on tactical grid.'
        );
      }
    },
    [onCameraConsentGranted]
  );

  // Stop camera on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Device orientation listener (Android & mobile compass tracking)
  useEffect(() => {
    const handleOrientation = (ev: DeviceOrientationEvent) => {
      const webkitCompass = (ev as unknown as { webkitCompassHeading?: number })
        .webkitCompassHeading;
      if (typeof webkitCompass === 'number') {
        yawRef.current = -THREE.MathUtils.degToRad(webkitCompass);
      } else if (typeof ev.alpha === 'number') {
        yawRef.current = THREE.MathUtils.degToRad(ev.alpha);
      }
      if (typeof ev.beta === 'number') {
        pitchRef.current = THREE.MathUtils.clamp(
          THREE.MathUtils.degToRad(ev.beta - 75),
          -0.65,
          0.65
        );
      }
    };
    window.addEventListener('deviceorientation', handleOrientation);
    return () => window.removeEventListener('deviceorientation', handleOrientation);
  }, []);

  const handleActionTrigger = useCallback(
    (type: 'node' | 'player', id: string) => {
      const snap = roomRef.current;
      if (!snap) return;

      if (type === 'node') {
        const node = snap.nodes.find((n) => n.id === id);
        if (!node) return;
        if (node.kind === 'energy_orb') {
          onCollectEnergy(node.id);
          onMissionAction('energy');
          playSynthCue('energy', soundEnabled);
          setHudAlert(`Collected ${node.label} (+${node.points} pts)`);
        } else if (node.kind === 'hidden_relic') {
          onCollectEnergy(node.id);
          onMissionAction('relic');
          playSynthCue('energy', soundEnabled);
          setHudAlert(`Uncovered ${node.label} (+${node.points} pts)`);
        } else {
          onCaptureMarker(node.id);
          onMissionAction('marker');
          playSynthCue('capture', soundEnabled);
          setHudAlert(`Captured ${node.label} (+${node.points} pts)`);
        }
      } else {
        const target = snap.players.find((p) => p.uid === id);
        if (!target || target.uid === profile.uid) return;
        onVirtualTag(target.uid);
        onMissionAction('tag');
        playSynthCue('tag', soundEnabled);
        setHudAlert(`AR Scanner Tag on ${target.username} (+75 pts)`);
      }
    },
    [
      onCaptureMarker,
      onCollectEnergy,
      onMissionAction,
      onVirtualTag,
      profile.uid,
      soundEnabled,
    ]
  );

  const actionRef = useRef(handleActionTrigger);
  actionRef.current = handleActionTrigger;

  // Transparent Three.js AR Overlay Scene
  useEffect(() => {
    const container = threeMountRef.current;
    if (!container) return;

    const width = container.clientWidth || 390;
    const height = container.clientHeight || 640;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, width / height, 0.1, 250);
    camera.position.set(0, 1.6, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && arQuality === 'high',
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, arQuality === 'high' ? 2 : 1.25)
    );
    renderer.setSize(width, height);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(5, 10, 6);
    scene.add(keyLight);

    // Subtle AR horizon grid reference
    const grid = new THREE.GridHelper(90, 36, 0x00d4ff, 0x1e293b);
    grid.position.y = 0;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.25;
    scene.add(grid);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const nodeMeshes: Record<string, THREE.Group> = {};
    const playerMeshes: Record<string, THREE.Group> = {};
    const interactables: THREE.Object3D[] = [];

    const buildNodeVisual = (node: VirtualNode): THREE.Group => {
      const g = new THREE.Group();
      g.userData = { arKind: 'node', arId: node.id };

      if (node.kind === 'energy_orb') {
        const core = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45, 0),
          new THREE.MeshStandardMaterial({
            color: 0x00d4ff,
            emissive: 0x00d4ff,
            emissiveIntensity: 1.4,
            metalness: 0.8,
            roughness: 0.2,
          })
        );
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.7, 0.04, 10, 32),
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 1.1,
          })
        );
        const hitProxy = new THREE.Mesh(
          new THREE.SphereGeometry(0.9, 8, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitProxy.userData = { arKind: 'node', arId: node.id };
        g.add(core, ring, hitProxy);
      } else if (node.kind === 'hidden_relic') {
        const prism = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.5, 0),
          new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xd97706,
            emissiveIntensity: 1.3,
            metalness: 0.85,
            roughness: 0.15,
          })
        );
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.78, 0.035, 10, 32),
          new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b })
        );
        halo.rotation.x = Math.PI / 2;
        const hitProxy = new THREE.Mesh(
          new THREE.SphereGeometry(0.95, 8, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitProxy.userData = { arKind: 'node', arId: node.id };
        g.add(prism, halo, hitProxy);
      } else {
        // Capture Marker / Territory Beacon
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(0.75, 0.95, 0.25, 24),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 })
        );
        base.position.y = -1.65;
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.32, 3.2, 16),
          new THREE.MeshStandardMaterial({
            color: 0xa855f7,
            emissive: 0x7c3aed,
            emissiveIntensity: 1.2,
            transparent: true,
            opacity: 0.85,
          })
        );
        const crown = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45, 0),
          new THREE.MeshStandardMaterial({
            color: 0xe879f9,
            emissive: 0xc084fc,
            emissiveIntensity: 1.5,
          })
        );
        crown.position.y = 1.9;
        const hitProxy = new THREE.Mesh(
          new THREE.CylinderGeometry(1.0, 1.0, 4.0, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitProxy.userData = { arKind: 'node', arId: node.id };
        g.add(base, pillar, crown, hitProxy);
      }

      return g;
    };

    const buildPlayerAvatar = (
      uid: string,
      colorHex: string
    ): THREE.Group => {
      const g = new THREE.Group();
      g.userData = { arKind: 'player', arId: uid };

      const armorMat = new THREE.MeshStandardMaterial({
        color: 0x172033,
        metalness: 0.75,
        roughness: 0.3,
      });
      const visorMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 1.5,
      });

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.9, 12), armorMat);
      body.position.y = 0.95;
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), armorMat);
      head.position.y = 1.62;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.2), visorMat);
      visor.position.set(0, 1.64, 0.16);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.03, 8, 28), visorMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.1;

      const hitProxy = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.7, 2.2, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitProxy.position.y = 1.1;
      hitProxy.userData = { arKind: 'player', arId: uid };

      g.add(body, head, visor, ring, hitProxy);
      return g;
    };

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const syncSceneFromRoom = (elapsed: number) => {
      const snap = roomRef.current;
      const myPos = localPosRef.current;
      camera.position.set(myPos.x, 1.6, myPos.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yawRef.current;
      camera.rotation.x = pitchRef.current;

      grid.position.x = Math.round(myPos.x / 5) * 5;
      grid.position.z = Math.round(myPos.z / 5) * 5;

      interactables.length = 0;

      if (!snap) return;

      // Sync virtual AR nodes
      const seenNodes = new Set<string>();
      for (const node of snap.nodes) {
        seenNodes.add(node.id);
        let mesh = nodeMeshes[node.id];
        if (!mesh) {
          mesh = buildNodeVisual(node);
          nodeMeshes[node.id] = mesh;
          dynamicGroup.add(mesh);
        }
        mesh.visible = node.active;
        mesh.position.set(
          node.arenaX,
          node.arenaY + Math.sin(elapsed * 2.2 + node.arenaX) * 0.14,
          node.arenaZ
        );
        mesh.rotation.y = elapsed * (node.kind === 'energy_orb' ? 1.4 : 0.6);

        if (node.kind === 'capture_marker' || node.kind === 'territory_beacon') {
          const beam = mesh.children[1] as THREE.Mesh | undefined;
          const crown = mesh.children[2] as THREE.Mesh | undefined;
          const color =
            node.ownerTeam === 'alpha'
              ? 0x00d4ff
              : node.ownerTeam === 'omega'
                ? 0xa855f7
                : 0x94a3b8;
          if (beam && (beam.material as THREE.MeshStandardMaterial).color) {
            (beam.material as THREE.MeshStandardMaterial).color.setHex(color);
            (beam.material as THREE.MeshStandardMaterial).emissive.setHex(color);
          }
          if (crown && (crown.material as THREE.MeshStandardMaterial).color) {
            (crown.material as THREE.MeshStandardMaterial).color.setHex(color);
            (crown.material as THREE.MeshStandardMaterial).emissive.setHex(color);
          }
        }

        if (mesh.visible) {
          interactables.push(mesh);
        }
      }

      // Sync other players' 3D avatars
      for (const p of snap.players) {
        if (p.uid === profile.uid || !p.connected) {
          if (playerMeshes[p.uid]) playerMeshes[p.uid].visible = false;
          continue;
        }
        let mesh = playerMeshes[p.uid];
        if (!mesh) {
          const avatarOpt = getAvatarOption(p.avatarId);
          mesh = buildPlayerAvatar(p.uid, avatarOpt.primaryHex);
          playerMeshes[p.uid] = mesh;
          dynamicGroup.add(mesh);
        }
        mesh.visible = true;
        mesh.position.set(p.arenaX, 0, p.arenaZ);
        mesh.rotation.y = p.heading;
        interactables.push(mesh);
      }
    };

    const tick = () => {
      if (disposed) return;
      const elapsed = clock.getElapsedTime();
      syncSceneFromRoom(elapsed);
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const onPointerDown = (e: PointerEvent) => {
      dragStateRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.active) return;
      const dx = e.clientX - dragStateRef.current.lastX;
      const dy = e.clientY - dragStateRef.current.lastY;
      dragStateRef.current.lastX = e.clientX;
      dragStateRef.current.lastY = e.clientY;
      yawRef.current += dx * 0.0055;
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + dy * 0.004, -0.65, 0.65);
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved =
        Math.abs(e.clientX - dragStateRef.current.lastX) +
        Math.abs(e.clientY - dragStateRef.current.lastY);
      dragStateRef.current.active = false;
      if (moved > 8) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(interactables, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.arId) {
          obj = obj.parent;
        }
        if (obj?.userData?.arId) {
          actionRef.current(obj.userData.arKind, obj.userData.arId);
        }
      }
    };

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 390;
      const h = container.clientHeight || 640;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', handleResize);
      dynamicGroup.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
        }
      });
      renderer.dispose();
    };
  }, [arQuality, profile.uid]);

  const stepMove = (forward: number, strafe: number) => {
    const yaw = yawRef.current;
    const dx = -Math.sin(yaw) * forward + Math.cos(yaw) * strafe;
    const dz = -Math.cos(yaw) * forward - Math.sin(yaw) * strafe;
    const nextX = localPosRef.current.x + dx;
    const nextZ = localPosRef.current.z + dz;
    localPosRef.current = { x: nextX, z: nextZ };
    onMovePlayer({ arenaX: nextX, arenaZ: nextZ, heading: yaw });
  };

  const isHost = roomSnapshot?.hostUid === profile.uid;
  const activeNodes = (roomSnapshot?.nodes || []).filter((n) => n.active);
  const opponents = (roomSnapshot?.players || []).filter(
    (p) => p.uid !== profile.uid && p.connected
  );

  return (
    <div className="relative w-full h-[calc(100vh-140px)] min-h-[540px] rounded-2xl overflow-hidden border border-cyan-500/30 bg-[#050811] select-none">
      {/* Live Camera Feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 w-full h-full object-cover ${
          cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Fallback Tactical Environment Grid when Camera is Idle/Blocked */}
      {cameraStatus !== 'active' && (
        <div className="absolute inset-0 bg-gradient-to-b from-[#081022] via-[#060913] to-[#0a0f1d]" />
      )}

      {/* Subtle AR Scanline */}
      <div className="pointer-events-none absolute inset-x-0 h-20 bg-gradient-to-b from-transparent via-cyan-400/10 to-transparent arena-scanline" />

      {/* Transparent 3D Three.js AR Overlay */}
      <div ref={threeMountRef} className="absolute inset-0 z-10" />

      {/* Center Reticle */}
      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
        <Crosshair className="w-8 h-8 text-cyan-400/60" />
      </div>

      {/* Top Tactical HUD */}
      <div className="absolute top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto rounded-xl bg-black/75 border border-white/15 px-3.5 py-2 flex items-center gap-3">
          <div>
            <p className="text-xs font-bold text-white leading-tight">
              {roomSnapshot ? roomSnapshot.name : 'Solo AR Scanner'}
            </p>
            <p className="text-[11px] text-cyan-300 font-mono tabular-nums">
              {roomSnapshot
                ? `${roomSnapshot.status.toUpperCase()} · ${Math.floor(roomSnapshot.remainingSec / 60)}:${String(roomSnapshot.remainingSec % 60).padStart(2, '0')}`
                : 'Practice Arena'}
            </p>
          </div>
          {roomSnapshot && (
            <div className="pl-3 border-l border-white/15 text-xs font-mono tabular-nums">
              <span className="text-cyan-400">A {roomSnapshot.alphaScore}</span>
              <span className="text-slate-500 mx-1.5">/</span>
              <span className="text-violet-400">O {roomSnapshot.omegaScore}</span>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => startCamera(facingMode)}
            className="min-h-[40px] px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4" />
            {cameraStatus === 'active' ? 'Camera On' : 'Enable Camera'}
          </button>

          {cameraStatus === 'active' && (
            <button
              type="button"
              onClick={() => {
                const next = facingMode === 'environment' ? 'user' : 'environment';
                setFacingMode(next);
                void startCamera(next);
              }}
              aria-label="Flip camera"
              className="min-h-[40px] px-3 rounded-xl bg-black/75 border border-white/15 text-white text-xs font-medium"
            >
              Flip
            </button>
          )}

          <button
            type="button"
            onClick={onToggleVoice}
            className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
              voiceActive
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-black/75 border-white/15 text-slate-200'
            }`}
          >
            {voiceActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {voiceActive ? `Voice (${rtcPeerCount})` : 'Squad Mic'}
          </button>

          <button
            type="button"
            onClick={onExitArena}
            className="min-h-[40px] px-3 rounded-xl bg-black/75 border border-white/15 text-slate-300 hover:text-white text-xs font-semibold"
          >
            Exit
          </button>
        </div>
      </div>

      {/* Camera / Voice Notice */}
      {(cameraError || voiceError || hudAlert) && (
        <div className="absolute top-16 left-3 right-3 z-30 flex justify-center pointer-events-none">
          <div className="rounded-xl bg-black/80 border border-cyan-400/35 px-4 py-2 text-xs text-cyan-200 text-center max-w-md">
            {hudAlert || cameraError || voiceError}
          </div>
        </div>
      )}

      {/* Camera Permission Prompt Card when Idle */}
      {cameraStatus === 'idle' && (
        <div className="absolute inset-x-4 bottom-36 sm:bottom-32 z-30 flex justify-center pointer-events-none">
          <div className="pointer-events-auto max-w-sm w-full rounded-2xl bg-[#0d121f]/95 border border-cyan-400/40 p-4 text-center space-y-2.5 shadow-2xl">
            <p className="font-display text-base font-bold text-white">
              Live Camera AR Ready
            </p>
            <p className="text-xs text-slate-300">
              Tap Enable Camera to project 3D AR markers and player avatars onto your real
              environment, or drag the viewport to scan immediately.
            </p>
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="w-full min-h-[42px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
            >
              Allow Camera & Start AR Feed
            </button>
          </div>
        </div>
      )}

      {/* Bottom Interactive Dock */}
      <div className="absolute bottom-3 left-3 right-3 z-30 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-3 pointer-events-none">
        {/* Virtual Movement & Orientation Pad */}
        <div className="pointer-events-auto rounded-2xl bg-black/75 border border-white/15 p-2.5 flex items-center gap-2 self-start">
          <div className="grid grid-cols-3 gap-1">
            <div />
            <button
              type="button"
              onClick={() => stepMove(2.5, 0)}
              className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-cyan-500/30 text-white text-xs font-bold"
            >
              ▲
            </button>
            <div />
            <button
              type="button"
              onClick={() => stepMove(0, -2.5)}
              className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-cyan-500/30 text-white text-xs font-bold"
            >
              ◀
            </button>
            <button
              type="button"
              onClick={() => stepMove(-2.5, 0)}
              className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-cyan-500/30 text-white text-xs font-bold"
            >
              ▼
            </button>
            <button
              type="button"
              onClick={() => stepMove(0, 2.5)}
              className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-cyan-500/30 text-white text-xs font-bold"
            >
              ▶
            </button>
          </div>
          <div className="text-[11px] text-slate-400 px-1 hidden md:block">
            <p className="font-semibold text-slate-200 flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-cyan-400" /> Drag to Aim
            </p>
            <p>Tap 3D AR objects</p>
          </div>
        </div>

        {/* Quick Lock-On Actions + Match Controls */}
        <div className="pointer-events-auto rounded-2xl bg-black/80 border border-white/15 p-3 flex flex-wrap items-center gap-2">
          {roomSnapshot && roomSnapshot.status !== 'active' && isHost && (
            <button
              type="button"
              onClick={onStartRound}
              className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 text-slate-950 font-bold text-xs flex items-center gap-1.5"
            >
              <Play className="w-4 h-4" />
              {roomSnapshot.status === 'finished' ? 'Start Rematch' : 'Start Round'}
            </button>
          )}

          {roomSnapshot && isHost && roomSnapshot.status === 'active' && (
            <button
              type="button"
              onClick={onResetRound}
              className="min-h-[42px] px-3 rounded-xl bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}

          {roomSnapshot && (
            <button
              type="button"
              onClick={onSwitchTeam}
              className="min-h-[42px] px-3 rounded-xl bg-slate-800 border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5 text-violet-400" />
              Team: {myLivePlayer?.team === 'omega' ? 'Omega' : 'Alpha'}
            </button>
          )}

          {activeNodes.slice(0, 2).map((n) => (
            <button
              key={n.id}
              type="button"
              disabled={roomSnapshot?.status !== 'active'}
              onClick={() => handleActionTrigger('node', n.id)}
              className="min-h-[42px] px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              {n.kind === 'energy_orb' || n.kind === 'hidden_relic' ? (
                <Zap className="w-3.5 h-3.5 text-cyan-300" />
              ) : (
                <Radio className="w-3.5 h-3.5 text-violet-300" />
              )}
              {n.label}
            </button>
          ))}

          {opponents.slice(0, 1).map((opp) => (
            <button
              key={opp.uid}
              type="button"
              disabled={roomSnapshot?.status !== 'active'}
              onClick={() => handleActionTrigger('player', opp.uid)}
              className="min-h-[42px] px-3 rounded-xl bg-violet-500/25 hover:bg-violet-500/35 border border-violet-400/45 text-violet-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Shield className="w-3.5 h-3.5" />
              AR Tag {opp.username}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
