import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getAvatarOption } from '../lib/avatars.ts';
import type { AvatarId } from '../types/arena.ts';

interface Props {
  avatarId: AvatarId;
  className?: string;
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

export function ThreeAvatarCanvas({ avatarId, className = '' }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const avatarIdRef = useRef<AvatarId>(avatarId);
  const dragYawRef = useRef(0);
  const targetYawRef = useRef(0);
  const draggingRef = useRef(false);
  const lastXRef = useRef(0);

  avatarIdRef.current = avatarId;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 280;
    const height = container.clientHeight || 280;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d18');
    scene.fog = new THREE.FogExp2('#090d18', 0.08);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 50);
    camera.position.set(0, 1.45, 4.1);
    camera.lookAt(0, 1.05, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 3-Point Lighting Rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 2.1);
    keyLight.position.set(3, 5, 4);
    keyLight.castShadow = !isSoftwareGl;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00d4ff, 1.6);
    rimLight.position.set(-4, 3, -3);
    scene.add(rimLight);

    // Composite 8-Part Tactical AR Operative Group
    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x161f33,
      roughness: 0.34,
      metalness: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x26344d,
      roughness: 0.55,
      metalness: 0.45,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      emissive: 0x00d4ff,
      emissiveIntensity: 1.6,
      roughness: 0.15,
      metalness: 0.9,
    });

    // 1. Pedestal base
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 0.16, 32), trimMat);
    baseMesh.position.y = 0.08;
    baseMesh.receiveShadow = true;
    avatarGroup.add(baseMesh);

    // 2. Glowing base ring
    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.025, 12, 48), accentMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.17;
    avatarGroup.add(baseRing);

    // 3. Torso chassis
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.34, 0.88, 12), armorMat);
    torso.position.y = 0.82;
    torso.castShadow = true;
    avatarGroup.add(torso);

    // 4. Chest energy core
    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), accentMat);
    chestCore.position.set(0, 0.95, 0.38);
    avatarGroup.add(chestCore);

    // 5. Left & Right armored pauldrons
    const pauldronGeo = new THREE.BoxGeometry(0.32, 0.24, 0.38);
    const leftPauldron = new THREE.Mesh(pauldronGeo, trimMat);
    leftPauldron.position.set(-0.52, 1.15, 0);
    leftPauldron.rotation.z = 0.24;
    avatarGroup.add(leftPauldron);

    const rightPauldron = new THREE.Mesh(pauldronGeo, trimMat);
    rightPauldron.position.set(0.52, 1.15, 0);
    rightPauldron.rotation.z = -0.24;
    avatarGroup.add(rightPauldron);

    // 6. Helmet shell
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.31, 1), armorMat);
    head.position.y = 1.56;
    head.scale.set(0.95, 1.08, 1.04);
    head.castShadow = true;
    avatarGroup.add(head);

    // 7. Optical AR Visor
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.11, 0.26), accentMat);
    visor.position.set(0, 1.58, 0.2);
    avatarGroup.add(visor);

    // 8. Orbital AR Scanner Halo
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.018, 10, 48), accentMat);
    halo.position.y = 1.2;
    halo.rotation.x = Math.PI / 2.6;
    avatarGroup.add(halo);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const applyAvatarTheme = () => {
      const opt = getAvatarOption(avatarIdRef.current);
      accentMat.color.set(opt.primaryHex);
      accentMat.emissive.set(opt.primaryHex);
      rimLight.color.set(opt.accentHex);
    };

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

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      applyAvatarTheme();

      if (!draggingRef.current) {
        targetYawRef.current += delta * 0.45;
      }
      dragYawRef.current = THREE.MathUtils.damp(dragYawRef.current, targetYawRef.current, 8, delta);
      avatarGroup.rotation.y = dragYawRef.current;

      chestCore.rotation.y = elapsed * 1.4;
      halo.rotation.z = elapsed * 0.85;
      halo.position.y = 1.18 + Math.sin(elapsed * 2) * 0.04;

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 280;
      const h = container.clientHeight || 280;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onPointerDown = (e: PointerEvent) => {
      draggingRef.current = true;
      lastXRef.current = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const dx = e.clientX - lastXRef.current;
      lastXRef.current = e.clientX;
      targetYawRef.current += dx * 0.012;
    };
    const onPointerUp = () => {
      draggingRef.current = false;
    };

    window.addEventListener('resize', handleResize);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      avatarGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      armorMat.dispose();
      trimMat.dispose();
      accentMat.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      aria-label="Interactive 3D Operative Avatar"
      className={`w-full h-full cursor-grab active:cursor-grabbing select-none touch-none ${className}`}
    />
  );
}
