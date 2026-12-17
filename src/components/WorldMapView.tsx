import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  InfoWindow,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Compass,
  Crosshair,
  Layers,
  MapPin,
  Navigation,
  Plus,
  Radio,
  Shield,
  Users,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase.ts';
import { distanceMeters, formatDistance, offsetCoordinates } from '../lib/geo.ts';
import { MISSION_CATALOG } from '../lib/missions.ts';
import type { ArenaZoneDoc, MultiplayerRoomDoc, PlayerProfile } from '../types/arena.ts';

interface Props {
  profile: PlayerProfile;
  friendsList: PlayerProfile[];
  currentCoords: { lat: number; lng: number } | null;
  gpsEnabled: boolean;
  gpsError: string | null;
  onRequestLocation: () => Promise<{ lat: number; lng: number } | null>;
  onJoinRoomFromMap: (room: MultiplayerRoomDoc) => void;
  onCreateRoomAtCoords: (coords: { lat: number; lng: number }, zoneName?: string) => void;
  onCompleteGpsMission: (missionKey: string) => Promise<void>;
}

const DEFAULT_MAP_CENTER = { lat: 37.7749, lng: -122.4194 };
const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

interface CircleHandle {
  setMap: (map: unknown) => void;
}

type GoogleCircleCtor = new (opts: Record<string, unknown>) => CircleHandle;

function ArenaZoneCircles({
  zones,
  rooms,
}: {
  zones: ArenaZoneDoc[];
  rooms: MultiplayerRoomDoc[];
}) {
  const map = useMap();
  const circlesRef = useRef<CircleHandle[]>([]);

  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    const g = (window as unknown as { google?: { maps?: { Circle?: GoogleCircleCtor } } }).google;
    const CircleCtor = g?.maps?.Circle;
    if (!map || !CircleCtor) return;

    const created: CircleHandle[] = [];
    for (const z of zones) {
      const color =
        z.zoneType === 'capture_point'
          ? '#a855f7'
          : z.zoneType === 'energy_field'
            ? '#06b6d4'
            : '#38bdf8';
      created.push(
        new CircleCtor({
          map,
          center: { lat: z.lat, lng: z.lng },
          radius: z.radiusMeters,
          strokeColor: color,
          strokeOpacity: 0.85,
          strokeWeight: 2,
          fillColor: color,
          fillOpacity: 0.14,
          clickable: false,
        })
      );
    }

    for (const r of rooms) {
      created.push(
        new CircleCtor({
          map,
          center: { lat: r.centerLat, lng: r.centerLng },
          radius: r.radiusMeters,
          strokeColor: r.isPrivate ? '#f59e0b' : '#22d3ee',
          strokeOpacity: 0.8,
          strokeWeight: 2,
          fillColor: r.isPrivate ? '#f59e0b' : '#22d3ee',
          fillOpacity: 0.1,
          clickable: false,
        })
      );
    }

    circlesRef.current = created;

    return () => {
      created.forEach((c) => c.setMap(null));
    };
  }, [map, zones, rooms]);

  return null;
}

