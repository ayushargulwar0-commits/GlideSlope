import { HandlingMode, ScoreBreakdown, FlightTelemetry, Scenario } from './types';

export interface PilotProfile {
  name: string;
  country: string; // e.g., 'IN', 'US', 'UK', 'AE', 'JP', 'AU', 'DE', 'FR', 'GL'
  createdAt: number;
  totalFlights: number;
  totalLandings: number;
  bestScore: number;
  bestFpm: number | null;
  totalScoreSum: number;
}

export interface SavedPreferences {
  handling: HandlingMode;
  controlSide: 'left' | 'right';
  invertPitch: boolean;
  muted: boolean;
  touchHudOverride?: boolean;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  country: string;
  scenarioId: string;
  scenarioLabel: string;
  score: number;
  grade: string;
  touchdownFpm: number;
  handling: HandlingMode;
  timestamp: number;
  isUser: boolean;
}

const KEY_PROFILE = 'glideslope_profile_v1';
const KEY_LEADERBOARD = 'glideslope_leaderboard_v1';
const KEY_PREFS = 'glideslope_prefs_v1';

export const COUNTRY_OPTIONS: Array<{ code: string; flag: string; label: string }> = [
  { code: 'IN', flag: '🇮🇳', label: 'India' },
  { code: 'US', flag: '🇺🇸', label: 'USA' },
  { code: 'UK', flag: '🇬🇧', label: 'UK' },
  { code: 'AE', flag: '🇦🇪', label: 'UAE' },
  { code: 'JP', flag: '🇯🇵', label: 'Japan' },
  { code: 'AU', flag: '🇦🇺', label: 'Australia' },
  { code: 'DE', flag: '🇩🇪', label: 'Germany' },
  { code: 'FR', flag: '🇫🇷', label: 'France' },
  { code: 'SG', flag: '🇸🇬', label: 'Singapore' },
  { code: 'GL', flag: '🌍', label: 'Global' },
];

export function getFlagForCountry(code: string): string {
  return COUNTRY_OPTIONS.find((c) => c.code === code)?.flag ?? '🌍';
}

const BENCHMARK_SEED: LeaderboardEntry[] = [
  { id: 'seed-1', name: 'Capt. Vikram', country: 'IN', scenarioId: 'nag-bom-route', scenarioLabel: 'NAG → BOM', score: 948, grade: 'S+', touchdownFpm: 84, handling: 'realistic', timestamp: 1766700000000, isUser: false },
  { id: 'seed-2', name: 'SkyFox', country: 'US', scenarioId: 'pyg-20', scenarioLabel: 'PYG 20', score: 932, grade: 'S', touchdownFpm: 96, handling: 'arcade', timestamp: 1766701000000, isUser: false },
  { id: 'seed-3', name: 'ElenaAir', country: 'UK', scenarioId: 'bom-27', scenarioLabel: 'BOM 27', score: 904, grade: 'S', touchdownFpm: 112, handling: 'realistic', timestamp: 1766702000000, isUser: false },
  { id: 'seed-4', name: 'AaravJet', country: 'IN', scenarioId: 'pyg-20', scenarioLabel: 'PYG 20', score: 876, grade: 'S', touchdownFpm: 138, handling: 'arcade', timestamp: 1766703000000, isUser: false },
  { id: 'seed-5', name: 'Haruto_737', country: 'JP', scenarioId: 'atq-34', scenarioLabel: 'ATQ 34', score: 855, grade: 'A', touchdownFpm: 146, handling: 'realistic', timestamp: 1766704000000, isUser: false },
  { id: 'seed-6', name: 'DesertWing', country: 'AE', scenarioId: 'isb-28r', scenarioLabel: 'ISB 28R', score: 842, grade: 'A', touchdownFpm: 118, handling: 'arcade', timestamp: 1766705000000, isUser: false },
  { id: 'seed-7', name: 'RiyaFlies', country: 'IN', scenarioId: 'nag-bom-route', scenarioLabel: 'NAG → BOM', score: 818, grade: 'A', touchdownFpm: 158, handling: 'arcade', timestamp: 1766706000000, isUser: false },
];

function safeRead<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadPilotProfile(): PilotProfile | null {
  const p = safeRead<PilotProfile>(KEY_PROFILE);
  if (!p || !p.name?.trim()) return null;
  return p;
}

