import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  Bus,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Crosshair,
  Keyboard,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { getSessionId } from '../hooks/useMyBusRealtime';
import { TRANSLATIONS } from '../i18n/translations';
import {
  AppLang,
  BusApproachingAlert,
  BusTiming,
  LiveBus,
  RoadRouteInfo,
  StopAlertRule,
  ThemeMode,
  UserLocation,
  UserSubView,
} from '../types';
import {
  bearingToCardinal,
  fetchRoadRouteInfo,
  formatEtaText,
  geocodePlace,
  haversineDistanceKm,
  reverseGeocode,
} from '../utils/geo';
import { transliterateToKannada } from '../utils/kannada';
import {
  getNotificationPermission,
  listenForSWNotificationClicks,
  subscribeToStopPush,
  unsubscribeFromStopPush,
} from '../utils/pushNotifications';
import { LanguageToggle } from './LanguageToggle';
import { LiveTransitMap } from './LiveTransitMap';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggle } from './ThemeToggle';
import heroBusImage from '../assets/images/hero_modern_bus_1795111364827.jpg';

interface UserPortalProps {
  timings: BusTiming[];
  liveBuses: LiveBus[];
  loading: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  lang: AppLang;
  onToggleLang: () => void;
  onOpenOperations: () => void;
  approachingAlert?: BusApproachingAlert | null;
  onDismissApproachingAlert?: () => void;
}

function parseHHMMToMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function formatMinutesHHMM(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function computeStopScheduleForTiming(
  item: BusTiming,
  liveBus?: LiveBus
): {
  effectiveDeparture: string;
  effectiveArrival: string;
  isLiveAdjusted: boolean;
  stopTimes: { stop: string; time: string }[];
} {
  const orderedStops = [item.startPoint, ...item.stops, item.endPoint];
  const effectiveDeparture = liveBus?.departureTime || item.departureTime;
  const effectiveArrival = liveBus?.reachingTime || item.arrivalTime;
  const isLiveAdjusted = Boolean(
    liveBus?.departureTime || liveBus?.reachingTime
  );

  const depMins = parseHHMMToMinutes(effectiveDeparture);
  const arrMinsRaw = parseHHMMToMinutes(effectiveArrival);

  if (depMins === null || arrMinsRaw === null) {
    return {
      effectiveDeparture,
      effectiveArrival,
      isLiveAdjusted,
      stopTimes: orderedStops.map((stop, idx) => ({
        stop,
        time:
          idx === 0
            ? effectiveDeparture
            : idx === orderedStops.length - 1
            ? effectiveArrival
            : '--:--',
      })),
    };
  }

  const arrMins = arrMinsRaw < depMins ? arrMinsRaw + 1440 : arrMinsRaw;
  const duration = arrMins - depMins;
  const totalSegments = Math.max(1, orderedStops.length - 1);

  const stopTimes = orderedStops.map((stop, idx) => {
    const mins = depMins + Math.round((duration * idx) / totalSegments);
    return {
      stop,
      time: formatMinutesHHMM(mins),
    };
  });

  return {
    effectiveDeparture,
    effectiveArrival,
    isLiveAdjusted,
    stopTimes,
  };
}

function findUserLocationArrival(
  stopTimes: { stop: string; time: string }[],
  query: string
): { stop: string; time: string; index: number } | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exactIdx = stopTimes.findIndex((s) => s.stop.toLowerCase() === q);
  if (exactIdx !== -1) {
    return { ...stopTimes[exactIdx], index: exactIdx };
  }
  const partialIdx = stopTimes.findIndex((s) =>
    s.stop.toLowerCase().includes(q)
  );
  if (partialIdx !== -1) {
    return { ...stopTimes[partialIdx], index: partialIdx };
  }
  return null;
}

