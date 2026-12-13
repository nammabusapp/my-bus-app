import dotenv from 'dotenv';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import { WebSocket, WebSocketServer } from 'ws';

// Load .env if present (so local/user-configured .env works cleanly)
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, override: true });
}

interface BusTiming {
  id: string;
  busNo: string;
  route: string;
  startPoint: string;
  endPoint: string;
  stops: string[];
  departureTime: string;
  arrivalTime: string;
  frequency?: string;
  status: 'On Time' | 'Delayed' | 'Scheduled';
}

type BusIncidentStatus =
  | 'Normal'
  | 'Delayed'
  | 'Punctured'
  | 'Breakdown'
  | 'Accident'
  | 'Road Block';

interface LiveBus {
  driverId: string;
  driverName: string;
  driverPhone?: string;
  busNo: string;
  startPoint: string;
  endPoint: string;
  routeStops: string[];
  departureTime?: string;
  reachingTime?: string;
  lat: number;
  lng: number;
  heading: number | null;
  speedKmh: number;
  lastMovingSpeedKmh?: number;
  accuracy?: number | null;
  directionText: string;
  busStatus: BusIncidentStatus;
  statusNote?: string;
  routeCoordinates?: [number, number][];
  updatedAt: number;
  lastRealGpsAt?: number;
  stoppedSince?: number;
  stoppedPlace?: string;
}

interface StoppedBusAlert {
  driverId: string;
  driverName: string;
  driverPhone: string;
  busNo: string;
  place: string;
  lat: number;
  lng: number;
  stoppedSince: number;
  stoppedMinutes: number;
  startPoint: string;
  endPoint: string;
  busStatus: BusIncidentStatus;
  statusNote?: string;
}

interface DriverPunctualityRecord {
  id: string;
  driverId: string;
  driverName: string;
  busNo: string;
  date: string;
  scheduledDeparture: string;
  actualDeparture: string;
  scheduledReaching: string;
  actualReaching?: string;
  delayMinutes: number;
  onTime: boolean;
  busStatus: BusIncidentStatus;
  updatedAt: number;
}

type DriverRegistrationStatus = 'pending' | 'approved' | 'rejected';

interface DriverAccount {
  driverId: string;
  name: string;
  busNo: string;
  phone: string;
  pin: string;
  licenseNumber: string;
  licenseImage: string;
  driverPhoto: string;
  status: DriverRegistrationStatus;
  createdAt: number;
  reviewedAt?: number | null;
}

type ProfileChangeField =
  | 'name'
  | 'busNo'
  | 'phone'
  | 'licenseNumber'
  | 'driverPhoto';

interface ProfileChangeItem {
  field: ProfileChangeField;
  label: string;
  oldValue: string;
  newValue: string;
}

interface AdminNotification {
  id: string;
  type: 'driver_profile_updated' | 'bus_tour_takeover';
  driverId: string;
  driverName: string;
  busNo: string;
  driverPhoto?: string;
  changes: ProfileChangeItem[];
  title?: string;
  message?: string;
  fromBusNo?: string;
  toBusNo?: string;
  route?: string;
  severity?: 'red' | 'info';
  createdAt: number;
  read: boolean;
}

interface DriverNotification {
  id: string;
  type: 'admin_stopped_sharing';
  driverId: string;
  busNo: string;
  title: string;
  message: string;
  route?: string;
  createdAt: number;
  read: boolean;
}

interface CompletedTour {
  id: string;
  driverId: string;
  busNo: string;
  startPoint: string;
  endPoint: string;
  routeStops: string[];
  departureTime?: string;
  reachingTime?: string;
  completedCount: number;
  lastCompletedAt: number;
}

interface DriverDailyMetricsRecord {
  id: string;
  driverId: string;
  driverName: string;
  busNo: string;
  date: string;
  loginCount: number;
  kmDriven: number;
  waitingMs: number;
  over5MinStopsCount: number;
  delayedCount: number;
  puncturedCount: number;
  accidentsCount: number;
  updatedAt: number;
}

interface PendingStopNotice {
  reason: string;
  stoppedAt: number;
}

interface ActiveDeviceSession {
  accountKey: string;
  sessionId: string;
  deviceId: string;
  tabId: string;
  createdAt: number;
  lastSeenAt: number;
}

interface StoreData {
  timings: BusTiming[];
  drivers: DriverAccount[];
  punctualityLogs: DriverPunctualityRecord[];
  completedTours: CompletedTour[];
  driverMetrics: DriverDailyMetricsRecord[];
  pendingStopNotices: Record<string, PendingStopNotice>;
  adminNotifications: AdminNotification[];
  driverNotifications: DriverNotification[];
  activeDriverSessions: Record<string, ActiveDeviceSession>;
  activeAdminSessions: Record<string, ActiveDeviceSession>;
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const VAPID_PATH = path.join(DATA_DIR, 'vapid.json');
const TOKEN_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update(process.cwd() + '_mybus_secret').digest('hex');

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@mybus.app').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@mybus.app';

interface VapidKeysConfig {
  publicKey: string;
  privateKey: string;
}

function loadOrCreateVapidKeys(): VapidKeysConfig {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(VAPID_PATH)) {
      const raw = JSON.parse(fs.readFileSync(VAPID_PATH, 'utf8')) as Partial<VapidKeysConfig>;
      if (
        typeof raw.publicKey === 'string' &&
        raw.publicKey &&
        typeof raw.privateKey === 'string' &&
        raw.privateKey
      ) {
        return { publicKey: raw.publicKey, privateKey: raw.privateKey };
      }
    }
    const generated = webpush.generateVAPIDKeys();
    fs.writeFileSync(VAPID_PATH, JSON.stringify(generated, null, 2), 'utf8');
    return generated;
  } catch {
    return webpush.generateVAPIDKeys();
  }
}

function sanitizePushSubscription(raw: unknown): webpush.PushSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  if (!endpoint || endpoint.length > 2048) return null;
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  const keys = obj.keys as Record<string, unknown> | undefined;
  if (!keys || typeof keys !== 'object') return null;
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  if (!p256dh || !auth || p256dh.length > 512 || auth.length > 256) return null;
  return {
    endpoint,
    keys: { p256dh, auth },
  };
}

// Optional Supabase Server Client
function createSafeSupabaseClient(
  rawUrl?: string,
  rawKey?: string
): SupabaseClient | null {
  const url = rawUrl?.trim();
  const key = rawKey?.trim();
  if (
    !url ||
    !key ||
    url.includes('your-project-ref') ||
    url.includes('MY_') ||
    key.includes('your-supabase') ||
    key.includes('MY_')
  ) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return createClient(url, key);
  } catch {
    return null;
  }
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

const supabase = createSafeSupabaseClient(supabaseUrl, supabaseKey);
const isSupabaseConfigured = supabase !== null;
let supabaseUnavailableUntil = 0;

function isSupabaseActiveNow(): boolean {
  return supabase !== null && Date.now() >= supabaseUnavailableUntil;
}

function isNetworkErrorMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('socket') ||
    lower.includes('aborted')
  );
}

function markSupabaseUnavailableIfNetworkError(errOrMsg: unknown): boolean {
  const msg =
    errOrMsg instanceof Error
      ? errOrMsg.message
      : typeof errOrMsg === 'object' &&
        errOrMsg !== null &&
        'message' in errOrMsg
      ? String((errOrMsg as { message: unknown }).message)
      : String(errOrMsg || '');
  if (isNetworkErrorMessage(msg)) {
    supabaseUnavailableUntil = Date.now() + 60_000;
    return true;
  }
  return false;
}

function normalizeDriverStatus(raw: unknown): DriverRegistrationStatus {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (
    normalized === 'approved' ||
    normalized === 'pending' ||
    normalized === 'rejected'
  ) {
    return normalized;
  }
  return 'pending';
}

function normalizeDriverAccount(d: Partial<DriverAccount>): DriverAccount {
  return {
    driverId: String(d.driverId || '').trim().toUpperCase(),
    name: String(d.name || '').trim(),
    busNo: String(d.busNo || '').trim().toUpperCase(),
    phone: String(d.phone || '').trim(),
    pin: String(d.pin || ''),
    licenseNumber: String(d.licenseNumber || '').trim(),
    licenseImage: typeof d.licenseImage === 'string' ? d.licenseImage : '',
    driverPhoto: typeof d.driverPhoto === 'string' ? d.driverPhoto : '',
    status: normalizeDriverStatus(d.status),
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
    reviewedAt: typeof d.reviewedAt === 'number' ? d.reviewedAt : null,
  };
}

function toPublicDriver(d: DriverAccount) {
  return {
    driverId: d.driverId,
    name: d.name,
    busNo: d.busNo,
    phone: d.phone || '',
    licenseNumber: d.licenseNumber,
    licenseImage: d.licenseImage,
    driverPhoto: d.driverPhoto || '',
    status: d.status,
    createdAt: d.createdAt,
    reviewedAt: d.reviewedAt ?? null,
  };
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPin(pin: string, stored: string): boolean {
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const actual = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }
  return pin === stored;
}

function sanitizeLicenseImage(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 1_500_000) return null;
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function sanitizeTimeHHMM(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = /^(\d{2}):(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return undefined;
  return `${match[1]}:${match[2]}`;
}

function parseTimeToMinutes(hhmm: string): number | null {
  const clean = sanitizeTimeHHMM(hhmm);
  if (!clean) return null;
  const [h, m] = clean.split(':').map(Number);
  return h * 60 + m;
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizePlaceKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\bb\.?\s*c\.?\s*road\b/gi, 'bantwal cross road')
    .replace(/\s+/g, ' ');
}

function normalizeBusKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

function getBusTimingSignature(
  t: Pick<
    BusTiming,
    | 'busNo'
    | 'startPoint'
    | 'endPoint'
    | 'stops'
    | 'departureTime'
    | 'arrivalTime'
  >
): string {
  const busKey = normalizeBusKey(String(t.busNo || ''));
  const startKey = normalizePlaceKey(String(t.startPoint || ''));
  const endKey = normalizePlaceKey(String(t.endPoint || ''));
  const stopsKey = (Array.isArray(t.stops) ? t.stops : [])
    .map((s) => normalizePlaceKey(String(s)))
    .filter(Boolean)
    .join('|');
  const depKey = String(t.departureTime || '--:--').trim() || '--:--';
  const arrKey = String(t.arrivalTime || '--:--').trim() || '--:--';
  return `${busKey}::${startKey}::${endKey}::${stopsKey}::${depKey}::${arrKey}`;
}

function deduplicateBusTimings(list: BusTiming[]): {
  unique: BusTiming[];
  droppedIds: string[];
} {
  const seen = new Map<string, number>();
  const unique: BusTiming[] = [];
  const droppedIds: string[] = [];

  for (const item of list) {
    const sig = getBusTimingSignature(item);
    const existingIdx = seen.get(sig);
    if (existingIdx === undefined) {
      seen.set(sig, unique.length);
      unique.push(item);
    } else if (
      unique[existingIdx].id.startsWith('bt-drv-') &&
      !item.id.startsWith('bt-drv-')
    ) {
      droppedIds.push(unique[existingIdx].id);
      unique[existingIdx] = item;
    } else {
      droppedIds.push(item.id);
    }
  }
  return { unique, droppedIds };
}

function loadStore(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial: StoreData = {
        timings: [],
        drivers: [],
        punctualityLogs: [],
        completedTours: [],
        driverMetrics: [],
        pendingStopNotices: {},
        adminNotifications: [],
        driverNotifications: [],
        activeDriverSessions: {},
        activeAdminSessions: {},
      };
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const rawTimings = Array.isArray(parsed.timings) ? parsed.timings : [];
    const { unique: timings } = deduplicateBusTimings(rawTimings);
    const drivers = Array.isArray(parsed.drivers)
      ? parsed.drivers.map((d) => normalizeDriverAccount(d))
      : [];
    const punctualityLogs = Array.isArray(parsed.punctualityLogs)
      ? parsed.punctualityLogs
      : [];
    const completedTours = Array.isArray(parsed.completedTours)
      ? parsed.completedTours
      : [];
    const driverMetrics = Array.isArray(parsed.driverMetrics)
      ? parsed.driverMetrics
      : [];
    const pendingStopNotices =
      parsed.pendingStopNotices &&
      typeof parsed.pendingStopNotices === 'object' &&
      !Array.isArray(parsed.pendingStopNotices)
        ? parsed.pendingStopNotices
        : {};
    const adminNotifications = Array.isArray(parsed.adminNotifications)
      ? parsed.adminNotifications
      : [];
    const driverNotifications = Array.isArray(parsed.driverNotifications)
      ? parsed.driverNotifications
      : [];
    const activeDriverSessions =
      parsed.activeDriverSessions &&
      typeof parsed.activeDriverSessions === 'object' &&
      !Array.isArray(parsed.activeDriverSessions)
        ? parsed.activeDriverSessions
        : {};
    const activeAdminSessions =
      parsed.activeAdminSessions &&
      typeof parsed.activeAdminSessions === 'object' &&
      !Array.isArray(parsed.activeAdminSessions)
        ? parsed.activeAdminSessions
        : {};
    return {
      timings,
      drivers,
      punctualityLogs,
      completedTours,
      driverMetrics,
      pendingStopNotices,
      adminNotifications,
      driverNotifications,
      activeDriverSessions,
      activeAdminSessions,
    };
  } catch {
    return {
      timings: [],
      drivers: [],
      punctualityLogs: [],
      completedTours: [],
      driverMetrics: [],
      pendingStopNotices: {},
      adminNotifications: [],
      driverNotifications: [],
      activeDriverSessions: {},
      activeAdminSessions: {},
    };
  }
}

function saveStore(store: StoreData) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

function signToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken<T extends Record<string, unknown>>(token: string): T | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', TOKEN_SECRET)
      .update(encoded)
      .digest('base64url');
    if (sig !== expectedSig) return null;
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function computeBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function bearingToCardinal(deg: number | null): string {
  if (deg === null || Number.isNaN(deg)) return 'Stationary';
  const dirs = ['North', 'North-East', 'East', 'South-East', 'South', 'South-West', 'West', 'North-West'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function syncTimingToSupabase(timing: BusTiming) {
  if (!supabase || !isSupabaseActiveNow()) return;
  try {
    const { error } = await supabase.from('bus_timings').upsert({
      id: timing.id,
      bus_no: timing.busNo,
      route: timing.route,
      start_point: timing.startPoint,
      end_point: timing.endPoint,
      stops: timing.stops,
      departure_time: timing.departureTime,
      arrival_time: timing.arrivalTime,
      frequency: timing.frequency,
      status: timing.status,
      updated_at: new Date().toISOString(),
    });
    if (error && !markSupabaseUnavailableIfNetworkError(error)) {
      console.warn('Supabase bus_timings upsert error:', error.message);
    }
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  }
}

const unsupportedSupabaseColumns: Record<string, Set<string>> = {
  drivers: new Set<string>(),
  live_buses: new Set<string>(),
  bus_timings: new Set<string>(),
};

function extractMissingSupabaseColumn(message: string): string | null {
  const patterns = [
    /Could not find the '([^']+)' column/i,
    /column "([^"]+)" of relation/i,
    /column '([^']+)'/i,
  ];
  for (const re of patterns) {
    const match = message.match(re);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

async function syncDriverToSupabase(driver: DriverAccount) {
  if (!supabase || !isSupabaseActiveNow()) return;
  try {
    const unsupported = unsupportedSupabaseColumns.drivers;
    const payload: Record<string, unknown> = {
      driver_id: driver.driverId,
      name: driver.name,
      bus_no: driver.busNo,
      phone: driver.phone || '',
      pin: driver.pin,
      license_number: driver.licenseNumber,
      license_image: driver.licenseImage,
      driver_photo: driver.driverPhoto || '',
      status: driver.status,
      reviewed_at: driver.reviewedAt
        ? new Date(driver.reviewedAt).toISOString()
        : null,
      created_at: new Date(driver.createdAt).toISOString(),
    };

    for (const col of unsupported) {
      delete payload[col];
    }

    const coreCols = new Set(['driver_id', 'name', 'bus_no', 'pin']);
    for (let attempt = 0; attempt < 8; attempt++) {
      const { error } = await supabase.from('drivers').upsert(payload);
      if (!error) return;
      if (markSupabaseUnavailableIfNetworkError(error)) return;

      const missingCol = extractMissingSupabaseColumn(error.message || '');
      if (missingCol && missingCol in payload && !coreCols.has(missingCol)) {
        unsupported.add(missingCol);
        delete payload[missingCol];
        continue;
      }

      if (error.message.toLowerCase().includes('column')) {
        const { error: fallbackError } = await supabase.from('drivers').upsert({
          driver_id: driver.driverId,
          name: driver.name,
          bus_no: driver.busNo,
          pin: driver.pin,
          license_number: driver.licenseNumber,
          license_image: driver.licenseImage,
          status: driver.status,
          reviewed_at: driver.reviewedAt
            ? new Date(driver.reviewedAt).toISOString()
            : null,
          created_at: new Date(driver.createdAt).toISOString(),
        });
        if (!fallbackError) return;
        if (!markSupabaseUnavailableIfNetworkError(fallbackError)) {
          console.warn(
            'Supabase legacy drivers upsert error:',
            fallbackError.message
          );
        }
        return;
      }

      console.warn('Supabase drivers upsert error:', error.message);
      return;
    }
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  }
}

async function deleteTimingInSupabase(id: string) {
  if (!supabase || !isSupabaseActiveNow()) return;
  try {
    const { error } = await supabase.from('bus_timings').delete().eq('id', id);
    if (error && !markSupabaseUnavailableIfNetworkError(error)) {
      console.warn('Supabase bus_timings delete error:', error.message);
    }
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  }
}

async function deleteDriverInSupabase(driverId: string) {
  if (!supabase || !isSupabaseActiveNow()) return;
  const trimmed = String(driverId || '').trim();
  const variants = Array.from(
    new Set([trimmed, trimmed.toUpperCase(), trimmed.toLowerCase()].filter(Boolean))
  );
  if (variants.length === 0) return;
  try {
    const { error: driverErr } = await supabase
      .from('drivers')
      .delete()
      .in('driver_id', variants);
    if (driverErr) {
      if (markSupabaseUnavailableIfNetworkError(driverErr)) return;
      console.warn('Supabase drivers delete error:', driverErr.message);
    }
    if (!isSupabaseActiveNow()) return;
    const { error: liveErr } = await supabase
      .from('live_buses')
      .delete()
      .in('driver_id', variants);
    if (liveErr && !markSupabaseUnavailableIfNetworkError(liveErr)) {
      console.warn('Supabase live_buses delete error:', liveErr.message);
    }
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  }
}

const LIVE_BUS_SUPABASE_MIN_INTERVAL_MS = 3500;
const liveBusSyncInFlight = new Set<string>();
const liveBusPendingLatest = new Map<string, LiveBus>();
const liveBusLastSyncedAt = new Map<string, number>();
const liveBusLastRouteSig = new Map<string, string>();
const liveBusSyncedOnce = new Set<string>();
const liveBusSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
const liveBusStoppedSet = new Set<string>();
let lastLiveBusTimeoutWarnAt = 0;

function compactRouteCoordinates(
  coords?: [number, number][],
  maxPoints = 100
): [number, number][] {
  if (!Array.isArray(coords) || coords.length === 0) return [];
  const valid: [number, number][] = [];
  for (const pt of coords) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === 'number' &&
      typeof pt[1] === 'number' &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
    ) {
      valid.push([
        Math.round(pt[0] * 100000) / 100000,
        Math.round(pt[1] * 100000) / 100000,
      ]);
    }
  }
  if (valid.length <= maxPoints) return valid;
  const sampled: [number, number][] = [valid[0]];
  const step = (valid.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    sampled.push(valid[Math.round(i * step)]);
  }
  sampled.push(valid[valid.length - 1]);
  return sampled;
}

