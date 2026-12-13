import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseClientConfigured, supabase } from '../lib/supabase';
import {
  AdminNotification,
  BusApproachingAlert,
  BusIncidentStatus,
  BusTiming,
  DriverNotification,
  FleetStats,
  LiveBus,
  StoppedBusAlert,
} from '../types';

export interface BusApproachingEventPayload {
  alert: BusApproachingAlert;
  title: string;
  body: string;
  tag: string;
}

export interface DriverLocationSendPayload {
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
  speedMs: number | null;
  accuracy?: number | null;
  busStatus?: BusIncidentStatus;
  statusNote?: string;
  routeCoordinates?: [number, number][];
  explicitStart?: boolean;
  takenOverTimingId?: string;
  takenOverBusNo?: string;
}

interface UseMyBusRealtimeOptions {
  role: 'user' | 'driver' | 'admin';
  driverId?: string;
  driverToken?: string | null;
  adminToken?: string | null;
  onForceStopped?: (reason: string) => void;
  onDriversUpdated?: (removedDriverId?: string) => void;
  onToursUpdated?: () => void;
  onBusApproaching?: (payload: BusApproachingEventPayload) => void;
  onSessionInvalidated?: (role: 'driver' | 'admin') => void;
}

export function getSessionId(): string {
  const key = 'mybus_session_id';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `sess-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

function normalizeTimingToken(val: string | undefined | null): string {
  return String(val ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getTimingSignature(t: BusTiming): string {
  const busKey = normalizeTimingToken(t.busNo).toUpperCase();
  const startKey = normalizeTimingToken(t.startPoint);
  const endKey = normalizeTimingToken(t.endPoint);
  const stopsKey = (Array.isArray(t.stops) ? t.stops : [])
    .map((s) => normalizeTimingToken(s))
    .filter(Boolean)
    .join('|');
  const depKey = String(t.departureTime || '--:--').trim() || '--:--';
  const arrKey = String(t.arrivalTime || '--:--').trim() || '--:--';
  return `${busKey}::${startKey}::${endKey}::${stopsKey}::${depKey}::${arrKey}`;
}

function deduplicateBusTimings(list: BusTiming[]): BusTiming[] {
  const seen = new Map<string, number>();
  const result: BusTiming[] = [];
  for (const item of list) {
    const sig = getTimingSignature(item);
    const existingIdx = seen.get(sig);
    if (existingIdx === undefined) {
      seen.set(sig, result.length);
      result.push(item);
    } else if (
      result[existingIdx].id.startsWith('bt-drv-') &&
      !item.id.startsWith('bt-drv-')
    ) {
      result[existingIdx] = item;
    }
  }
  return result;
}

export function useMyBusRealtime({
  role,
  driverId,
  driverToken,
  adminToken,
  onForceStopped,
  onDriversUpdated,
  onToursUpdated,
  onBusApproaching,
  onSessionInvalidated,
}: UseMyBusRealtimeOptions) {
  const [timings, setTimings] = useState<BusTiming[]>([]);
  const [liveBuses, setLiveBuses] = useState<LiveBus[]>([]);
  const [stoppedAlerts, setStoppedAlerts] = useState<StoppedBusAlert[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<
    AdminNotification[]
  >([]);
  const [driverNotifications, setDriverNotifications] = useState<
    DriverNotification[]
  >([]);
  const [stats, setStats] = useState<FleetStats>({
    activeUsers: 0,
    activeDrivers: 0,
    activeAdmins: 0,
    totalConnections: 0,
    liveBusCount: 0,
    timingCount: 0,
    pendingDriverCount: 0,
    registeredDriverCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingLocationRef = useRef<DriverLocationSendPayload | null>(null);
  const stoppedIgnoreUntilRef = useRef<Record<string, number>>({});
  const onForceStoppedRef = useRef(onForceStopped);
  onForceStoppedRef.current = onForceStopped;
  const onDriversUpdatedRef = useRef(onDriversUpdated);
  onDriversUpdatedRef.current = onDriversUpdated;
  const onToursUpdatedRef = useRef(onToursUpdated);
  onToursUpdatedRef.current = onToursUpdated;
  const onBusApproachingRef = useRef(onBusApproaching);
  onBusApproachingRef.current = onBusApproaching;
  const onSessionInvalidatedRef = useRef(onSessionInvalidated);
  onSessionInvalidatedRef.current = onSessionInvalidated;

  const removeLocalLiveBus = useCallback((id: string) => {
    const norm = String(id || '').trim().toUpperCase();
    if (!norm) return;
    stoppedIgnoreUntilRef.current[norm] = Date.now() + 8000;
    setLiveBuses((prev) =>
      prev.filter((b) => b.driverId.trim().toUpperCase() !== norm)
    );
    setStoppedAlerts((prev) =>
      prev.filter((a) => a.driverId.trim().toUpperCase() !== norm)
    );
  }, []);

  const fetchStoppedAlertsHttp = useCallback(async () => {
    if (role === 'admin' && adminToken) {
      try {
        const [alertsRes, notifRes] = await Promise.all([
          fetch('/api/admin/stopped-alerts', {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
          fetch('/api/admin/notifications', {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
        ]);
        if (alertsRes.status === 401 || notifRes.status === 401) {
          onSessionInvalidatedRef.current?.('admin');
          return;
        }
        if (alertsRes.ok) {
          const data = await alertsRes.json();
          if (Array.isArray(data.alerts)) {
            setStoppedAlerts(data.alerts);
          }
        }
        if (notifRes.ok) {
          const notifData = await notifRes.json();
          if (Array.isArray(notifData.notifications)) {
            setAdminNotifications(notifData.notifications);
          }
        }
      } catch {
        // Handled gracefully
      }
    } else if (role === 'driver' && driverToken) {
      try {
        const res = await fetch('/api/driver/notifications', {
          headers: { Authorization: `Bearer ${driverToken}` },
        });
        if (res.status === 401) {
          onSessionInvalidatedRef.current?.('driver');
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.notifications)) {
            setDriverNotifications(data.notifications);
          }
        }
      } catch {
        // Handled gracefully
      }
    } else if (role === 'driver' && !driverToken) {
      setDriverNotifications([]);
    }
  }, [role, adminToken, driverToken]);

  const fetchInitialHttp = useCallback(async () => {
    try {
      const [tRes, bRes] = await Promise.all([
        fetch('/api/timings'),
        fetch('/api/live-buses'),
      ]);
      if (tRes.ok) {
        const tJson = await tRes.json();
        if (Array.isArray(tJson.timings)) {
          setTimings(deduplicateBusTimings(tJson.timings));
        }
      }
      if (bRes.ok) {
        const bJson = await bRes.json();
        if (Array.isArray(bJson.liveBuses)) setLiveBuses(bJson.liveBuses);
      }
      await fetchStoppedAlertsHttp();
    } catch {
      // Handled gracefully by WebSocket reconnect
    } finally {
      setLoading(false);
    }
  }, [fetchStoppedAlertsHttp]);

  useEffect(() => {
    void fetchInitialHttp();
  }, [fetchInitialHttp]);

  const flushPendingLocation = useCallback(async () => {
    const queued = pendingLocationRef.current;
    if (!queued) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({ type: 'driver:location', payload: queued })
        );
        pendingLocationRef.current = null;
        return;
      } catch {
        // Fall through to HTTP fallback
      }
    }
    if (driverToken && navigator.onLine !== false) {
      try {
        const res = await fetch('/api/driver/location', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${driverToken}`,
          },
          body: JSON.stringify(queued),
        });
        if (res.status === 401) {
          pendingLocationRef.current = null;
          onSessionInvalidatedRef.current?.('driver');
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          forceStopped?: boolean;
          reason?: string;
        } | null;
        if (data?.forceStopped) {
          pendingLocationRef.current = null;
          onForceStoppedRef.current?.(
            data.reason ||
              'Your live location sharing was stopped by an administrator.'
          );
          return;
        }
        if (res.ok) {
          pendingLocationRef.current = null;
        }
      } catch {
        // Keep queued until connectivity returns
      }
    }
  }, [driverToken]);

  useEffect(() => {
    const onOnline = () => {
      void flushPendingLocation();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushPendingLocation]);

  useEffect(() => {
    let closedByCleanup = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    function connect() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sessionId = getSessionId();
      const params = new URLSearchParams({ role, sessionId });
      if (driverId) params.set('driverId', driverId);
      if (role === 'driver' && driverToken) params.set('token', driverToken);
      if (role === 'admin' && adminToken) params.set('token', adminToken);

      const ws = new WebSocket(
        `${protocol}//${window.location.host}/ws?${params.toString()}`
      );
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnected(true);
        setLoading(false);
        void flushPendingLocation();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'init') {
            if (Array.isArray(msg.timings)) {
              setTimings(deduplicateBusTimings(msg.timings));
            }
            if (Array.isArray(msg.liveBuses)) setLiveBuses(msg.liveBuses);
            if (msg.stats) setStats(msg.stats);
            if (Array.isArray(msg.stoppedAlerts)) {
              setStoppedAlerts(msg.stoppedAlerts);
            }
            if (Array.isArray(msg.adminNotifications)) {
              setAdminNotifications(msg.adminNotifications);
            }
            if (Array.isArray(msg.driverNotifications)) {
              setDriverNotifications(msg.driverNotifications);
            }
            if (
              typeof msg.adminStopNotice === 'string' &&
              msg.adminStopNotice.trim()
            ) {
              pendingLocationRef.current = null;
              onForceStoppedRef.current?.(msg.adminStopNotice);
            }
            setLoading(false);
          } else if (
            msg.type === 'timings:updated' &&
            Array.isArray(msg.timings)
          ) {
            setTimings(deduplicateBusTimings(msg.timings));
          } else if (msg.type === 'bus:update' && msg.bus) {
            setLiveBuses((prev) => {
              const exists = prev.some((b) => b.driverId === msg.bus.driverId);
              if (exists) {
                return prev.map((b) =>
                  b.driverId === msg.bus.driverId ? msg.bus : b
                );
              }
              return [...prev, msg.bus];
            });
          } else if (msg.type === 'bus:removed' && msg.driverId) {
            removeLocalLiveBus(String(msg.driverId));
          } else if (
            msg.type === 'admin:stopped_alerts' &&
            Array.isArray(msg.alerts)
          ) {
            setStoppedAlerts(msg.alerts);
          } else if (
            msg.type === 'admin:notifications' &&
            Array.isArray(msg.notifications)
          ) {
            setAdminNotifications(msg.notifications);
          } else if (
            msg.type === 'driver:notifications' &&
            Array.isArray(msg.notifications)
          ) {
            setDriverNotifications(msg.notifications);
          } else if (msg.type === 'stats:update' && msg.stats) {
            setStats(msg.stats);
          } else if (msg.type === 'drivers:updated') {
            onDriversUpdatedRef.current?.(
              typeof msg.removedDriverId === 'string'
                ? msg.removedDriverId
                : undefined
            );
          } else if (msg.type === 'tours:updated') {
            onToursUpdatedRef.current?.();
          } else if (msg.type === 'bus:approaching' && msg.alert) {
            onBusApproachingRef.current?.({
              alert: msg.alert as BusApproachingAlert,
              title: String(msg.title || ''),
              body: String(msg.body || ''),
              tag: String(msg.tag || `mybus-approach-${msg.alert.driverId}`),
            });
          } else if (msg.type === 'driver:force_stopped') {
            pendingLocationRef.current = null;
            if (role === 'driver' && driverId) {
              const norm = driverId.trim().toUpperCase();
              setLiveBuses((prev) =>
                prev.filter((b) => b.driverId.trim().toUpperCase() !== norm)
              );
            }
            onForceStoppedRef.current?.(
              msg.reason ||
                'Your live location sharing was stopped by an administrator.'
            );
          } else if (
            msg.type === 'auth:invalid' &&
            (msg.role === 'driver' || msg.role === 'admin')
          ) {
            pendingLocationRef.current = null;
            onSessionInvalidatedRef.current?.(msg.role);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!closedByCleanup) {
          const delay = Math.min(5000, 800 * Math.pow(1.5, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };
    }

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [role, driverId, driverToken, adminToken, flushPendingLocation]);

  useEffect(() => {
    if (!isSupabaseClientConfigured || !supabase) return;

    const channel = supabase
      .channel('mybus-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_buses' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          const oldRow = payload.old as Record<string, unknown> | null;
          if (payload.eventType === 'DELETE' || !row || row.is_active !== true) {
            const removedId = String(
              row?.driver_id || oldRow?.driver_id || ''
            );
            if (removedId) {
              const removedNorm = removedId.trim().toUpperCase();
              setLiveBuses((prev) =>
                prev.filter((b) => b.driverId.trim().toUpperCase() !== removedNorm)
              );
              setStoppedAlerts((prev) =>
                prev.filter((a) => a.driverId.trim().toUpperCase() !== removedNorm)
              );
            }
            return;
          }
          const driverIdStr = String(row.driver_id || '');
          const normId = driverIdStr.trim().toUpperCase();
          if (
            !normId ||
            Date.now() < (stoppedIgnoreUntilRef.current[normId] || 0)
          ) {
            return;
          }
          const bus: LiveBus = {
            driverId: driverIdStr,
            driverName: String(row.driver_name || 'Driver'),
            busNo: String(row.bus_no || ''),
            startPoint: String(row.start_point || ''),
            endPoint: String(row.end_point || ''),
            routeStops: Array.isArray(row.route_stops)
              ? row.route_stops.map(String)
              : [],
            departureTime:
              typeof row.departure_time === 'string' ? row.departure_time : undefined,
            reachingTime:
              typeof row.reaching_time === 'string' ? row.reaching_time : undefined,
            lat: Number(row.lat),
            lng: Number(row.lng),
            heading: typeof row.heading === 'number' ? row.heading : null,
            speedKmh: Number(row.speed_kmh || 0),
            directionText: String(row.direction_text || 'Active GPS signal'),
            busStatus:
              (row.bus_status as BusIncidentStatus) || 'Normal',
            statusNote: String(row.status_note || ''),
            routeCoordinates: Array.isArray(row.route_coordinates)
              ? (row.route_coordinates as [number, number][])
              : [],
            updatedAt: row.updated_at
              ? new Date(String(row.updated_at)).getTime()
              : Date.now(),
          };
          setLiveBuses((prev) => {
            const idx = prev.findIndex(
              (b) => b.driverId.trim().toUpperCase() === normId
            );
            if (idx === -1) return [...prev, bus];
            const copy = [...prev];
            copy[idx] = bus;
            return copy;
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bus_timings' },
        () => {
          void fetchInitialHttp();
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [role, driverId, fetchInitialHttp]);

  const sendDriverLocation = useCallback(
    async (payload: DriverLocationSendPayload) => {
      const normId = String(payload.driverId || '').trim().toUpperCase();
      if (normId) {
        delete stoppedIgnoreUntilRef.current[normId];
      }
      let sent = false;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({ type: 'driver:location', payload })
          );
          pendingLocationRef.current = null;
          sent = true;
        } catch {
          sent = false;
        }
      }

      if (!sent && driverToken) {
        if (navigator.onLine === false) {
          pendingLocationRef.current = payload;
        } else {
          try {
            const res = await fetch('/api/driver/location', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${driverToken}`,
              },
              body: JSON.stringify(payload),
            });
            if (res.status === 401) {
              pendingLocationRef.current = null;
              onSessionInvalidatedRef.current?.('driver');
              return;
            }
            const data = (await res.json().catch(() => null)) as {
              forceStopped?: boolean;
              reason?: string;
            } | null;
            if (data?.forceStopped) {
              pendingLocationRef.current = null;
              onForceStoppedRef.current?.(
                data.reason ||
                  'Your live location sharing was stopped by an administrator.'
              );
              return;
            }
            if (res.ok) {
              pendingLocationRef.current = null;
              sent = true;
            } else {
              pendingLocationRef.current = payload;
            }
          } catch {
            pendingLocationRef.current = payload;
          }
        }
      } else if (!sent) {
        pendingLocationRef.current = payload;
      }
    },
    [driverToken]
  );

  const sendDriverStatus = useCallback(
    async (payload: {
      driverId: string;
      busStatus: BusIncidentStatus;
      statusNote?: string;
      departureTime?: string;
      reachingTime?: string;
    }) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'driver:status', payload }));
      }
      if (driverToken) {
        try {
          await fetch('/api/driver/status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${driverToken}`,
            },
            body: JSON.stringify(payload),
          });
        } catch {
          // Will resync on next update
        }
      }
    },
    [driverToken]
  );

  const sendDriverStop = useCallback(
    async (id: string) => {
      pendingLocationRef.current = null;
      removeLocalLiveBus(id);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({ type: 'driver:stop', driverId: id })
          );
        } catch {
          // Fallback to HTTP stop below
        }
      }
      if (driverToken) {
        try {
          await fetch('/api/driver/location', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${driverToken}`,
            },
            body: JSON.stringify({ driverId: id, action: 'stop' }),
          });
        } catch {
          // Handled gracefully
        }
      }
    },
    [driverToken, removeLocalLiveBus]
  );

  return {
    timings,
    liveBuses,
    stoppedAlerts,
    adminNotifications,
    driverNotifications,
    stats,
    loading,
    connected,
    sendDriverLocation,
    sendDriverStatus,
    sendDriverStop,
    removeLocalLiveBus,
    refresh: fetchInitialHttp,
  };
}

