import type { MissionDefinition } from '../types/arena.ts';

export const MISSION_CATALOG: MissionDefinition[] = [
  {
    key: 'find_quantum_core',
    title: 'Locate the Quantum Core',
    category: 'find_object',
    description:
      'Activate Live Camera Mode and scan the arena sector to lock onto and retrieve the floating Quantum Core.',
    objectiveLabel: 'Find & scan 1 virtual object in AR',
    targetCount: 1,
    xpReward: 180,
    energyReward: 60,
    distanceOffsetMeters: 38,
    bearingDeg: 45,
  },
  {
    key: 'reach_alpha_checkpoint',
    title: 'Alpha GPS Checkpoint',
    category: 'gps_checkpoint',
    description:
      'Navigate toward the designated GPS waypoint on the World Map and synchronize once within range.',
    objectiveLabel: 'Reach checkpoint within 35 m',
    targetCount: 1,
    xpReward: 220,
    energyReward: 80,
    distanceOffsetMeters: 55,
    bearingDeg: 130,
  },
  {
    key: 'harvest_flux_cells',
    title: 'Virtual Energy Surge',
    category: 'collect_energy',
    description:
      'Collect 3 virtual energy orbs during active AR scanning or multiplayer energy rush rounds.',
    objectiveLabel: 'Collect 3 energy cells',
    targetCount: 3,
    xpReward: 200,
    energyReward: 110,
    distanceOffsetMeters: 25,
    bearingDeg: 215,
  },
  {
    key: 'sprint_timed_protocol',
    title: '60-Second Relay Blitz',
    category: 'timed_challenge',
    description:
      'Complete a rapid 60-second AR marker lock sequence before the mission countdown reaches zero.',
    objectiveLabel: 'Tag 2 AR nodes within 60s',
    targetCount: 2,
    xpReward: 260,
    energyReward: 120,
    distanceOffsetMeters: 42,
    bearingDeg: 290,
  },
  {
    key: 'hidden_ar_sigils',
    title: 'Hidden AR Relics',
    category: 'hidden_ar',
    description:
      'Sweep your camera 360 degrees in Live Camera Mode to uncover cloaked Prism Shards and Quantum Sigils.',
    objectiveLabel: 'Uncover 2 hidden AR markers',
    targetCount: 2,
    xpReward: 240,
    energyReward: 95,
    distanceOffsetMeters: 30,
    bearingDeg: 340,
  },
  {
    key: 'territory_dominion',
    title: 'Virtual Territory Challenge',
    category: 'territory',
    description:
      'Join a multiplayer room with friends and capture a sector beacon to claim virtual territory.',
    objectiveLabel: 'Capture 1 multiplayer beacon',
    targetCount: 1,
    xpReward: 320,
    energyReward: 150,
    distanceOffsetMeters: 65,
    bearingDeg: 95,
  },
];