function isStatementTimeoutError(msg?: string): boolean {
  if (!msg) return false;
  const lower = msg.toLowerCase();
  return (
    lower.includes('statement timeout') ||
    lower.includes('canceling statement')
  );
}

function normalizeLiveDriverKey(driverId: string): string {
  return String(driverId || '').trim().toUpperCase();
}

function getDriverIdVariants(driverId: string): string[] {
  const trimmed = String(driverId || '').trim();
  return Array.from(
    new Set([trimmed, trimmed.toUpperCase(), trimmed.toLowerCase()].filter(Boolean))
  );
}

function scheduleLiveBusSyncFlush(driverId: string, immediate: boolean) {
  if (
    liveBusStoppedSet.has(normalizeLiveDriverKey(driverId)) ||
    liveBusSyncInFlight.has(driverId)
  ) {
    return;
  }
  const existingTimer = liveBusSyncTimers.get(driverId);
  if (immediate && existingTimer) {
    clearTimeout(existingTimer);
    liveBusSyncTimers.delete(driverId);
  }
  if (liveBusSyncTimers.has(driverId)) {
    return;
  }

  const lastAt = liveBusLastSyncedAt.get(driverId) || 0;
  const elapsed = Date.now() - lastAt;
  const waitMs = immediate
    ? 0
    : Math.max(0, LIVE_BUS_SUPABASE_MIN_INTERVAL_MS - elapsed);

  if (waitMs === 0) {
    void flushLiveBusSync(driverId);
    return;
  }

  const timer = setTimeout(() => {
    liveBusSyncTimers.delete(driverId);
    void flushLiveBusSync(driverId);
  }, waitMs);
  liveBusSyncTimers.set(driverId, timer);
}

async function flushLiveBusSync(driverId: string): Promise<void> {
  if (
    !supabase ||
    !isSupabaseActiveNow() ||
    liveBusStoppedSet.has(normalizeLiveDriverKey(driverId)) ||
    liveBusSyncInFlight.has(driverId)
  ) {
    return;
  }

  const bus = liveBusPendingLatest.get(driverId);
  if (!bus) return;
  liveBusPendingLatest.delete(driverId);

  liveBusSyncInFlight.add(driverId);
  let hitTimeout = false;

  try {
    const compactedCoords = compactRouteCoordinates(bus.routeCoordinates);
    const firstPt = compactedCoords[0]?.join(',') || '';
    const lastPt =
      compactedCoords[compactedCoords.length - 1]?.join(',') || '';
    const routeSig = `${bus.driverName}|${bus.busNo}|${bus.startPoint}|${
      bus.endPoint
    }|${bus.routeStops.join(',')}|${compactedCoords.length}|${firstPt}|${lastPt}`;
    const canLeanUpdate =
      liveBusSyncedOnce.has(driverId) &&
      liveBusLastRouteSig.get(driverId) === routeSig;

    const scalarFields = {
      lat: bus.lat,
      lng: bus.lng,
      heading: bus.heading,
      speed_kmh: bus.speedKmh,
      direction_text: bus.directionText,
      bus_status: bus.busStatus,
      status_note: bus.statusNote || '',
      is_active: true,
      updated_at: new Date(bus.updatedAt).toISOString(),
    };

    if (canLeanUpdate) {
      const { data: updatedRows, error: updateErr } = await supabase
        .from('live_buses')
        .update(scalarFields)
        .eq('driver_id', bus.driverId)
        .select('driver_id');

      if (!updateErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
        return;
      }
      if (updateErr) {
        if (markSupabaseUnavailableIfNetworkError(updateErr)) return;
        if (isStatementTimeoutError(updateErr.message)) {
          hitTimeout = true;
          if (Date.now() - lastLiveBusTimeoutWarnAt > 30_000) {
            lastLiveBusTimeoutWarnAt = Date.now();
            console.warn(
              'Supabase live_buses update statement timeout; backing off sync interval.'
            );
          }
          return;
        }
      }
    }

    const { error } = await supabase.from('live_buses').upsert(
      {
        driver_id: bus.driverId,
        driver_name: bus.driverName,
        bus_no: bus.busNo,
        start_point: bus.startPoint,
        end_point: bus.endPoint,
        route_stops: bus.routeStops,
        route_coordinates: compactedCoords,
        ...scalarFields,
      },
      { onConflict: 'driver_id' }
    );

    if (!error) {
      liveBusSyncedOnce.add(driverId);
      liveBusLastRouteSig.set(driverId, routeSig);
      return;
    }

    if (markSupabaseUnavailableIfNetworkError(error)) return;
    if (isStatementTimeoutError(error.message)) {
      hitTimeout = true;
      // Fallback: try updating scalar telemetry only (without large jsonb/array rewrites)
      const { error: leanErr } = await supabase
        .from('live_buses')
        .update(scalarFields)
        .eq('driver_id', bus.driverId);
      if (!leanErr) {
        liveBusSyncedOnce.add(driverId);
        return;
      }
      if (Date.now() - lastLiveBusTimeoutWarnAt > 30_000) {
        lastLiveBusTimeoutWarnAt = Date.now();
        console.warn(
          'Supabase live_buses upsert error:',
          error.message
        );
      }
      return;
    }

    console.warn('Supabase live_buses upsert error:', error.message);
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  } finally {
    liveBusSyncInFlight.delete(driverId);
    liveBusLastSyncedAt.set(
      driverId,
      hitTimeout ? Date.now() + 4500 : Date.now()
    );
    const idNorm = normalizeLiveDriverKey(driverId);
    if (liveBusStoppedSet.has(idNorm) && supabase && isSupabaseActiveNow()) {
      const variants = getDriverIdVariants(driverId);
      if (variants.length > 0) {
        void supabase
          .from('live_buses')
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .in('driver_id', variants)
          .then(() => {}, () => {});
      }
    } else if (
      !liveBusStoppedSet.has(idNorm) &&
      liveBusPendingLatest.has(driverId)
    ) {
      scheduleLiveBusSyncFlush(driverId, false);
    }
  }
}

async function syncLiveBusToSupabase(bus: LiveBus, immediate = false) {
  if (!supabase || !isSupabaseActiveNow()) return;
  const driverId = bus.driverId;
  const idNorm = normalizeLiveDriverKey(driverId);
  liveBusStoppedSet.delete(driverId);
  liveBusStoppedSet.delete(idNorm);
  const prevPending = liveBusPendingLatest.get(driverId);
  const routeOrStatusChanged =
    !liveBusSyncedOnce.has(driverId) ||
    (prevPending &&
      (prevPending.busStatus !== bus.busStatus ||
        prevPending.startPoint !== bus.startPoint ||
        prevPending.endPoint !== bus.endPoint));
  liveBusPendingLatest.set(driverId, bus);
  scheduleLiveBusSyncFlush(driverId, immediate || Boolean(routeOrStatusChanged));
}

async function stopLiveBusInSupabase(driverId: string) {
  const idNorm = normalizeLiveDriverKey(driverId);
  liveBusStoppedSet.add(driverId);
  if (idNorm) liveBusStoppedSet.add(idNorm);

  for (const key of Array.from(liveBusPendingLatest.keys())) {
    if (normalizeLiveDriverKey(key) === idNorm) {
      liveBusPendingLatest.delete(key);
    }
  }
  for (const key of Array.from(liveBusSyncedOnce.values())) {
    if (normalizeLiveDriverKey(key) === idNorm) {
      liveBusSyncedOnce.delete(key);
      liveBusLastRouteSig.delete(key);
    }
  }
  for (const [key, timer] of Array.from(liveBusSyncTimers.entries())) {
    if (normalizeLiveDriverKey(key) === idNorm) {
      clearTimeout(timer);
      liveBusSyncTimers.delete(key);
    }
  }

  if (!supabase || !isSupabaseActiveNow()) return;
  const variants = getDriverIdVariants(driverId);
  if (variants.length === 0) return;

  try {
    const { error } = await supabase
      .from('live_buses')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .in('driver_id', variants);
    if (error && !markSupabaseUnavailableIfNetworkError(error)) {
      console.warn('Supabase live_buses stop error:', error.message);
    }
  } catch (err) {
    markSupabaseUnavailableIfNetworkError(err);
  }
}