export function savePilotProfile(name: string, country: string): PilotProfile {
  const existing = loadPilotProfile();
  const cleanName = name.trim().slice(0, 18) || 'Pilot';
  const profile: PilotProfile = existing
    ? { ...existing, name: cleanName, country: country || existing.country || 'IN' }
    : {
        name: cleanName,
        country: country || 'IN',
        createdAt: Date.now(),
        totalFlights: 0,
        totalLandings: 0,
        bestScore: 0,
        bestFpm: null,
        totalScoreSum: 0,
      };
  safeWrite(KEY_PROFILE, profile);

  // Also update existing user entries on the leaderboard so name changes stay consistent
  if (existing && existing.name !== cleanName) {
    const board = loadLeaderboard();
    let changed = false;
    for (const e of board) {
      if (e.isUser) {
        e.name = cleanName;
        e.country = profile.country;
        changed = true;
      }
    }
    if (changed) safeWrite(KEY_LEADERBOARD, board);
  }

  return profile;
}

export function loadPreferences(): SavedPreferences {
  const prefs = safeRead<SavedPreferences>(KEY_PREFS);
  return {
    handling: prefs?.handling === 'realistic' ? 'realistic' : 'arcade',
    controlSide: prefs?.controlSide === 'right' ? 'right' : 'left',
    invertPitch: Boolean(prefs?.invertPitch),
    muted: Boolean(prefs?.muted),
    touchHudOverride: typeof prefs?.touchHudOverride === 'boolean' ? prefs.touchHudOverride : undefined,
  };
}

export function savePreferences(prefs: SavedPreferences): void {
  safeWrite(KEY_PREFS, prefs);
}

export function loadLeaderboard(): LeaderboardEntry[] {
  const saved = safeRead<LeaderboardEntry[]>(KEY_LEADERBOARD);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    safeWrite(KEY_LEADERBOARD, BENCHMARK_SEED);
    return [...BENCHMARK_SEED];
  }
  return saved.sort((a, b) => b.score - a.score || a.touchdownFpm - b.touchdownFpm);
}

export function recordFlightResult(
  profile: PilotProfile,
  sc: Scenario,
  telemetry: FlightTelemetry,
  score: ScoreBreakdown,
  handling: HandlingMode,
  crashed: boolean
): {
  profile: PilotProfile;
  entry: LeaderboardEntry | null;
  rank: number;
  isNewBest: boolean;
} {
  const updated: PilotProfile = {
    ...profile,
    totalFlights: profile.totalFlights + 1,
    totalLandings: crashed ? profile.totalLandings : profile.totalLandings + 1,
    bestScore: crashed ? profile.bestScore : Math.max(profile.bestScore, score.total),
    bestFpm:
      !crashed && telemetry.hasTouchedDown
        ? profile.bestFpm === null
          ? telemetry.touchdownFpm
          : Math.min(profile.bestFpm, telemetry.touchdownFpm)
        : profile.bestFpm,
    totalScoreSum: crashed ? profile.totalScoreSum : profile.totalScoreSum + score.total,
  };
  const isNewBest = !crashed && score.total > profile.bestScore;
  safeWrite(KEY_PROFILE, updated);

  if (crashed) {
    return { profile: updated, entry: null, rank: 0, isNewBest: false };
  }

  const entry: LeaderboardEntry = {
    id: `u-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: updated.name,
    country: updated.country,
    scenarioId: sc.id,
    scenarioLabel: sc.runwayLabel,
    score: score.total,
    grade: score.grade,
    touchdownFpm: telemetry.touchdownFpm,
    handling,
    timestamp: Date.now(),
    isUser: true,
  };

  const board = loadLeaderboard();
  board.push(entry);
  board.sort((a, b) => b.score - a.score || a.touchdownFpm - b.touchdownFpm);
  const trimmed = board.slice(0, 60); // Keep top 60 entries in browser cache
  safeWrite(KEY_LEADERBOARD, trimmed);

  const rank = trimmed.findIndex((e) => e.id === entry.id) + 1;
  return { profile: updated, entry, rank, isNewBest };
}

export function clearUserLeaderboard(): LeaderboardEntry[] {
  safeWrite(KEY_LEADERBOARD, BENCHMARK_SEED);
  return [...BENCHMARK_SEED];
}
