import type { AvatarId } from '../types/arena.ts';

export const HERO_ARENA_IMAGE = '/src/assets/images/arena_hero_crest_1797528497049.jpg';

export interface AvatarOption {
  id: AvatarId;
  name: string;
  role: string;
  imageUrl: string;
  primaryHex: string;
  accentHex: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'striker',
    name: 'Striker',
    role: 'Pulse Runner',
    imageUrl: '/src/assets/images/avatar_striker_3d_1797528499547.jpg',
    primaryHex: '#00d4ff',
    accentHex: '#0284c7',
  },
  {
    id: 'phantom',
    name: 'Phantom',
    role: 'Recon Ghost',
    imageUrl: '/src/assets/images/avatar_phantom_3d_1797528498176.jpg',
    primaryHex: '#a855f7',
    accentHex: '#7c3aed',
  },
  {
    id: 'titan',
    name: 'Titan',
    role: 'Vanguard Core',
    imageUrl: '/src/assets/images/avatar_titan_3d_1797528499852.jpg',
    primaryHex: '#38bdf8',
    accentHex: '#6366f1',
  },
  {
    id: 'vanguard',
    name: 'Vanguard',
    role: 'Signal Tactician',
    imageUrl: '/src/assets/images/avatar_striker_3d_1797528499547.jpg',
    primaryHex: '#22d3ee',
    accentHex: '#9333ea',
  },
];

export function getAvatarOption(avatarId: AvatarId): AvatarOption {
  return AVATAR_OPTIONS.find((a) => a.id === avatarId) || AVATAR_OPTIONS[0];
}

export function computeLevelFromXp(xp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 120)) + 1);
}

export function xpBoundsForLevel(level: number): { currentFloor: number; nextFloor: number } {
  const currentFloor = Math.pow(Math.max(0, level - 1), 2) * 120;
  const nextFloor = Math.pow(level, 2) * 120;
  return { currentFloor, nextFloor };
}

export const ACHIEVEMENT_CATALOG: Array<{
  id: string;
  title: string;
  description: string;
}> = [
  { id: 'first_deploy', title: 'Arena Initiated', description: 'Created your REAL ARENA operative profile' },
  { id: 'energy_collector', title: 'Flux Harvester', description: 'Collected 100+ virtual energy points' },
  { id: 'first_capture', title: 'Sector Claimed', description: 'Captured your first AR marker or beacon' },
  { id: 'virtual_tagger', title: 'Scanner Ace', description: 'Landed a virtual AR scanner tag' },
  { id: 'mission_runner', title: 'Field Specialist', description: 'Completed 3 AR GPS missions' },
  { id: 'squad_connected', title: 'Squad Linked', description: 'Added a friend to your tactical roster' },
];