async function bootstrap() {
  const store = loadStore();
  const liveBuses = new Map<string, LiveBus>();
  let vapidKeys = loadOrCreateVapidKeys();
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, vapidKeys.publicKey, vapidKeys.privateKey);
  } catch (err) {
    console.warn('Invalid VAPID env configuration, generating fresh keys:', err);
    vapidKeys = webpush.generateVAPIDKeys();
    webpush.setVapidDetails('mailto:admin@mybus.app', vapidKeys.publicKey, vapidKeys.privateKey);
  }

  interface StopPushAlertRecord {
    key: string;
    sessionId: string;
    driverId: string;
    busNo: string;
    stopLabel: string;
    stopLat: number;
    stopLng: number;
    thresholdKm: number;
    subscription: webpush.PushSubscription | null;
    notified: boolean;
    createdAt: number;
    lastNotifiedAt?: number;
  }
  const stopAlerts = new Map<string, StopPushAlertRecord>();

  let supabaseTablesReady = false;
  let supabaseStatusMessage: string | null = null;

  // Load initial timings & live buses from Supabase if configured & reachable
  if (supabase && isSupabaseActiveNow()) {
    try {
      const { data, error: timingsError } = await supabase
        .from('bus_timings')
        .select('*');
      if (timingsError) {
        supabaseStatusMessage = timingsError.message;
        if (markSupabaseUnavailableIfNetworkError(timingsError)) {
          supabaseStatusMessage = 'Local store active (Supabase unreachable)';
        } else {
          console.warn('Supabase bus_timings check:', timingsError.message);
        }
      } else {
        supabaseTablesReady = true;
        if (data && data.length > 0) {
          const loadedTimings: BusTiming[] = data.map((row) => ({
            id: row.id,
            busNo: row.bus_no,
            route: row.route,
            startPoint: row.start_point,
            endPoint: row.end_point,
            stops: row.stops || [],
            departureTime: row.departure_time,
            arrivalTime: row.arrival_time,
            frequency: row.frequency,
            status: row.status,
          }));
          const { unique, droppedIds } = deduplicateBusTimings(loadedTimings);
          store.timings = unique;
          saveStore(store);
          for (const dupId of droppedIds) {
            void deleteTimingInSupabase(dupId);
          }
        } else if (store.timings.length > 0) {
          for (const timing of store.timings) {
            await syncTimingToSupabase(timing);
          }
        }
      }

      if (isSupabaseActiveNow()) {
        const { data: driverRows, error: driversError } = await supabase
          .from('drivers')
          .select('*');
        if (driversError) {
          markSupabaseUnavailableIfNetworkError(driversError);
        } else if (driverRows) {
          if (driverRows.length > 0) {
            const previousLocalMap = new Map(
              store.drivers.map((drv) => [drv.driverId.toUpperCase(), drv])
            );
            store.drivers = driverRows.map((d) => {
              const idNorm = String(d.driver_id || '').trim().toUpperCase();
              const existingLocal = previousLocalMap.get(idNorm);
              const resolvedStatus =
                d.status !== undefined && d.status !== null
                  ? normalizeDriverStatus(d.status)
                  : existingLocal
                  ? existingLocal.status
                  : 'pending';
              return normalizeDriverAccount({
                driverId: idNorm,
                name: d.name,
                busNo: d.bus_no,
                phone: d.phone ?? existingLocal?.phone ?? '',
                pin: d.pin,
                licenseNumber: d.license_number ?? existingLocal?.licenseNumber ?? '',
                licenseImage: d.license_image ?? existingLocal?.licenseImage ?? '',
                driverPhoto: d.driver_photo ?? existingLocal?.driverPhoto ?? '',
                status: resolvedStatus,
                createdAt: d.created_at
                  ? new Date(String(d.created_at)).getTime()
                  : existingLocal?.createdAt ?? Date.now(),
                reviewedAt: d.reviewed_at
                  ? new Date(String(d.reviewed_at)).getTime()
                  : existingLocal?.reviewedAt ?? null,
              });
            });
            saveStore(store);
          } else {
            for (const drv of store.drivers) {
              await syncDriverToSupabase(drv);
            }
          }
        }
      }

      if (isSupabaseActiveNow()) {
        const { data: activeBuses, error: liveError } = await supabase
          .from('live_buses')
          .select('*')
          .eq('is_active', true);
        if (liveError) {
          supabaseTablesReady = false;
          supabaseStatusMessage = liveError.message;
          markSupabaseUnavailableIfNetworkError(liveError);
        } else if (activeBuses) {
          for (const b of activeBuses) {
            const updatedAtMs = b.updated_at
              ? new Date(b.updated_at).getTime()
              : Date.now();
            const isFresh = Date.now() - updatedAtMs < 12000;
            liveBuses.set(b.driver_id, {
              driverId: b.driver_id,
              driverName: b.driver_name,
              busNo: b.bus_no,
              startPoint: b.start_point,
              endPoint: b.end_point,
              routeStops: b.route_stops || [],
              lat: b.lat,
              lng: b.lng,
              heading: b.heading,
              speedKmh: isFresh ? Number(b.speed_kmh || 0) : 0,
              directionText: b.direction_text || 'Active GPS signal',
              busStatus: (b.bus_status as BusIncidentStatus) || 'Normal',
              statusNote: b.status_note || '',
              routeCoordinates: Array.isArray(b.route_coordinates)
                ? b.route_coordinates
                : [],
              updatedAt: updatedAtMs,
            });
          }
        }
      }
    } catch (err) {
      supabaseStatusMessage =
        err instanceof Error ? err.message : 'Supabase connection error';
      if (!markSupabaseUnavailableIfNetworkError(err)) {
        console.warn('Supabase bootstrap fallback to local store:', err);
      }
    }
  }

  const app = express();
  app.use(express.json({ limit: '4mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const pathname = new URL(
        req.url || '/',
        `http://${req.headers.host || 'localhost'}`
      ).pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  interface ClientMeta {
    ws: WebSocket;
    role: 'user' | 'driver' | 'admin';
    sessionId: string;
    driverId?: string;
    authenticatedDriverId?: string;
    authenticatedAdmin?: boolean;
    authenticatedAdminEmail?: string;
    sessionTokenId?: string;
    deviceId?: string;
    tabId?: string;
  }

  const clients = new Set<ClientMeta>();

  const SESSION_IDLE_TTL_MS = 10 * 60 * 1000;

  function hasLiveWsForSession(sessionTokenId: string): boolean {
    if (!sessionTokenId) return false;
    for (const c of clients) {
      if (
        c.ws.readyState === WebSocket.OPEN &&
        c.sessionTokenId === sessionTokenId
      ) {
        return true;
      }
    }
    return false;
  }

  function isSessionActive(session: ActiveDeviceSession | undefined): boolean {
    if (!session) return false;
    if (hasLiveWsForSession(session.sessionId)) return true;
    return Date.now() - session.lastSeenAt < SESSION_IDLE_TTL_MS;
  }

  function checkSingleDeviceSession(
    sessionsMap: Record<string, ActiveDeviceSession>,
    accountKey: string,
    reqDeviceId: string,
    reqTabId: string
  ): { allowed: true } | { allowed: false; reason: 'another_device' | 'another_tab' } {
    const existing = sessionsMap[accountKey];
    if (!existing) return { allowed: true };
    if (!isSessionActive(existing)) {
      delete sessionsMap[accountKey];
      saveStore(store);
      return { allowed: true };
    }
    if (existing.deviceId !== reqDeviceId) {
      return { allowed: false, reason: 'another_device' };
    }
    if (
      reqTabId &&
      existing.tabId &&
      existing.tabId !== reqTabId &&
      hasLiveWsForSession(existing.sessionId)
    ) {
      return { allowed: false, reason: 'another_tab' };
    }
    return { allowed: true };
  }

  function invalidateSocketsForSession(
    sessionTokenId: string,
    role: 'driver' | 'admin'
  ) {
    if (!sessionTokenId) return;
    for (const c of clients) {
      if (c.sessionTokenId === sessionTokenId) {
        c.sessionTokenId = undefined;
        if (role === 'driver') {
          c.authenticatedDriverId = undefined;
          c.driverId = undefined;
        } else {
          c.authenticatedAdmin = false;
          c.authenticatedAdminEmail = undefined;
        }
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(JSON.stringify({ type: 'auth:invalid', role }));
        }
      }
    }
  }

  async function refreshDriverFromDatabase(
    driverId: string
  ): Promise<DriverAccount | undefined> {
    const idNorm = driverId.trim().toUpperCase();
    const localMatch = store.drivers.find(
      (d) => d.driverId.toUpperCase() === idNorm
    );
    if (!supabase || !isSupabaseActiveNow()) return localMatch;
    try {
      const { data, error } = await supabase
        .from('drivers')
        .select('*')
        .eq('driver_id', idNorm)
        .maybeSingle();
      if (error) {
        markSupabaseUnavailableIfNetworkError(error);
        return localMatch;
      }
      if (!data) {
        return localMatch;
      }
      const hydrated = normalizeDriverAccount({
        driverId: data.driver_id,
        name: data.name,
        busNo: data.bus_no,
        phone: data.phone ?? localMatch?.phone ?? '',
        pin: data.pin,
        licenseNumber: data.license_number ?? localMatch?.licenseNumber ?? '',
        licenseImage: data.license_image ?? localMatch?.licenseImage ?? '',
        driverPhoto: data.driver_photo ?? localMatch?.driverPhoto ?? '',
        status:
          data.status !== undefined && data.status !== null
            ? normalizeDriverStatus(data.status)
            : localMatch?.status ?? 'pending',
        createdAt: data.created_at
          ? new Date(String(data.created_at)).getTime()
          : localMatch?.createdAt ?? Date.now(),
        reviewedAt: data.reviewed_at
          ? new Date(String(data.reviewed_at)).getTime()
          : localMatch?.reviewedAt ?? null,
      });
      const idx = store.drivers.findIndex(
        (d) => d.driverId.toUpperCase() === idNorm
      );
      if (idx === -1) {
        store.drivers.push(hydrated);
      } else {
        store.drivers[idx] = hydrated;
      }
      saveStore(store);
      return hydrated;
    } catch (err) {
      markSupabaseUnavailableIfNetworkError(err);
      return localMatch;
    }
  }

  function isApprovedDriver(driverId: string): boolean {
    const idNorm = driverId.trim().toUpperCase();
    const found = store.drivers.find(
      (d) => d.driverId.toUpperCase() === idNorm
    );
    return found !== undefined && found.status === 'approved';
  }

  function getStats() {
    const userSessions = new Set<string>();
    const driverSessions = new Set<string>();
    const adminSessions = new Set<string>();

    for (const c of clients) {
      if (c.ws.readyState !== WebSocket.OPEN) continue;
      if (c.role === 'user') userSessions.add(c.sessionId);
      else if (c.role === 'driver') driverSessions.add(c.sessionId);
      else if (c.role === 'admin') adminSessions.add(c.sessionId);
    }

    return {
      activeUsers: userSessions.size,
      activeDrivers: driverSessions.size,
      activeAdmins: adminSessions.size,
      totalConnections: userSessions.size + driverSessions.size + adminSessions.size,
      liveBusCount: liveBuses.size,
      timingCount: store.timings.length,
      pendingDriverCount: store.drivers.filter((d) => d.status === 'pending').length,
      registeredDriverCount: store.drivers.length,
    };
  }

  function broadcast(payload: unknown) {
    const raw = JSON.stringify(payload);
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }

  function broadcastStats() {
    broadcast({ type: 'stats:update', stats: getStats() });
  }

  function normalizeIncidentStatus(raw: unknown): BusIncidentStatus {
    const valid: BusIncidentStatus[] = [
      'Normal',
      'Delayed',
      'Punctured',
      'Breakdown',
      'Accident',
      'Road Block',
    ];
    return valid.includes(raw as BusIncidentStatus)
      ? (raw as BusIncidentStatus)
      : 'Normal';
  }

  function recordLivePunctualityLog(bus: LiveBus) {
    const today = formatDateKey(new Date());
    const matchedTiming = store.timings.find(
      (t) => t.busNo.trim().toUpperCase() === bus.busNo.trim().toUpperCase()
    );
    const scheduledDeparture =
      sanitizeTimeHHMM(bus.departureTime) ||
      sanitizeTimeHHMM(matchedTiming?.departureTime) ||
      '';
    const scheduledReaching =
      sanitizeTimeHHMM(bus.reachingTime) ||
      sanitizeTimeHHMM(matchedTiming?.arrivalTime) ||
      '';

    if (!scheduledDeparture) {
      return;
    }

    const nowDate = new Date();
    const actualHHMM = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
      nowDate.getMinutes()
    ).padStart(2, '0')}`;

    const schedMins = parseTimeToMinutes(scheduledDeparture);
    const actualMins = parseTimeToMinutes(actualHHMM);
    let delayMinutes = 0;
    if (schedMins !== null && actualMins !== null) {
      const diff = actualMins - schedMins;
      if (diff > 0 && diff <= 120) {
        delayMinutes = diff;
      }
    }
    if (bus.busStatus === 'Delayed' && delayMinutes < 8) {
      delayMinutes = 8;
    } else if (
      bus.busStatus !== 'Normal' &&
      bus.busStatus !== 'Delayed' &&
      delayMinutes < 15
    ) {
      delayMinutes = 15;
    }

    const onTime = bus.busStatus === 'Normal' && delayMinutes <= 5;
    const recordId = `pl-${bus.driverId}-${today}-live`;
    const existingIdx = store.punctualityLogs.findIndex(
      (r) => r.id === recordId
    );
    const schedArrMins = scheduledReaching
      ? parseTimeToMinutes(scheduledReaching)
      : null;
    const actualReaching =
      schedArrMins !== null
        ? formatMinutesToHHMM(schedArrMins + delayMinutes)
        : scheduledReaching;

    const record: DriverPunctualityRecord = {
      id: recordId,
      driverId: bus.driverId,
      driverName: bus.driverName,
      busNo: bus.busNo,
      date: today,
      scheduledDeparture,
      actualDeparture:
        existingIdx >= 0
          ? store.punctualityLogs[existingIdx].actualDeparture
          : actualHHMM,
      scheduledReaching,
      actualReaching,
      delayMinutes,
      onTime,
      busStatus: bus.busStatus,
      updatedAt: Date.now(),
    };

    if (existingIdx >= 0) {
      store.punctualityLogs[existingIdx] = record;
    } else {
      store.punctualityLogs.push(record);
    }
    if (store.punctualityLogs.length > 2500) {
      store.punctualityLogs = store.punctualityLogs.slice(-2500);
    }
    saveStore(store);
  }

  let lastMetricsSaveAt = 0;

  function getOrCreateTodayDriverMetrics(
    driverId: string,
    driverName: string,
    busNo: string
  ): DriverDailyMetricsRecord {
    const idNorm = driverId.trim().toUpperCase();
    const today = formatDateKey(new Date());
    const key = `${idNorm}:${today}`;
    let rec = store.driverMetrics.find((m) => m.id === key);
    if (!rec) {
      rec = {
        id: key,
        driverId: idNorm,
        driverName,
        busNo,
        date: today,
        loginCount: 0,
        kmDriven: 0,
        waitingMs: 0,
        over5MinStopsCount: 0,
        delayedCount: 0,
        puncturedCount: 0,
        accidentsCount: 0,
        updatedAt: Date.now(),
      };
      store.driverMetrics.push(rec);
      if (store.driverMetrics.length > 3000) {
        store.driverMetrics = store.driverMetrics
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 3000);
      }
    } else {
      if (driverName) rec.driverName = driverName;
      if (busNo) rec.busNo = busNo;
    }
    return rec;
  }

  function recordDriverLoginMetric(drv: DriverAccount) {
    const rec = getOrCreateTodayDriverMetrics(drv.driverId, drv.name, drv.busNo);
    rec.loginCount += 1;
    rec.updatedAt = Date.now();
    saveStore(store);
  }

  function recordDriverIncidentTransition(
    driverId: string,
    driverName: string,
    busNo: string,
    prevStatus: BusIncidentStatus | undefined,
    nextStatus: BusIncidentStatus
  ): boolean {
    if (prevStatus === nextStatus) return false;
    if (
      nextStatus !== 'Delayed' &&
      nextStatus !== 'Punctured' &&
      nextStatus !== 'Accident'
    ) {
      return false;
    }
    const rec = getOrCreateTodayDriverMetrics(driverId, driverName, busNo);
    if (nextStatus === 'Delayed') rec.delayedCount += 1;
    else if (nextStatus === 'Punctured') rec.puncturedCount += 1;
    else if (nextStatus === 'Accident') rec.accidentsCount += 1;
    rec.updatedAt = Date.now();
    return true;
  }

  const STOPPED_ALERT_THRESHOLD_MS = 5 * 60 * 1000;
  const adminStoppedLocks = new Map<string, number>();
  const stationaryAnchors = new Map<
    string,
    {
      lat: number;
      lng: number;
      stoppedSince: number;
      place?: string;
      lastGeocodeAt?: number;
      countedOver5Min?: boolean;
      lastWaitTickAt?: number;
    }
  >();
  const geocodePlaceCache = new Map<string, string>();
  let lastBroadcastStoppedKey = '';

  async function resolvePlaceNameServer(lat: number, lng: number): Promise<string> {
    if (lat < 6.4 || lat > 37.6 || lng < 68.0 || lng > 97.5) {
      return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = geocodePlaceCache.get(cacheKey);
    if (cached) return cached;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lng)}`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'MyBusTransitTracker/1.0',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = (await res.json()) as {
          address?: Record<string, string>;
          display_name?: string;
        };
        const addr = data.address || {};
        if (
          addr.country_code &&
          String(addr.country_code).toLowerCase() !== 'in'
        ) {
          return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        }
        const parts = [
          addr.neighbourhood ||
            addr.suburb ||
            addr.road ||
            addr.village ||
            addr.hamlet,
          addr.city || addr.town || addr.county || addr.state_district,
        ].filter(Boolean);
        const resolved =
          parts.length > 0
            ? parts.join(', ')
            : data.display_name?.split(',').slice(0, 2).join(',').trim() ||
              cacheKey;
        geocodePlaceCache.set(cacheKey, resolved);
        return resolved;
      }
    } catch {
      // Fallback to coordinate label
    }
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }

  function advancePositionAlongHeading(
    lat: number,
    lng: number,
    headingDeg: number,
    distanceMeters: number
  ): { lat: number; lng: number } {
    const R = 6371000;
    const brng = (headingDeg * Math.PI) / 180;
    const phi1 = (lat * Math.PI) / 180;
    const lambda1 = (lng * Math.PI) / 180;
    const delta = distanceMeters / R;
    const phi2 = Math.asin(
      Math.sin(phi1) * Math.cos(delta) +
        Math.cos(phi1) * Math.sin(delta) * Math.cos(brng)
    );
    const lambda2 =
      lambda1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(delta) * Math.cos(phi1),
        Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2)
      );
    return {
      lat: (phi2 * 180) / Math.PI,
      lng: (((lambda2 * 180) / Math.PI + 540) % 360) - 180,
    };
  }

  function advanceAlongRoutePolyline(
    lat: number,
    lng: number,
    routeCoords: [number, number][] | undefined,
    fallbackHeading: number | null,
    distanceMeters: number
  ): { lat: number; lng: number; heading: number | null } {
    if (routeCoords && routeCoords.length >= 2) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < routeCoords.length; i++) {
        const d = haversineMeters(lat, lng, routeCoords[i][0], routeCoords[i][1]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestDist <= 350 && bestIdx < routeCoords.length - 1) {
        let curLat = lat;
        let curLng = lng;
        let remaining = distanceMeters;
        let idx = bestIdx;
        let lastSegHeading = computeBearing(
          routeCoords[idx][0],
          routeCoords[idx][1],
          routeCoords[idx + 1][0],
          routeCoords[idx + 1][1]
        );
        while (remaining > 0 && idx < routeCoords.length - 1) {
          const nextPt = routeCoords[idx + 1];
          const segDist = haversineMeters(curLat, curLng, nextPt[0], nextPt[1]);
          lastSegHeading = computeBearing(curLat, curLng, nextPt[0], nextPt[1]);
          if (segDist <= 0.5) {
            curLat = nextPt[0];
            curLng = nextPt[1];
            idx += 1;
            continue;
          }
          if (remaining < segDist) {
            const ratio = remaining / segDist;
            return {
              lat: curLat + (nextPt[0] - curLat) * ratio,
              lng: curLng + (nextPt[1] - curLng) * ratio,
              heading: lastSegHeading,
            };
          }
          remaining -= segDist;
          curLat = nextPt[0];
          curLng = nextPt[1];
          idx += 1;
        }
        return { lat: curLat, lng: curLng, heading: lastSegHeading };
      }
    }
    if (fallbackHeading !== null && !Number.isNaN(fallbackHeading)) {
      const next = advancePositionAlongHeading(
        lat,
        lng,
        fallbackHeading,
        distanceMeters
      );
      return { ...next, heading: fallbackHeading };
    }
    return { lat, lng, heading: fallbackHeading };
  }

  function getActiveStoppedAlerts(): StoppedBusAlert[] {
    const now = Date.now();
    const alerts: StoppedBusAlert[] = [];
    for (const bus of liveBuses.values()) {
      const anchor = stationaryAnchors.get(bus.driverId);
      if (!anchor) continue;
      // Only flag genuinely stopped buses (speed < 4 km/h)
      if (bus.speedKmh >= 4) continue;
      const stoppedMs = now - anchor.stoppedSince;
      if (stoppedMs < STOPPED_ALERT_THRESHOLD_MS) continue;
      const driverRec = store.drivers.find(
        (d) => d.driverId.toUpperCase() === bus.driverId.toUpperCase()
      );
      alerts.push({
        driverId: bus.driverId,
        driverName: bus.driverName,
        driverPhone: driverRec?.phone || bus.driverPhone || '',
        busNo: bus.busNo,
        place:
          anchor.place ||
          bus.stoppedPlace ||
          `${bus.lat.toFixed(4)}, ${bus.lng.toFixed(4)}`,
        lat: bus.lat,
        lng: bus.lng,
        stoppedSince: anchor.stoppedSince,
        stoppedMinutes: Math.max(5, Math.floor(stoppedMs / 60000)),
        startPoint: bus.startPoint,
        endPoint: bus.endPoint,
        busStatus: bus.busStatus,
        statusNote: bus.statusNote,
      });
    }
    return alerts.sort((a, b) => b.stoppedMinutes - a.stoppedMinutes);
  }

  function broadcastStoppedAlertsToAdmins(force = false) {
    const alerts = getActiveStoppedAlerts();
    const key = alerts
      .map(
        (a) => `${a.driverId}:${a.stoppedMinutes}:${a.place}:${a.busStatus}`
      )
      .join('|');
    if (!force && key === lastBroadcastStoppedKey) return;
    lastBroadcastStoppedKey = key;
    const payload = JSON.stringify({ type: 'admin:stopped_alerts', alerts });
    for (const c of clients) {
      if (
        c.ws.readyState === WebSocket.OPEN &&
        c.role === 'admin' &&
        c.authenticatedAdmin
      ) {
        c.ws.send(payload);
      }
    }
  }

  function broadcastAdminNotifications() {
    const payload = JSON.stringify({
      type: 'admin:notifications',
      notifications: store.adminNotifications,
    });
    for (const c of clients) {
      if (
        c.ws.readyState === WebSocket.OPEN &&
        c.role === 'admin' &&
        c.authenticatedAdmin
      ) {
        c.ws.send(payload);
      }
    }
  }

  function getNotificationsForDriver(driverId: string): DriverNotification[] {
    const idNorm = driverId.trim().toUpperCase();
    return store.driverNotifications.filter(
      (n) => n.driverId.toUpperCase() === idNorm
    );
  }

  function broadcastDriverNotifications(driverId: string) {
    const idNorm = driverId.trim().toUpperCase();
    const payload = JSON.stringify({
      type: 'driver:notifications',
      notifications: getNotificationsForDriver(idNorm),
    });
    for (const c of clients) {
      if (
        c.ws.readyState === WebSocket.OPEN &&
        c.role === 'driver' &&
        c.authenticatedDriverId === idNorm
      ) {
        c.ws.send(payload);
      }
    }
  }

  function upsertLiveBusLocation(input: {
    driverId: string;
    driverName: string;
    busNo: string;
    startPoint: string;
    endPoint: string;
    routeStops: string[];
    departureTime?: string;
    reachingTime?: string;
    lat: number;
    lng: number;
    heading: number | null;
    speedMs?: number | null;
    accuracy?: number | null;
    busStatus?: BusIncidentStatus;
    statusNote?: string;
    routeCoordinates?: [number, number][];
  }): LiveBus {
    const prev = liveBuses.get(input.driverId);
    const now = Date.now();
    const driverAccount = store.drivers.find(
      (d) => d.driverId.toUpperCase() === input.driverId.toUpperCase()
    );

    const accuracyMeters =
      typeof input.accuracy === 'number' &&
      Number.isFinite(input.accuracy) &&
      input.accuracy > 0
        ? input.accuracy
        : null;

    // Filter severe coarse Wi-Fi/IP jumps if a high-accuracy GPS fix arrived very recently
    let resolvedLat = input.lat;
    let resolvedLng = input.lng;
    if (
      prev &&
      accuracyMeters !== null &&
      accuracyMeters > 180 &&
      prev.accuracy !== null &&
      prev.accuracy !== undefined &&
      prev.accuracy <= 50 &&
      now - (prev.lastRealGpsAt ?? prev.updatedAt) < 20000
    ) {
      resolvedLat = prev.lat;
      resolvedLng = prev.lng;
    }

    let resolvedHeading =
      typeof input.heading === 'number' && !Number.isNaN(input.heading)
        ? input.heading
        : null;

    const hasExplicitSpeed =
      typeof input.speedMs === 'number' &&
      Number.isFinite(input.speedMs) &&
      input.speedMs >= 0;

    let resolvedSpeedKmh = 0;
    if (hasExplicitSpeed) {
      const kmh = input.speedMs! * 3.6;
      resolvedSpeedKmh = kmh < 1.5 ? 0 : Math.min(110, Math.round(kmh));
    }

    if (prev) {
      const lastRealTs = prev.lastRealGpsAt ?? prev.updatedAt;
      const movedMeters = haversineMeters(
        prev.lat,
        prev.lng,
        resolvedLat,
        resolvedLng
      );
      const dtSec = (now - lastRealTs) / 1000;
      const minMoveThreshold = Math.max(10, (accuracyMeters ?? 15) * 0.45);
      const accuracyAcceptable = accuracyMeters === null || accuracyMeters <= 65;

      if (movedMeters > minMoveThreshold && accuracyAcceptable) {
        if (resolvedHeading === null) {
          resolvedHeading = computeBearing(
            prev.lat,
            prev.lng,
            resolvedLat,
            resolvedLng
          );
        }
        if (!hasExplicitSpeed && dtSec >= 1.5) {
          const estimatedKmh = Math.round((movedMeters / dtSec) * 3.6);
          if (estimatedKmh >= 2 && estimatedKmh <= 105) {
            resolvedSpeedKmh = estimatedKmh;
          }
        }
      } else if (resolvedHeading === null) {
        resolvedHeading = prev.heading;
      }
    }

    const lastMovingSpeedKmh =
      resolvedSpeedKmh >= 4
        ? resolvedSpeedKmh
        : prev?.lastMovingSpeedKmh ?? 0;

    // Stationary anchor tracking for > 5 min stopped-bus alerts
    const prevAnchor = stationaryAnchors.get(input.driverId);
    const distFromAnchor = prevAnchor
      ? haversineMeters(prevAnchor.lat, prevAnchor.lng, resolvedLat, resolvedLng)
      : 0;
    let activeAnchor = prevAnchor;
    if (!activeAnchor || resolvedSpeedKmh >= 5 || distFromAnchor >= 45) {
      activeAnchor = {
        lat: resolvedLat,
        lng: resolvedLng,
        stoppedSince: now,
        countedOver5Min: false,
        lastWaitTickAt: now,
      };
      stationaryAnchors.set(input.driverId, activeAnchor);
    } else {
      activeAnchor.lastWaitTickAt = now;
    }

    const cardinal = bearingToCardinal(resolvedHeading);
    const destSuffix = input.endPoint ? ` toward ${input.endPoint}` : '';
    const directionText =
      resolvedSpeedKmh === 0
        ? input.endPoint
          ? `Stationary · Toward ${input.endPoint}`
          : 'Stationary'
        : resolvedHeading !== null
        ? `Moving ${cardinal} (${Math.round(resolvedHeading)}°)${destSuffix}`
        : input.endPoint
        ? `En route toward ${input.endPoint}`
        : 'Active GPS signal';

    const resolvedStatus = input.busStatus
      ? normalizeIncidentStatus(input.busStatus)
      : prev?.busStatus || 'Normal';
    const resolvedNote =
      input.statusNote !== undefined ? input.statusNote : prev?.statusNote || '';
    const resolvedCoords =
      Array.isArray(input.routeCoordinates) && input.routeCoordinates.length > 0
        ? input.routeCoordinates
        : prev?.routeCoordinates || [];
    const resolvedDepTime =
      sanitizeTimeHHMM(input.departureTime) ?? prev?.departureTime;
    const resolvedReachTime =
      sanitizeTimeHHMM(input.reachingTime) ?? prev?.reachingTime;

    // Accumulate real operational metrics (KM driven, waiting time, >5min stops, incidents)
    let metricsMustSaveNow = false;
    let metricsDirty = false;
    const metricsRec = getOrCreateTodayDriverMetrics(
      input.driverId,
      input.driverName,
      input.busNo
    );

    if (prev) {
      const gpsAccuracyOk =
        (accuracyMeters === null || accuracyMeters <= 65) &&
        (prev.accuracy === undefined || prev.accuracy === null || prev.accuracy <= 65);
      if (gpsAccuracyOk) {
        const movedMeters = haversineMeters(prev.lat, prev.lng, resolvedLat, resolvedLng);
        const dtSec = (now - prev.updatedAt) / 1000;
        const minMove = Math.max(12, (accuracyMeters ?? 15) * 0.5);
        if (movedMeters >= minMove && dtSec >= 1) {
          const impliedKmh = (movedMeters / dtSec) * 3.6;
          if (impliedKmh <= 120) {
            metricsRec.kmDriven =
              Math.round((metricsRec.kmDriven + movedMeters / 1000) * 1000) / 1000;
            metricsRec.updatedAt = now;
            metricsDirty = true;
          }
        }
      }
      if (resolvedSpeedKmh < 4) {
        const waitDeltaMs = Math.min(120_000, Math.max(0, now - prev.updatedAt));
        if (waitDeltaMs > 0) {
          metricsRec.waitingMs += waitDeltaMs;
          metricsRec.updatedAt = now;
          metricsDirty = true;
        }
      }
    }

    if (
      resolvedSpeedKmh < 4 &&
      now - activeAnchor.stoppedSince >= STOPPED_ALERT_THRESHOLD_MS &&
      !activeAnchor.countedOver5Min
    ) {
      activeAnchor.countedOver5Min = true;
      metricsRec.over5MinStopsCount += 1;
      metricsRec.updatedAt = now;
      metricsDirty = true;
      metricsMustSaveNow = true;
    }

    if (
      recordDriverIncidentTransition(
        input.driverId,
        input.driverName,
        input.busNo,
        prev?.busStatus,
        resolvedStatus
      )
    ) {
      metricsDirty = true;
      metricsMustSaveNow = true;
    }

    if (metricsMustSaveNow || (metricsDirty && now - lastMetricsSaveAt >= 12_000)) {
      lastMetricsSaveAt = now;
      saveStore(store);
    }

    const updated: LiveBus = {
      driverId: input.driverId,
      driverName: input.driverName,
      driverPhone: driverAccount?.phone || prev?.driverPhone || '',
      busNo: input.busNo,
      startPoint: input.startPoint,
      endPoint: input.endPoint,
      routeStops: input.routeStops,
      departureTime: resolvedDepTime,
      reachingTime: resolvedReachTime,
      lat: resolvedLat,
      lng: resolvedLng,
      heading: resolvedHeading,
      speedKmh: resolvedSpeedKmh,
      lastMovingSpeedKmh,
      accuracy: accuracyMeters,
      directionText,
      busStatus: resolvedStatus,
      statusNote: resolvedNote,
      routeCoordinates: resolvedCoords,
      updatedAt: now,
      lastRealGpsAt: now,
      stoppedSince: activeAnchor.stoppedSince,
      stoppedPlace: activeAnchor.place,
    };

    liveBuses.set(input.driverId, updated);
    ensureBusTimingForDriverTour({
      busNo: updated.busNo,
      startPoint: updated.startPoint,
      endPoint: updated.endPoint,
      routeStops: updated.routeStops,
      departureTime: updated.departureTime,
      arrivalTime: updated.reachingTime,
      busStatus: updated.busStatus,
    });
    if (
      !prev ||
      prev.busStatus !== updated.busStatus ||
      prev.departureTime !== updated.departureTime ||
      prev.reachingTime !== updated.reachingTime
    ) {
      recordLivePunctualityLog(updated);
    }
    const immediateSync =
      !prev ||
      prev.busStatus !== updated.busStatus ||
      prev.startPoint !== updated.startPoint ||
      prev.endPoint !== updated.endPoint ||
      prev.routeStops.length !== updated.routeStops.length;
    void syncLiveBusToSupabase(updated, immediateSync);
    broadcast({ type: 'bus:update', bus: updated });
    broadcastStats();
    broadcastStoppedAlertsToAdmins();
    void evaluateStopAlertsForBus(updated);
    return updated;
  }

  function ensureBusTimingForDriverTour(params: {
    busNo: string;
    startPoint: string;
    endPoint: string;
    routeStops: string[];
    departureTime?: string;
    arrivalTime?: string;
    busStatus?: BusIncidentStatus;
  }): { created: boolean; timing?: BusTiming } {
    const busNo = params.busNo.trim();
    const startPoint = params.startPoint.trim();
    const endPoint = params.endPoint.trim();
    if (!busNo || !startPoint || !endPoint) {
      return { created: false };
    }

    const busKey = normalizeBusKey(busNo);
    const startKey = normalizePlaceKey(startPoint);
    const endKey = normalizePlaceKey(endPoint);
    const cleanStops = (params.routeStops || [])
      .map((s) => s.trim())
      .filter(Boolean);
    const depTime = sanitizeTimeHHMM(params.departureTime) || '--:--';
    const arrTime = sanitizeTimeHHMM(params.arrivalTime) || '--:--';
    const mappedStatus: BusTiming['status'] =
      params.busStatus === 'Delayed' || params.busStatus === 'Breakdown'
        ? 'Delayed'
        : 'On Time';

    const candidateSig = getBusTimingSignature({
      busNo,
      startPoint,
      endPoint,
      stops: cleanStops,
      departureTime: depTime,
      arrivalTime: arrTime,
    });

    const exactMatch = store.timings.find(
      (t) => getBusTimingSignature(t) === candidateSig
    );
    if (exactMatch) {
      if (exactMatch.id.startsWith('bt-drv-') && exactMatch.status !== mappedStatus) {
        const updatedTiming: BusTiming = {
          ...exactMatch,
          status: mappedStatus,
        };
        const idx = store.timings.indexOf(exactMatch);
        store.timings[idx] = updatedTiming;
        saveStore(store);
        void syncTimingToSupabase(updatedTiming);
        broadcast({ type: 'timings:updated', timings: store.timings });
        return { created: false, timing: updatedTiming };
      }
      return { created: false, timing: exactMatch };
    }

    const existingIdx = store.timings.findIndex(
      (t) =>
        normalizeBusKey(t.busNo) === busKey &&
        normalizePlaceKey(t.startPoint) === startKey &&
        normalizePlaceKey(t.endPoint) === endKey
    );

    if (existingIdx >= 0) {
      const existing = store.timings[existingIdx];
      // Never duplicate or overwrite Admin-provided timings.
      // Only refine auto-created driver timings in place when stops/times are updated.
      if (existing.id.startsWith('bt-drv-')) {
        const nextStops = cleanStops.length > 0 ? cleanStops : existing.stops;
        const nextDep = depTime !== '--:--' ? depTime : existing.departureTime;
        const nextArr = arrTime !== '--:--' ? arrTime : existing.arrivalTime;
        const stopsChanged = nextStops.join('|') !== existing.stops.join('|');
        const changed =
          stopsChanged ||
          nextDep !== existing.departureTime ||
          nextArr !== existing.arrivalTime ||
          mappedStatus !== existing.status;

        if (changed) {
          const updatedTiming: BusTiming = {
            ...existing,
            stops: nextStops,
            departureTime: nextDep,
            arrivalTime: nextArr,
            status: mappedStatus,
          };
          store.timings[existingIdx] = updatedTiming;
          const { unique, droppedIds } = deduplicateBusTimings(store.timings);
          store.timings = unique;
          saveStore(store);
          for (const dupId of droppedIds) {
            void deleteTimingInSupabase(dupId);
          }
          if (!droppedIds.includes(updatedTiming.id)) {
            void syncTimingToSupabase(updatedTiming);
          }
          broadcast({ type: 'timings:updated', timings: store.timings });
          return { created: false, timing: updatedTiming };
        }
      }
      return { created: false, timing: existing };
    }

    const createdTiming: BusTiming = {
      id: `bt-drv-${crypto.randomBytes(4).toString('hex')}`,
      busNo,
      route: `${startPoint} — ${endPoint}`,
      startPoint,
      endPoint,
      stops: cleanStops,
      departureTime: depTime,
      arrivalTime: arrTime,
      frequency: '',
      status: mappedStatus,
    };
    store.timings.push(createdTiming);
    saveStore(store);
    void syncTimingToSupabase(createdTiming);
    broadcast({ type: 'timings:updated', timings: store.timings });
    broadcastStats();
    return { created: true, timing: createdTiming };
  }

  function handleTourTakeoverIfNeeded(params: {
    driverId: string;
    driverName: string;
    driverBusNo: string;
    driverPhoto?: string;
    startPoint: string;
    endPoint: string;
    takenOverTimingId?: unknown;
    takenOverBusNo?: unknown;
  }) {
    const timingId =
      typeof params.takenOverTimingId === 'string'
        ? params.takenOverTimingId.trim()
        : '';
    if (!timingId) return;

    const idx = store.timings.findIndex((t) => t.id === timingId);
    if (idx === -1) return;

    const target = store.timings[idx];
    const oldBusNo = String(
      target.busNo ||
        (typeof params.takenOverBusNo === 'string' ? params.takenOverBusNo : '')
    ).trim();
    const newBusNo = String(params.driverBusNo || '').trim();
    if (!oldBusNo || !newBusNo) return;
    if (normalizeBusKey(oldBusNo) === normalizeBusKey(newBusNo)) return;
    if (
      normalizePlaceKey(target.startPoint) !== normalizePlaceKey(params.startPoint) ||
      normalizePlaceKey(target.endPoint) !== normalizePlaceKey(params.endPoint)
    ) {
      return;
    }

    const updatedTiming: BusTiming = {
      ...target,
      busNo: newBusNo,
    };
    store.timings[idx] = updatedTiming;
    const { unique, droppedIds } = deduplicateBusTimings(store.timings);
    store.timings = unique;
    for (const dupId of droppedIds) {
      if (dupId !== updatedTiming.id) {
        void deleteTimingInSupabase(dupId);
      }
    }
    void syncTimingToSupabase(updatedTiming);

    const driverAccount = store.drivers.find(
      (d) => d.driverId.toUpperCase() === params.driverId.toUpperCase()
    );
    const notif: AdminNotification = {
      id: `adm-notif-${crypto.randomBytes(6).toString('hex')}`,
      type: 'bus_tour_takeover',
      driverId: params.driverId,
      driverName: params.driverName,
      busNo: newBusNo,
      driverPhoto: params.driverPhoto || driverAccount?.driverPhoto || '',
      changes: [
        {
          field: 'busNo',
          label: 'Tour Bus Updated',
          oldValue: oldBusNo,
          newValue: newBusNo,
        },
      ],
      title: `Bus No. ${newBusNo} started tour of Bus No. ${oldBusNo}`,
      message: `Bus No. ${newBusNo} started tour of Bus No. ${oldBusNo} (${params.startPoint} → ${params.endPoint}). Bus timings updated.`,
      fromBusNo: oldBusNo,
      toBusNo: newBusNo,
      route: `${params.startPoint} → ${params.endPoint}`,
      severity: 'red',
      createdAt: Date.now(),
      read: false,
    };
    store.adminNotifications.unshift(notif);
    if (store.adminNotifications.length > 200) {
      store.adminNotifications = store.adminNotifications.slice(0, 200);
    }

    saveStore(store);
    broadcast({ type: 'timings:updated', timings: store.timings });
    broadcastAdminNotifications();
    broadcastStats();
  }

  const roadDistanceAlertCache = new Map<
    string,
    { distanceKm: number; durationMinutes: number; cachedAt: number }
  >();

  async function resolveRoadDistanceForAlert(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number,
    speedKmh: number
  ): Promise<{ distanceKm: number; etaMinutes: number }> {
    const straightKm =
      Math.round((haversineMeters(fromLat, fromLng, toLat, toLng) / 1000) * 10) /
      10;
    const effectiveSpeed = speedKmh > 6 ? Math.min(speedKmh, 95) : 28;
    const fallbackEta =
      straightKm <= 0.08
        ? 0
        : Math.max(1, Math.round((straightKm / effectiveSpeed) * 60));

    const cacheKey = `${fromLat.toFixed(4)},${fromLng.toFixed(4)}->${toLat.toFixed(
      4
    )},${toLng.toFixed(4)}`;
    const now = Date.now();
    const cached = roadDistanceAlertCache.get(cacheKey);
    if (cached && now - cached.cachedAt < 8000) {
      return {
        distanceKm: cached.distanceKm,
        etaMinutes: cached.durationMinutes,
      };
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const coordsParam = `${fromLng},${fromLat};${toLng},${toLat}`;
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=false`,
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = (await res.json()) as {
          routes?: Array<{ distance?: number; duration?: number }>;
        };
        const route = data?.routes?.[0];
        if (route && typeof route.distance === 'number') {
          const roadKm = Math.round((route.distance / 1000) * 10) / 10;
          const roadEta =
            typeof route.duration === 'number'
              ? roadKm <= 0.08
                ? 0
                : Math.max(1, Math.round(route.duration / 60))
              : roadKm <= 0.08
              ? 0
              : Math.max(1, Math.round((roadKm / effectiveSpeed) * 60));
          roadDistanceAlertCache.set(cacheKey, {
            distanceKm: roadKm,
            durationMinutes: roadEta,
            cachedAt: now,
          });
          if (roadDistanceAlertCache.size > 500) {
            roadDistanceAlertCache.clear();
          }
          return { distanceKm: roadKm, etaMinutes: roadEta };
        }
      }
    } catch {
      // Fallback to straight-line distance when OSRM is unreachable
    }

    return { distanceKm: straightKm, etaMinutes: fallbackEta };
  }

  async function evaluateStopAlertsForBus(bus: LiveBus) {
    for (const alert of stopAlerts.values()) {
      if (alert.driverId !== bus.driverId) continue;

      const straightKm =
        haversineMeters(bus.lat, bus.lng, alert.stopLat, alert.stopLng) / 1000;

      // Only query OSRM road distance once straight-line distance is reasonably close
      if (!alert.notified && straightKm > alert.thresholdKm * 1.4 + 0.5) {
        continue;
      }

      const { distanceKm, etaMinutes } = await resolveRoadDistanceForAlert(
        bus.lat,
        bus.lng,
        alert.stopLat,
        alert.stopLng,
        bus.speedKmh
      );

      if (alert.notified) {
        if (distanceKm > alert.thresholdKm * 1.5) {
          alert.notified = false;
        }
        continue;
      }

      if (distanceKm <= alert.thresholdKm) {
        alert.notified = true;
        alert.lastNotifiedAt = Date.now();

        const distLabel = `${distanceKm.toFixed(1)} km`;
        const title = `Bus ${bus.busNo} approaching ${alert.stopLabel}`;
        const body =
          etaMinutes === 0
            ? `Arriving now (${distLabel} away)`
            : `${distLabel} away (~${etaMinutes} min ETA)`;
        const tag = `mybus-approach-${bus.driverId}-${alert.stopLabel}`;

        const approachingPayload = {
          driverId: bus.driverId,
          busNo: bus.busNo,
          stopLabel: alert.stopLabel,
          stopLat: alert.stopLat,
          stopLng: alert.stopLng,
          distanceKm,
          etaMinutes,
          triggeredAt: Date.now(),
        };

        for (const c of clients) {
          if (
            c.ws.readyState === WebSocket.OPEN &&
            c.sessionId === alert.sessionId
          ) {
            c.ws.send(
              JSON.stringify({
                type: 'bus:approaching',
                alert: approachingPayload,
                title,
                body,
                tag,
              })
            );
          }
        }

        if (alert.subscription) {
          try {
            await webpush.sendNotification(
              alert.subscription,
              JSON.stringify({
                title,
                body,
                tag,
                driverId: bus.driverId,
                busNo: bus.busNo,
                stopLabel: alert.stopLabel,
                stopLat: alert.stopLat,
                stopLng: alert.stopLng,
                distanceKm,
                etaMinutes,
                url: `/?track=${encodeURIComponent(bus.driverId)}`,
              })
            );
          } catch (err) {
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              alert.subscription = null;
            }
          }
        }
      }
    }
  }

  function recordCompletedTourFromLiveBus(bus: LiveBus) {
    const startPoint = bus.startPoint.trim();
    const endPoint = bus.endPoint.trim();
    if (!startPoint || !endPoint) return;

    const cleanStops = (bus.routeStops || [])
      .map((s) => s.trim())
      .filter(Boolean);
    const busNo = bus.busNo.trim().toUpperCase();
    const driverId = bus.driverId.trim().toUpperCase();
    const depTime = sanitizeTimeHHMM(bus.departureTime);
    const reachTime = sanitizeTimeHHMM(bus.reachingTime);

    const buildSig = (
      bNo: string,
      sPt: string,
      ePt: string,
      stops: string[]
    ) =>
      [
        bNo.trim().toUpperCase(),
        normalizePlaceKey(sPt),
        normalizePlaceKey(ePt),
        ...stops.map((s) => normalizePlaceKey(s)),
      ].join('|');

    const incomingSig = buildSig(busNo, startPoint, endPoint, cleanStops);
    const now = Date.now();
    const existingIdx = store.completedTours.findIndex(
      (t) =>
        t.driverId.toUpperCase() === driverId &&
        buildSig(t.busNo, t.startPoint, t.endPoint, t.routeStops) ===
          incomingSig
    );

    if (existingIdx >= 0) {
      const prev = store.completedTours[existingIdx];
      store.completedTours[existingIdx] = {
        ...prev,
        startPoint,
        endPoint,
        routeStops: cleanStops,
        departureTime: depTime ?? prev.departureTime,
        reachingTime: reachTime ?? prev.reachingTime,
        completedCount: (prev.completedCount || 1) + 1,
        lastCompletedAt: now,
      };
    } else {
      store.completedTours.push({
        id: `tour-${crypto.randomBytes(4).toString('hex')}`,
        driverId,
        busNo,
        startPoint,
        endPoint,
        routeStops: cleanStops,
        departureTime: depTime,
        reachingTime: reachTime,
        completedCount: 1,
        lastCompletedAt: now,
      });
    }

    if (store.completedTours.length > 500) {
      store.completedTours = store.completedTours
        .sort((a, b) => b.lastCompletedAt - a.lastCompletedAt)
        .slice(0, 500);
    }
    saveStore(store);

    for (const c of clients) {
      if (
        c.ws.readyState === WebSocket.OPEN &&
        c.role === 'driver' &&
        (c.driverId?.toUpperCase() === driverId ||
          c.authenticatedDriverId?.toUpperCase() === driverId)
      ) {
        c.ws.send(JSON.stringify({ type: 'tours:updated', driverId }));
      }
    }
  }

  async function removeLiveBus(
    driverId: string,
    forcedByAdmin = false,
    recordTour = true
  ): Promise<boolean> {
    const idNorm = driverId.trim().toUpperCase();
    let liveKey = liveBuses.has(idNorm) ? idNorm : driverId;
    if (!liveBuses.has(liveKey)) {
      for (const k of liveBuses.keys()) {
        if (k.trim().toUpperCase() === idNorm) {
          liveKey = k;
          break;
        }
      }
    }
    const activeBus = liveBuses.get(liveKey);
    const existed = liveBuses.delete(liveKey);
    stationaryAnchors.delete(liveKey);
    stationaryAnchors.delete(idNorm);
    for (const alert of stopAlerts.values()) {
      if (alert.driverId.trim().toUpperCase() === idNorm) {
        alert.notified = false;
      }
    }
    if (existed && recordTour && activeBus) {
      recordCompletedTourFromLiveBus(activeBus);
    }
    broadcast({ type: 'bus:removed', driverId: liveKey || idNorm });
    broadcastStats();
    broadcastStoppedAlertsToAdmins(true);
    await stopLiveBusInSupabase(liveKey || idNorm);
    if (forcedByAdmin) {
      const stopReason = 'Your live location sharing was stopped by an administrator.';
      adminStoppedLocks.set(idNorm, Date.now());

      const driverRec = store.drivers.find(
        (d) => d.driverId.toUpperCase() === idNorm
      );
      if (driverRec && existed) {
        const driverNotif: DriverNotification = {
          id: `dnotif-${crypto.randomBytes(5).toString('hex')}`,
          type: 'admin_stopped_sharing',
          driverId: idNorm,
          busNo: activeBus?.busNo || driverRec.busNo || '',
          title: 'Live Location Stopped by Admin',
          message: stopReason,
          route: activeBus
            ? `${activeBus.startPoint} → ${activeBus.endPoint}`
            : undefined,
          createdAt: Date.now(),
          read: false,
        };
        store.driverNotifications.unshift(driverNotif);
        if (store.driverNotifications.length > 300) {
          store.driverNotifications = store.driverNotifications.slice(0, 300);
        }
        saveStore(store);
        broadcastDriverNotifications(idNorm);
      }

      for (const c of clients) {
        if (
          c.ws.readyState === WebSocket.OPEN &&
          c.role === 'driver' &&
          (c.driverId?.trim().toUpperCase() === idNorm ||
            c.authenticatedDriverId?.trim().toUpperCase() === idNorm)
        ) {
          c.ws.send(
            JSON.stringify({
              type: 'driver:force_stopped',
              driverId: idNorm,
              reason: stopReason,
            })
          );
        }
      }
    } else {
      if (store.pendingStopNotices[idNorm]) {
        delete store.pendingStopNotices[idNorm];
        saveStore(store);
      }
    }
    return existed;
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const roleParam = url.searchParams.get('role');
    const role: ClientMeta['role'] =
      roleParam === 'driver' || roleParam === 'admin' ? roleParam : 'user';
    const sessionId =
      url.searchParams.get('sessionId') || crypto.randomUUID();
    const driverId = url.searchParams.get('driverId') || undefined;
    const wsTokenParam = url.searchParams.get('token') || '';
    const decodedDriverToken =
      role === 'driver' && wsTokenParam
        ? verifyToken<{
            role?: string;
            driverId?: string;
            sessionId?: string;
            deviceId?: string;
          }>(wsTokenParam)
        : null;
    const candidateDriverId =
      decodedDriverToken &&
      decodedDriverToken.role === 'driver' &&
      decodedDriverToken.driverId &&
      decodedDriverToken.sessionId &&
      isApprovedDriver(decodedDriverToken.driverId)
        ? decodedDriverToken.driverId.trim().toUpperCase()
        : undefined;
    const activeDriverSess = candidateDriverId
      ? store.activeDriverSessions[candidateDriverId]
      : undefined;
    const authenticatedDriverId =
      candidateDriverId &&
      activeDriverSess &&
      decodedDriverToken?.sessionId === activeDriverSess.sessionId &&
      isSessionActive(activeDriverSess)
        ? candidateDriverId
        : undefined;

    const decodedAdminToken =
      role === 'admin' && wsTokenParam
        ? verifyToken<{
            role?: string;
            email?: string;
            sessionId?: string;
            deviceId?: string;
          }>(wsTokenParam)
        : null;
    const candidateAdminEmail =
      decodedAdminToken &&
      decodedAdminToken.role === 'admin' &&
      decodedAdminToken.email &&
      decodedAdminToken.sessionId
        ? decodedAdminToken.email.trim().toLowerCase()
        : undefined;
    const activeAdminSess = candidateAdminEmail
      ? store.activeAdminSessions[candidateAdminEmail]
      : undefined;
    const authenticatedAdmin = Boolean(
      candidateAdminEmail &&
        activeAdminSess &&
        decodedAdminToken?.sessionId === activeAdminSess.sessionId &&
        isSessionActive(activeAdminSess)
    );

    const sessionTokenId = authenticatedDriverId
      ? activeDriverSess?.sessionId
      : authenticatedAdmin
      ? activeAdminSess?.sessionId
      : undefined;

    if (authenticatedDriverId && activeDriverSess) {
      activeDriverSess.lastSeenAt = Date.now();
    }
    if (authenticatedAdmin && activeAdminSess) {
      activeAdminSess.lastSeenAt = Date.now();
    }

    const meta: ClientMeta = {
      ws,
      role,
      sessionId,
      driverId,
      authenticatedDriverId,
      authenticatedAdmin,
      authenticatedAdminEmail: authenticatedAdmin ? candidateAdminEmail : undefined,
      sessionTokenId,
      deviceId: authenticatedDriverId
        ? activeDriverSess?.deviceId
        : authenticatedAdmin
        ? activeAdminSess?.deviceId
        : undefined,
      tabId: authenticatedDriverId
        ? activeDriverSess?.tabId
        : authenticatedAdmin
        ? activeAdminSess?.tabId
        : undefined,
    };
    clients.add(meta);

    if (
      (role === 'driver' && wsTokenParam && !authenticatedDriverId) ||
      (role === 'admin' && wsTokenParam && !authenticatedAdmin)
    ) {
      ws.send(JSON.stringify({ type: 'auth:invalid', role }));
    }

    let adminStopNotice: string | undefined;
    if (role === 'driver' && authenticatedDriverId) {
      const pendingNotice = store.pendingStopNotices[authenticatedDriverId];
      if (pendingNotice) {
        adminStopNotice = pendingNotice.reason;
        delete store.pendingStopNotices[authenticatedDriverId];
        saveStore(store);
      }
    }

    ws.send(
      JSON.stringify({
        type: 'init',
        timings: store.timings,
        liveBuses: Array.from(liveBuses.values()),
        stats: getStats(),
        stoppedAlerts:
          role === 'admin' && authenticatedAdmin
            ? getActiveStoppedAlerts()
            : undefined,
        adminNotifications:
          role === 'admin' && authenticatedAdmin
            ? store.adminNotifications
            : undefined,
        driverNotifications:
          role === 'driver' && authenticatedDriverId
            ? getNotificationsForDriver(authenticatedDriverId)
            : undefined,
        adminStopNotice,
      })
    );
    broadcastStats();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (meta.authenticatedDriverId) {
          const activeSess =
            store.activeDriverSessions[meta.authenticatedDriverId];
          if (
            !activeSess ||
            activeSess.sessionId !== meta.sessionTokenId ||
            !isSessionActive(activeSess)
          ) {
            meta.authenticatedDriverId = undefined;
            meta.sessionTokenId = undefined;
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'auth:invalid', role: 'driver' }));
            }
            return;
          }
          activeSess.lastSeenAt = Date.now();
        }
        if (msg.type === 'driver:register_socket' && msg.driverId) {
          const reqId = String(msg.driverId).trim().toUpperCase();
          if (meta.authenticatedDriverId === reqId && isApprovedDriver(reqId)) {
            meta.driverId = reqId;
          }
          return;
        }
        if (msg.type === 'driver:location' && msg.payload) {
          const p = msg.payload;
          const reqId = String(p.driverId || '').trim().toUpperCase();
          const cleanStart = String(p.startPoint || '').trim();
          const cleanEnd = String(p.endPoint || '').trim();
          if (
            typeof p.lat === 'number' &&
            typeof p.lng === 'number' &&
            reqId &&
            p.busNo &&
            cleanStart &&
            cleanEnd &&
            meta.authenticatedDriverId === reqId &&
            isApprovedDriver(reqId)
          ) {
            meta.driverId = reqId;
            if (p.explicitStart === true) {
              adminStoppedLocks.delete(reqId);
            } else if (adminStoppedLocks.has(reqId)) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'driver:force_stopped',
                    driverId: reqId,
                    reason:
                      'Your live location sharing was stopped by an administrator.',
                  })
                );
              }
              return;
            }
            handleTourTakeoverIfNeeded({
              driverId: reqId,
              driverName: String(p.driverName || 'Driver'),
              driverBusNo: String(p.busNo),
              startPoint: cleanStart,
              endPoint: cleanEnd,
              takenOverTimingId: p.takenOverTimingId,
              takenOverBusNo: p.takenOverBusNo,
            });
            upsertLiveBusLocation({
              driverId: reqId,
              driverName: String(p.driverName || 'Driver'),
              busNo: String(p.busNo),
              startPoint: cleanStart,
              endPoint: cleanEnd,
              routeStops: Array.isArray(p.routeStops)
                ? p.routeStops.map(String).filter(Boolean)
                : [],
              departureTime: sanitizeTimeHHMM(p.departureTime),
              reachingTime: sanitizeTimeHHMM(p.reachingTime),
              lat: p.lat,
              lng: p.lng,
              heading: typeof p.heading === 'number' ? p.heading : null,
              speedMs: typeof p.speedMs === 'number' ? p.speedMs : null,
              accuracy: typeof p.accuracy === 'number' ? p.accuracy : null,
              busStatus: p.busStatus ? normalizeIncidentStatus(p.busStatus) : undefined,
              statusNote: typeof p.statusNote === 'string' ? p.statusNote : undefined,
              routeCoordinates: Array.isArray(p.routeCoordinates)
                ? p.routeCoordinates
                : undefined,
            });
          }
          return;
        }
        if (msg.type === 'driver:status' && msg.payload) {
          const p = msg.payload;
          const reqId = String(p.driverId || '').trim().toUpperCase();
          const existing =
            reqId &&
            meta.authenticatedDriverId === reqId &&
            isApprovedDriver(reqId)
              ? liveBuses.get(reqId)
              : undefined;
          if (existing) {
            const nextStatus = p.busStatus
              ? normalizeIncidentStatus(p.busStatus)
              : existing.busStatus;
            const updated: LiveBus = {
              ...existing,
              busStatus: nextStatus,
              statusNote:
                typeof p.statusNote === 'string'
                  ? p.statusNote
                  : existing.statusNote,
              departureTime:
                sanitizeTimeHHMM(p.departureTime) ?? existing.departureTime,
              reachingTime:
                sanitizeTimeHHMM(p.reachingTime) ?? existing.reachingTime,
              updatedAt: Date.now(),
            };
            if (
              recordDriverIncidentTransition(
                updated.driverId,
                updated.driverName,
                updated.busNo,
                existing.busStatus,
                nextStatus
              )
            ) {
              saveStore(store);
            }
            liveBuses.set(existing.driverId, updated);
            ensureBusTimingForDriverTour({
              busNo: updated.busNo,
              startPoint: updated.startPoint,
              endPoint: updated.endPoint,
              routeStops: updated.routeStops,
              departureTime: updated.departureTime,
              arrivalTime: updated.reachingTime,
              busStatus: updated.busStatus,
            });
            recordLivePunctualityLog(updated);
            void syncLiveBusToSupabase(updated, true);
            broadcast({ type: 'bus:update', bus: updated });
          }
          return;
        }
        if (msg.type === 'driver:stop' && msg.driverId) {
          const reqId = String(msg.driverId).trim().toUpperCase();
          if (meta.authenticatedDriverId === reqId) {
            adminStoppedLocks.delete(reqId);
            void removeLiveBus(reqId, false);
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      clients.delete(meta);
      if (meta.authenticatedDriverId && meta.sessionTokenId) {
        const activeSess =
          store.activeDriverSessions[meta.authenticatedDriverId];
        if (activeSess && activeSess.sessionId === meta.sessionTokenId) {
          activeSess.lastSeenAt = Date.now();
          saveStore(store);
        }
      }
      if (
        meta.authenticatedAdmin &&
        meta.authenticatedAdminEmail &&
        meta.sessionTokenId
      ) {
        const activeSess =
          store.activeAdminSessions[meta.authenticatedAdminEmail];
        if (activeSess && activeSess.sessionId === meta.sessionTokenId) {
          activeSess.lastSeenAt = Date.now();
          saveStore(store);
        }
      }
      broadcastStats();
    });
  });

  // --- API Endpoints ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseConfigured,
      supabaseTablesReady,
      supabaseStatusMessage,
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({ supabaseConfigured: isSupabaseConfigured });
  });

  app.get('/api/timings', (_req, res) => {
    res.json({ timings: store.timings });
  });

  app.get('/api/live-buses', (_req, res) => {
    res.json({ liveBuses: Array.from(liveBuses.values()) });
  });

  // Web Push VAPID Public Key & Stop Proximity Alert Subscriptions
  app.get('/api/push/public-key', (_req, res) => {
    res.json({ publicKey: vapidKeys.publicKey });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const {
      sessionId,
      driverId,
      busNo,
      stopLabel,
      stopLat,
      stopLng,
      thresholdKm,
      subscription,
    } = req.body || {};

    const cleanSession = String(sessionId || '').trim();
    const cleanDriverId = String(driverId || '').trim().toUpperCase();
    const cleanBusNo = String(busNo || '').trim().slice(0, 40);
    const cleanStopLabel = String(stopLabel || '').trim().slice(0, 120);

    if (
      !cleanSession ||
      cleanSession.length > 128 ||
      !cleanDriverId ||
      cleanDriverId.length > 64 ||
      !cleanStopLabel ||
      typeof stopLat !== 'number' ||
      typeof stopLng !== 'number' ||
      !Number.isFinite(stopLat) ||
      !Number.isFinite(stopLng) ||
      stopLat < -90 ||
      stopLat > 90 ||
      stopLng < -180 ||
      stopLng > 180
    ) {
      res.status(400).json({
        error:
          'Valid sessionId, driverId, stopLabel, and stop coordinates are required.',
      });
      return;
    }

    const numericThreshold =
      typeof thresholdKm === 'number' && Number.isFinite(thresholdKm)
        ? Math.min(5, Math.max(0.2, thresholdKm))
        : 1;

    let cleanSub: webpush.PushSubscription | null = null;
    if (subscription !== null && subscription !== undefined) {
      cleanSub = sanitizePushSubscription(subscription);
      if (!cleanSub) {
        res.status(400).json({ error: 'Invalid push subscription payload.' });
        return;
      }
    }

    const key = `${cleanSession}:${cleanDriverId}`;
    const record: StopPushAlertRecord = {
      key,
      sessionId: cleanSession,
      driverId: cleanDriverId,
      busNo: cleanBusNo || cleanDriverId,
      stopLabel: cleanStopLabel,
      stopLat,
      stopLng,
      thresholdKm: numericThreshold,
      subscription: cleanSub,
      notified: false,
      createdAt: Date.now(),
    };
    stopAlerts.set(key, record);

    const activeBus = liveBuses.get(cleanDriverId);
    if (activeBus) {
      void evaluateStopAlertsForBus(activeBus);
    }

    res.status(201).json({
      ok: true,
      pushEnabled: cleanSub !== null,
      thresholdKm: numericThreshold,
    });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const { sessionId, driverId } = req.body || {};
    const cleanSession = String(sessionId || '').trim();
    const cleanDriverId = String(driverId || '').trim().toUpperCase();
    if (!cleanSession) {
      res.status(400).json({ error: 'sessionId is required.' });
      return;
    }

    let removed = 0;
    if (cleanDriverId) {
      if (stopAlerts.delete(`${cleanSession}:${cleanDriverId}`)) {
        removed = 1;
      }
    } else {
      for (const [k, record] of stopAlerts.entries()) {
        if (record.sessionId === cleanSession) {
          stopAlerts.delete(k);
          removed += 1;
        }
      }
    }
    res.json({ ok: true, removed });
  });

  // Driver Auth
  app.post('/api/driver/login', async (req, res) => {
    const { driverId, pin, deviceId, tabId } = req.body || {};
    const idNorm = String(driverId || '').trim().toUpperCase();
    const pinNorm = String(pin || '').trim();
    const reqDeviceId =
      typeof deviceId === 'string' && deviceId.trim()
        ? deviceId.trim().slice(0, 128)
        : `anon-${crypto.randomUUID()}`;
    const reqTabId =
      typeof tabId === 'string' && tabId.trim()
        ? tabId.trim().slice(0, 128)
        : '';
    if (!idNorm || !pinNorm) {
      res.status(400).json({ error: 'Driver ID and PIN are required.' });
      return;
    }

    const found = await refreshDriverFromDatabase(idNorm);
    if (!found || !verifyPin(pinNorm, found.pin)) {
      res.status(401).json({ error: 'Invalid Driver ID or PIN.' });
      return;
    }
    if (found.status !== 'approved') {
      if (found.status === 'rejected') {
        res.status(403).json({
          error:
            'Your driver registration was rejected by an administrator. Please contact fleet support.',
        });
        return;
      }
      res.status(403).json({
        error:
          'Your registration is pending admin approval. You can log in only after an administrator approves your account.',
      });
      return;
    }

    const canonicalDriverId = found.driverId.trim().toUpperCase();
    const sessionCheck = checkSingleDeviceSession(
      store.activeDriverSessions,
      canonicalDriverId,
      reqDeviceId,
      reqTabId
    );
    if (!sessionCheck.allowed) {
      res.status(409).json({
        error:
          sessionCheck.reason === 'another_tab'
            ? 'This driver account is already logged in on another active tab on this browser. Please log out there first.'
            : 'This driver account is currently logged in on another device. Please log out from that device first.',
      });
      return;
    }

    const prevSession = store.activeDriverSessions[canonicalDriverId];
    if (prevSession) {
      invalidateSocketsForSession(prevSession.sessionId, 'driver');
    }

    const sessionId = crypto.randomUUID();
    const now = Date.now();
    store.activeDriverSessions[canonicalDriverId] = {
      accountKey: canonicalDriverId,
      sessionId,
      deviceId: reqDeviceId,
      tabId: reqTabId,
      createdAt: now,
      lastSeenAt: now,
    };

    recordDriverLoginMetric(found);

    const token = signToken({
      role: 'driver',
      driverId: found.driverId,
      sessionId,
      deviceId: reqDeviceId,
    });
    const activeLiveBus = liveBuses.get(found.driverId) ?? null;
    const completedTours = store.completedTours
      .filter((t) => t.driverId.toUpperCase() === found.driverId.toUpperCase())
      .sort((a, b) => b.lastCompletedAt - a.lastCompletedAt);

    const idUpper = found.driverId.trim().toUpperCase();
    const pendingStop = store.pendingStopNotices[idUpper];
    let adminStopNotice: string | undefined;
    if (pendingStop) {
      adminStopNotice = pendingStop.reason;
      delete store.pendingStopNotices[idUpper];
    }
    saveStore(store);

    res.json({
      token,
      driver: {
        driverId: found.driverId,
        name: found.name,
        busNo: found.busNo,
        phone: found.phone || '',
        licenseNumber: found.licenseNumber,
        driverPhoto: found.driverPhoto || '',
        status: found.status,
      },
      activeLiveBus,
      completedTours,
      driverNotifications: getNotificationsForDriver(found.driverId),
      adminStopNotice,
    });
  });

  app.post('/api/driver/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const decoded = verifyToken<{
      role?: string;
      driverId?: string;
      sessionId?: string;
    }>(token);
    if (
      decoded &&
      decoded.role === 'driver' &&
      decoded.driverId &&
      decoded.sessionId
    ) {
      const key = String(decoded.driverId).trim().toUpperCase();
      const active = store.activeDriverSessions[key];
      if (active && active.sessionId === decoded.sessionId) {
        delete store.activeDriverSessions[key];
        saveStore(store);
        invalidateSocketsForSession(decoded.sessionId, 'driver');
        broadcastStats();
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/driver/register', (req, res) => {
    const {
      driverId,
      name,
      busNo,
      phone,
      pin,
      licenseNumber,
      licenseImage,
      driverPhoto,
    } = req.body || {};
    const idNorm = String(driverId || '').trim().toUpperCase();
    const nameNorm = String(name || '').trim();
    const busNorm = String(busNo || '').trim().toUpperCase();
    const phoneNorm = String(phone || '').trim();
    const phoneDigits = phoneNorm.replace(/\D/g, '');
    const pinNorm = String(pin || '').trim();
    const licenseNorm = String(licenseNumber || '').trim().toUpperCase();
    const sanitizedImg = sanitizeLicenseImage(licenseImage);
    const sanitizedPhoto = sanitizeLicenseImage(driverPhoto);

    if (
      !idNorm ||
      !nameNorm ||
      !busNorm ||
      phoneDigits.length < 10 ||
      phoneDigits.length > 15 ||
      pinNorm.length < 4 ||
      licenseNorm.length < 4
    ) {
      res.status(400).json({
        error:
          'Driver ID, full name, Bus No., valid 10-digit Mobile Number, Driving Licence No., and a 4+ digit PIN are required.',
      });
      return;
    }
    if (sanitizedImg === null) {
      res.status(400).json({
        error:
          'Driving licence photo must be a valid PNG, JPG, or WebP image under 1.5 MB.',
      });
      return;
    }
    if (sanitizedPhoto === null) {
      res.status(400).json({
        error:
          'Driver photo must be a valid PNG, JPG, or WebP image under 1.5 MB.',
      });
      return;
    }
    if (store.drivers.some((d) => d.driverId.toUpperCase() === idNorm)) {
      res.status(409).json({ error: 'That Driver ID is already registered.' });
      return;
    }

    const created: DriverAccount = {
      driverId: idNorm,
      name: nameNorm,
      busNo: busNorm,
      phone: phoneNorm,
      pin: hashPin(pinNorm),
      licenseNumber: licenseNorm,
      licenseImage: sanitizedImg,
      driverPhoto: sanitizedPhoto,
      status: 'pending',
      createdAt: Date.now(),
      reviewedAt: null,
    };
    store.drivers.push(created);
    saveStore(store);
    void syncDriverToSupabase(created);
    broadcast({ type: 'drivers:updated' });
    broadcastStats();

    res.status(201).json({
      ok: true,
      pending: true,
      message:
        'Registration submitted! Please wait for Admin approval before logging in.',
      driver: toPublicDriver(created),
    });
  });

  function requireApprovedDriver(
    req: express.Request,
    res: express.Response
  ): string | null {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const decoded = verifyToken<{
      role?: string;
      driverId?: string;
      sessionId?: string;
    }>(token);
    if (
      !decoded ||
      decoded.role !== 'driver' ||
      !decoded.driverId ||
      !decoded.sessionId
    ) {
      res.status(401).json({ error: 'Driver authorization required.' });
      return null;
    }
    const tokenDriverId = String(decoded.driverId).trim().toUpperCase();
    const activeSess = store.activeDriverSessions[tokenDriverId];
    if (
      !activeSess ||
      activeSess.sessionId !== decoded.sessionId ||
      !isSessionActive(activeSess)
    ) {
      res.status(401).json({
        error: 'Driver session has ended or logged out. Please log in again.',
      });
      return null;
    }
    if (!isApprovedDriver(tokenDriverId)) {
      res.status(403).json({
        error: 'Your driver account is not approved by an administrator.',
      });
      return null;
    }
    activeSess.lastSeenAt = Date.now();
    return tokenDriverId;
  }

  app.put('/api/driver/profile', async (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;

    const latestDriver = await refreshDriverFromDatabase(authedDriverId);
    if (!latestDriver || latestDriver.status !== 'approved') {
      res.status(403).json({
        error: 'Only approved drivers can update their profile.',
      });
      return;
    }

    const idx = store.drivers.findIndex(
      (d) => d.driverId.toUpperCase() === authedDriverId
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Driver profile not found.' });
      return;
    }
    const existing = store.drivers[idx];

    const body = req.body || {};
    const nextName = String(body.name ?? existing.name).trim();
    const nextBusNo = String(body.busNo ?? existing.busNo).trim().toUpperCase();
    const nextPhone = String(body.phone ?? existing.phone).trim();
    const phoneDigits = nextPhone.replace(/\D/g, '');
    const nextLicenseNumber = String(
      body.licenseNumber ?? existing.licenseNumber
    )
      .trim()
      .toUpperCase();

    if (
      !nextName ||
      !nextBusNo ||
      phoneDigits.length < 10 ||
      phoneDigits.length > 15 ||
      nextLicenseNumber.length < 4
    ) {
      res.status(400).json({
        error:
          'Driver Name, Assigned Bus No., valid 10-digit Mobile Number, and Driving Licence No. are required.',
      });
      return;
    }

    let nextDriverPhoto = existing.driverPhoto || '';
    if (body.driverPhoto !== undefined) {
      const sanitizedPhoto = sanitizeLicenseImage(body.driverPhoto);
      if (sanitizedPhoto === null) {
        res.status(400).json({
          error:
            'Driver photo must be a valid PNG, JPG, or WebP image under 1.5 MB.',
        });
        return;
      }
      nextDriverPhoto = sanitizedPhoto;
    }

    const changes: ProfileChangeItem[] = [];
    if (nextName !== existing.name) {
      changes.push({
        field: 'name',
        label: 'Driver Name',
        oldValue: existing.name || '—',
        newValue: nextName,
      });
    }
    if (nextBusNo !== existing.busNo) {
      changes.push({
        field: 'busNo',
        label: 'Assigned Bus No.',
        oldValue: existing.busNo || '—',
        newValue: nextBusNo,
      });
    }
    if (nextPhone !== (existing.phone || '')) {
      changes.push({
        field: 'phone',
        label: 'Mobile Number',
        oldValue: existing.phone || '—',
        newValue: nextPhone,
      });
    }
    if (nextLicenseNumber !== (existing.licenseNumber || '')) {
      changes.push({
        field: 'licenseNumber',
        label: 'Driving Licence Number',
        oldValue: existing.licenseNumber || '—',
        newValue: nextLicenseNumber,
      });
    }
    if (nextDriverPhoto !== (existing.driverPhoto || '')) {
      changes.push({
        field: 'driverPhoto',
        label: 'Driver Photo',
        oldValue: existing.driverPhoto ? 'Previous photo' : 'No photo',
        newValue: nextDriverPhoto ? 'Updated photo' : 'Removed photo',
      });
    }

    const updatedDriver: DriverAccount = {
      ...existing,
      name: nextName,
      busNo: nextBusNo,
      phone: nextPhone,
      licenseNumber: nextLicenseNumber,
      driverPhoto: nextDriverPhoto,
    };
    store.drivers[idx] = updatedDriver;

    if (changes.length > 0) {
      const notification: AdminNotification = {
        id: `notif-${crypto.randomBytes(5).toString('hex')}`,
        type: 'driver_profile_updated',
        driverId: updatedDriver.driverId,
        driverName: updatedDriver.name,
        busNo: updatedDriver.busNo,
        driverPhoto: updatedDriver.driverPhoto || '',
        changes,
        createdAt: Date.now(),
        read: false,
      };
      store.adminNotifications.unshift(notification);
      if (store.adminNotifications.length > 200) {
        store.adminNotifications = store.adminNotifications.slice(0, 200);
      }

      const activeBus = liveBuses.get(updatedDriver.driverId);
      if (activeBus) {
        const updatedLive: LiveBus = {
          ...activeBus,
          driverName: updatedDriver.name,
          busNo: updatedDriver.busNo,
          driverPhone: updatedDriver.phone,
          updatedAt: Date.now(),
        };
        liveBuses.set(updatedDriver.driverId, updatedLive);
        void syncLiveBusToSupabase(updatedLive, true);
        broadcast({ type: 'bus:update', bus: updatedLive });
        broadcastStoppedAlertsToAdmins(true);
      }
    }

    saveStore(store);
    void syncDriverToSupabase(updatedDriver);
    broadcast({ type: 'drivers:updated' });
    if (changes.length > 0) {
      broadcastAdminNotifications();
    }

    res.json({
      ok: true,
      changesCount: changes.length,
      driver: {
        driverId: updatedDriver.driverId,
        name: updatedDriver.name,
        busNo: updatedDriver.busNo,
        phone: updatedDriver.phone || '',
        licenseNumber: updatedDriver.licenseNumber,
        driverPhoto: updatedDriver.driverPhoto || '',
        status: updatedDriver.status,
      },
    });
  });

  app.post('/api/driver/location', async (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;

    const latestDriver = await refreshDriverFromDatabase(authedDriverId);
    if (!latestDriver || latestDriver.status !== 'approved') {
      res.status(403).json({
        error: 'Only approved drivers can share live bus locations.',
      });
      return;
    }

    const {
      driverName,
      busNo,
      startPoint,
      endPoint,
      routeStops,
      departureTime,
      reachingTime,
      lat,
      lng,
      heading,
      speedMs,
      accuracy,
      busStatus,
      statusNote,
      routeCoordinates,
      action,
      explicitStart,
      takenOverTimingId,
      takenOverBusNo,
    } = req.body || {};

    if (action === 'stop') {
      adminStoppedLocks.delete(authedDriverId);
      await removeLiveBus(authedDriverId, false);
      res.json({ ok: true, stopped: true });
      return;
    }
    if (explicitStart === true) {
      adminStoppedLocks.delete(authedDriverId);
    } else if (adminStoppedLocks.has(authedDriverId)) {
      res.json({
        ok: false,
        forceStopped: true,
        reason: 'Your live location sharing was stopped by an administrator.',
      });
      return;
    }
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ error: 'Valid numeric lat and lng are required.' });
      return;
    }
    const cleanStart = String(startPoint || '').trim();
    const cleanEnd = String(endPoint || '').trim();
    if (!cleanStart || !cleanEnd) {
      res.status(400).json({ error: 'Starting point and ending point are required.' });
      return;
    }

    const resolvedDriverName = String(driverName || latestDriver.name || 'Driver');
    const resolvedBusNo = String(busNo || latestDriver.busNo || '');
    handleTourTakeoverIfNeeded({
      driverId: authedDriverId,
      driverName: resolvedDriverName,
      driverBusNo: resolvedBusNo,
      driverPhoto: latestDriver.driverPhoto,
      startPoint: cleanStart,
      endPoint: cleanEnd,
      takenOverTimingId,
      takenOverBusNo,
    });

    const bus = upsertLiveBusLocation({
      driverId: authedDriverId,
      driverName: resolvedDriverName,
      busNo: resolvedBusNo,
      startPoint: cleanStart,
      endPoint: cleanEnd,
      routeStops: Array.isArray(routeStops) ? routeStops.map(String) : [],
      departureTime: sanitizeTimeHHMM(departureTime),
      reachingTime: sanitizeTimeHHMM(reachingTime),
      lat,
      lng,
      heading: typeof heading === 'number' ? heading : null,
      speedMs: typeof speedMs === 'number' ? speedMs : null,
      accuracy: typeof accuracy === 'number' ? accuracy : null,
      busStatus: busStatus ? normalizeIncidentStatus(busStatus) : undefined,
      statusNote: typeof statusNote === 'string' ? statusNote : undefined,
      routeCoordinates: Array.isArray(routeCoordinates)
        ? routeCoordinates
        : undefined,
    });
    res.json({ ok: true, bus });
  });

  app.post('/api/driver/status', async (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;

    const latestDriver = await refreshDriverFromDatabase(authedDriverId);
    if (!latestDriver || latestDriver.status !== 'approved') {
      res.status(403).json({ error: 'Only approved drivers can update status.' });
      return;
    }

    const { busStatus, statusNote, departureTime, reachingTime } = req.body || {};
    const existing = liveBuses.get(authedDriverId);
    if (!existing) {
      res.json({ ok: true, updated: false });
      return;
    }
    const nextStatus = busStatus
      ? normalizeIncidentStatus(busStatus)
      : existing.busStatus;
    const updated: LiveBus = {
      ...existing,
      busStatus: nextStatus,
      statusNote:
        typeof statusNote === 'string' ? statusNote : existing.statusNote,
      departureTime:
        sanitizeTimeHHMM(departureTime) ?? existing.departureTime,
      reachingTime:
        sanitizeTimeHHMM(reachingTime) ?? existing.reachingTime,
      updatedAt: Date.now(),
    };
    if (
      recordDriverIncidentTransition(
        updated.driverId,
        updated.driverName,
        updated.busNo,
        existing.busStatus,
        nextStatus
      )
    ) {
      saveStore(store);
    }
    liveBuses.set(existing.driverId, updated);
    ensureBusTimingForDriverTour({
      busNo: updated.busNo,
      startPoint: updated.startPoint,
      endPoint: updated.endPoint,
      routeStops: updated.routeStops,
      departureTime: updated.departureTime,
      arrivalTime: updated.reachingTime,
      busStatus: updated.busStatus,
    });
    recordLivePunctualityLog(updated);
    void syncLiveBusToSupabase(updated, true);
    broadcast({ type: 'bus:update', bus: updated });
    res.json({ ok: true, bus: updated });
  });

  app.post('/api/driver/tour-sync', async (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;

    const latestDriver = await refreshDriverFromDatabase(authedDriverId);
    if (!latestDriver || latestDriver.status !== 'approved') {
      res.status(403).json({ error: 'Only approved drivers can sync tours.' });
      return;
    }

    const {
      startPoint,
      endPoint,
      routeStops,
      departureTime,
      reachingTime,
      busStatus,
    } = req.body || {};

    const cleanStart = String(startPoint || '').trim();
    const cleanEnd = String(endPoint || '').trim();
    if (!cleanStart || !cleanEnd) {
      res.status(400).json({ error: 'Starting point and ending point are required.' });
      return;
    }

    const result = ensureBusTimingForDriverTour({
      busNo: latestDriver.busNo,
      startPoint: cleanStart,
      endPoint: cleanEnd,
      routeStops: Array.isArray(routeStops) ? routeStops.map(String) : [],
      departureTime: sanitizeTimeHHMM(departureTime),
      arrivalTime: sanitizeTimeHHMM(reachingTime),
      busStatus: busStatus ? normalizeIncidentStatus(busStatus) : undefined,
    });

    res.json({ ok: true, created: result.created, timing: result.timing || null });
  });

  app.get('/api/driver/tours', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    const tours = store.completedTours
      .filter((t) => t.driverId.toUpperCase() === authedDriverId)
      .sort((a, b) => b.lastCompletedAt - a.lastCompletedAt);
    res.json({ tours });
  });

  app.delete('/api/driver/tours/:tourId', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    const tourId = String(req.params.tourId || '').trim();
    const before = store.completedTours.length;
    store.completedTours = store.completedTours.filter(
      (t) =>
        !(t.id === tourId && t.driverId.toUpperCase() === authedDriverId)
    );
    if (store.completedTours.length === before) {
      res.status(404).json({ error: 'Tour not found.' });
      return;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/driver/notifications', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    res.json({ notifications: getNotificationsForDriver(authedDriverId) });
  });

  app.post('/api/driver/notifications/read', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    const targetId =
      typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    let changed = false;
    store.driverNotifications = store.driverNotifications.map((n) => {
      if (
        n.driverId.toUpperCase() === authedDriverId &&
        (!targetId || n.id === targetId)
      ) {
        if (!n.read) changed = true;
        return { ...n, read: true };
      }
      return n;
    });
    if (changed) {
      saveStore(store);
      broadcastDriverNotifications(authedDriverId);
    }
    res.json({
      ok: true,
      notifications: getNotificationsForDriver(authedDriverId),
    });
  });

  app.delete('/api/driver/notifications/:id', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    const id = String(req.params.id || '').trim();
    const before = store.driverNotifications.length;
    store.driverNotifications = store.driverNotifications.filter(
      (n) => !(n.id === id && n.driverId.toUpperCase() === authedDriverId)
    );
    if (store.driverNotifications.length !== before) {
      saveStore(store);
      broadcastDriverNotifications(authedDriverId);
    }
    res.json({
      ok: true,
      notifications: getNotificationsForDriver(authedDriverId),
    });
  });

  app.delete('/api/driver/notifications', (req, res) => {
    const authedDriverId = requireApprovedDriver(req, res);
    if (!authedDriverId) return;
    const before = store.driverNotifications.length;
    store.driverNotifications = store.driverNotifications.filter(
      (n) => n.driverId.toUpperCase() !== authedDriverId
    );
    if (store.driverNotifications.length !== before) {
      saveStore(store);
      broadcastDriverNotifications(authedDriverId);
    }
    res.json({ ok: true, notifications: [] });
  });

  // Admin Auth Middleware
  function requireAdmin(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const decoded = verifyToken<{
      role?: string;
      email?: string;
      sessionId?: string;
    }>(token);
    if (
      !decoded ||
      decoded.role !== 'admin' ||
      !decoded.email ||
      !decoded.sessionId
    ) {
      res.status(401).json({ error: 'Admin authorization required.' });
      return;
    }
    const tokenEmail = String(decoded.email).trim().toLowerCase();
    const activeSess = store.activeAdminSessions[tokenEmail];
    if (
      !activeSess ||
      activeSess.sessionId !== decoded.sessionId ||
      !isSessionActive(activeSess)
    ) {
      res.status(401).json({
        error: 'Administrator session has ended or logged out. Please log in again.',
      });
      return;
    }
    activeSess.lastSeenAt = Date.now();
    next();
  }

  app.post('/api/admin/login', (req, res) => {
    const { email, password, deviceId, tabId } = req.body || {};
    const emailNorm = String(email || '').trim().toLowerCase();
    const passNorm = String(password || '');
    const reqDeviceId =
      typeof deviceId === 'string' && deviceId.trim()
        ? deviceId.trim().slice(0, 128)
        : `anon-${crypto.randomUUID()}`;
    const reqTabId =
      typeof tabId === 'string' && tabId.trim()
        ? tabId.trim().slice(0, 128)
        : '';

    if (emailNorm !== ADMIN_EMAIL || passNorm !== ADMIN_PASSWORD) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    const sessionCheck = checkSingleDeviceSession(
      store.activeAdminSessions,
      emailNorm,
      reqDeviceId,
      reqTabId
    );
    if (!sessionCheck.allowed) {
      res.status(409).json({
        error:
          sessionCheck.reason === 'another_tab'
            ? 'This administrator account is already logged in on another active tab on this browser. Please log out there first.'
            : 'This administrator account is currently logged in on another device. Please log out from that device first.',
      });
      return;
    }

    const prevSession = store.activeAdminSessions[emailNorm];
    if (prevSession) {
      invalidateSocketsForSession(prevSession.sessionId, 'admin');
    }

    const sessionId = crypto.randomUUID();
    const now = Date.now();
    store.activeAdminSessions[emailNorm] = {
      accountKey: emailNorm,
      sessionId,
      deviceId: reqDeviceId,
      tabId: reqTabId,
      createdAt: now,
      lastSeenAt: now,
    };
    saveStore(store);

    const token = signToken({
      role: 'admin',
      email: emailNorm,
      sessionId,
      deviceId: reqDeviceId,
    });
    res.json({ token, admin: { email: emailNorm } });
  });

  app.post('/api/admin/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const decoded = verifyToken<{
      role?: string;
      email?: string;
      sessionId?: string;
    }>(token);
    if (
      decoded &&
      decoded.role === 'admin' &&
      decoded.email &&
      decoded.sessionId
    ) {
      const key = String(decoded.email).trim().toLowerCase();
      const active = store.activeAdminSessions[key];
      if (active && active.sessionId === decoded.sessionId) {
        delete store.activeAdminSessions[key];
        saveStore(store);
        invalidateSocketsForSession(decoded.sessionId, 'admin');
        broadcastStats();
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/stats', requireAdmin, (_req, res) => {
    res.json({ stats: getStats() });
  });

  app.get('/api/admin/stopped-alerts', requireAdmin, (_req, res) => {
    res.json({ alerts: getActiveStoppedAlerts() });
  });

  app.get('/api/admin/notifications', requireAdmin, (_req, res) => {
    res.json({ notifications: store.adminNotifications });
  });

  app.post('/api/admin/notifications/read', requireAdmin, (req, res) => {
    const targetId =
      typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    let changed = false;
    store.adminNotifications = store.adminNotifications.map((n) => {
      if (!targetId || n.id === targetId) {
        if (!n.read) changed = true;
        return { ...n, read: true };
      }
      return n;
    });
    if (changed) {
      saveStore(store);
      broadcastAdminNotifications();
    }
    res.json({ ok: true, notifications: store.adminNotifications });
  });

  app.delete('/api/admin/notifications/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').trim();
    const before = store.adminNotifications.length;
    store.adminNotifications = store.adminNotifications.filter(
      (n) => n.id !== id
    );
    if (store.adminNotifications.length !== before) {
      saveStore(store);
      broadcastAdminNotifications();
    }
    res.json({ ok: true, notifications: store.adminNotifications });
  });

  app.delete('/api/admin/notifications', requireAdmin, (_req, res) => {
    store.adminNotifications = [];
    saveStore(store);
    broadcastAdminNotifications();
    res.json({ ok: true, notifications: [] });
  });

  app.get('/api/admin/drivers', requireAdmin, (_req, res) => {
    const sorted = [...store.drivers]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(toPublicDriver);
    res.json({ drivers: sorted });
  });

  app.post('/api/admin/drivers/:driverId/approve', requireAdmin, (req, res) => {
    const idNorm = String(req.params.driverId || '').trim().toUpperCase();
    const idx = store.drivers.findIndex(
      (d) => d.driverId.toUpperCase() === idNorm
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Driver not found.' });
      return;
    }
    const updated: DriverAccount = {
      ...store.drivers[idx],
      status: 'approved',
      reviewedAt: Date.now(),
    };
    store.drivers[idx] = updated;
    saveStore(store);
    void syncDriverToSupabase(updated);
    broadcast({ type: 'drivers:updated' });
    broadcastStats();
    res.json({ ok: true, driver: toPublicDriver(updated) });
  });

  async function purgeDriverCompletely(
    idNorm: string
  ): Promise<DriverAccount | null> {
    const idx = store.drivers.findIndex(
      (d) => d.driverId.toUpperCase() === idNorm
    );
    if (idx === -1) {
      return null;
    }

    const [removedDriver] = store.drivers.splice(idx, 1);
    store.punctualityLogs = store.punctualityLogs.filter(
      (log) => log.driverId.toUpperCase() !== idNorm
    );
    store.completedTours = store.completedTours.filter(
      (tour) => tour.driverId.toUpperCase() !== idNorm
    );
    store.driverMetrics = store.driverMetrics.filter(
      (m) => m.driverId.toUpperCase() !== idNorm
    );
    store.adminNotifications = store.adminNotifications.filter(
      (n) => n.driverId.toUpperCase() !== idNorm
    );
    store.driverNotifications = store.driverNotifications.filter(
      (n) => n.driverId.toUpperCase() !== idNorm
    );
    delete store.pendingStopNotices[idNorm];
    delete store.activeDriverSessions[idNorm];
    adminStoppedLocks.delete(idNorm);
    saveStore(store);
    broadcastAdminNotifications();

    removeLiveBus(removedDriver.driverId, true, false);

    for (const [alertKey, alert] of stopAlerts.entries()) {
      if (alert.driverId.toUpperCase() === idNorm) {
        stopAlerts.delete(alertKey);
      }
    }

    for (const c of clients) {
      if (
        c.role === 'driver' &&
        (c.driverId?.toUpperCase() === idNorm ||
          c.authenticatedDriverId === idNorm)
      ) {
        c.authenticatedDriverId = undefined;
        c.driverId = undefined;
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(
            JSON.stringify({
              type: 'driver:force_stopped',
              reason: 'Your driver registration was removed by an administrator.',
            })
          );
        }
      }
    }

    await deleteDriverInSupabase(removedDriver.driverId);

    broadcast({
      type: 'drivers:updated',
      removedDriverId: removedDriver.driverId,
    });
    broadcastStats();
    return removedDriver;
  }

  app.post(
    '/api/admin/drivers/:driverId/reject',
    requireAdmin,
    async (req, res) => {
      const idNorm = String(req.params.driverId || '').trim().toUpperCase();
      if (!idNorm || idNorm.length > 64) {
        res.status(400).json({ error: 'Valid Driver ID is required.' });
        return;
      }
      const removedDriver = await purgeDriverCompletely(idNorm);
      if (!removedDriver) {
        res.status(404).json({ error: 'Driver not found.' });
        return;
      }
      res.json({
        ok: true,
        rejected: true,
        deletedDriverId: removedDriver.driverId,
      });
    }
  );

  app.get('/api/admin/performance', requireAdmin, (req, res) => {
    const rawDays = Number(req.query.days);
    const days =
      Number.isFinite(rawDays) && rawDays >= 7 && rawDays <= 30
        ? Math.round(rawDays)
        : 30;
    const filterDriverId =
      typeof req.query.driverId === 'string' && req.query.driverId.trim()
        ? req.query.driverId.trim().toUpperCase()
        : undefined;

    const nowMs = Date.now();
    const todayKey = formatDateKey(new Date(nowMs));
    const msPerDay = 86_400_000;
    const dateKeys: string[] = [];
    for (let offset = days - 1; offset >= 0; offset--) {
      dateKeys.push(formatDateKey(new Date(nowMs - offset * msPerDay)));
    }
    const dateSet = new Set(dateKeys);
    const windowLogs = store.punctualityLogs.filter((log) =>
      dateSet.has(log.date)
    );
    const windowMetrics = store.driverMetrics.filter((m) =>
      dateSet.has(m.date)
    );

    interface DriverAggregate {
      driverId: string;
      driverName: string;
      busNo: string;
      status: DriverRegistrationStatus;
      dailyLoginsToday: number;
      totalLogins30d: number;
      kmDriven: number;
      waitingMs: number;
      over5MinStopsCount: number;
      delayedCount: number;
      puncturedCount: number;
      accidentsCount: number;
      totalTrips: number;
      onTimeTrips: number;
      delayedTrips: number;
      delaySum: number;
      maxDelayMin: number;
      lastTripDate: string;
    }

    const driverMap = new Map<string, DriverAggregate>();

    // Always seed from all registered drivers so Performance Overview shows the full directory
    for (const reg of store.drivers) {
      const id = reg.driverId.trim().toUpperCase();
      driverMap.set(id, {
        driverId: id,
        driverName: reg.name,
        busNo: reg.busNo,
        status: reg.status,
        dailyLoginsToday: 0,
        totalLogins30d: 0,
        kmDriven: 0,
        waitingMs: 0,
        over5MinStopsCount: 0,
        delayedCount: 0,
        puncturedCount: 0,
        accidentsCount: 0,
        totalTrips: 0,
        onTimeTrips: 0,
        delayedTrips: 0,
        delaySum: 0,
        maxDelayMin: 0,
        lastTripDate: '',
      });
    }

    for (const log of windowLogs) {
      const id = log.driverId.trim().toUpperCase();
      let entry = driverMap.get(id);
      if (!entry) {
        entry = {
          driverId: id,
          driverName: log.driverName,
          busNo: log.busNo,
          status: 'approved',
          dailyLoginsToday: 0,
          totalLogins30d: 0,
          kmDriven: 0,
          waitingMs: 0,
          over5MinStopsCount: 0,
          delayedCount: 0,
          puncturedCount: 0,
          accidentsCount: 0,
          totalTrips: 0,
          onTimeTrips: 0,
          delayedTrips: 0,
          delaySum: 0,
          maxDelayMin: 0,
          lastTripDate: '',
        };
        driverMap.set(id, entry);
      }
      entry.totalTrips += 1;
      if (log.onTime) entry.onTimeTrips += 1;
      else entry.delayedTrips += 1;
      entry.delaySum += log.delayMinutes;
      if (log.delayMinutes > entry.maxDelayMin) {
        entry.maxDelayMin = log.delayMinutes;
      }
      if (log.date > entry.lastTripDate) {
        entry.lastTripDate = log.date;
      }
    }

    for (const m of windowMetrics) {
      const id = m.driverId.trim().toUpperCase();
      let entry = driverMap.get(id);
      if (!entry) {
        entry = {
          driverId: id,
          driverName: m.driverName,
          busNo: m.busNo,
          status: 'approved',
          dailyLoginsToday: 0,
          totalLogins30d: 0,
          kmDriven: 0,
          waitingMs: 0,
          over5MinStopsCount: 0,
          delayedCount: 0,
          puncturedCount: 0,
          accidentsCount: 0,
          totalTrips: 0,
          onTimeTrips: 0,
          delayedTrips: 0,
          delaySum: 0,
          maxDelayMin: 0,
          lastTripDate: '',
        };
        driverMap.set(id, entry);
      }
      if (m.date === todayKey) {
        entry.dailyLoginsToday += m.loginCount;
      }
      entry.totalLogins30d += m.loginCount;
      entry.kmDriven += m.kmDriven;
      entry.waitingMs += m.waitingMs;
      entry.over5MinStopsCount += m.over5MinStopsCount;
      entry.delayedCount += m.delayedCount;
      entry.puncturedCount += m.puncturedCount;
      entry.accidentsCount += m.accidentsCount;
    }

    const driversDetailed = Array.from(driverMap.values())
      .map((d) => ({
        driverId: d.driverId,
        driverName: d.driverName,
        busNo: d.busNo,
        status: d.status,
        dailyLoginsToday: d.dailyLoginsToday,
        totalLogins30d: d.totalLogins30d,
        kmDriven: Math.round(d.kmDriven * 100) / 100,
        waitingMinutes: Math.round(d.waitingMs / 60000),
        over5MinStopsCount: d.over5MinStopsCount,
        delayedCount: d.delayedCount,
        puncturedCount: d.puncturedCount,
        accidentsCount: d.accidentsCount,
        totalTrips: d.totalTrips,
        onTimeTrips: d.onTimeTrips,
        delayedTrips: d.delayedTrips,
        punctualityPct:
          d.totalTrips > 0
            ? Math.round((d.onTimeTrips / d.totalTrips) * 1000) / 10
            : 0,
        avgDelayMin:
          d.totalTrips > 0
            ? Math.round((d.delaySum / d.totalTrips) * 10) / 10
            : 0,
        maxDelayMin: d.maxDelayMin,
        lastTripDate: d.lastTripDate,
      }))
      .sort((a, b) => a.driverId.localeCompare(b.driverId));

    const driverSummaries = driversDetailed
      .filter((d) => d.totalTrips > 0)
      .sort((a, b) => b.punctualityPct - a.punctualityPct);

    const scopedLogs = filterDriverId
      ? windowLogs.filter(
          (log) => log.driverId.toUpperCase() === filterDriverId
        )
      : windowLogs;

    const scopedMetrics = filterDriverId
      ? windowMetrics.filter(
          (m) => m.driverId.toUpperCase() === filterDriverId
        )
      : windowMetrics;

    const dailyMap = new Map<
      string,
      {
        total: number;
        onTime: number;
        delayed: number;
        delaySum: number;
        logins: number;
        kmDriven: number;
      }
    >();
    for (const dateKey of dateKeys) {
      dailyMap.set(dateKey, {
        total: 0,
        onTime: 0,
        delayed: 0,
        delaySum: 0,
        logins: 0,
        kmDriven: 0,
      });
    }
    for (const log of scopedLogs) {
      const bucket = dailyMap.get(log.date);
      if (!bucket) continue;
      bucket.total += 1;
      if (log.onTime) bucket.onTime += 1;
      else bucket.delayed += 1;
      bucket.delaySum += log.delayMinutes;
    }
    for (const m of scopedMetrics) {
      const bucket = dailyMap.get(m.date);
      if (!bucket) continue;
      bucket.logins += m.loginCount;
      bucket.kmDriven += m.kmDriven;
    }

    const dailySeries = dateKeys.map((date) => {
      const b = dailyMap.get(date)!;
      return {
        date,
        totalTrips: b.total,
        onTimeTrips: b.onTime,
        delayedTrips: b.delayed,
        onTimePct:
          b.total > 0 ? Math.round((b.onTime / b.total) * 1000) / 10 : 0,
        avgDelayMin:
          b.total > 0 ? Math.round((b.delaySum / b.total) * 10) / 10 : 0,
        logins: b.logins,
        kmDriven: Math.round(b.kmDriven * 100) / 100,
      };
    });

    const totalTrips = scopedLogs.length;
    const onTimeTrips = scopedLogs.filter((l) => l.onTime).length;
    const delayedTrips = totalTrips - onTimeTrips;
    const totalDelay = scopedLogs.reduce((acc, l) => acc + l.delayMinutes, 0);
    const overallOnTimePct =
      totalTrips > 0 ? Math.round((onTimeTrips / totalTrips) * 1000) / 10 : 0;
    const avgDelayMin =
      totalTrips > 0 ? Math.round((totalDelay / totalTrips) * 10) / 10 : 0;
    const topDriver = driverSummaries[0];

    res.json({
      days,
      generatedAt: nowMs,
      kpis: {
        overallOnTimePct,
        totalTrips,
        onTimeTrips,
        delayedTrips,
        avgDelayMin,
        activeTrackedDrivers: driverSummaries.length,
        topDriverName: topDriver ? topDriver.driverName : '—',
        topDriverPct: topDriver ? topDriver.punctualityPct : 0,
      },
      dailySeries,
      driverSummaries,
      drivers: driversDetailed,
    });
  });

  app.delete('/api/admin/drivers/:driverId', requireAdmin, async (req, res) => {
    const idNorm = String(req.params.driverId || '').trim().toUpperCase();
    if (!idNorm || idNorm.length > 64) {
      res.status(400).json({ error: 'Valid Driver ID is required.' });
      return;
    }

    const removedDriver = await purgeDriverCompletely(idNorm);
    if (!removedDriver) {
      res.status(404).json({ error: 'Driver not found.' });
      return;
    }

    res.json({ ok: true, deletedDriverId: removedDriver.driverId });
  });

  app.post('/api/admin/stop-bus/:driverId', requireAdmin, async (req, res) => {
    const driverId = String(req.params.driverId);
    const removed = await removeLiveBus(driverId, true);
    res.json({ ok: true, stopped: removed });
  });

  app.post('/api/timings', requireAdmin, (req, res) => {
    const {
      busNo,
      startPoint,
      endPoint,
      stops,
      departureTime,
      arrivalTime,
      frequency,
      status,
    } = req.body || {};
    if (!busNo || !startPoint || !endPoint || !departureTime || !arrivalTime) {
      res.status(400).json({
        error: 'Bus No., start point, end point, departure time, and arrival time are required.',
      });
      return;
    }
    const cleanStops = Array.isArray(stops)
      ? stops.map((s) => String(s).trim()).filter(Boolean)
      : [];
    const created: BusTiming = {
      id: `bt-${crypto.randomBytes(4).toString('hex')}`,
      busNo: String(busNo).trim(),
      startPoint: String(startPoint).trim(),
      endPoint: String(endPoint).trim(),
      route: `${String(startPoint).trim()} — ${String(endPoint).trim()}`,
      stops: cleanStops,
      departureTime: String(departureTime).trim(),
      arrivalTime: String(arrivalTime).trim(),
      frequency: typeof frequency === 'string' ? frequency.trim() : '',
      status:
        status === 'Delayed' || status === 'Scheduled' ? status : 'On Time',
    };
    const createdSig = getBusTimingSignature(created);
    const existingIdx = store.timings.findIndex(
      (t) => getBusTimingSignature(t) === createdSig
    );
    if (existingIdx >= 0) {
      const existing = store.timings[existingIdx];
      res.status(200).json({ timing: existing, deduplicated: true });
      return;
    }
    store.timings.push(created);
    saveStore(store);
    void syncTimingToSupabase(created);
    broadcast({ type: 'timings:updated', timings: store.timings });
    broadcastStats();
    res.status(201).json({ timing: created });
  });

  app.put('/api/timings/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const idx = store.timings.findIndex((t) => t.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Bus timing not found.' });
      return;
    }
    const existing = store.timings[idx];
    const body = req.body || {};
    const startPoint = String(body.startPoint ?? existing.startPoint).trim();
    const endPoint = String(body.endPoint ?? existing.endPoint).trim();
    const updated: BusTiming = {
      ...existing,
      busNo: String(body.busNo ?? existing.busNo).trim(),
      startPoint,
      endPoint,
      route: `${startPoint} — ${endPoint}`,
      stops: Array.isArray(body.stops)
        ? body.stops.map((s: unknown) => String(s).trim()).filter(Boolean)
        : existing.stops,
      departureTime: String(body.departureTime ?? existing.departureTime).trim(),
      arrivalTime: String(body.arrivalTime ?? existing.arrivalTime).trim(),
      frequency:
        typeof body.frequency === 'string'
          ? body.frequency.trim()
          : existing.frequency ?? '',
      status:
        body.status === 'Delayed' ||
        body.status === 'Scheduled' ||
        body.status === 'On Time'
          ? body.status
          : existing.status,
    };
    store.timings[idx] = updated;
    const { unique, droppedIds } = deduplicateBusTimings(store.timings);
    store.timings = unique;
    saveStore(store);
    for (const dupId of droppedIds) {
      void deleteTimingInSupabase(dupId);
    }
    if (!droppedIds.includes(updated.id)) {
      void syncTimingToSupabase(updated);
    }
    broadcast({ type: 'timings:updated', timings: store.timings });
    res.json({ timing: updated });
  });

  app.delete('/api/timings/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id);
    const before = store.timings.length;
    store.timings = store.timings.filter((t) => t.id !== id);
    if (store.timings.length === before) {
      res.status(404).json({ error: 'Bus timing not found.' });
      return;
    }
    saveStore(store);
    void deleteTimingInSupabase(id);
    broadcast({ type: 'timings:updated', timings: store.timings });
    broadcastStats();
    res.json({ ok: true });
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server, path: '/vite-hmr' },
        ws: hmrDisabled ? false : { server, path: '/vite-hmr' },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {
  close() { this.remove(); }
}
`);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Low-network speed preservation + >5min stopped bus place resolution
  setInterval(() => {
    void (async () => {
      const now = Date.now();
      for (const [driverId, bus] of liveBuses.entries()) {
        const lastRealGps = bus.lastRealGpsAt ?? bus.updatedAt;
        const sinceRealMs = now - lastRealGps;
        const recordedMovingSpeed =
          bus.speedKmh >= 4 ? bus.speedKmh : bus.lastMovingSpeedKmh ?? 0;

        // If the bus was actively moving and entered a low-network area (packet gap >= 4.5s up to 10 min),
        // preserve recorded speed and smoothly project coordinates along route or heading so bus never stops.
        if (bus.speedKmh >= 4 && sinceRealMs >= 4500 && sinceRealMs <= 10 * 60 * 1000) {
          const dtSec = Math.min(12, Math.max(1, (now - bus.updatedAt) / 1000));
          const stepMeters = (recordedMovingSpeed / 3.6) * dtSec;
          const projected = advanceAlongRoutePolyline(
            bus.lat,
            bus.lng,
            bus.routeCoordinates,
            bus.heading,
            stepMeters
          );
          const headingText =
            projected.heading !== null
              ? `Moving ${bearingToCardinal(projected.heading)} (${Math.round(
                  projected.heading
                )}°)${bus.endPoint ? ` toward ${bus.endPoint}` : ''}`
              : bus.directionText;
          const projectedBus: LiveBus = {
            ...bus,
            lat: projected.lat,
            lng: projected.lng,
            heading: projected.heading,
            speedKmh: recordedMovingSpeed,
            directionText: headingText,
            updatedAt: now,
          };
          liveBuses.set(driverId, projectedBus);
          stationaryAnchors.set(driverId, {
            lat: projected.lat,
            lng: projected.lng,
            stoppedSince: now,
          });
          broadcast({ type: 'bus:update', bus: projectedBus });
          continue;
        }

        // Check if genuinely stationary for >= 5 minutes & record waiting/over5min metrics
        if (bus.speedKmh < 4) {
          let anchor = stationaryAnchors.get(driverId);
          if (!anchor) {
            anchor = {
              lat: bus.lat,
              lng: bus.lng,
              stoppedSince: lastRealGps,
              countedOver5Min: false,
              lastWaitTickAt: now,
            };
            stationaryAnchors.set(driverId, anchor);
          }

          let metricsChanged = false;
          if (now - bus.updatedAt >= 8000) {
            const tickBase = anchor.lastWaitTickAt ?? bus.updatedAt;
            const waitDeltaMs = Math.min(12_000, Math.max(0, now - tickBase));
            if (waitDeltaMs > 0) {
              const rec = getOrCreateTodayDriverMetrics(
                bus.driverId,
                bus.driverName,
                bus.busNo
              );
              rec.waitingMs += waitDeltaMs;
              rec.updatedAt = now;
              metricsChanged = true;
            }
            anchor.lastWaitTickAt = now;
          }

          const stoppedMs = now - anchor.stoppedSince;
          if (stoppedMs >= STOPPED_ALERT_THRESHOLD_MS) {
            if (!anchor.countedOver5Min) {
              anchor.countedOver5Min = true;
              const rec = getOrCreateTodayDriverMetrics(
                bus.driverId,
                bus.driverName,
                bus.busNo
              );
              rec.over5MinStopsCount += 1;
              rec.updatedAt = now;
              metricsChanged = true;
            }
            if (!anchor.place || now - (anchor.lastGeocodeAt ?? 0) > 120000) {
              anchor.lastGeocodeAt = now;
              anchor.place = await resolvePlaceNameServer(bus.lat, bus.lng);
              const updatedBus: LiveBus = {
                ...bus,
                stoppedSince: anchor.stoppedSince,
                stoppedPlace: anchor.place,
              };
              liveBuses.set(driverId, updatedBus);
              broadcast({ type: 'bus:update', bus: updatedBus });
            }
          }

          if (metricsChanged && now - lastMetricsSaveAt >= 12_000) {
            lastMetricsSaveAt = now;
            saveStore(store);
          }
        }
      }
      broadcastStoppedAlertsToAdmins();
      // Keep active connected WebSocket sessions' lastSeenAt fresh
      for (const c of clients) {
        if (c.ws.readyState !== WebSocket.OPEN || !c.sessionTokenId) continue;
        if (c.authenticatedDriverId) {
          const sess = store.activeDriverSessions[c.authenticatedDriverId];
          if (sess && sess.sessionId === c.sessionTokenId) {
            sess.lastSeenAt = now;
          }
        }
        if (c.authenticatedAdmin && c.authenticatedAdminEmail) {
          const sess = store.activeAdminSessions[c.authenticatedAdminEmail];
          if (sess && sess.sessionId === c.sessionTokenId) {
            sess.lastSeenAt = now;
          }
        }
      }
    })();
  }, 6000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`My Bus server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