function MapStatusGuard({ children }: { children: React.ReactNode }) {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-[460px] rounded-2xl bg-[#0d121f] border border-amber-500/30 flex flex-col items-center justify-center p-6 text-center space-y-2">
        <MapPin className="w-8 h-8 text-amber-400" />
        <p className="font-display text-lg font-bold text-white">
          Google Maps Unavailable
        </p>
        <p className="text-xs text-slate-400 max-w-md">
          Check that VITE_GOOGLE_MAPS_API_KEY is configured and allowed for this origin.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

export function WorldMapView({
  profile,
  friendsList,
  currentCoords,
  gpsEnabled,
  gpsError,
  onRequestLocation,
  onJoinRoomFromMap,
  onCreateRoomAtCoords,
  onCompleteGpsMission,
}: Props) {
  const [zones, setZones] = useState<ArenaZoneDoc[]>([]);
  const [rooms, setRooms] = useState<MultiplayerRoomDoc[]>([]);
  const [selectedPin, setSelectedPin] = useState<{
    id: string;
    title: string;
    subtitle: string;
    lat: number;
    lng: number;
    kind: 'zone' | 'room' | 'mission' | 'friend';
    room?: MultiplayerRoomDoc;
    missionKey?: string;
  } | null>(null);

  const [placingMode, setPlacingMode] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [zoneName, setZoneName] = useState('');
  const [zoneType, setZoneType] = useState<ArenaZoneDoc['zoneType']>('zone');
  const [zoneRadius, setZoneRadius] = useState(80);
  const [zoneVisibility, setZoneVisibility] = useState<'public' | 'private'>('public');
  const [savingZone, setSavingZone] = useState(false);
  const [missionBanner, setMissionBanner] = useState<string | null>(null);

  // Subscribe to public & user-owned arena zones
  useEffect(() => {
    const q = query(collection(db, 'arenaZones'), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as ArenaZoneDoc))
          .filter((z) => z.visibility === 'public' || z.createdBy === profile.uid);
        setZones(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'arenaZones')
    );
  }, [profile.uid]);

  // Subscribe to joinable multiplayer rooms
  useEffect(() => {
    const q = query(collection(db, 'rooms'), limit(30));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MultiplayerRoomDoc))
          .filter(
            (r) =>
              r.status !== 'finished' &&
              (!r.isPrivate ||
                r.hostUid === profile.uid ||
                r.memberUids.includes(profile.uid) ||
                r.invitedUids.includes(profile.uid))
          );
        setRooms(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rooms')
    );
  }, [profile.uid]);

  const anchor = currentCoords || DEFAULT_MAP_CENTER;

  // Dynamic mission objective coordinates anchored relative to player's area
  const missionLocations = useMemo(() => {
    return MISSION_CATALOG.map((m) => {
      const pos = offsetCoordinates(anchor.lat, anchor.lng, m.distanceOffsetMeters, m.bearingDeg);
      const dist = currentCoords
        ? distanceMeters(currentCoords.lat, currentCoords.lng, pos.lat, pos.lng)
        : m.distanceOffsetMeters;
      return {
        ...m,
        lat: pos.lat,
        lng: pos.lng,
        distanceM: dist,
      };
    });
  }, [anchor.lat, anchor.lng, currentCoords]);

  // Only show friends who gave explicit location sharing consent
  const consentedFriends = useMemo(
    () =>
      friendsList.filter(
        (f) =>
          f.shareLocationWithFriends &&
          typeof f.approximateLat === 'number' &&
          typeof f.approximateLng === 'number'
      ),
    [friendsList]
  );

  const handleSaveZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = draftCoords || anchor;
    setSavingZone(true);
    try {
      await addDoc(collection(db, 'arenaZones'), {
        name: zoneName.trim() || 'Tactical Sector',
        zoneType,
        lat: target.lat,
        lng: target.lng,
        radiusMeters: Number(zoneRadius),
        visibility: zoneVisibility,
        createdBy: profile.uid,
        creatorUsername: profile.username,
        rewardXp: zoneType === 'checkpoint' ? 200 : 120,
        createdAt: serverTimestamp(),
      });
      setZoneName('');
      setDraftCoords(null);
      setPlacingMode(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'arenaZones');
    } finally {
      setSavingZone(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">GPS World Map</h2>
          <p className="text-sm text-slate-400">
            Explore real-world AR zones, mission checkpoints, nearby sessions, and consented friend
            beacons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestLocation}
            className="min-h-[42px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Navigation className="w-4 h-4" />
            {gpsEnabled ? 'Refresh GPS' : 'Enable GPS Location'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlacingMode((v) => !v);
              setDraftCoords(anchor);
            }}
            className={`min-h-[42px] px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
              placingMode
                ? 'bg-violet-500 text-white border-violet-400'
                : 'bg-[#0d121f] text-slate-200 border-white/15 hover:border-cyan-400/50'
            }`}
          >
            <Plus className="w-4 h-4" />
            {placingMode ? 'Cancel Zone Placement' : 'Create Arena Zone'}
          </button>
        </div>
      </div>

      {!gpsEnabled && (
        <div className="rounded-xl bg-[#0d121f] border border-cyan-500/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-slate-300">
            Location permission is only requested when you tap <strong>Enable GPS Location</strong>
            . Your coordinates are never shared with friends unless you enable consent in Settings.
          </span>
          {gpsError && <span className="text-amber-300 shrink-0">{gpsError}</span>}
        </div>
      )}

      {missionBanner && (
        <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/40 px-4 py-3 text-xs text-cyan-200 font-medium">
          {missionBanner}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Interactive Google Map Canvas */}
        <div className="lg:col-span-8 rounded-2xl overflow-hidden border border-white/10 bg-[#0d121f] relative">
          {!MAPS_API_KEY ? (
            <div className="h-[480px] flex flex-col items-center justify-center p-6 text-center space-y-2">
              <Compass className="w-8 h-8 text-cyan-400" />
              <p className="font-display text-lg font-bold text-white">
                Google Maps API Key Not Found
              </p>
              <p className="text-xs text-slate-400 max-w-md">
                Configure <code>VITE_GOOGLE_MAPS_API_KEY</code> in the environment to render the
                interactive GPS World Map.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']}>
              <MapStatusGuard>
                <div className="h-[480px] lg:h-[580px] w-full relative">
                  <GoogleMap
                    defaultCenter={anchor}
                    center={currentCoords || undefined}
                    defaultZoom={16}
                    mapId="DEMO_MAP_ID"
                    colorScheme="DARK"
                    gestureHandling="greedy"
                    disableDefaultUI={false}
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    onClick={(ev) => {
                      if (placingMode && ev.detail.latLng) {
                        setDraftCoords({
                          lat: ev.detail.latLng.lat,
                          lng: ev.detail.latLng.lng,
                        });
                      } else {
                        setSelectedPin(null);
                      }
                    }}
                    style={{ width: '100%', height: '100%' }}
                  >
                    <ArenaZoneCircles zones={zones} rooms={rooms} />

                    {/* Current Player Marker (only rendered if GPS enabled) */}
                    {currentCoords && (
                      <AdvancedMarker position={currentCoords} title="You">
                        <div className="w-5 h-5 rounded-full bg-cyan-400 border-2 border-white shadow-[0_0_16px_rgba(34,211,238,0.9)]" />
                      </AdvancedMarker>
                    )}

                    {/* Draft Zone Pin */}
                    {placingMode && draftCoords && (
                      <AdvancedMarker position={draftCoords} title="New Zone Anchor">
                        <div className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[11px] font-bold border border-white/40 shadow-lg">
                          New Zone
                        </div>
                      </AdvancedMarker>
                    )}

                    {/* Consented Friends */}
                    {consentedFriends.map((f) => (
                      <AdvancedMarker
                        key={f.uid}
                        position={{ lat: f.approximateLat!, lng: f.approximateLng! }}
                        onClick={() =>
                          setSelectedPin({
                            id: f.uid,
                            title: f.username,
                            subtitle: `Friend · Approx. location (consented)`,
                            lat: f.approximateLat!,
                            lng: f.approximateLng!,
                            kind: 'friend',
                          })
                        }
                      >
                        <div className="px-2 py-1 rounded-lg bg-emerald-500/90 text-slate-950 text-[11px] font-bold border border-white/50 shadow">
                          {f.username}
                        </div>
                      </AdvancedMarker>
                    ))}

                    {/* Arena Zones */}
                    {zones.map((z) => (
                      <AdvancedMarker
                        key={z.id}
                        position={{ lat: z.lat, lng: z.lng }}
                        onClick={() =>
                          setSelectedPin({
                            id: z.id,
                            title: z.name,
                            subtitle: `${z.zoneType.replace('_', ' ')} · ${z.radiusMeters}m radius · +${z.rewardXp} XP`,
                            lat: z.lat,
                            lng: z.lng,
                            kind: 'zone',
                          })
                        }
                      >
                        <div className="w-7 h-7 rounded-lg bg-[#0d121f]/90 border-2 border-violet-400 flex items-center justify-center text-violet-300 shadow-lg">
                          <Layers className="w-3.5 h-3.5" />
                        </div>
                      </AdvancedMarker>
                    ))}

                    {/* Active Multiplayer Rooms */}
                    {rooms.map((r) => (
                      <AdvancedMarker
                        key={r.id}
                        position={{ lat: r.centerLat, lng: r.centerLng }}
                        onClick={() =>
                          setSelectedPin({
                            id: r.id,
                            title: r.name,
                            subtitle: `${r.mode.replace('_', ' ')} · ${r.memberUids.length}/${r.maxPlayers} players`,
                            lat: r.centerLat,
                            lng: r.centerLng,
                            kind: 'room',
                            room: r,
                          })
                        }
                      >
                        <div className="px-2 py-1 rounded-lg bg-cyan-500 text-slate-950 text-[11px] font-bold border border-white/60 shadow-lg flex items-center gap-1">
                          <Radio className="w-3 h-3" />
                          {r.roomCode}
                        </div>
                      </AdvancedMarker>
                    ))}

                    {/* Mission Waypoints */}
                    {missionLocations.map((m) => (
                      <AdvancedMarker
                        key={m.key}
                        position={{ lat: m.lat, lng: m.lng }}
                        onClick={() =>
                          setSelectedPin({
                            id: m.key,
                            title: m.title,
                            subtitle: `${formatDistance(m.distanceM)} away · +${m.xpReward} XP`,
                            lat: m.lat,
                            lng: m.lng,
                            kind: 'mission',
                            missionKey: m.key,
                          })
                        }
                      >
                        <div className="w-6 h-6 rounded-full bg-amber-400 border-2 border-slate-950 flex items-center justify-center text-slate-950 shadow-lg">
                          <Crosshair className="w-3.5 h-3.5" />
                        </div>
                      </AdvancedMarker>
                    ))}

                    {selectedPin && (
                      <InfoWindow
                        position={{ lat: selectedPin.lat, lng: selectedPin.lng }}
                        onCloseClick={() => setSelectedPin(null)}
                      >
                        <div className="text-slate-900 p-1 max-w-[220px] space-y-2">
                          <p className="font-bold text-sm leading-tight">{selectedPin.title}</p>
                          <p className="text-xs text-slate-600">{selectedPin.subtitle}</p>
                          {selectedPin.kind === 'room' && selectedPin.room && (
                            <button
                              type="button"
                              onClick={() => onJoinRoomFromMap(selectedPin.room!)}
                              className="w-full py-1.5 px-3 rounded-lg bg-cyan-600 text-white text-xs font-semibold"
                            >
                              Join Session
                            </button>
                          )}
                          {selectedPin.kind === 'mission' && selectedPin.missionKey && (
                            <button
                              type="button"
                              onClick={async () => {
                                await onCompleteGpsMission(selectedPin.missionKey!);
                                setMissionBanner(`Synced checkpoint for "${selectedPin.title}"!`);
                                setSelectedPin(null);
                              }}
                              className="w-full py-1.5 px-3 rounded-lg bg-violet-600 text-white text-xs font-semibold"
                            >
                              Check In Objective
                            </button>
                          )}
                        </div>
                      </InfoWindow>
                    )}
                  </GoogleMap>

                  {placingMode && (
                    <div className="absolute top-3 left-3 right-3 sm:right-auto rounded-xl bg-black/80 border border-violet-400/50 px-3.5 py-2 text-xs text-violet-200">
                      Tap anywhere on the map to position your virtual game zone or mission point.
                    </div>
                  )}
                </div>
              </MapStatusGuard>
            </APIProvider>
          )}
        </div>

        {/* Side Tactical Feed: Create Zone OR Nearby Missions/Sessions */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0d121f] border border-white/10 p-4 flex flex-col justify-between space-y-4 max-h-[580px] overflow-y-auto">
          {placingMode ? (
            <form onSubmit={handleSaveZone} className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Configure Virtual Zone
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Anchor: {(draftCoords || anchor).lat.toFixed(5)},{' '}
                  {(draftCoords || anchor).lng.toFixed(5)}
                </p>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Zone / Mission Name</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={60}
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="e.g. Civic Plaza Energy Ring"
                  className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Zone Type</span>
                <select
                  value={zoneType}
                  onChange={(e) => setZoneType(e.target.value as ArenaZoneDoc['zoneType'])}
                  className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value="zone">Virtual Arena Zone</option>
                  <option value="capture_point">Capture Marker Point</option>
                  <option value="energy_field">Virtual Energy Field</option>
                  <option value="checkpoint">GPS Mission Checkpoint</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Radius ({zoneRadius} m)</span>
                <input
                  type="range"
                  min={30}
                  max={500}
                  step={10}
                  value={zoneRadius}
                  onChange={(e) => setZoneRadius(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                {(['public', 'private'] as const).map((vis) => (
                  <button
                    key={vis}
                    type="button"
                    onClick={() => setZoneVisibility(vis)}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold capitalize border ${
                      zoneVisibility === vis
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#07090f] border-white/10 text-slate-400'
                    }`}
                  >
                    {vis}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={savingZone}
                className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 text-slate-950 font-bold text-sm"
              >
                {savingZone ? 'Deploying Zone...' : 'Deploy Zone to Map'}
              </button>
            </form>
          ) : (
            <>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-white">
                    Nearby Sessions & Objectives
                  </h3>
                  <button
                    type="button"
                    onClick={() => onCreateRoomAtCoords(anchor, 'Map Sector Arena')}
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                  >
                    + Host Here
                  </button>
                </div>

                {/* Active Multiplayer Sessions */}
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-400">Active Multiplayer Rooms</p>
                  {rooms.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      No public rooms nearby. Host a room to invite friends.
                    </p>
                  ) : (
                    rooms.slice(0, 4).map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl bg-[#07090f] border border-white/10 p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{r.name}</p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {r.roomCode} · {r.memberUids.length}/{r.maxPlayers} ·{' '}
                            {formatDistance(
                              distanceMeters(anchor.lat, anchor.lng, r.centerLat, r.centerLng)
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onJoinRoomFromMap(r)}
                          className="min-h-[36px] px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs shrink-0"
                        >
                          Join
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Mission Objectives Distances */}
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-400">Mission Waypoints</p>
                  {missionLocations.slice(0, 4).map((m) => (
                    <div
                      key={m.key}
                      className="rounded-xl bg-[#07090f] border border-white/10 p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{m.title}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {formatDistance(m.distanceM)} · +{m.xpReward} XP
                        </p>
                      </div>
                      <Shield className="w-4 h-4 text-amber-400 shrink-0" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  {consentedFriends.length} Friends Sharing GPS
                </span>
                <span className="tabular-nums">{zones.length} Zones</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