export function UserPortal({
  timings,
  liveBuses,
  loading,
  theme,
  onToggleTheme,
  lang,
  onToggleLang,
  onOpenOperations,
  approachingAlert,
  onDismissApproachingAlert,
}: UserPortalProps) {
  const t = TRANSLATIONS[lang];
  const [view, setView] = useState<UserSubView>(() => {
    const trackParam = new URLSearchParams(window.location.search).get('track');
    return trackParam ? 'track' : 'home';
  });
  const [userLocationQuery, setUserLocationQuery] = useState('');
  const [destinationQuery, setDestinationQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'All' | 'On Time' | 'Delayed' | 'Scheduled'
  >('All');
  const [expandedTimingId, setExpandedTimingId] = useState<string | null>(null);
  const [routeQuery, setRouteQuery] = useState('');
  const [kannadaInputEnabled, setKannadaInputEnabled] = useState(false);

  const applyKannadaInput = useCallback(
    (value: string) =>
      kannadaInputEnabled ? transliterateToKannada(value) : value,
    [kannadaInputEnabled]
  );
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [trackedBusId, setTrackedBusId] = useState<string | null>(() => {
    const trackParam = new URLSearchParams(window.location.search).get('track');
    return trackParam ? trackParam.trim().toUpperCase() : null;
  });
  const [selectedBusId, setSelectedBusId] = useState<string | null>(() => {
    const trackParam = new URLSearchParams(window.location.search).get('track');
    return trackParam ? trackParam.trim().toUpperCase() : null;
  });
  const [roadRoute, setRoadRoute] = useState<RoadRouteInfo | null>(null);
  const [roadRouteLoading, setRoadRouteLoading] = useState(false);
  const lastRoadPointsRef = useRef<{
    driverId: string;
    busLat: number;
    busLng: number;
    userLat: number;
    userLng: number;
  } | null>(null);
  const [focusLatLng, setFocusLatLng] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  // Stop Proximity Push Alert State
  const [selectedStopChoice, setSelectedStopChoice] = useState<string>('__pin__');
  const [alertThresholdKm, setAlertThresholdKm] = useState<number>(1);
  const [activeAlertRule, setActiveAlertRule] = useState<StopAlertRule | null>(
    null
  );
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(getNotificationPermission);

  // Manual Location Map Pick Mode (activated only from tracked bus details)
  const [manualPickMode, setManualPickMode] = useState(false);

  const liveBusesRef = useRef(liveBuses);
  liveBusesRef.current = liveBuses;

  useEffect(() => {
    const unsub = listenForSWNotificationClicks((data) => {
      if (data.driverId) {
        const cleanId = data.driverId.trim().toUpperCase();
        setView('track');
        setTrackedBusId(cleanId);
        setSelectedBusId(cleanId);
        const match = liveBusesRef.current.find((b) => b.driverId === cleanId);
        if (match) {
          setFocusLatLng({ lat: match.lat, lng: match.lng });
        }
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (trackedBusId && !liveBuses.some((b) => b.driverId === trackedBusId)) {
      setTrackedBusId(null);
      setSelectedBusId(null);
      setRoadRoute(null);
      lastRoadPointsRef.current = null;
    }
  }, [liveBuses, trackedBusId]);

  const detectUserLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError(
        'Geolocation is unavailable in this browser. Tap the map or enter a location manually.'
      );
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const label = await reverseGeocode(lat, lng);
        setUserLocation({ lat, lng, label, source: 'gps' });
        setFocusLatLng({ lat, lng });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enter your stop manually or tap the map to place your pin.'
            : 'Unable to acquire GPS fix. Enter a location manually or tap the map.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    if (view === 'track' && !userLocation && !locating && !locationError) {
      detectUserLocation();
    }
  }, [view, userLocation, locating, locationError, detectUserLocation]);

  const handleUseLocationForTimings = useCallback(async () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported by this browser.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const label = await reverseGeocode(lat, lng);
        setUserLocation({ lat, lng, label, source: 'gps' });
        const primaryLocality = label.split(',')[0]?.trim() || '';
        if (primaryLocality) {
          setUserLocationQuery(primaryLocality);
        }
        setLocating(false);
      },
      () => {
        setLocating(false);
        setLocationError(
          'Could not read your GPS location. Please type your boarding stop manually.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  // Strict Passing-Through Filtering when Destination is searched:
  // If user searches a destination AND user location is provided, ONLY show buses passing through userLocationQuery on the way to destinationQuery!
  const filteredTimings = useMemo(() => {
    const fromQ = userLocationQuery.trim().toLowerCase();
    const destQ = destinationQuery.trim().toLowerCase();

    return timings.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;

      const orderedStops = [t.startPoint, ...t.stops, t.endPoint].map((s) =>
        s.toLowerCase()
      );

      // When searching a destination:
      if (destQ) {
        // Require user location to filter buses passing through user location
        if (!fromQ) {
          return false;
        }
        const fromIndex = orderedStops.findIndex((s) => s.includes(fromQ));
        const destIndex = orderedStops.findIndex(
          (s, idx) => idx > fromIndex && s.includes(destQ)
        );
        return fromIndex !== -1 && destIndex !== -1 && fromIndex < destIndex;
      }

      // If only User Location is entered (no destination yet), show buses passing through User Location or matching Bus No. / Route
      if (fromQ) {
        return (
          t.busNo.toLowerCase().includes(fromQ) ||
          t.route.toLowerCase().includes(fromQ) ||
          orderedStops.some((s) => s.includes(fromQ))
        );
      }

      return true;
    });
  }, [timings, userLocationQuery, destinationQuery, statusFilter]);

  const hasTimingSearch =
    userLocationQuery.trim().length > 0 || destinationQuery.trim().length > 0;

  const visibleTimings = useMemo(
    () => (hasTimingSearch ? filteredTimings : filteredTimings.slice(0, 3)),
    [filteredTimings, hasTimingSearch]
  );

  const needsLocationForDestSearch =
    destinationQuery.trim().length > 0 && userLocationQuery.trim().length === 0;

  const enrichedLiveBuses = useMemo(() => {
    const q = routeQuery.trim().toLowerCase();
    const matching = liveBuses.filter((b) => {
      if (!q) return true;
      const haystack = [
        b.busNo,
        b.startPoint,
        b.endPoint,
        ...b.routeStops,
        b.driverName,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return matching.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [liveBuses, routeQuery]);

  const hasLiveSearch = routeQuery.trim().length > 0;

  const visibleLiveBuses = useMemo(() => {
    if (hasLiveSearch) return enrichedLiveBuses;
    if (trackedBusId) {
      const tracked = enrichedLiveBuses.find(
        (b) => b.driverId === trackedBusId
      );
      if (tracked) {
        const others = enrichedLiveBuses.filter(
          (b) => b.driverId !== trackedBusId
        );
        return [tracked, ...others].slice(0, 3);
      }
    }
    return enrichedLiveBuses.slice(0, 3);
  }, [enrichedLiveBuses, hasLiveSearch, trackedBusId]);

  const mapBuses = useMemo(
    () =>
      trackedBusId
        ? enrichedLiveBuses.filter((b) => b.driverId === trackedBusId)
        : [],
    [enrichedLiveBuses, trackedBusId]
  );

  const trackedBus = mapBuses[0] ?? null;

  useEffect(() => {
    if (!trackedBus || !userLocation) {
      setRoadRoute(null);
      setRoadRouteLoading(false);
      lastRoadPointsRef.current = null;
      return;
    }

    const prev = lastRoadPointsRef.current;
    if (prev && prev.driverId !== trackedBus.driverId) {
      setRoadRoute(null);
      lastRoadPointsRef.current = null;
    } else if (prev && prev.driverId === trackedBus.driverId) {
      const busMovedKm = haversineDistanceKm(
        prev.busLat,
        prev.busLng,
        trackedBus.lat,
        trackedBus.lng
      );
      const userMovedKm = haversineDistanceKm(
        prev.userLat,
        prev.userLng,
        userLocation.lat,
        userLocation.lng
      );
      // Skip refetching road geometry if neither moved more than 40 meters
      if (busMovedKm < 0.04 && userMovedKm < 0.04) {
        return;
      }
    }

    const controller = new AbortController();
    setRoadRouteLoading(true);
    void fetchRoadRouteInfo(
      { lat: trackedBus.lat, lng: trackedBus.lng },
      { lat: userLocation.lat, lng: userLocation.lng },
      controller.signal
    ).then((info) => {
      if (controller.signal.aborted) return;
      if (info) {
        lastRoadPointsRef.current = {
          driverId: trackedBus.driverId,
          busLat: trackedBus.lat,
          busLng: trackedBus.lng,
          userLat: userLocation.lat,
          userLng: userLocation.lng,
        };
        setRoadRoute(info);
      }
      setRoadRouteLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [
    trackedBus?.driverId,
    trackedBus?.lat,
    trackedBus?.lng,
    userLocation?.lat,
    userLocation?.lng,
  ]);

  const handleMapClickToSetUserPin = useCallback(
    async (lat: number, lng: number) => {
      if (!manualPickMode) return;
      setManualPickMode(false);
      setLocationError(null);
      if (!userLocation) {
        setSelectedStopChoice('__pin__');
      }
      const fallbackLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      setUserLocation({ lat, lng, label: fallbackLabel, source: 'manual' });
      const label = await reverseGeocode(lat, lng);
      setUserLocation((prev) =>
        prev &&
        prev.source === 'manual' &&
        Math.abs(prev.lat - lat) < 1e-6 &&
        Math.abs(prev.lng - lng) < 1e-6
          ? { lat, lng, label, source: 'manual' }
          : prev
      );
    },
    [manualPickMode, userLocation]
  );

  const trackedBusStopChoices = useMemo(() => {
    if (!trackedBus) return [];
    const seen = new Set<string>();
    const stops: string[] = [];
    for (const s of [
      trackedBus.startPoint,
      ...trackedBus.routeStops,
      trackedBus.endPoint,
    ]) {
      const trimmed = s.trim();
      if (trimmed && !seen.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase());
        stops.push(trimmed);
      }
    }
    return stops;
  }, [trackedBus]);

  useEffect(() => {
    setAlertError(null);
    setManualPickMode(false);
    if (!trackedBus) return;
    if (userLocation) {
      setSelectedStopChoice('__pin__');
    } else if (trackedBusStopChoices.length > 0) {
      setSelectedStopChoice(trackedBusStopChoices[0]);
    }
  }, [trackedBus?.driverId]);

  const handleArmStopAlert = useCallback(async () => {
    if (!trackedBus) return;
    setAlertError(null);
    setAlertBusy(true);

    try {
      let stopLabel = '';
      let stopLat = 0;
      let stopLng = 0;

      if (selectedStopChoice === '__pin__') {
        if (!userLocation) {
          setAlertError(
            lang === 'kn'
              ? 'ದಯವಿಟ್ಟು ಮೊದಲು "ನನ್ನ GPS" ಒತ್ತಿ ಅಥವಾ ನಕ್ಷೆಯಲ್ಲಿ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಗುರುತಿಸಿ.'
              : 'Tap My GPS or click the map first to place your pin, or select a named route stop.'
          );
          setAlertBusy(false);
          return;
        }
        stopLabel = userLocation.label || t.currentPinStop;
        stopLat = userLocation.lat;
        stopLng = userLocation.lng;
      } else {
        const resolved = await geocodePlace(selectedStopChoice, {
          lat: trackedBus.lat,
          lng: trackedBus.lng,
        });
        if (!resolved) {
          setAlertError(t.stopGeocodeFailed);
          setAlertBusy(false);
          return;
        }
        stopLabel = selectedStopChoice;
        stopLat = resolved.lat;
        stopLng = resolved.lng;
      }

      const result = await subscribeToStopPush({
        sessionId: getSessionId(),
        driverId: trackedBus.driverId,
        busNo: trackedBus.busNo,
        stopLabel,
        stopLat,
        stopLng,
        thresholdKm: alertThresholdKm,
      });

      setNotificationPermission(result.permission);
      if (!result.ok) {
        setAlertError(result.error || 'Could not enable stop arrival alert.');
        setAlertBusy(false);
        return;
      }

      setActiveAlertRule({
        driverId: trackedBus.driverId,
        busNo: trackedBus.busNo,
        stopLabel,
        stopLat,
        stopLng,
        thresholdKm: alertThresholdKm,
        pushEnabled: result.pushEnabled,
        createdAt: Date.now(),
      });
    } finally {
      setAlertBusy(false);
    }
  }, [
    trackedBus,
    selectedStopChoice,
    userLocation,
    alertThresholdKm,
    lang,
    t.currentPinStop,
    t.stopGeocodeFailed,
  ]);

  const handleDisableStopAlert = useCallback(async () => {
    const targetDriverId =
      activeAlertRule?.driverId || trackedBus?.driverId || '';
    if (!targetDriverId) {
      setActiveAlertRule(null);
      return;
    }
    setAlertBusy(true);
    await unsubscribeFromStopPush(getSessionId(), targetDriverId);
    setActiveAlertRule(null);
    setAlertError(null);
    setAlertBusy(false);
  }, [activeAlertRule?.driverId, trackedBus?.driverId]);

  // --- HOME VIEW ---
  if (view === 'home') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-3 sm:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
            <button
              type="button"
              onClick={() => setView('home')}
              className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.appName}
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton lang={lang} />
              <LanguageToggle lang={lang} onToggle={onToggleLang} />
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
              <button
                type="button"
                onClick={() => setView('track')}
                className="px-2.5 sm:px-4 py-2 min-h-[40px] sm:min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.liveMap}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
            <div className="w-full h-48 sm:h-64 md:h-72 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 mb-8 shadow-xs">
              {!heroImageFailed ? (
                <img
                  src={heroBusImage}
                  alt="Modern electric city transit bus on an urban avenue"
                  onError={() => setHeroImageFailed(true)}
                  className="w-full h-full object-cover object-[50%_62%]"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-blue-950 flex flex-col items-center justify-center p-8 text-center">
                  <Bus className="w-12 h-12 text-blue-400 mb-3" />
                  <p className="text-sm font-medium text-slate-200">
                    {t.appName}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-6">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-blue-700 dark:text-blue-400 mb-2">
                  {t.tagline}
                </p>
                <h1
                  className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.15] mb-3"
                  style={{ textWrap: 'balance' }}
                >
                  {t.heroTitle}
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                  {t.heroSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.99 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setView('timings')}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-2xl p-6 transition-colors shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 min-h-[176px] flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0 group-hover:bg-blue-700 group-hover:text-white transition-colors">
                      <Clock className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {timings.length} {t.routesCount}
                    </span>
                  </div>
                  <div className="mt-5 flex items-end justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                        {t.busTiming}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400">
                        {t.busTimingDesc}
                      </p>
                    </div>
                    <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.99 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setView('track')}
                  className="group text-left bg-slate-900 dark:bg-blue-700 border border-slate-900 dark:border-blue-600 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-2xl p-6 transition-colors shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 min-h-[176px] flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-12 h-12 rounded-xl bg-blue-600 dark:bg-white/15 text-white flex items-center justify-center shrink-0">
                      <Navigation className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-mono text-slate-300 dark:text-blue-100 tabular-nums">
                      {liveBuses.length} {t.liveNow}
                    </span>
                  </div>
                  <div className="mt-5 flex items-end justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-white mb-1">
                        {t.trackBus}
                      </h2>
                      <p className="text-sm text-slate-300 dark:text-blue-100">
                        {t.trackBusDesc}
                      </p>
                    </div>
                    <ArrowRight className="w-5 h-5 text-slate-300 group-hover:text-white shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </motion.button>
              </div>
            </div>
          </div>
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>{t.appName}</span>
            <div className="flex items-center gap-4">
              <span>{t.tagline}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenOperations}
                className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {t.operationsLink}
              </button>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  // --- BUS TIMING TABLE VIEW ---
  if (view === 'timings') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-3 sm:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setView('home')}
                aria-label={t.back}
                className="min-w-[40px] sm:min-w-[44px] min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">{t.back}</span>
              </button>
              <h1 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                {t.busTiming}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton lang={lang} />
              <LanguageToggle lang={lang} onToggle={onToggleLang} />
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
              <button
                type="button"
                onClick={() => setView('track')}
                className="px-2.5 sm:px-4 py-2 min-h-[40px] sm:min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.trackBus}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 mb-6 space-y-4">
            {/* Passing-Through Filter Bar: Your Location + Destination */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.yourLocationLabel}
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-blue-700 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={userLocationQuery}
                    onChange={(e) =>
                      setUserLocationQuery(applyKannadaInput(e.target.value))
                    }
                    placeholder={t.yourLocationPlaceholder}
                    className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 transition-colors"
                  />
                  {userLocationQuery && (
                    <button
                      type="button"
                      onClick={() => setUserLocationQuery('')}
                      aria-label="Clear user location"
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.destinationLabel}
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={destinationQuery}
                    onChange={(e) =>
                      setDestinationQuery(applyKannadaInput(e.target.value))
                    }
                    placeholder={t.destinationPlaceholder}
                    className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 transition-colors"
                  />
                  {destinationQuery && (
                    <button
                      type="button"
                      onClick={() => setDestinationQuery('')}
                      aria-label="Clear destination"
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-2 flex gap-2">
                <button
                  type="button"
                  onClick={handleUseLocationForTimings}
                  disabled={locating}
                  className="flex-1 min-h-[44px] px-3 py-2.5 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 disabled:opacity-60 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Crosshair className="w-4 h-4 shrink-0" />
                  <span>{locating ? t.locating : t.useGps}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg overflow-x-auto">
                  {(['All', 'On Time', 'Delayed', 'Scheduled'] as const).map(
                    (status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setStatusFilter(status)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          statusFilter === status
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {status === 'All'
                          ? t.all
                          : status === 'On Time'
                          ? t.onTime
                          : status === 'Delayed'
                          ? t.delayed
                          : t.scheduled}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setKannadaInputEnabled((v) => !v)}
                  aria-pressed={kannadaInputEnabled}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    kannadaInputEnabled
                      ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-600 dark:border-blue-600'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.kannadaTyping}</span>
                </button>
              </div>

              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t.clickRowHint}
              </span>
            </div>

            {userLocation && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                GPS:{' '}
                <span className="font-medium text-slate-900 dark:text-white">
                  {userLocation.label}
                </span>
              </p>
            )}
            {locationError && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {locationError}
              </p>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                ...
              </div>
            ) : needsLocationForDestSearch ? (
              <div className="p-10 text-center">
                <p className="text-base font-semibold text-slate-900 dark:text-white mb-2">
                  {t.needLocationForDest} ("{destinationQuery}")
                </p>
                <button
                  type="button"
                  onClick={handleUseLocationForTimings}
                  className="mt-2 px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-2 cursor-pointer"
                >
                  <Crosshair className="w-4 h-4" />
                  <span>{t.detectMyLocation}</span>
                </button>
              </div>
            ) : filteredTimings.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-base font-semibold text-slate-900 dark:text-white mb-1">
                  {timings.length === 0
                    ? lang === 'kn'
                      ? 'ಇನ್ನೂ ಯಾವುದೇ ಬಸ್ ವೇಳಾಪಟ್ಟಿಗಳನ್ನು ಸೇರಿಸಲಾಗಿಲ್ಲ'
                      : 'No bus timings have been added yet'
                    : lang === 'kn'
                    ? userLocationQuery
                      ? `"${userLocationQuery}" ಮೂಲಕ ಹಾದುಹೋಗುವ ಬಸ್‌ಗಳು ಕಂಡುಬಂದಿಲ್ಲ`
                      : 'ಹೊಂದಾಣಿಕೆಯಾಗುವ ಬಸ್‌ಗಳು ಕಂಡುಬಂದಿಲ್ಲ'
                    : userLocationQuery
                    ? `No matching buses passing through "${userLocationQuery}"${
                        destinationQuery ? ` toward "${destinationQuery}"` : ''
                      }`
                    : 'No matching buses found'}
                </p>
                {(userLocationQuery || destinationQuery || statusFilter !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserLocationQuery('');
                      setDestinationQuery('');
                      setStatusFilter('All');
                    }}
                    className="mt-3 px-4 py-2 min-h-[44px] text-sm font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg cursor-pointer"
                  >
                    {t.all}
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-3.5 px-4 whitespace-nowrap">
                        {t.busNo}
                      </th>
                      <th className="py-3.5 px-4 whitespace-nowrap">
                        {t.departureTime}
                      </th>
                      <th className="py-3.5 px-4 whitespace-nowrap">
                        {t.arrivalTime}
                      </th>
                      <th className="py-3.5 px-4 whitespace-nowrap text-blue-700 dark:text-blue-400">
                        {userLocationQuery.trim()
                          ? lang === 'kn'
                            ? `"${userLocationQuery.trim()}" ಬಳಿ ಆಗಮನ`
                            : `Arriving at ${userLocationQuery.trim()}`
                          : t.arrivingAtStopCol}
                      </th>
                      <th className="py-3.5 px-4 min-w-[220px]">
                        {t.route}
                      </th>
                      <th className="py-3.5 px-4 min-w-[200px]">
                        {t.stopsVia}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {visibleTimings.map((item) => {
                      const isExpanded = expandedTimingId === item.id;
                      const matchedLive = liveBuses.find((b) => {
                        if (
                          b.busNo.trim().toUpperCase() !==
                          item.busNo.trim().toUpperCase()
                        ) {
                          return false;
                        }
                        const norm = (s: string) =>
                          s.trim().replace(/\s+/g, ' ').toLowerCase();
                        return (
                          norm(b.startPoint) === norm(item.startPoint) &&
                          norm(b.endPoint) === norm(item.endPoint)
                        );
                      });
                      const schedule = computeStopScheduleForTiming(
                        item,
                        matchedLive
                      );
                      const userStopMatch = findUserLocationArrival(
                        schedule.stopTimes,
                        userLocationQuery
                      );
                      const fromQ = userLocationQuery.trim().toLowerCase();
                      const destQ = destinationQuery.trim().toLowerCase();

                      return (
                        <tr
                          key={item.id}
                          onClick={() =>
                            setExpandedTimingId(isExpanded ? null : item.id)
                          }
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap tabular-nums align-top">
                            <span className="inline-flex items-center gap-1.5">
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                              {item.busNo}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums align-top">
                            {schedule.effectiveDeparture}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums align-top">
                            {schedule.effectiveArrival}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap align-top">
                            {userStopMatch ? (
                              <div>
                                <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  {userStopMatch.time}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  at {userStopMatch.stop}
                                  {schedule.isLiveAdjusted
                                    ? ` · ${t.liveScheduleBadge}`
                                    : ''}
                                </div>
                              </div>
                            ) : userLocationQuery.trim() ? (
                              <span className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                                {schedule.effectiveDeparture} →{' '}
                                {schedule.effectiveArrival}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                {t.enterStopForTime}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white align-top">
                            <div>{item.route}</div>
                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                {schedule.stopTimes.map(
                                  ({ stop, time }, idx) => {
                                    const lower = stop.toLowerCase();
                                    const isUserStop =
                                      fromQ && lower.includes(fromQ);
                                    const isDestStop =
                                      destQ && lower.includes(destQ);
                                    return (
                                      <span
                                        key={`${stop}-${idx}`}
                                        className="inline-flex items-center gap-2"
                                      >
                                        <span
                                          className={
                                            isUserStop
                                              ? 'font-bold text-emerald-700 dark:text-emerald-400 underline'
                                              : isDestStop
                                              ? 'font-bold text-blue-700 dark:text-blue-400 underline'
                                              : idx === 0 ||
                                                idx ===
                                                  schedule.stopTimes.length - 1
                                              ? 'font-semibold text-slate-900 dark:text-white'
                                              : ''
                                          }
                                        >
                                          {stop}{' '}
                                          <span className="font-mono text-[11px] opacity-80 tabular-nums">
                                            ({time})
                                          </span>
                                        </span>
                                        {idx <
                                          schedule.stopTimes.length - 1 && (
                                          <ArrowRight className="w-3 h-3 text-slate-400" />
                                        )}
                                      </span>
                                    );
                                  }
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 align-top">
                            {item.stops.length > 0
                              ? item.stops.join(' · ')
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!hasTimingSearch && filteredTimings.length > 3 && (
                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
                    {t.showingTopBusesHint} ({filteredTimings.length})
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  // --- TRACK BUS VIEW ---
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setManualPickMode(false);
                  setView('home');
                }}
                aria-label={t.back}
                className="min-w-[40px] sm:min-w-[44px] min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">{t.back}</span>
              </button>
              <h1 className="text-base sm:text-xl font-bold text-slate-900 dark:text-white truncate">
                {t.trackBus}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton lang={lang} />
              <LanguageToggle lang={lang} onToggle={onToggleLang} />
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
              <button
                type="button"
                onClick={() => {
                  setManualPickMode(false);
                  detectUserLocation();
                }}
                disabled={locating}
                className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Crosshair className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>{locating ? t.locating : t.myGps}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6">
          {approachingAlert && (() => {
            const alertMatchesMapTarget =
              Boolean(
                trackedBus &&
                  trackedBus.driverId === approachingAlert.driverId &&
                  roadRoute &&
                  userLocation &&
                  ((typeof approachingAlert.stopLat === 'number' &&
                    typeof approachingAlert.stopLng === 'number' &&
                    haversineDistanceKm(
                      userLocation.lat,
                      userLocation.lng,
                      approachingAlert.stopLat,
                      approachingAlert.stopLng
                    ) <= 0.25) ||
                    (activeAlertRule?.driverId === approachingAlert.driverId &&
                      selectedStopChoice === '__pin__'))
              );
            const displayDistanceKm = alertMatchesMapTarget && roadRoute
              ? roadRoute.distanceKm
              : approachingAlert.distanceKm;
            const displayEtaMinutes = alertMatchesMapTarget && roadRoute
              ? roadRoute.durationMinutes
              : approachingAlert.etaMinutes;

            return (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 px-4 py-3 flex items-center justify-between gap-3 shadow-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                      Bus {approachingAlert.busNo} — {t.approachingAlertPrefix}{' '}
                      {approachingAlert.stopLabel}
                    </p>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300 font-mono tabular-nums">
                      {displayDistanceKm.toFixed(1)} km ·{' '}
                      {displayEtaMinutes === 0
                        ? 'Arriving now'
                        : `~${displayEtaMinutes} min ETA`}
                    </p>
                  </div>
                </div>
                {onDismissApproachingAlert && (
                  <button
                    type="button"
                    onClick={onDismissApproachingAlert}
                    aria-label={t.close}
                    className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-emerald-800 dark:text-emerald-200 hover:bg-emerald-200/60 dark:hover:bg-emerald-900 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section className="lg:col-span-5 flex flex-col gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label
                    htmlFor="track-route-search"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {t.trackRouteLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => setKannadaInputEnabled((v) => !v)}
                    aria-pressed={kannadaInputEnabled}
                    className={`min-h-[32px] px-2.5 py-1 text-[11px] font-semibold rounded-md border flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      kannadaInputEnabled
                        ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-600 dark:border-blue-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Keyboard className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.kannadaTyping}</span>
                  </button>
                </div>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="track-route-search"
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={routeQuery}
                    onChange={(e) =>
                      setRouteQuery(applyKannadaInput(e.target.value))
                    }
                    placeholder={t.trackRoutePlaceholder}
                    className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 transition-colors"
                  />
                  {routeQuery && (
                    <button
                      type="button"
                      onClick={() => setRouteQuery('')}
                      aria-label="Clear route search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <MapPin className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    {userLocation ? (
                      <span>
                        <strong className="text-slate-900 dark:text-white">
                          {userLocation.label}
                        </strong>{' '}
                        ({userLocation.source === 'gps' ? 'GPS' : 'Manual'})
                      </span>
                    ) : (
                      <span>
                        {lang === 'kn'
                          ? 'ನೇರ ETA ಗಾಗಿ "ನನ್ನ GPS" ಒತ್ತಿ ಅಥವಾ ಬಸ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ "ಕೈಯಾರೆ ಸ್ಥಳ" ಬಳಸಿ.'
                          : 'Tap My GPS, or track a bus and click Manual Location to set your spot on the map.'}
                      </span>
                    )}
                  </div>
                </div>
                {locationError && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    {locationError}
                  </p>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex-1 flex flex-col">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
                  <span>{t.liveBuses}</span>
                  <span className="font-mono tabular-nums">
                    {!hasLiveSearch && enrichedLiveBuses.length > 3
                      ? `${visibleLiveBuses.length} / ${enrichedLiveBuses.length}`
                      : enrichedLiveBuses.length}{' '}
                    {t.active}
                  </span>
                </div>

                {visibleLiveBuses.length === 0 ? (
                  <div className="p-6 text-center flex-1 flex flex-col items-center justify-center">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                      {routeQuery
                        ? `"${routeQuery}"`
                        : t.noLiveBuses}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                      {t.noLiveBusesSub}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 overflow-y-auto max-h-[520px]">
                      {visibleLiveBuses.map((bus) => {
                      const isTracked = bus.driverId === trackedBusId;
                      const cardinal = bearingToCardinal(bus.heading);
                      const hasIncident =
                        bus.busStatus && bus.busStatus !== 'Normal';
                      return (
                        <div
                          key={bus.driverId}
                          className={`p-4 transition-colors ${
                            isTracked
                              ? 'bg-blue-50/70 dark:bg-blue-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-sm flex-wrap">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {bus.busNo}
                                </span>
                                <span
                                  className="text-slate-400"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {bus.startPoint} → {bus.endPoint}
                                </span>
                              </div>

                              {bus.routeStops.length > 0 && (
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                  Via: {bus.routeStops.join(' · ')}
                                </p>
                              )}

                              {(bus.departureTime || bus.reachingTime) && (
                                <p className="text-xs font-mono text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                                  {t.departureTime}: {bus.departureTime || '--:--'}{' '}
                                  · {t.reachingTime}: {bus.reachingTime || '--:--'}
                                </p>
                              )}

                              {hasIncident && (
                                <p
                                  className={`mt-1.5 text-xs font-semibold flex items-center gap-1.5 ${
                                    bus.busStatus === 'Delayed'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {t.incidentLabels[bus.busStatus] ||
                                      bus.busStatus}
                                    {bus.statusNote
                                      ? ` — ${bus.statusNote}`
                                      : ''}
                                  </span>
                                </p>
                              )}
                            </div>

                            <div className="flex flex-col items-end gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isTracked) {
                                    setTrackedBusId(null);
                                    setSelectedBusId(null);
                                    setManualPickMode(false);
                                  } else {
                                    setTrackedBusId(bus.driverId);
                                    setSelectedBusId(bus.driverId);
                                    setFocusLatLng({ lat: bus.lat, lng: bus.lng });
                                    setManualPickMode(false);
                                  }
                                }}
                                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                  isTracked
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white'
                                }`}
                              >
                                <Navigation className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {isTracked ? t.trackingActiveBtn : t.trackBusBtn}
                                </span>
                              </button>

                              {isTracked && (
                                <div className="text-right flex flex-col items-end gap-1.5">
                                  {!userLocation ? null : roadRouteLoading && !roadRoute ? (
                                    <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                                      {lang === 'kn' ? 'ಮಾರ್ಗ...' : 'Routing...'}
                                    </div>
                                  ) : roadRoute ? (
                                    <>
                                      <div className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                                        {formatEtaText(roadRoute.durationMinutes)}
                                      </div>
                                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        {roadRoute.distanceKm.toFixed(1)} km{' '}
                                        {lang === 'kn' ? '(ರಸ್ತೆ)' : 'by road'}
                                      </div>
                                    </>
                                  ) : (
                                    <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                      Road N/A
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setManualPickMode((prev) => !prev)
                                    }
                                    aria-pressed={manualPickMode}
                                    className={`min-h-[30px] px-2.5 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                                      manualPickMode
                                        ? 'border-blue-600 bg-blue-700 text-white dark:bg-blue-600 dark:border-blue-500'
                                        : 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300'
                                    }`}
                                  >
                                    <MapPin className="w-3 h-3" />
                                    <span>
                                      {manualPickMode
                                        ? `${t.manualLocationBtn} (${t.cancelBtn})`
                                        : t.manualLocationBtn}
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <div className="flex items-center gap-1.5">
                              <Compass
                                className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0 transition-transform"
                                style={
                                  typeof bus.heading === 'number'
                                    ? {
                                        transform: `rotate(${Math.round(
                                          bus.heading
                                        )}deg)`,
                                      }
                                    : undefined
                                }
                              />
                              <span>
                                {bus.directionText || `Heading ${cardinal.full}`}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {bus.speedKmh} km/h
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                    {!hasLiveSearch && enrichedLiveBuses.length > 3 && (
                      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
                        {t.showingTopBusesHint} ({enrichedLiveBuses.length})
                      </div>
                    )}
                  </>
                )}
              </div>

              {trackedBus && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {t.stopAlertTitle}
                      </h2>
                    </div>
                    {activeAlertRule?.driverId === trackedBus.driverId && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t.alertArmedStatus}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t.stopAlertDesc}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="stop-alert-select"
                        className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                      >
                        {t.selectStopLabel}
                      </label>
                      <select
                        id="stop-alert-select"
                        value={selectedStopChoice}
                        onChange={(e) => setSelectedStopChoice(e.target.value)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="__pin__">
                          {t.currentPinStop}
                          {userLocation
                            ? ` (${userLocation.label.split(',')[0]})`
                            : ''}
                        </option>
                        {trackedBusStopChoices.map((stop) => (
                          <option key={stop} value={stop}>
                            {stop}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        {t.alertRadiusLabel}
                      </span>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
                        {[
                          { km: 0.5, label: '500 m' },
                          { km: 1, label: '1 km' },
                          { km: 2, label: '2 km' },
                        ].map((opt) => (
                          <button
                            key={opt.km}
                            type="button"
                            onClick={() => setAlertThresholdKm(opt.km)}
                            className={`py-1.5 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                              alertThresholdKm === opt.km
                                ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {alertError && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {alertError}
                    </p>
                  )}

                  {notificationPermission === 'denied' && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {t.permissionDeniedHint}
                    </p>
                  )}

                  {activeAlertRule?.driverId === trackedBus.driverId ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-slate-700 dark:text-slate-300">
                        <strong className="font-semibold">
                          {activeAlertRule.stopLabel}
                        </strong>{' '}
                        (≤{' '}
                        {activeAlertRule.thresholdKm < 1
                          ? `${Math.round(activeAlertRule.thresholdKm * 1000)} m`
                          : `${activeAlertRule.thresholdKm} km`}
                        )
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDisableStopAlert()}
                        disabled={alertBusy}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <BellOff className="w-3.5 h-3.5" />
                        <span>{t.disableStopAlert}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleArmStopAlert()}
                      disabled={alertBusy}
                      className="w-full min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <BellRing className="w-4 h-4 shrink-0" />
                      <span>
                        {alertBusy ? t.resolvingStop : t.enableStopAlert}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="relative lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden h-[440px] sm:h-[540px] lg:h-[calc(100vh-132px)] min-h-[400px]">
              {manualPickMode ? (
                <div className="absolute top-3 left-14 right-3 z-[500] flex justify-center pointer-events-none">
                  <div className="pointer-events-auto bg-blue-700 dark:bg-blue-600 text-white text-xs font-semibold px-3.5 py-2 rounded-lg shadow-md border border-blue-500 flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>{t.tapMapToSetLocationHint}</span>
                    <button
                      type="button"
                      onClick={() => setManualPickMode(false)}
                      className="px-2 py-0.5 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {t.cancelBtn}
                    </button>
                  </div>
                </div>
              ) : (
                enrichedLiveBuses.length > 0 &&
                !trackedBusId && (
                  <div className="pointer-events-none absolute top-3 left-14 right-3 z-[500] flex justify-center">
                    <div className="bg-slate-900/90 dark:bg-slate-950/90 text-white text-xs font-medium px-3.5 py-2 rounded-lg shadow-md border border-slate-700/70">
                      {t.selectBusToTrackHint}
                    </div>
                  </div>
                )
              )}
              <LiveTransitMap
                userLocation={userLocation}
                liveBuses={mapBuses}
                selectedBusId={selectedBusId}
                roadRoute={roadRoute}
                onSelectBus={(id) => setSelectedBusId(id)}
                onMapClick={
                  manualPickMode ? handleMapClickToSetUserPin : undefined
                }
                focusLatLng={focusLatLng}
                theme={theme}
                className={manualPickMode ? 'mybus-map-pick' : ''}
              />
            </section>
          </div>
        </main>
      </div>
    );
  }
