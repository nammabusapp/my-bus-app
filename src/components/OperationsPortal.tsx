import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Bell,
  Bus,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Edit3,
  Eye,
  FileCheck,
  FolderOpen,
  ImagePlus,
  Keyboard,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { useMyBusRealtime } from '../hooks/useMyBusRealtime';
import { TRANSLATIONS } from '../i18n/translations';
import {
  AdminSubView,
  AppLang,
  BusIncidentStatus,
  BusTiming,
  CompletedTour,
  DriverProfile,
  DriverRecord,
  LiveBus,
  OpsMode,
  RoadRouteInfo,
  StoppedBusAlert,
  ThemeMode,
} from '../types';
import {
  calculateBearing,
  fetchRoadRouteInfo,
  fetchRoadRoutePolyline,
  formatEtaText,
  geocodePlace,
  haversineDistanceKm,
  placeMatchesQuery,
} from '../utils/geo';
import {
  clearMemoryAdminSession,
  clearMemoryDriverSession,
  getClientDeviceIdentifiers,
  getMemoryAdminSession,
  getMemoryDriverSession,
  setMemoryAdminSession,
  setMemoryDriverSession,
} from '../utils/authMemory';
import { transliterateToKannada } from '../utils/kannada';
import { LanguageToggle } from './LanguageToggle';
import { LiveTransitMap } from './LiveTransitMap';
import { PerformanceOverview } from './PerformanceOverview';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggle } from './ThemeToggle';
import heroBusImage from '../assets/images/hero_modern_bus_1795111364827.jpg';

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

function isSafeDataImageUrl(value: string): boolean {
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(
    value.trim()
  );
}

function resolveGpsSpeedMs(
  pos: GeolocationPosition,
  prevFix: { lat: number; lng: number; time: number } | null
): number {
  const rawSpeed = pos.coords.speed;
  if (typeof rawSpeed === 'number' && Number.isFinite(rawSpeed) && rawSpeed >= 0) {
    const kmh = rawSpeed * 3.6;
    return kmh < 1.5 ? 0 : Math.min(110 / 3.6, rawSpeed);
  }
  const accuracy =
    typeof pos.coords.accuracy === 'number' &&
    Number.isFinite(pos.coords.accuracy) &&
    pos.coords.accuracy > 0
      ? pos.coords.accuracy
      : null;
  if (prevFix && (accuracy === null || accuracy <= 45)) {
    const dtSec = (Date.now() - prevFix.time) / 1000;
    if (dtSec >= 2) {
      const movedMeters =
        haversineDistanceKm(
          prevFix.lat,
          prevFix.lng,
          pos.coords.latitude,
          pos.coords.longitude
        ) * 1000;
      const minMoveMeters = Math.max(12, (accuracy ?? 15) * 0.5);
      if (movedMeters > minMoveMeters) {
        const estMs = movedMeters / dtSec;
        const estKmh = estMs * 3.6;
        if (estKmh >= 2 && estKmh <= 105) {
          return estMs;
        }
      }
    }
  }
  return 0;
}

async function compressImageFile(file: File): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please upload a PNG, JPG, or WebP image.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = objectUrl;
    });
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (dataUrl.length > 1_200_000) {
      throw new Error('Image is still too large after compression.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

type DriverStep = 'login' | 'permission' | 'route';

const INCIDENT_STATUSES: BusIncidentStatus[] = [
  'Normal',
  'Delayed',
  'Punctured',
  'Breakdown',
  'Accident',
  'Road Block',
];

interface TimingFormState {
  id?: string;
  busNo: string;
  startPoint: string;
  endPoint: string;
  stopsText: string;
  departureTime: string;
  arrivalTime: string;
}

const EMPTY_FORM: TimingFormState = {
  busNo: '',
  startPoint: '',
  endPoint: '',
  stopsText: '',
  departureTime: '',
  arrivalTime: '',
};

function computeScheduleDurationMinutes(dep: string, reach: string): number | null {
  const m1 = /^(\d{2}):(\d{2})$/.exec(dep.trim());
  const m2 = /^(\d{2}):(\d{2})$/.exec(reach.trim());
  if (!m1 || !m2) return null;
  const start = Number(m1[1]) * 60 + Number(m1[2]);
  let end = Number(m2[1]) * 60 + Number(m2[2]);
  if (end < start) end += 1440;
  return end - start;
}

interface OperationsPortalProps {
  initialMode: OpsMode;
  theme: ThemeMode;
  onToggleTheme: () => void;
  lang: AppLang;
  onToggleLang: () => void;
  onBackToUser: () => void;
}

export function OperationsPortal({
  initialMode,
  theme,
  onToggleTheme,
  lang,
  onToggleLang,
  onBackToUser,
}: OperationsPortalProps) {
  const t = TRANSLATIONS[lang];
  const [mode, setMode] = useState<OpsMode>(initialMode);
  const [kannadaInputEnabled, setKannadaInputEnabled] = useState(false);

  const applyKannadaInput = useCallback(
    (value: string) =>
      kannadaInputEnabled ? transliterateToKannada(value) : value,
    [kannadaInputEnabled]
  );

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  // --- DRIVER STATE (tokens held in JS memory only) ---
  const [driver, setDriver] = useState<DriverProfile | null>(
    () => getMemoryDriverSession().profile
  );
  const [driverToken, setDriverToken] = useState<string | null>(
    () => getMemoryDriverSession().token
  );
  const [driverStep, setDriverStep] = useState<DriverStep>(() => {
    const mem = getMemoryDriverSession();
    return mem.token && mem.profile ? 'permission' : 'login';
  });
  const [driverAuthMode, setDriverAuthMode] = useState<'login' | 'register'>(
    'login'
  );
  const [driverIdInput, setDriverIdInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [busNoInput, setBusNoInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [licenseNumberInput, setLicenseNumberInput] = useState('');
  const [licenseImageData, setLicenseImageData] = useState('');
  const [licenseUploadError, setLicenseUploadError] = useState<string | null>(null);
  const [driverPhotoData, setDriverPhotoData] = useState('');
  const [driverPhotoError, setDriverPhotoError] = useState<string | null>(null);
  const [driverAuthError, setDriverAuthError] = useState<string | null>(null);
  const [driverAuthNotice, setDriverAuthNotice] = useState<string | null>(null);
  const [driverAuthLoading, setDriverAuthLoading] = useState(false);

  // Photo source picker (File vs Mobile Camera) & Live Camera Capture Modal
  type PhotoPickerTarget =
    | 'registerDriverPhoto'
    | 'registerLicensePhoto'
    | 'editDriverPhoto';
  const [photoPickerTarget, setPhotoPickerTarget] =
    useState<PhotoPickerTarget | null>(null);
  const [cameraStreamTarget, setCameraStreamTarget] =
    useState<PhotoPickerTarget | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement | null>(null);
  const photoCameraInputRef = useRef<HTMLInputElement | null>(null);
  const activePhotoTargetRef = useRef<PhotoPickerTarget | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Driver Profile View / Edit Modal State
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileForm, setProfileForm] = useState({
    name: '',
    busNo: '',
    phone: '',
    licenseNumber: '',
    driverPhoto: '',
  });

  const [permissionStatus, setPermissionStatus] = useState<
    'idle' | 'requesting' | 'granted' | 'denied'
  >('idle');
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [currentCoords, setCurrentCoords] = useState<{
    lat: number;
    lng: number;
    heading: number | null;
    speedMs: number | null;
    accuracy?: number | null;
    recordedAt?: number;
  } | null>(null);

  // Route Places State
  const [startPoint, setStartPoint] = useState('');
  const [endPoint, setEndPoint] = useState('');
  const [routeStops, setRouteStops] = useState<string[]>([]);
  const [driverDepartureTime, setDriverDepartureTime] = useState('');
  const [driverReachingTime, setDriverReachingTime] = useState('');
  const [scheduleFeedback, setScheduleFeedback] = useState<string | null>(null);
  const [savedStopFlashIdx, setSavedStopFlashIdx] = useState<number | null>(
    null
  );
  const stopInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Completed & Available Trips Modal State
  const [completedTours, setCompletedTours] = useState<CompletedTour[]>([]);
  const [showCompletedTours, setShowCompletedTours] = useState(false);
  const [tripsModalTab, setTripsModalTab] = useState<'completed' | 'available'>(
    'completed'
  );
  const [availableTripSearchInput, setAvailableTripSearchInput] = useState('');
  const [appliedAvailableTripSearch, setAppliedAvailableTripSearch] =
    useState('');
  const [tourLoadedBanner, setTourLoadedBanner] = useState<string | null>(null);

  // Bus Incident Status State
  const [busStatus, setBusStatus] = useState<BusIncidentStatus>('Normal');
  const [statusNote, setStatusNote] = useState('');
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const [isSharing, setIsSharing] = useState(false);
  const [gpsWatching, setGpsWatching] = useState(false);
  const [sharingBanner, setSharingBanner] = useState<string | null>(null);
  const [driverNotificationsOpen, setDriverNotificationsOpen] = useState(false);

  // --- ADMIN STATE (tokens held in JS memory only) ---
  const [adminToken, setAdminToken] = useState<string | null>(
    () => getMemoryAdminSession().token
  );
  const [adminEmail, setAdminEmail] = useState<string>(
    () => getMemoryAdminSession().email
  );
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);
  const [adminLoginLoading, setAdminLoginLoading] = useState(false);
  const [adminSubView, setAdminSubView] = useState<AdminSubView>('dashboard');
  const [selectedLiveBusId, setSelectedLiveBusId] = useState<string | null>(
    null
  );
  const [trackedAdminBusId, setTrackedAdminBusId] = useState<string | null>(
    null
  );
  const [adminEndPointLoc, setAdminEndPointLoc] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [adminRoadRoute, setAdminRoadRoute] = useState<RoadRouteInfo | null>(
    null
  );
  const [adminRouteLoading, setAdminRouteLoading] = useState(false);
  const [adminFallbackPolyline, setAdminFallbackPolyline] = useState<
    [number, number][] | undefined
  >(undefined);
  const [adminActionMsg, setAdminActionMsg] = useState<string | null>(null);
  const [driversList, setDriversList] = useState<DriverRecord[]>([]);
  const [driversLoading, setDriversLoading] = useState(false);
  const [driverSearchInput, setDriverSearchInput] = useState('');
  const [appliedDriverSearch, setAppliedDriverSearch] = useState('');
  const [liveBusSearchInput, setLiveBusSearchInput] = useState('');
  const [appliedLiveBusSearch, setAppliedLiveBusSearch] = useState('');
  const [timingSearchInput, setTimingSearchInput] = useState('');
  const [appliedTimingSearch, setAppliedTimingSearch] = useState('');
  const [dismissedStoppedKeys, setDismissedStoppedKeys] = useState<
    Record<string, boolean>
  >({});
  const [dismissedTakeoverNotifIds, setDismissedTakeoverNotifIds] = useState<
    Record<string, boolean>
  >({});
  const [selectedStoppedAlert, setSelectedStoppedAlert] =
    useState<StoppedBusAlert | null>(null);
  const [liveClockTick, setLiveClockTick] = useState(() => Date.now());
  const [previewLicenseDriver, setPreviewLicenseDriver] =
    useState<DriverRecord | null>(null);
  const [reviewingDriverId, setReviewingDriverId] = useState<string | null>(null);
  const [adminNotificationsOpen, setAdminNotificationsOpen] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [formState, setFormState] = useState<TimingFormState>(EMPTY_FORM);
  const [savingTiming, setSavingTiming] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastGpsFixRef = useRef<{ lat: number; lng: number; time: number } | null>(
    null
  );
  const lastAccurateFixRef = useRef<{ accuracy: number; time: number } | null>(
    null
  );
  const lastRealFixAtRef = useRef<number>(0);
  const lastStationaryCheckRef = useRef<{
    lat: number;
    lng: number;
    time: number;
  } | null>(null);
  const routePolylineRef = useRef<[number, number][]>([]);
  const routePolylineKeyRef = useRef<string>('');
  const wakeLockRef = useRef<{ release?: () => Promise<void> } | null>(null);
  const justStoppedUntilRef = useRef<number>(0);
  const explicitStartPendingRef = useRef<boolean>(false);
  const driverExplicitlyStoppedRef = useRef<boolean>(false);
  const pendingTakeoverRef = useRef<{
    timingId: string;
    originalBusNo: string;
    startPoint: string;
    endPoint: string;
  } | null>(null);
  const isSharingRef = useRef<boolean>(isSharing);
  isSharingRef.current = isSharing;
  const lastAdminRoadRef = useRef<{
    driverId: string;
    busLat: number;
    busLng: number;
    endLat: number;
    endLng: number;
  } | null>(null);
  const hydratedDriverKeyRef = useRef<string | null>(null);
  const livePayloadRef = useRef({
    startPoint,
    endPoint,
    routeStops,
    driverDepartureTime,
    driverReachingTime,
    busStatus,
    statusNote,
  });
  livePayloadRef.current = {
    startPoint,
    endPoint,
    routeStops,
    driverDepartureTime,
    driverReachingTime,
    busStatus,
    statusNote,
  };

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current?.release) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    setGpsWatching(false);
  }, []);

  const refreshRealtimeRef = useRef<(() => Promise<void>) | null>(null);

  const handleForceStopped = useCallback(
    (reason: string) => {
      explicitStartPendingRef.current = false;
      driverExplicitlyStoppedRef.current = true;
      isSharingRef.current = false;
      justStoppedUntilRef.current = Date.now() + 8000;
      stopGpsWatch();
      setIsSharing(false);
      setSharingBanner(reason);
      void refreshRealtimeRef.current?.();
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(t.stoppedByAdminTitle, {
            body: reason,
            tag: 'mybus-admin-stop',
          });
        } catch {
          // Ignore notification creation failure
        }
      }
    },
    [stopGpsWatch, t.stoppedByAdminTitle]
  );

  const clearDriverLocalStorage = useCallback((targetDriverId?: string) => {
    clearMemoryDriverSession();
    const targetNorm = targetDriverId ? targetDriverId.trim().toUpperCase() : '';
    try {
      if (targetNorm) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (
            k &&
            k.toUpperCase() === `MYBUS_DRIVER_SCHEDULE_${targetNorm}`
          ) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      }
      localStorage.removeItem('mybus_driver_token');
      localStorage.removeItem('mybus_driver_profile');
      sessionStorage.removeItem('mybus_driver_profile');
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const resetDriverSessionLocal = useCallback(
    (notice?: string) => {
      clearMemoryDriverSession();
      stopGpsWatch();
      driverExplicitlyStoppedRef.current = false;
      isSharingRef.current = false;
      pendingTakeoverRef.current = null;
      explicitStartPendingRef.current = false;
      hydratedDriverKeyRef.current = null;
      lastGpsFixRef.current = null;
      setIsSharing(false);
      setDriverToken(null);
      setDriver(null);
      setCompletedTours([]);
      setShowCompletedTours(false);
      setProfileModalOpen(false);
      setDriverNotificationsOpen(false);
      setDriverStep('login');
      if (notice) {
        setDriverAuthError(notice);
      }
    },
    [stopGpsWatch]
  );

  const resetAdminSessionLocal = useCallback((notice?: string) => {
    clearMemoryAdminSession();
    try {
      sessionStorage.removeItem('mybus_admin_token');
      sessionStorage.removeItem('mybus_admin_email');
    } catch {
      // Ignore storage access errors
    }
    setAdminToken(null);
    setAdminEmail('');
    setDriversList([]);
    setDriverSearchInput('');
    setAppliedDriverSearch('');
    setLiveBusSearchInput('');
    setAppliedLiveBusSearch('');
    setTimingSearchInput('');
    setAppliedTimingSearch('');
    setSelectedStoppedAlert(null);
    setDismissedStoppedKeys({});
    setTrackedAdminBusId(null);
    setAdminEndPointLoc(null);
    setAdminRoadRoute(null);
    setAdminFallbackPolyline(undefined);
    setAdminNotificationsOpen(false);
    setAdminSubView('dashboard');
    if (notice) {
      setAdminLoginError(notice);
    }
  }, []);

  const handleAdminLogout = useCallback(() => {
    const tokenToRevoke = adminToken || getMemoryAdminSession().token;
    if (tokenToRevoke) {
      void fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
        keepalive: true,
      }).catch(() => {});
    }
    resetAdminSessionLocal();
  }, [adminToken, resetAdminSessionLocal]);

  const fetchAdminDrivers = useCallback(async () => {
    if (!adminToken) return;
    setDriversLoading(true);
    try {
      const res = await fetch('/api/admin/drivers', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.drivers)) {
          setDriversList(data.drivers);
        }
      }
    } catch {
      // Handled gracefully
    } finally {
      setDriversLoading(false);
    }
  }, [adminToken, handleAdminLogout]);

  const fetchDriverTours = useCallback(async () => {
    if (!driverToken) return;
    try {
      const res = await fetch('/api/driver/tours', {
        headers: { Authorization: `Bearer ${driverToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.tours)) {
          setCompletedTours(data.tours);
        }
      } else if (res.status === 401 || res.status === 403 || res.status === 404) {
        clearDriverLocalStorage(driver?.driverId);
        stopGpsWatch();
        setIsSharing(false);
        setDriverToken(null);
        setDriver(null);
        setDriverStep('login');
      }
    } catch {
      // Handled gracefully
    }
  }, [driverToken, driver?.driverId, clearDriverLocalStorage, stopGpsWatch]);

  const {
    timings,
    liveBuses,
    stoppedAlerts,
    adminNotifications,
    driverNotifications,
    sendDriverLocation,
    sendDriverStatus,
    sendDriverStop,
    removeLocalLiveBus,
    refresh,
  } = useMyBusRealtime({
    role: mode === 'driver' ? 'driver' : 'admin',
    driverId: driver?.driverId,
    driverToken,
    adminToken: mode === 'admin' ? adminToken : null,
    onForceStopped: handleForceStopped,
    onDriversUpdated: (removedDriverId) => {
      if (removedDriverId) {
        clearDriverLocalStorage(removedDriverId);
        if (
          driver &&
          driver.driverId.trim().toUpperCase() ===
            removedDriverId.trim().toUpperCase()
        ) {
          stopGpsWatch();
          setIsSharing(false);
          setDriverToken(null);
          setDriver(null);
          setCompletedTours([]);
          setDriverStep('login');
        }
      }
      if (adminToken) {
        void fetchAdminDrivers();
      }
    },
    onToursUpdated: () => {
      if (driverToken) {
        void fetchDriverTours();
      }
    },
    onSessionInvalidated: (invalidRole) => {
      if (invalidRole === 'driver') {
        resetDriverSessionLocal(
          'Your driver session ended or was logged out. Please log in again.'
        );
      } else if (invalidRole === 'admin') {
        resetAdminSessionLocal(
          'Your administrator session ended or was logged out. Please log in again.'
        );
      }
    },
  });
  refreshRealtimeRef.current = refresh;

  useEffect(() => {
    if (!adminToken || stoppedAlerts.length === 0) return;
    setLiveClockTick(Date.now());
    const id = window.setInterval(() => {
      setLiveClockTick(Date.now());
    }, 30000);
    return () => window.clearInterval(id);
  }, [adminToken, stoppedAlerts.length]);

  useEffect(() => {
    if (adminToken) {
      void fetchAdminDrivers();
    }
  }, [adminToken, fetchAdminDrivers]);

  useEffect(() => {
    if (driverToken) {
      void fetchDriverTours();
    } else {
      setCompletedTours([]);
    }
  }, [driverToken, fetchDriverTours]);

  const handleIncomingGpsPosition = useCallback(
    (pos: GeolocationPosition, activeDriver: DriverProfile) => {
      if (
        driverExplicitlyStoppedRef.current ||
        (!isSharingRef.current && !explicitStartPendingRef.current)
      ) {
        return;
      }
      const now = Date.now();
      const accuracy =
        typeof pos.coords.accuracy === 'number' &&
        Number.isFinite(pos.coords.accuracy)
          ? pos.coords.accuracy
          : null;

      // Filter coarse IP/cell-tower jumps if we recently got a real GPS fix
      if (
        accuracy !== null &&
        accuracy > 120 &&
        lastAccurateFixRef.current &&
        now - lastAccurateFixRef.current.time < 25000
      ) {
        return;
      }
      if (accuracy !== null && accuracy <= 50) {
        lastAccurateFixRef.current = { accuracy, time: now };
      }

      let speedMs = resolveGpsSpeedMs(pos, lastGpsFixRef.current);
      const prevFix = lastGpsFixRef.current;

      // Track whether GPS coordinates themselves confirm stationary position (>= 10s within 12m)
      if (!lastStationaryCheckRef.current) {
        lastStationaryCheckRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          time: now,
        };
      } else {
        const anchorDistM =
          haversineDistanceKm(
            lastStationaryCheckRef.current.lat,
            lastStationaryCheckRef.current.lng,
            pos.coords.latitude,
            pos.coords.longitude
          ) * 1000;
        if (anchorDistM >= 12 || speedMs * 3.6 >= 4) {
          lastStationaryCheckRef.current = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            time: now,
          };
        } else if (now - lastStationaryCheckRef.current.time >= 10000) {
          speedMs = 0;
        }
      }

      let heading: number | null =
        typeof pos.coords.heading === 'number' &&
        Number.isFinite(pos.coords.heading) &&
        !Number.isNaN(pos.coords.heading)
          ? pos.coords.heading
          : null;
      if (heading === null && prevFix && (accuracy === null || accuracy <= 65)) {
        const movedMeters =
          haversineDistanceKm(
            prevFix.lat,
            prevFix.lng,
            pos.coords.latitude,
            pos.coords.longitude
          ) * 1000;
        if (movedMeters >= 8) {
          heading = calculateBearing(
            prevFix.lat,
            prevFix.lng,
            pos.coords.latitude,
            pos.coords.longitude
          );
        }
      }

      if (accuracy === null || accuracy <= 90 || !lastGpsFixRef.current) {
        lastGpsFixRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          time: now,
        };
      }
      lastRealFixAtRef.current = now;

      const coords = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        heading,
        speedMs,
        accuracy,
        recordedAt: now,
      };
      setCurrentCoords(coords);

      if (
        livePayloadRef.current.startPoint.trim() &&
        livePayloadRef.current.endPoint.trim()
      ) {
        const shouldExplicitStart = explicitStartPendingRef.current;
        explicitStartPendingRef.current = false;
        const cleanStartNow = livePayloadRef.current.startPoint.trim();
        const cleanEndNow = livePayloadRef.current.endPoint.trim();
        const takeoverInfo = pendingTakeoverRef.current;
        const matchesTakeover =
          takeoverInfo &&
          takeoverInfo.startPoint.trim().toLowerCase() ===
            cleanStartNow.toLowerCase() &&
          takeoverInfo.endPoint.trim().toLowerCase() ===
            cleanEndNow.toLowerCase() &&
          takeoverInfo.originalBusNo.trim().toUpperCase() !==
            activeDriver.busNo.trim().toUpperCase();
        if (matchesTakeover) {
          pendingTakeoverRef.current = null;
        }
        void sendDriverLocation({
          driverId: activeDriver.driverId,
          driverName: activeDriver.name,
          busNo: activeDriver.busNo,
          startPoint: cleanStartNow,
          endPoint: cleanEndNow,
          routeStops: livePayloadRef.current.routeStops
            .map((s) => s.trim())
            .filter(Boolean),
          departureTime: livePayloadRef.current.driverDepartureTime,
          reachingTime: livePayloadRef.current.driverReachingTime,
          lat: coords.lat,
          lng: coords.lng,
          heading: coords.heading,
          speedMs: coords.speedMs,
          accuracy: coords.accuracy,
          busStatus: livePayloadRef.current.busStatus,
          statusNote: livePayloadRef.current.statusNote.trim(),
          routeCoordinates:
            routePolylineRef.current.length >= 2
              ? routePolylineRef.current
              : undefined,
          explicitStart: shouldExplicitStart ? true : undefined,
          takenOverTimingId: matchesTakeover ? takeoverInfo?.timingId : undefined,
          takenOverBusNo: matchesTakeover
            ? takeoverInfo?.originalBusNo
            : undefined,
        });
      }
    },
    [sendDriverLocation]
  );

  const startGpsWatchForDriver = useCallback(
    (activeDriver: DriverProfile) => {
      if (!navigator.geolocation) return;
      stopGpsWatch();
      setGpsWatching(true);

      if (
        typeof navigator !== 'undefined' &&
        'wakeLock' in navigator &&
        (navigator as unknown as { wakeLock?: { request?: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock?.request
      ) {
        void (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock
          .request('screen')
          .then((sentinel) => {
            wakeLockRef.current = sentinel;
          })
          .catch(() => {});
      }

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => handleIncomingGpsPosition(pos, activeDriver),
        (err) => {
          setGpsWatching(false);
          setSharingBanner(`GPS tracking warning: ${err.message}`);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
      );
    },
    [handleIncomingGpsPosition, stopGpsWatch]
  );

  const hydrateFromLiveBus = useCallback(
    (activeBus: LiveBus, activeDriver: DriverProfile) => {
      hydratedDriverKeyRef.current = activeDriver.driverId;
      setStartPoint(activeBus.startPoint || '');
      setEndPoint(activeBus.endPoint || '');
      setRouteStops(Array.isArray(activeBus.routeStops) ? activeBus.routeStops : []);
      if (activeBus.departureTime) setDriverDepartureTime(activeBus.departureTime);
      if (activeBus.reachingTime) setDriverReachingTime(activeBus.reachingTime);
      setBusStatus(activeBus.busStatus || 'Normal');
      setStatusNote(activeBus.statusNote || '');
      const isFresh = Date.now() - activeBus.updatedAt < 12000;
      setCurrentCoords({
        lat: activeBus.lat,
        lng: activeBus.lng,
        heading: activeBus.heading ?? null,
        speedMs:
          isFresh &&
          typeof activeBus.speedKmh === 'number' &&
          activeBus.speedKmh > 0
            ? activeBus.speedKmh / 3.6
            : 0,
        accuracy: null,
        recordedAt: activeBus.updatedAt,
      });
      lastGpsFixRef.current = {
        lat: activeBus.lat,
        lng: activeBus.lng,
        time: activeBus.updatedAt,
      };
      setIsSharing(true);
      setPermissionStatus('granted');
      setDriverStep('route');

      if (watchIdRef.current === null && navigator.permissions?.query) {
        void navigator.permissions
          .query({ name: 'geolocation' })
          .then((perm) => {
            if (perm.state === 'granted' && watchIdRef.current === null) {
              startGpsWatchForDriver(activeDriver);
            }
          })
          .catch(() => {
            // Ignore permissions query fallback
          });
      }
    },
    [startGpsWatchForDriver]
  );

  useEffect(() => {
    if (!driver) return;
    const activeBus = liveBuses.find(
      (b) => b.driverId.toUpperCase() === driver.driverId.toUpperCase()
    );
    if (
      activeBus &&
      !driverExplicitlyStoppedRef.current &&
      Date.now() > justStoppedUntilRef.current
    ) {
      if (!isSharing) {
        hydrateFromLiveBus(activeBus, driver);
      }
      return;
    }

    if (hydratedDriverKeyRef.current === driver.driverId) {
      return;
    }

    hydratedDriverKeyRef.current = driver.driverId;
    setStartPoint('');
    setEndPoint('');
    setRouteStops([]);
    setDriverDepartureTime('');
    setDriverReachingTime('');
    setBusStatus('Normal');
    setStatusNote('');
    setScheduleFeedback(null);
    setStatusFeedback(null);
    setTourLoadedBanner(null);
    setShowCompletedTours(false);
  }, [driver, liveBuses, isSharing, hydrateFromLiveBus]);

  useEffect(() => {
    return () => {
      stopGpsWatch();
    };
  }, [stopGpsWatch]);

  // Resolve road polyline for current driver trip so low-network animation follows actual roads
  useEffect(() => {
    if (!isSharing || !driver) return;
    const s = startPoint.trim();
    const e = endPoint.trim();
    if (!s || !e) return;
    const cleanedStops = routeStops.map((st) => st.trim()).filter(Boolean);
    const routeKey = `${s}|${cleanedStops.join(',')}|${e}`;
    if (routePolylineKeyRef.current === routeKey && routePolylineRef.current.length >= 2) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const names = [s, ...cleanedStops, e];
      const near = currentCoords
        ? { lat: currentCoords.lat, lng: currentCoords.lng }
        : null;
      const waypoints: Array<{ lat: number; lng: number }> = [];
      for (const name of names) {
        const pt = await geocodePlace(name, near);
        if (cancelled) return;
        if (pt) waypoints.push({ lat: pt.lat, lng: pt.lng });
      }
      if (waypoints.length >= 2 && !cancelled) {
        const poly = await fetchRoadRoutePolyline(waypoints);
        if (!cancelled && poly.length >= 2) {
          routePolylineRef.current = poly;
          routePolylineKeyRef.current = routeKey;
        }
      }
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isSharing, driver, startPoint, endPoint, routeStops, currentCoords]);

  // Active high-accuracy GPS watchdog while sharing (prevents stalled watchPosition on mobile)
  useEffect(() => {
    if (!isSharing || !driver || !navigator.geolocation) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - lastRealFixAtRef.current < 4200) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => handleIncomingGpsPosition(pos, driver),
        () => {
          // Low GPS/signal — keep recorded speed & existing coordinates intact
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }
      );
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isSharing, driver, handleIncomingGpsPosition]);

  const applyCompressedPhotoToTarget = useCallback(
    (target: PhotoPickerTarget | null, dataUrl: string) => {
      if (!target) return;
      if (target === 'registerDriverPhoto') {
        setDriverPhotoError(null);
        setDriverPhotoData(dataUrl);
      } else if (target === 'registerLicensePhoto') {
        setLicenseUploadError(null);
        setLicenseImageData(dataUrl);
      } else if (target === 'editDriverPhoto') {
        setProfileError(null);
        setProfileForm((prev) => ({ ...prev, driverPhoto: dataUrl }));
      }
    },
    []
  );

  const setPhotoErrorForTarget = useCallback(
    (target: PhotoPickerTarget | null, message: string) => {
      if (target === 'registerDriverPhoto') {
        setDriverPhotoError(message);
      } else if (target === 'registerLicensePhoto') {
        setLicenseUploadError(message);
      } else if (target === 'editDriverPhoto') {
        setProfileError(message);
      }
    },
    []
  );

  const handlePhotoInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = activePhotoTargetRef.current;
    if (!file || !target) return;
    try {
      const compressed = await compressImageFile(file);
      applyCompressedPhotoToTarget(target, compressed);
    } catch (err) {
      setPhotoErrorForTarget(
        target,
        err instanceof Error ? err.message : 'Invalid image file.'
      );
    }
  };

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((tr) => tr.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!cameraStreamTarget) {
      stopCameraStream();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    const facingMode =
      cameraStreamTarget === 'registerLicensePhoto' ? 'environment' : 'user';
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        lang === 'kn'
          ? 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಪ್ರಿವ್ಯೂ ಲಭ್ಯವಿಲ್ಲ. ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ.'
          : 'Live camera preview is unavailable in this browser. Use the button below to capture or pick a file.'
      );
      return;
    }
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          void cameraVideoRef.current.play().catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError(
            lang === 'kn'
              ? 'ಕ್ಯಾಮೆರಾ ಪ್ರವೇಶ ಸಿಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗಿನ ಬಟನ್ ಮೂಲಕ ಸಾಧನದ ಕ್ಯಾಮೆರಾ ಅಥವಾ ಫೈಲ್ ಆಯ್ಕೆಮಾಡಿ.'
              : 'Could not access live camera in this tab. Use the button below to open your device camera or choose a file.'
          );
        }
      });

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [cameraStreamTarget, lang, stopCameraStream]);

  const handleCaptureFromLiveCamera = () => {
    const video = cameraVideoRef.current;
    const target = cameraStreamTarget;
    if (!video || !target || !video.videoWidth || !video.videoHeight) {
      return;
    }
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (dataUrl.length > 1_200_000) {
      setCameraError('Captured image is too large.');
      return;
    }
    applyCompressedPhotoToTarget(target, dataUrl);
    setCameraStreamTarget(null);
  };

  const openPhotoSourcePicker = (target: PhotoPickerTarget) => {
    activePhotoTargetRef.current = target;
    setPhotoPickerTarget(target);
  };

  const handleChooseExistingFile = () => {
    const target = photoPickerTarget;
    if (!target) return;
    activePhotoTargetRef.current = target;
    setPhotoPickerTarget(null);
    photoFileInputRef.current?.click();
  };

  const handleChooseMobileCamera = () => {
    const target = photoPickerTarget;
    if (!target) return;
    activePhotoTargetRef.current = target;
    setPhotoPickerTarget(null);
    const isMobileDevice =
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches);
    if (isMobileDevice || !navigator.mediaDevices?.getUserMedia) {
      if (photoCameraInputRef.current) {
        photoCameraInputRef.current.setAttribute(
          'capture',
          target === 'registerLicensePhoto' ? 'environment' : 'user'
        );
        photoCameraInputRef.current.click();
      }
    } else {
      setCameraStreamTarget(target);
    }
  };

  const openDriverProfileModal = () => {
    if (!driver) return;
    setProfileForm({
      name: driver.name || '',
      busNo: driver.busNo || '',
      phone: driver.phone || '',
      licenseNumber: driver.licenseNumber || '',
      driverPhoto: driver.driverPhoto || '',
    });
    setProfileEditing(false);
    setProfileError(null);
    setProfileNotice(null);
    setProfileModalOpen(true);
  };

  const handleSaveDriverProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driver || !driverToken) return;
    setProfileError(null);
    setProfileNotice(null);
    setProfileSaving(true);
    try {
      const res = await fetch('/api/driver/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify({
          name: profileForm.name,
          busNo: profileForm.busNo,
          phone: profileForm.phone,
          licenseNumber: profileForm.licenseNumber,
          driverPhoto: profileForm.driverPhoto,
        }),
      });
      if (res.status === 401) {
        resetDriverSessionLocal(
          'Your driver session ended. Please log in again.'
        );
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setProfileError(data.error || 'Failed to update profile.');
        return;
      }
      if (data.driver) {
        const updatedDriver = data.driver as DriverProfile;
        setDriver(updatedDriver);
        setMemoryDriverSession(driverToken, updatedDriver);
        setProfileForm({
          name: updatedDriver.name || '',
          busNo: updatedDriver.busNo || '',
          phone: updatedDriver.phone || '',
          licenseNumber: updatedDriver.licenseNumber || '',
          driverPhoto: updatedDriver.driverPhoto || '',
        });
      }
      setProfileEditing(false);
      setProfileNotice(t.profileSavedMsg);
    } catch {
      setProfileError('Network error while saving profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  // --- DRIVER AUTH & GPS PERMISSION ---
  const handleDriverAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setDriverAuthError(null);
    setDriverAuthNotice(null);
    setDriverAuthLoading(true);
    try {
      const endpoint =
        driverAuthMode === 'login'
          ? '/api/driver/login'
          : '/api/driver/register';
      const { deviceId, tabId } = getClientDeviceIdentifiers();
      const body =
        driverAuthMode === 'login'
          ? { driverId: driverIdInput, pin: pinInput, deviceId, tabId }
          : {
              driverId: driverIdInput,
              name: nameInput,
              busNo: busNoInput,
              phone: phoneInput,
              pin: pinInput,
              licenseNumber: licenseNumberInput,
              licenseImage: licenseImageData,
              driverPhoto: driverPhotoData,
            };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setDriverAuthError(data.error || 'Authentication failed.');
        setDriverAuthLoading(false);
        return;
      }

      // New registrations require Admin approval before login
      if (data.pending || driverAuthMode === 'register') {
        setDriverAuthNotice(
          data.message ||
            'Registration submitted! You can log in after Admin approves your driving licence.'
        );
        setDriverIdInput('');
        setNameInput('');
        setBusNoInput('');
        setPhoneInput('');
        setLicenseNumberInput('');
        setLicenseImageData('');
        setDriverPhotoData('');
        setDriverPhotoError(null);
        setLicenseUploadError(null);
        setPinInput('');
        setDriverAuthMode('login');
        setDriverAuthLoading(false);
        return;
      }

      if (!data.token || !data.driver || data.driver.status !== 'approved') {
        setDriverAuthError(
          'Your registration is not approved yet. Please wait for Admin approval before logging in.'
        );
        setDriverAuthLoading(false);
        return;
      }

      const loggedDriver = data.driver as DriverProfile;
      setMemoryDriverSession(data.token, loggedDriver);
      setDriverIdInput('');
      setPinInput('');
      if (Array.isArray(data.completedTours)) {
        setCompletedTours(data.completedTours);
      }
      setDriverToken(data.token);
      setDriver(loggedDriver);

      const serverActiveBus: LiveBus | undefined =
        data.activeLiveBus ||
        liveBuses.find(
          (b) =>
            b.driverId.toUpperCase() === loggedDriver.driverId.toUpperCase()
        );

      if (serverActiveBus) {
        hydrateFromLiveBus(serverActiveBus, loggedDriver);
      } else {
        hydratedDriverKeyRef.current = loggedDriver.driverId;
        setStartPoint('');
        setEndPoint('');
        setRouteStops([]);
        setDriverDepartureTime('');
        setDriverReachingTime('');
        setBusStatus('Normal');
        setStatusNote('');
        setScheduleFeedback(null);
        setStatusFeedback(null);
        setTourLoadedBanner(null);
        setShowCompletedTours(false);
        setDriverStep('permission');
      }
    } catch {
      setDriverAuthError('Network error while connecting to server.');
    } finally {
      setDriverAuthLoading(false);
    }
  };

  const requestLocationPermission = () => {
    if (!navigator.geolocation) {
      setPermissionStatus('denied');
      setPermissionError('Geolocation is not supported in this browser.');
      return;
    }
    setPermissionStatus('requesting');
    setPermissionError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const now = Date.now();
        const accuracy =
          typeof pos.coords.accuracy === 'number' &&
          Number.isFinite(pos.coords.accuracy)
            ? pos.coords.accuracy
            : null;
        const speedMs = resolveGpsSpeedMs(pos, lastGpsFixRef.current);
        lastGpsFixRef.current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          time: now,
        };
        setCurrentCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading:
            typeof pos.coords.heading === 'number' &&
            !Number.isNaN(pos.coords.heading)
              ? pos.coords.heading
              : null,
          speedMs,
          accuracy,
          recordedAt: now,
        });
        setPermissionStatus('granted');
        setDriverStep('route');
      },
      (err) => {
        setPermissionStatus('denied');
        setPermissionError(
          err.code === err.PERMISSION_DENIED
            ? 'Location access was denied. Enable location permissions in your browser settings and try again.'
            : 'Unable to acquire GPS signal. Please check your device location settings and retry.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  // --- ROUTE PLACES ENTER-TO-SAVE & ADD BLOCK ---
  const handleAddRoutePlace = (insertAfterIdx?: number) => {
    const targetIdx =
      typeof insertAfterIdx === 'number'
        ? insertAfterIdx + 1
        : routeStops.length;
    setRouteStops((prev) => {
      const next = [...prev];
      next.splice(targetIdx, 0, '');
      return next;
    });
    setTimeout(() => {
      stopInputRefs.current[targetIdx]?.focus();
    }, 20);
  };

  const handleRoutePlaceKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();

    const trimmed = routeStops[idx]?.trim() ?? '';
    const updatedStops = routeStops.map((s, i) => (i === idx ? trimmed : s));
    const nextIdx = idx + 1;
    updatedStops.splice(nextIdx, 0, '');
    setRouteStops(updatedStops);

    if (trimmed) {
      setSavedStopFlashIdx(idx);
      setTimeout(() => {
        setSavedStopFlashIdx((cur) => (cur === idx ? null : cur));
      }, 1200);
    }

    if (isSharing && driver && currentCoords && startPoint.trim() && endPoint.trim()) {
      void sendDriverLocation({
        driverId: driver.driverId,
        driverName: driver.name,
        busNo: driver.busNo,
        startPoint: startPoint.trim(),
        endPoint: endPoint.trim(),
        routeStops: updatedStops.map((s) => s.trim()).filter(Boolean),
        departureTime: driverDepartureTime,
        reachingTime: driverReachingTime,
        ...currentCoords,
        busStatus,
        statusNote: statusNote.trim(),
      });
    }

    setTimeout(() => {
      stopInputRefs.current[nextIdx]?.focus();
    }, 20);
  };

  const handleSaveDriverSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setScheduleFeedback(null);
    if (!driver) return;
    try {
      localStorage.setItem(
        `mybus_driver_schedule_${driver.driverId}`,
        JSON.stringify({
          departureTime: driverDepartureTime,
          reachingTime: driverReachingTime,
        })
      );
    } catch {
      // Ignore storage errors
    }
    if (isSharing) {
      await sendDriverStatus({
        driverId: driver.driverId,
        busStatus,
        statusNote: statusNote.trim(),
        departureTime: driverDepartureTime,
        reachingTime: driverReachingTime,
      });
    } else if (driverToken && startPoint.trim() && endPoint.trim()) {
      try {
        await fetch('/api/driver/tour-sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${driverToken}`,
          },
          body: JSON.stringify({
            startPoint: startPoint.trim(),
            endPoint: endPoint.trim(),
            routeStops: routeStops.map((s) => s.trim()).filter(Boolean),
            departureTime: driverDepartureTime,
            reachingTime: driverReachingTime,
            busStatus,
          }),
        });
      } catch {
        // Sync will also occur when sharing starts
      }
    }
    setScheduleFeedback(
      `${t.scheduleSavedMsg} (${driverDepartureTime} → ${driverReachingTime})`
    );
  };

  const handleUpdateBusStatus = async () => {
    setStatusFeedback(null);
    if (!driver) return;
    const statusLabel = t.incidentLabels[busStatus] || busStatus;
    if (isSharing) {
      await sendDriverStatus({
        driverId: driver.driverId,
        busStatus,
        statusNote: statusNote.trim(),
        departureTime: driverDepartureTime,
        reachingTime: driverReachingTime,
      });
      setStatusFeedback(
        lang === 'kn'
          ? `ನೇರ ಸ್ಥಿತಿ "${statusLabel}" ಗೆ ನವೀಕರಿಸಲಾಗಿದೆ.`
          : `Live status updated to "${statusLabel}".`
      );
    } else {
      setStatusFeedback(
        lang === 'kn'
          ? `ಸ್ಥಿತಿ "${statusLabel}" ಎಂದು ಸಿದ್ಧಪಡಿಸಲಾಗಿದೆ — ಹಂಚಿಕೆ ಪ್ರಾರಂಭಿಸಿದಾಗ ಕಳುಹಿಸಲಾಗುತ್ತದೆ.`
          : `Status set to "${statusLabel}" — it will be broadcast when you start sharing.`
      );
    }
  };

  const handleApplyCompletedTour = (tour: CompletedTour) => {
    if (!driver) return;
    pendingTakeoverRef.current = null;
    hydratedDriverKeyRef.current = driver.driverId;
    setStartPoint(tour.startPoint);
    setEndPoint(tour.endPoint);
    setRouteStops(Array.isArray(tour.routeStops) ? [...tour.routeStops] : []);
    if (tour.departureTime) setDriverDepartureTime(tour.departureTime);
    if (tour.reachingTime) setDriverReachingTime(tour.reachingTime);
    if (tour.departureTime || tour.reachingTime) {
      try {
        localStorage.setItem(
          `mybus_driver_schedule_${driver.driverId}`,
          JSON.stringify({
            departureTime: tour.departureTime || driverDepartureTime,
            reachingTime: tour.reachingTime || driverReachingTime,
          })
        );
      } catch {
        // Ignore storage error
      }
    }
    setSharingBanner(null);
    setShowCompletedTours(false);
    setTourLoadedBanner(`${tour.startPoint} → ${tour.endPoint} · ${t.tourLoadedMsg}`);
    if (isSharing) {
      void sendDriverStatus({
        driverId: driver.driverId,
        busStatus,
        statusNote: statusNote.trim(),
        departureTime: tour.departureTime || driverDepartureTime,
        reachingTime: tour.reachingTime || driverReachingTime,
      });
    }
  };

  const handleStartAvailableTour = (timing: BusTiming) => {
    if (!driver) return;
    hydratedDriverKeyRef.current = driver.driverId;
    const validDep = /^\d{2}:\d{2}$/.test(timing.departureTime || '')
      ? timing.departureTime
      : '';
    const validArr = /^\d{2}:\d{2}$/.test(timing.arrivalTime || '')
      ? timing.arrivalTime
      : '';

    setStartPoint(timing.startPoint);
    setEndPoint(timing.endPoint);
    setRouteStops(Array.isArray(timing.stops) ? [...timing.stops] : []);
    if (validDep) setDriverDepartureTime(validDep);
    if (validArr) setDriverReachingTime(validArr);
    if (validDep || validArr) {
      try {
        localStorage.setItem(
          `mybus_driver_schedule_${driver.driverId}`,
          JSON.stringify({
            departureTime: validDep || driverDepartureTime,
            reachingTime: validArr || driverReachingTime,
          })
        );
      } catch {
        // Ignore storage error
      }
    }

    const isOtherBus =
      timing.busNo.trim().toUpperCase() !== driver.busNo.trim().toUpperCase();
    pendingTakeoverRef.current = isOtherBus
      ? {
          timingId: timing.id,
          originalBusNo: timing.busNo,
          startPoint: timing.startPoint,
          endPoint: timing.endPoint,
        }
      : null;

    setSharingBanner(null);
    setShowCompletedTours(false);
    setTourLoadedBanner(
      isOtherBus
        ? lang === 'kn'
          ? `ಬಸ್ ${timing.busNo} ಮಾರ್ಗ (${timing.startPoint} → ${timing.endPoint}) ತುಂಬಲಾಗಿದೆ. ನಿಮ್ಮ ಬಸ್ ${driver.busNo} ನೊಂದಿಗೆ ನೇರ ಹಂಚಿಕೆ ಪ್ರಾರಂಭಿಸಿ.`
          : `Loaded Bus ${timing.busNo} trip (${timing.startPoint} → ${timing.endPoint}). Click Start Live Location Sharing to run this tour with Bus ${driver.busNo}.`
        : `${timing.startPoint} → ${timing.endPoint} · ${t.tourLoadedMsg}`
    );

    if (isSharing && currentCoords) {
      if (isOtherBus) {
        pendingTakeoverRef.current = null;
      }
      void sendDriverLocation({
        driverId: driver.driverId,
        driverName: driver.name,
        busNo: driver.busNo,
        startPoint: timing.startPoint.trim(),
        endPoint: timing.endPoint.trim(),
        routeStops: Array.isArray(timing.stops)
          ? timing.stops.map((s) => s.trim()).filter(Boolean)
          : [],
        departureTime: validDep || driverDepartureTime,
        reachingTime: validArr || driverReachingTime,
        ...currentCoords,
        busStatus,
        statusNote: statusNote.trim(),
        takenOverTimingId: isOtherBus ? timing.id : undefined,
        takenOverBusNo: isOtherBus ? timing.busNo : undefined,
      });
    }
  };

  const handleDeleteCompletedTour = async (tourId: string) => {
    if (!driverToken) return;
    try {
      const res = await fetch(
        `/api/driver/tours/${encodeURIComponent(tourId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${driverToken}` },
        }
      );
      if (res.ok) {
        setCompletedTours((prev) => prev.filter((item) => item.id !== tourId));
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleStartSharing = () => {
    if (!driver) return;
    if (!startPoint.trim() || !endPoint.trim()) {
      setSharingBanner(
        lang === 'kn'
          ? 'ದಯವಿಟ್ಟು ಪ್ರಾರಂಭದ ಸ್ಥಳ ಮತ್ತು ತಲುಪುವ ಸ್ಥಳ ಎರಡನ್ನೂ ನಮೂದಿಸಿ.'
          : 'Please enter both Starting Point and Ending Point before sharing.'
      );
      return;
    }
    if (!navigator.geolocation) {
      setSharingBanner(
        lang === 'kn'
          ? 'ಈ ಸಾಧನದಲ್ಲಿ GPS ಲಭ್ಯವಿಲ್ಲ.'
          : 'Geolocation is unavailable on this device.'
      );
      return;
    }

    driverExplicitlyStoppedRef.current = false;
    isSharingRef.current = true;
    justStoppedUntilRef.current = 0;
    explicitStartPendingRef.current = true;
    setSharingBanner(null);
    setTourLoadedBanner(null);
    setIsSharing(true);

    if (currentCoords) {
      explicitStartPendingRef.current = false;
      const cleanStartNow = startPoint.trim();
      const cleanEndNow = endPoint.trim();
      const takeoverInfo = pendingTakeoverRef.current;
      const matchesTakeover =
        takeoverInfo &&
        takeoverInfo.startPoint.trim().toLowerCase() ===
          cleanStartNow.toLowerCase() &&
        takeoverInfo.endPoint.trim().toLowerCase() ===
          cleanEndNow.toLowerCase() &&
        takeoverInfo.originalBusNo.trim().toUpperCase() !==
          driver.busNo.trim().toUpperCase();
      if (matchesTakeover) {
        pendingTakeoverRef.current = null;
      }
      void sendDriverLocation({
        driverId: driver.driverId,
        driverName: driver.name,
        busNo: driver.busNo,
        startPoint: cleanStartNow,
        endPoint: cleanEndNow,
        routeStops: routeStops.map((s) => s.trim()).filter(Boolean),
        departureTime: driverDepartureTime,
        reachingTime: driverReachingTime,
        ...currentCoords,
        busStatus,
        statusNote: statusNote.trim(),
        routeCoordinates:
          routePolylineRef.current.length >= 2
            ? routePolylineRef.current
            : undefined,
        explicitStart: true,
        takenOverTimingId: matchesTakeover ? takeoverInfo?.timingId : undefined,
        takenOverBusNo: matchesTakeover
          ? takeoverInfo?.originalBusNo
          : undefined,
      });
    }

    startGpsWatchForDriver(driver);
  };

  const handleResumeGpsWatch = () => {
    if (!driver) return;
    if (!navigator.geolocation) {
      setSharingBanner('Geolocation is unavailable on this device.');
      return;
    }
    driverExplicitlyStoppedRef.current = false;
    setSharingBanner(t.gpsResumedBanner);
    startGpsWatchForDriver(driver);
  };

  const handleStopSharing = async () => {
    driverExplicitlyStoppedRef.current = true;
    isSharingRef.current = false;
    explicitStartPendingRef.current = false;
    pendingTakeoverRef.current = null;
    justStoppedUntilRef.current = Date.now() + 8000;
    stopGpsWatch();
    setIsSharing(false);
    setSharingBanner(
      lang === 'kn'
        ? 'ನೇರ ಸ್ಥಳ ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಲಾಗಿದೆ ಮತ್ತು ಪ್ರವಾಸವನ್ನು ಉಳಿಸಲಾಗಿದೆ.'
        : 'Live location sharing stopped and tour saved.'
    );
    if (driver) {
      removeLocalLiveBus(driver.driverId);
      await sendDriverStop(driver.driverId);
      await fetchDriverTours();
      await refresh();
    }
  };

  const handleDriverLogout = async () => {
    const tokenToRevoke = driverToken || getMemoryDriverSession().token;
    if (isSharing && driver) {
      await handleStopSharing();
    }
    if (tokenToRevoke) {
      try {
        await fetch('/api/driver/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
          keepalive: true,
        });
      } catch {
        // Best-effort server logout
      }
    }
    clearMemoryDriverSession();
    try {
      localStorage.removeItem('mybus_driver_token');
      localStorage.removeItem('mybus_driver_profile');
      sessionStorage.removeItem('mybus_driver_profile');
    } catch {
      // Ignore storage error
    }
    driverExplicitlyStoppedRef.current = false;
    isSharingRef.current = false;
    pendingTakeoverRef.current = null;
    explicitStartPendingRef.current = false;
    hydratedDriverKeyRef.current = null;
    lastGpsFixRef.current = null;
    setDriverToken(null);
    setDriver(null);
    setDriverStep('login');
    setProfileModalOpen(false);
    setProfileEditing(false);
    setDriverNotificationsOpen(false);
    setPhotoPickerTarget(null);
    setCameraStreamTarget(null);
    setCompletedTours([]);
    setShowCompletedTours(false);
    setTripsModalTab('completed');
    setAvailableTripSearchInput('');
    setAppliedAvailableTripSearch('');
    setTourLoadedBanner(null);
    setStartPoint('');
    setEndPoint('');
    setRouteStops([]);
    setDriverDepartureTime('');
    setDriverReachingTime('');
    setScheduleFeedback(null);
    setStatusFeedback(null);
    setSharingBanner(null);
    setBusStatus('Normal');
    setStatusNote('');
  };

  const handleMarkDriverNotificationRead = async (id?: string) => {
    if (!driverToken) return;
    try {
      const res = await fetch('/api/driver/notifications/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driverToken}`,
        },
        body: JSON.stringify(id ? { id } : {}),
      });
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleDeleteDriverNotification = async (id: string) => {
    if (!driverToken) return;
    try {
      const res = await fetch(
        `/api/driver/notifications/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${driverToken}` },
        }
      );
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleClearAllDriverNotifications = async () => {
    if (!driverToken) return;
    try {
      const res = await fetch('/api/driver/notifications', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${driverToken}` },
      });
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };

  // --- ADMIN HANDLERS ---
  const handleMarkNotificationRead = async (id?: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/admin/notifications/read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(id ? { id } : {}),
      });
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleDeleteNotification = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(
        `/api/admin/notifications/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleClearAllNotifications = async () => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/admin/notifications', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      if (res.ok) {
        await refresh();
      }
    } catch {
      // Handled gracefully
    }
  };
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminLoginError(null);
    setAdminLoginLoading(true);
    try {
      const { deviceId, tabId } = getClientDeviceIdentifiers();
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput,
          password: passwordInput,
          deviceId,
          tabId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminLoginError(data.error || 'Invalid credentials.');
        setAdminLoginLoading(false);
        return;
      }
      setMemoryAdminSession(data.token, data.admin.email);
      setAdminToken(data.token);
      setAdminEmail(data.admin.email);
      setAdminSubView('dashboard');
    } catch {
      setAdminLoginError('Unable to reach server.');
    } finally {
      setAdminLoginLoading(false);
    }
  };

  const handleDriverDecision = async (
    driverId: string,
    decision: 'approve' | 'reject'
  ) => {
    if (!adminToken) return;
    setReviewingDriverId(driverId);
    setAdminActionMsg(null);
    try {
      const res = await fetch(
        `/api/admin/drivers/${encodeURIComponent(driverId)}/${decision}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setAdminActionMsg(data.error || 'Failed to update driver status.');
      } else {
        if (decision === 'reject') {
          clearDriverLocalStorage(driverId);
          if (previewLicenseDriver?.driverId === driverId) {
            setPreviewLicenseDriver(null);
          }
          if (
            driver &&
            driver.driverId.trim().toUpperCase() ===
              driverId.trim().toUpperCase()
          ) {
            stopGpsWatch();
            setIsSharing(false);
            setDriverToken(null);
            setDriver(null);
            setCompletedTours([]);
            setDriverStep('login');
          }
        }
        setAdminActionMsg(
          decision === 'approve'
            ? `Approved driver ${driverId}. They can now log in.`
            : `Rejected and permanently deleted driver ${driverId} and all their data.`
        );
        await fetchAdminDrivers();
        await refresh();
      }
    } catch {
      setAdminActionMsg('Network error updating driver registration.');
    } finally {
      setReviewingDriverId(null);
    }
  };

  const handleDeleteDriver = async (driverId: string) => {
    if (!adminToken) return;
    setReviewingDriverId(driverId);
    setAdminActionMsg(null);
    try {
      const res = await fetch(
        `/api/admin/drivers/${encodeURIComponent(driverId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setAdminActionMsg(data.error || 'Failed to delete driver.');
      } else {
        clearDriverLocalStorage(driverId);
        if (previewLicenseDriver?.driverId === driverId) {
          setPreviewLicenseDriver(null);
        }
        if (
          driver &&
          driver.driverId.trim().toUpperCase() ===
            driverId.trim().toUpperCase()
        ) {
          stopGpsWatch();
          setIsSharing(false);
          setDriverToken(null);
          setDriver(null);
          setCompletedTours([]);
          setDriverStep('login');
        }
        setAdminActionMsg(
          `Deleted driver ${driverId} and removed all their data.`
        );
        await fetchAdminDrivers();
        await refresh();
      }
    } catch {
      setAdminActionMsg('Network error deleting driver.');
    } finally {
      setReviewingDriverId(null);
    }
  };

  const handleStopDriverSharing = async (driverId: string, busNo: string) => {
    if (!adminToken) return;
    setAdminActionMsg(null);
    try {
      const res = await fetch(
        `/api/admin/stop-bus/${encodeURIComponent(driverId)}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      if (res.ok) {
        removeLocalLiveBus(driverId);
        if (
          trackedAdminBusId &&
          trackedAdminBusId.toUpperCase() === driverId.toUpperCase()
        ) {
          setTrackedAdminBusId(null);
          setSelectedLiveBusId(null);
          setAdminEndPointLoc(null);
          setAdminRoadRoute(null);
          setAdminFallbackPolyline(undefined);
        }
        setAdminActionMsg(
          `Stopped live location sharing for Bus ${busNo} (${driverId}).`
        );
        await refresh();
      } else {
        const errData = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setAdminActionMsg(errData?.error || 'Failed to stop driver sharing.');
      }
    } catch {
      setAdminActionMsg('Failed to stop driver sharing.');
    }
  };

  // Tracked Admin Live Bus + End Point geocoding & OSRM road route
  const trackedAdminBus: LiveBus | null =
    trackedAdminBusId
      ? liveBuses.find(
          (b) => b.driverId.toUpperCase() === trackedAdminBusId.toUpperCase()
        ) ?? null
      : null;

  useEffect(() => {
    if (
      trackedAdminBusId &&
      !liveBuses.some(
        (b) => b.driverId.toUpperCase() === trackedAdminBusId.toUpperCase()
      )
    ) {
      setTrackedAdminBusId(null);
      setSelectedLiveBusId(null);
      setAdminEndPointLoc(null);
      setAdminRoadRoute(null);
      setAdminFallbackPolyline(undefined);
      lastAdminRoadRef.current = null;
    }
  }, [liveBuses, trackedAdminBusId]);

  useEffect(() => {
    if (adminSubView !== 'live' || !trackedAdminBus) {
      setAdminEndPointLoc(null);
      setAdminFallbackPolyline(undefined);
      return;
    }
    let cancelled = false;
    const bus = trackedAdminBus;
    const near = { lat: bus.lat, lng: bus.lng };

    void (async () => {
      const endPt = await geocodePlace(bus.endPoint, near);
      if (cancelled) return;
      if (endPt) {
        setAdminEndPointLoc({
          lat: endPt.lat,
          lng: endPt.lng,
          label: bus.endPoint,
        });
      } else {
        setAdminEndPointLoc(null);
      }

      if (!bus.routeCoordinates || bus.routeCoordinates.length < 2) {
        const names = [
          bus.startPoint,
          ...(bus.routeStops || []),
          bus.endPoint,
        ].filter(Boolean);
        const waypoints: Array<{ lat: number; lng: number }> = [];
        for (const name of names) {
          const pt = await geocodePlace(name, near);
          if (cancelled) return;
          if (pt) waypoints.push({ lat: pt.lat, lng: pt.lng });
        }
        if (waypoints.length >= 2 && !cancelled) {
          const poly = await fetchRoadRoutePolyline(waypoints);
          if (!cancelled && poly.length >= 2) {
            setAdminFallbackPolyline(poly);
          }
        }
      } else {
        setAdminFallbackPolyline(undefined);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    adminSubView,
    trackedAdminBus?.driverId,
    trackedAdminBus?.startPoint,
    trackedAdminBus?.endPoint,
  ]);

  useEffect(() => {
    if (adminSubView !== 'live' || !trackedAdminBus || !adminEndPointLoc) {
      setAdminRoadRoute(null);
      setAdminRouteLoading(false);
      lastAdminRoadRef.current = null;
      return;
    }

    const prev = lastAdminRoadRef.current;
    if (prev && prev.driverId !== trackedAdminBus.driverId) {
      setAdminRoadRoute(null);
      lastAdminRoadRef.current = null;
    } else if (prev && prev.driverId === trackedAdminBus.driverId) {
      const busMovedKm = haversineDistanceKm(
        prev.busLat,
        prev.busLng,
        trackedAdminBus.lat,
        trackedAdminBus.lng
      );
      const endMovedKm = haversineDistanceKm(
        prev.endLat,
        prev.endLng,
        adminEndPointLoc.lat,
        adminEndPointLoc.lng
      );
      if (busMovedKm < 0.04 && endMovedKm < 0.04) {
        return;
      }
    }

    const controller = new AbortController();
    setAdminRouteLoading(true);
    void fetchRoadRouteInfo(
      { lat: trackedAdminBus.lat, lng: trackedAdminBus.lng },
      { lat: adminEndPointLoc.lat, lng: adminEndPointLoc.lng },
      controller.signal
    ).then((info) => {
      if (controller.signal.aborted) return;
      if (info) {
        lastAdminRoadRef.current = {
          driverId: trackedAdminBus.driverId,
          busLat: trackedAdminBus.lat,
          busLng: trackedAdminBus.lng,
          endLat: adminEndPointLoc.lat,
          endLng: adminEndPointLoc.lng,
        };
        setAdminRoadRoute(info);
      }
      setAdminRouteLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [
    adminSubView,
    trackedAdminBus?.driverId,
    trackedAdminBus?.lat,
    trackedAdminBus?.lng,
    adminEndPointLoc?.lat,
    adminEndPointLoc?.lng,
  ]);

  const handleSaveTiming = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingTiming(true);
    setFormError(null);

    const payload = {
      busNo: formState.busNo.trim(),
      startPoint: formState.startPoint.trim(),
      endPoint: formState.endPoint.trim(),
      stops: formState.stopsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      departureTime: formState.departureTime.trim(),
      arrivalTime: formState.arrivalTime.trim(),
    };

    try {
      const url = formState.id
        ? `/api/timings/${encodeURIComponent(formState.id)}`
        : '/api/timings';
      const method = formState.id ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Could not save bus timing.');
        setSavingTiming(false);
        return;
      }
      setEditorOpen(false);
      await refresh();
    } catch {
      setFormError('Network error while saving timing.');
    } finally {
      setSavingTiming(false);
    }
  };

  const handleDeleteTiming = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/timings/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        handleAdminLogout();
        return;
      }
      await refresh();
    } catch {
      // Handled gracefully
    }
  };

  const currentDriverBus: LiveBus | undefined = driver
    ? liveBuses.find(
        (b) => b.driverId.toUpperCase() === driver.driverId.toUpperCase()
      )
    : undefined;

  const displayedSpeedKmh = (() => {
    if (
      currentCoords &&
      typeof currentCoords.speedMs === 'number' &&
      Number.isFinite(currentCoords.speedMs) &&
      currentCoords.speedMs >= 0
    ) {
      const kmh = currentCoords.speedMs * 3.6;
      return kmh < 1.5 ? 0 : Math.min(110, Math.round(kmh));
    }
    if (currentDriverBus && Date.now() - currentDriverBus.updatedAt < 12000) {
      return currentDriverBus.speedKmh;
    }
    return 0;
  })();

  const driverMapBuses: LiveBus[] = currentDriverBus
    ? [{ ...currentDriverBus, speedKmh: displayedSpeedKmh }]
    : driver && currentCoords
    ? [
        {
          driverId: driver.driverId,
          driverName: driver.name,
          busNo: driver.busNo,
          startPoint: startPoint.trim(),
          endPoint: endPoint.trim(),
          routeStops: routeStops.filter(Boolean),
          lat: currentCoords.lat,
          lng: currentCoords.lng,
          heading: currentCoords.heading,
          speedKmh: displayedSpeedKmh,
          directionText: 'Ready to share',
          busStatus,
          statusNote,
          updatedAt: Date.now(),
        },
      ]
    : [];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackToUser}
              aria-label={t.riderApp}
              className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{t.riderApp}</span>
            </button>
            <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {t.operationsTitle}
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setMode('driver')}
              className={`min-h-[36px] px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'driver'
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.driverTab}
            </button>
            <button
              type="button"
              onClick={() => setMode('admin')}
              className={`min-h-[36px] px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'admin'
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.adminTab}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton lang={lang} />
            <LanguageToggle lang={lang} onToggle={onToggleLang} />
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      {/* ==================== DRIVER CONSOLE ==================== */}
      {mode === 'driver' && (
        <main className="flex-1 flex flex-col">
          {driverStep === 'login' || !driver ? (
            <div className="flex-1 flex items-center justify-center px-4 py-10">
              <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xs">
                <div className="mb-6">
                  <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1">
                    {t.driverDispatch}
                  </p>
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    {driverAuthMode === 'login'
                      ? t.driverSignIn
                      : t.registerDriver}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    {lang === 'kn'
                      ? 'ಮಾರ್ಗದ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ ನೇರ GPS ಮತ್ತು ಬಸ್ ಸ್ಥಿತಿ ಹಂಚಲು ನಿಮ್ಮ ಚಾಲಕ ID ಮತ್ತು PIN ಬಳಸಿ ಲಾಗಿನ್ ಆಗಿ.'
                      : 'Sign in with your Driver ID and PIN to enter your route stops and share live bus GPS and status updates.'}
                  </p>
                </div>

                <div className="flex gap-2 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setDriverAuthMode('login');
                      setDriverAuthError(null);
                      setDriverIdInput('');
                      setPinInput('');
                    }}
                    className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      driverAuthMode === 'login'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.signIn}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDriverAuthMode('register');
                      setDriverAuthError(null);
                      setDriverAuthNotice(null);
                      setDriverIdInput('');
                      setPinInput('');
                      setNameInput('');
                      setBusNoInput('');
                      setPhoneInput('');
                      setLicenseNumberInput('');
                      setLicenseImageData('');
                      setDriverPhotoData('');
                      setDriverPhotoError(null);
                      setLicenseUploadError(null);
                    }}
                    className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      driverAuthMode === 'register'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.newDriver}
                  </button>
                </div>

                {driverAuthNotice && (
                  <div className="mb-4 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                    <FileCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{driverAuthNotice}</span>
                  </div>
                )}

                <form
                  onSubmit={handleDriverAuth}
                  autoComplete="off"
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.driverId}
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={driverIdInput}
                      onChange={(e) => setDriverIdInput(e.target.value)}
                      placeholder="e.g. DRV-105"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {driverAuthMode === 'register' && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.driverName}
                        </label>
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={nameInput}
                          onChange={(e) => setNameInput(e.target.value)}
                          placeholder={lang === 'kn' ? 'ಪೂರ್ಣ ಹೆಸರು' : 'Full name'}
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.assignedBusNo}
                        </label>
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={busNoInput}
                          onChange={(e) => setBusNoInput(e.target.value)}
                          placeholder="e.g. 105-B"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.mobileNumber}
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="tel"
                            required
                            autoComplete="off"
                            value={phoneInput}
                            onChange={(e) => setPhoneInput(e.target.value)}
                            placeholder="e.g. +91 98765 43210"
                            className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.drivingLicenseNumber}
                        </label>
                        <div className="relative">
                          <CreditCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            required
                            autoComplete="off"
                            value={licenseNumberInput}
                            onChange={(e) => setLicenseNumberInput(e.target.value)}
                            placeholder="e.g. KA01-2023-0045123"
                            className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.driverPhoto}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            openPhotoSourcePicker('registerDriverPhoto')
                          }
                          className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 transition-colors cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <Camera className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>
                              {driverPhotoData
                                ? lang === 'kn'
                                  ? 'ಚಾಲಕರ ಫೋಟೋ ಲಗತ್ತಿಸಲಾಗಿದೆ (ಬದಲಾಯಿಸಲು ಒತ್ತಿರಿ)'
                                  : 'Driver photo attached (click to replace)'
                                : t.uploadDriverPhotoHint}
                            </span>
                          </span>
                        </button>
                        {driverPhotoError && (
                          <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                            {driverPhotoError}
                          </p>
                        )}
                        {driverPhotoData &&
                          isSafeDataImageUrl(driverPhotoData) && (
                            <div className="mt-2.5 flex items-center justify-between gap-3 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                              <img
                                src={driverPhotoData}
                                alt="Driver photo preview"
                                className="h-14 w-14 object-cover rounded-full border border-slate-200 dark:border-slate-700"
                              />
                              <button
                                type="button"
                                onClick={() => setDriverPhotoData('')}
                                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline px-2 py-1 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.drivingLicensePhoto}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            openPhotoSourcePicker('registerLicensePhoto')
                          }
                          className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 transition-colors cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            <ImagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>
                              {licenseImageData
                                ? lang === 'kn'
                                  ? 'ಲೈಸೆನ್ಸ್ ಫೋಟೋ ಲಗತ್ತಿಸಲಾಗಿದೆ (ಬದಲಾಯಿಸಲು ಒತ್ತಿರಿ)'
                                  : 'Driving licence attached (click to replace)'
                                : t.uploadLicenseChoiceHint}
                            </span>
                          </span>
                        </button>
                        {licenseUploadError && (
                          <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                            {licenseUploadError}
                          </p>
                        )}
                        {licenseImageData &&
                          isSafeDataImageUrl(licenseImageData) && (
                            <div className="mt-2.5 flex items-center justify-between gap-3 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                              <img
                                src={licenseImageData}
                                alt="Driving licence preview"
                                className="h-14 w-24 object-cover rounded-md border border-slate-200 dark:border-slate-700"
                              />
                              <button
                                type="button"
                                onClick={() => setLicenseImageData('')}
                                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline px-2 py-1 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.pin}
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="4-digit PIN"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {driverAuthError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {driverAuthError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={driverAuthLoading}
                    className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {driverAuthLoading
                      ? '...'
                      : driverAuthMode === 'login'
                      ? t.continueToLocation
                      : t.createDriverAccount}
                  </button>
                </form>
              </div>
            </div>
          ) : driverStep === 'permission' ? (
            <div className="flex-1 flex items-center justify-center px-4 py-10">
              <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center">
                <div className="flex items-center justify-between gap-2 mb-6 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDriverNotificationsOpen(true)}
                      aria-label={t.notificationsBtn}
                      title={t.notificationsBtn}
                      className="relative min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Bell className="w-4 h-4" />
                      {driverNotifications.filter((n) => !n.read).length > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                          {driverNotifications.filter((n) => !n.read).length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDriverLogout}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>{t.signOut}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openDriverProfileModal}
                      title={t.viewProfileBtn}
                      aria-label={t.viewProfileBtn}
                      className="w-10 h-10 rounded-full border-2 border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:ring-2 hover:ring-blue-500/40 overflow-hidden flex items-center justify-center shrink-0 cursor-pointer transition-all"
                    >
                      {driver.driverPhoto &&
                      isSafeDataImageUrl(driver.driverPhoto) ? (
                        <img
                          src={driver.driverPhoto}
                          alt={driver.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <User className="w-4 h-4 text-blue-700 dark:text-blue-300" />
                      )}
                    </button>
                    <span className="font-mono">
                      {driver.driverId} · Bus {driver.busNo}
                    </span>
                  </div>
                </div>

                <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center mx-auto mb-5">
                  <MapPin className="w-7 h-7" />
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
                  {t.locationPermissionTitle}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
                  {t.locationPermissionDesc} (
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {driver.busNo}
                  </strong>
                  )
                </p>

                {permissionError && (
                  <div className="mb-5 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 text-left">
                    {permissionError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={requestLocationPermission}
                  disabled={permissionStatus === 'requesting'}
                  className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Navigation className="w-4 h-4" />
                  <span>
                    {permissionStatus === 'requesting'
                      ? t.locating
                      : t.allowLocationAccess}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isSharing) setDriverStep('permission');
                    }}
                    disabled={isSharing}
                    className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{t.back}</span>
                  </button>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={openDriverProfileModal}
                      title={t.viewProfileBtn}
                      aria-label={t.viewProfileBtn}
                      className="w-11 h-11 rounded-full border-2 border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:ring-2 hover:ring-blue-500/40 overflow-hidden flex items-center justify-center shrink-0 cursor-pointer transition-all"
                    >
                      {driver.driverPhoto &&
                      isSafeDataImageUrl(driver.driverPhoto) ? (
                        <img
                          src={driver.driverPhoto}
                          alt={driver.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <User className="w-5 h-5 text-blue-700 dark:text-blue-300" />
                      )}
                    </button>
                    <div>
                      <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                        {driver.busNo} · {driver.name}
                      </h1>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {driver.driverId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTripsModalTab('completed');
                        setAvailableTripSearchInput('');
                        setAppliedAvailableTripSearch('');
                        setShowCompletedTours(true);
                      }}
                      aria-expanded={showCompletedTours}
                      className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        showCompletedTours
                          ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-600 dark:border-blue-600'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {t.completedToursTitle}
                        {completedTours.length > 0
                          ? ` (${completedTours.length})`
                          : ''}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKannadaInputEnabled((v) => !v)}
                    aria-pressed={kannadaInputEnabled}
                    className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      kannadaInputEnabled
                        ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-600 dark:border-blue-600'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Keyboard className="w-4 h-4 shrink-0" />
                    <span>{t.kannadaTyping}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDriverNotificationsOpen(true)}
                    aria-label={t.notificationsBtn}
                    title={t.notificationsBtn}
                    className="relative min-h-[44px] px-3 py-2 text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Bell className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                    <span className="hidden sm:inline">
                      {t.notificationsBtn}
                    </span>
                    {driverNotifications.filter((n) => !n.read).length > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                        {driverNotifications.filter((n) => !n.read).length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDriverLogout}
                    className="min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t.signOut}</span>
                  </button>
                </div>
              </div>

              {isSharing && (
                <div className="mb-4 p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Radio className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5 animate-pulse" />
                    <div className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-100">
                      <p className="font-semibold">
                        {t.sharingLive} ({startPoint || '—'} → {endPoint || '—'})
                      </p>
                      <p className="text-xs text-emerald-800/90 dark:text-emerald-200/80 mt-0.5">
                        {t.activeLiveRestoredBanner}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!gpsWatching && (
                      <button
                        type="button"
                        onClick={handleResumeGpsWatch}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-emerald-600 dark:border-emerald-500 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>{t.resumeGpsBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleStopSharing}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-red-600 hover:bg-slate-800 dark:hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>{t.stopSharing}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                <section className="lg:col-span-5 flex flex-col gap-4">
                  {/* 1. Trip & Route Places */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        {t.tripAndRoute}
                      </h2>
                      <span
                        className={`text-xs font-semibold ${
                          isSharing
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isSharing ? t.sharingLive : t.standby}
                      </span>
                    </div>

                    {tourLoadedBanner && (
                      <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/70 text-xs font-medium text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
                        <span>{tourLoadedBanner}</span>
                        <button
                          type="button"
                          onClick={() => setTourLoadedBanner(null)}
                          aria-label={t.close}
                          className="text-blue-600 dark:text-blue-300 hover:opacity-75 cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.startingPoint}
                        </label>
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={startPoint}
                          onChange={(e) =>
                            setStartPoint(applyKannadaInput(e.target.value))
                          }
                          placeholder={t.startingPoint}
                          className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.endingPoint}
                        </label>
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={endPoint}
                          onChange={(e) =>
                            setEndPoint(applyKannadaInput(e.target.value))
                          }
                          placeholder={t.endingPoint}
                          className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t.routePlaces}
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleAddRoutePlace()}
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 rounded-lg flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t.addPlace}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
                        {t.enterHint}
                      </p>

                      {routeStops.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => handleAddRoutePlace()}
                          className="w-full min-h-[44px] px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 dark:hover:border-blue-500 rounded-lg cursor-pointer"
                        >
                          + {t.addPlace}
                        </button>
                      ) : (
                        <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                          {routeStops.map((stop, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <span className="font-mono text-xs text-slate-400 w-5 text-right shrink-0 tabular-nums">
                                {idx + 1}.
                              </span>
                              <div className="relative flex-1">
                                <input
                                  ref={(el) => {
                                    stopInputRefs.current[idx] = el;
                                  }}
                                  type="text"
                                  autoComplete="off"
                                  autoCorrect="off"
                                  spellCheck={false}
                                  value={stop}
                                  onChange={(e) => {
                                    const val = applyKannadaInput(
                                      e.target.value
                                    );
                                    setRouteStops((prev) =>
                                      prev.map((s, i) => (i === idx ? val : s))
                                    );
                                  }}
                                  onKeyDown={(e) =>
                                    handleRoutePlaceKeyDown(e, idx)
                                  }
                                  placeholder={
                                    lang === 'kn'
                                      ? `ಸ್ಥಳ ${idx + 1} (Enter ಒತ್ತಿ)`
                                      : `Place ${idx + 1} (press Enter)`
                                  }
                                  className="w-full min-h-[42px] px-3 pr-8 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                                />
                                {savedStopFlashIdx === idx && (
                                  <CheckCircle2
                                    aria-label="Saved"
                                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                  />
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setRouteStops((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  );
                                }}
                                aria-label={`Delete place ${idx + 1}`}
                                className="min-w-[42px] min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {sharingBanner && (
                      <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                        {sharingBanner}
                      </div>
                    )}

                    {/* Start / Stop Live Sharing */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleStartSharing}
                        disabled={isSharing}
                        className="min-h-[48px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-45 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Radio className="w-4 h-4" />
                        <span>
                          {isSharing ? t.sharingLive : t.startSharing}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStopSharing}
                        disabled={!isSharing}
                        className="min-h-[48px] px-4 py-2.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <Square className="w-4 h-4" />
                        <span>{t.stopSharing}</span>
                      </button>
                    </div>
                  </div>

                  {/* 2. Departure Time & Reaching Time Section */}
                  <form
                    onSubmit={handleSaveDriverSchedule}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Clock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                        <span>{t.driverScheduleTitle}</span>
                      </h2>
                      {(() => {
                        const mins = computeScheduleDurationMinutes(
                          driverDepartureTime,
                          driverReachingTime
                        );
                        return mins !== null ? (
                          <span className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                            {mins} min
                          </span>
                        ) : null;
                      })()}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.departureTime}
                        </label>
                        <input
                          type="time"
                          required
                          value={driverDepartureTime}
                          onChange={(e) => {
                            setDriverDepartureTime(e.target.value);
                            setScheduleFeedback(null);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          {t.reachingTime}
                        </label>
                        <input
                          type="time"
                          required
                          value={driverReachingTime}
                          onChange={(e) => {
                            setDriverReachingTime(e.target.value);
                            setScheduleFeedback(null);
                          }}
                          className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      {t.saveScheduleBtn}
                    </button>

                    {scheduleFeedback && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                        {scheduleFeedback}
                      </p>
                    )}
                  </form>

                  {/* 3. Driver Bus Incident / Operational Status Reporter */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span>{t.updateBusStatus}</span>
                      </h2>
                      <span
                        className={`text-xs font-semibold ${
                          busStatus === 'Normal'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : busStatus === 'Delayed'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {t.incidentLabels[busStatus]}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {INCIDENT_STATUSES.map((st) => {
                        const active = busStatus === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setBusStatus(st)}
                            className={`min-h-[40px] px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              active
                                ? st === 'Normal'
                                  ? 'bg-emerald-700 border-emerald-700 text-white'
                                  : st === 'Delayed'
                                  ? 'bg-amber-600 border-amber-600 text-white'
                                  : 'bg-red-600 border-red-600 text-white'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {t.incidentLabels[st]}
                          </button>
                        );
                      })}
                    </div>

                    <div>
                      <input
                        type="text"
                        value={statusNote}
                        onChange={(e) =>
                          setStatusNote(applyKannadaInput(e.target.value))
                        }
                        placeholder={t.statusNotePlaceholder}
                        className="w-full min-h-[42px] px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleUpdateBusStatus}
                      className="w-full min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      {t.broadcastStatus}
                    </button>

                    {statusFeedback && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {statusFeedback}
                      </p>
                    )}
                  </div>

                  {currentCoords && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block mb-0.5">
                          GPS Coordinates
                          {typeof currentCoords.accuracy === 'number'
                            ? ` (±${Math.round(currentCoords.accuracy)}m)`
                            : ''}
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          {currentCoords.lat.toFixed(5)},{' '}
                          {currentCoords.lng.toFixed(5)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block mb-0.5">
                          Heading & Speed
                        </span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums inline-flex items-center gap-1.5">
                          <Compass className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                          {currentDriverBus?.heading !== null &&
                          currentDriverBus?.heading !== undefined
                            ? `${Math.round(currentDriverBus.heading)}°`
                            : '--'}{' '}
                          · {displayedSpeedKmh} km/h
                        </span>
                      </div>
                    </div>
                  )}
                </section>

                <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden h-[440px] sm:h-[540px] lg:h-[calc(100vh-190px)] min-h-[400px]">
                  <LiveTransitMap
                    liveBuses={driverMapBuses}
                    selectedBusId={driver.driverId}
                    focusLatLng={
                      currentCoords
                        ? { lat: currentCoords.lat, lng: currentCoords.lng }
                        : null
                    }
                    theme={theme}
                  />
                </section>
              </div>
            </div>
          )}
        </main>
      )}

      {/* ==================== ADMIN CONSOLE ==================== */}
      {mode === 'admin' && (
        <main className="flex-1 flex flex-col">
          {adminToken &&
            (() => {
              const visibleStoppedAlerts = stoppedAlerts.filter(
                (a) => !dismissedStoppedKeys[`${a.driverId}:${a.stoppedSince}`]
              );
              const visibleTakeoverNotifs = adminNotifications.filter(
                (n) =>
                  n.type === 'bus_tour_takeover' &&
                  !n.read &&
                  !dismissedTakeoverNotifIds[n.id]
              );
              if (
                visibleStoppedAlerts.length === 0 &&
                visibleTakeoverNotifs.length === 0
              ) {
                return null;
              }
              return (
                <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-md w-[calc(100%-2rem)] sm:w-full">
                  {visibleTakeoverNotifs.map((notif) => (
                    <div
                      key={notif.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setAdminNotificationsOpen(true);
                        void handleMarkNotificationRead(notif.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setAdminNotificationsOpen(true);
                          void handleMarkNotificationRead(notif.id);
                        }
                      }}
                      className="bg-red-600 hover:bg-red-700 text-white border-2 border-red-200 rounded-xl p-4 shadow-2xl cursor-pointer transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-white animate-pulse" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold leading-snug">
                              {notif.title ||
                                `Bus No. ${notif.toBusNo || notif.busNo} started tour of Bus No. ${notif.fromBusNo || ''}`}
                            </p>
                            {notif.route && (
                              <p className="text-xs text-red-100 mt-1 font-medium">
                                {notif.route} · {notif.driverName} (
                                {notif.driverId})
                              </p>
                            )}
                            <p className="text-[11px] text-red-100/90 mt-1 underline">
                              {lang === 'kn'
                                ? 'ವಿವರಗಳಿಗಾಗಿ ಕ್ಲಿಕ್ ಮಾಡಿ'
                                : 'Click to view in notifications'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDismissedTakeoverNotifIds((prev) => ({
                              ...prev,
                              [notif.id]: true,
                            }));
                            void handleMarkNotificationRead(notif.id);
                          }}
                          aria-label={t.close}
                          className="min-w-[30px] min-h-[30px] rounded-md bg-red-700/80 hover:bg-red-800 flex items-center justify-center text-white shrink-0 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {visibleStoppedAlerts.map((alert) => {
                    const key = `${alert.driverId}:${alert.stoppedSince}`;
                    const liveMins = Math.max(
                      alert.stoppedMinutes,
                      Math.floor((liveClockTick - alert.stoppedSince) / 60000)
                    );
                    return (
                      <div
                        key={key}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedStoppedAlert(alert)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedStoppedAlert(alert);
                          }
                        }}
                        className="bg-red-600 hover:bg-red-700 text-white border-2 border-red-200 rounded-xl p-4 shadow-2xl cursor-pointer transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-white animate-pulse" />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold leading-snug">
                                {`The bus no. ${alert.busNo} is stopped at location "${alert.place}"`}
                              </p>
                              <p className="text-xs text-red-100 mt-1 font-medium">
                                {`${t.stoppedForMinutesLabel}: ${liveMins} min · ${t.mobileNumber}: ${alert.driverPhone || '—'}`}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 mt-2">
                                {alert.driverPhone && (
                                  <a
                                    href={toTelHref(alert.driverPhone)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="px-2.5 py-1 rounded-md bg-white text-red-700 hover:bg-red-50 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Phone className="w-3 h-3" />
                                    <span>{t.callDriverBtn}</span>
                                  </a>
                                )}
                                <span className="text-[11px] text-red-100/90 underline">
                                  {lang === 'kn'
                                    ? 'ಚಾಲಕನ ವಿವರಗಳನ್ನು ನೋಡಲು ಕ್ಲಿಕ್ ಮಾಡಿ'
                                    : 'Click popup to view driver details'}
                                </span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDismissedStoppedKeys((prev) => ({
                                ...prev,
                                [key]: true,
                              }));
                            }}
                            aria-label={t.close}
                            className="min-w-[30px] min-h-[30px] rounded-md bg-red-700/80 hover:bg-red-800 flex items-center justify-center text-white shrink-0 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          {!adminToken ? (
            <div className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-10 gap-6">
              <div className="max-w-3xl w-full h-40 sm:h-52 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 shadow-xs">
                <img
                  src={heroBusImage}
                  alt="Modern electric city transit bus on an urban avenue"
                  className="w-full h-full object-cover object-[50%_62%]"
                />
              </div>

              <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xs">
                <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-blue-700 text-white flex items-center justify-center mb-5">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-1">
                  {t.adminSignInTitle}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
                  {lang === 'kn'
                    ? 'ಬಸ್ ಸಮಯ, ನೇರ ಬಸ್ ನಿಯಂತ್ರಣ ಮತ್ತು ಚಾಲಕರ ಮಾಹಿತಿಗೆ ಸೀಮಿತ ಪ್ರವೇಶ.'
                    : 'Restricted access for My Bus schedules, live fleet monitoring, and driver operations.'}
                </p>

                <form onSubmit={handleAdminLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Admin Email
                    </label>
                    <input
                      type="email"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {adminLoginError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {adminLoginError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={adminLoginLoading}
                    className="w-full min-h-[48px] bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {adminLoginLoading ? '...' : t.signIn}
                  </button>
                </form>
              </div>
            </div>
          ) : adminSubView === 'dashboard' ? (
            <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-10">
              <div className="w-full h-44 sm:h-60 md:h-72 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 mb-7 shadow-xs">
                <img
                  src={heroBusImage}
                  alt="Modern electric city transit bus on an urban avenue"
                  className="w-full h-full object-cover object-[50%_62%]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mb-1">
                    {t.adminHubTitle}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {adminEmail}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAdminNotificationsOpen(true)}
                    aria-label={t.notificationsBtn}
                    title={t.notificationsBtn}
                    className="relative min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Bell className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                    <span className="hidden sm:inline">
                      {t.notificationsBtn}
                    </span>
                    {adminNotifications.filter((n) => !n.read).length > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                        {adminNotifications.filter((n) => !n.read).length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleAdminLogout}
                    className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t.signOut}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                <button
                  type="button"
                  onClick={() => setAdminSubView('timings')}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-2xl p-6 transition-all shadow-xs cursor-pointer min-h-[172px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center group-hover:bg-blue-700 group-hover:text-white transition-colors">
                      <Clock className="w-5 h-5" />
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {timings.length} {t.routesCount}
                    </span>
                  </div>
                  <div className="mt-6">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                      {t.busTiming}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {lang === 'kn'
                        ? 'ಬಸ್ ವೇಳಾಪಟ್ಟಿಗಳನ್ನು ಸೇರಿಸಿ, ನವೀಕರಿಸಿ ಮತ್ತು ಅಳಿಸಿ.'
                        : 'Create, update, and delete scheduled routes and timetables.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTrackedAdminBusId(null);
                    setSelectedLiveBusId(null);
                    setAdminSubView('live');
                  }}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-2xl p-6 transition-all shadow-xs cursor-pointer min-h-[172px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center group-hover:bg-emerald-700 group-hover:text-white transition-colors">
                      <Radio className="w-5 h-5" />
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {liveBuses.length} {t.active}
                    </span>
                  </div>
                  <div className="mt-6">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                      {t.liveBuses}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {lang === 'kn'
                        ? 'ಸಕ್ರಿಯ ಬಸ್‌ಗಳು, ತುರ್ತು ಸ್ಥಿತಿ ನೋಡಿ ಮತ್ತು ನೇರ ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿ.'
                        : 'View all active drivers, incident alerts, and stop sharing remotely.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAdminActionMsg(null);
                    setAdminSubView('registrations');
                    void fetchAdminDrivers();
                  }}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 dark:hover:border-amber-400 rounded-2xl p-6 transition-all shadow-xs cursor-pointer min-h-[172px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors">
                      <UserPlus className="w-5 h-5" />
                    </div>
                    <span
                      className={`font-mono text-xs font-bold px-2.5 py-1 rounded-md tabular-nums ${
                        driversList.filter((d) => d.status === 'pending').length > 0
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {driversList.filter((d) => d.status === 'pending').length}{' '}
                      {t.pending}
                    </span>
                  </div>
                  <div className="mt-6">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                      {t.newDriverRegistrations}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {lang === 'kn'
                        ? 'ಹೊಸ ಚಾಲಕರ ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಪರಿಶೀಲಿಸಿ ಅನುಮೋದಿಸಿ.'
                        : 'Review driving licences and approve newly registered drivers.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAdminActionMsg(null);
                    setAdminSubView('drivers');
                    void fetchAdminDrivers();
                  }}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-2xl p-6 transition-all shadow-xs cursor-pointer min-h-[172px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center group-hover:bg-indigo-700 group-hover:text-white transition-colors">
                      <BadgeCheck className="w-5 h-5" />
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {driversList.length}
                    </span>
                  </div>
                  <div className="mt-6">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                      {t.registeredDrivers}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {lang === 'kn'
                        ? 'ನೋಂದಾಯಿತ ಎಲ್ಲಾ ಚಾಲಕರು ಮತ್ತು ಲೈಸೆನ್ಸ್ ವಿವರಗಳನ್ನು ನೋಡಿ.'
                        : 'View all registered drivers, licence records, and status.'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAdminActionMsg(null);
                    setAdminSubView('performance');
                  }}
                  className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 dark:hover:border-blue-500 rounded-2xl p-6 transition-all shadow-xs cursor-pointer min-h-[172px] flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center group-hover:bg-blue-700 group-hover:text-white transition-colors">
                      <BarChart3 className="w-5 h-5" />
                    </div>
                    <span className="font-mono text-sm font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      30d
                    </span>
                  </div>
                  <div className="mt-6">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
                      {t.performanceOverview}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {t.performanceOverviewDesc}
                    </p>
                  </div>
                </button>
              </div>
            </div>
          ) : adminSubView === 'performance' ? (
            <PerformanceOverview
              adminToken={adminToken}
              theme={theme}
              lang={lang}
              onBack={() => setAdminSubView('dashboard')}
              onUnauthorized={handleAdminLogout}
            />
          ) : adminSubView === 'timings' ? (
            (() => {
              const query = appliedTimingSearch.trim();
              const filteredTimings = query
                ? timings.filter((item) =>
                    placeMatchesQuery(
                      [
                        item.busNo,
                        item.route,
                        item.startPoint,
                        item.endPoint,
                        ...item.stops,
                        item.departureTime,
                        item.arrivalTime,
                        item.status,
                      ].join(' '),
                      query
                    )
                  )
                : timings;

              return (
                <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setAdminSubView('dashboard')}
                        className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>{t.back}</span>
                      </button>
                      <div>
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                          {t.manageBusTimings}
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                          {lang === 'kn'
                            ? 'ವೇಳಾಪಟ್ಟಿಯನ್ನು ತಕ್ಷಣವೇ ಸೇರಿಸಿ, ಬದಲಾಯಿಸಿ ಅಥವಾ ಅಳಿಸಿ.'
                            : 'Create, edit, or remove timetables in real time.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setAppliedTimingSearch(timingSearchInput.trim());
                        }}
                        className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial"
                      >
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={timingSearchInput}
                          onChange={(e) => setTimingSearchInput(e.target.value)}
                          placeholder={t.searchBusTimingPlaceholder}
                          className="flex-1 sm:w-64 min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <button
                          type="submit"
                          className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Search className="w-4 h-4" />
                          <span>{t.searchBtn}</span>
                        </button>
                        {appliedTimingSearch && (
                          <button
                            type="button"
                            onClick={() => {
                              setTimingSearchInput('');
                              setAppliedTimingSearch('');
                            }}
                            className="min-h-[42px] px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                          >
                            {t.clearBtn}
                          </button>
                        )}
                      </form>

                      <button
                        type="button"
                        onClick={() => {
                          setFormState(EMPTY_FORM);
                          setFormError(null);
                          setEditorOpen(true);
                        }}
                        className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold rounded-lg flex items-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{t.addBusTiming}</span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                            <th className="py-3.5 px-4 whitespace-nowrap">
                              Bus No.
                            </th>
                            <th className="py-3.5 px-4 whitespace-nowrap">
                              Departure
                            </th>
                            <th className="py-3.5 px-4 whitespace-nowrap">
                              Arrival
                            </th>
                            <th className="py-3.5 px-4 min-w-[200px]">Route</th>
                            <th className="py-3.5 px-4 min-w-[180px]">Stops</th>
                            <th className="py-3.5 px-4 whitespace-nowrap">
                              Status
                            </th>
                            <th className="py-3.5 px-4 text-right whitespace-nowrap">
                              Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                          {filteredTimings.length === 0 ? (
                            <tr>
                              <td
                                colSpan={7}
                                className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400"
                              >
                                {appliedTimingSearch
                                  ? `No bus timings found for "${appliedTimingSearch}".`
                                  : 'No bus timings configured yet.'}
                              </td>
                            </tr>
                          ) : (
                            filteredTimings.map((item) => (
                              <tr
                                key={item.id}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                              >
                                <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {item.busNo}
                                </td>
                                <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
                                  {item.departureTime}
                                </td>
                                <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
                                  {item.arrivalTime}
                                </td>
                                <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                                  {item.route}
                                </td>
                                <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                                  {item.stops.length > 0
                                    ? item.stops.join(' · ')
                                    : 'Direct'}
                                </td>
                                <td
                                  className={`py-3.5 px-4 font-medium whitespace-nowrap ${
                                    item.status === 'On Time'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : item.status === 'Delayed'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                  }`}
                                >
                                  {item.status}
                                </td>
                                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFormState({
                                          id: item.id,
                                          busNo: item.busNo,
                                          startPoint: item.startPoint,
                                          endPoint: item.endPoint,
                                          stopsText: item.stops.join(', '),
                                          departureTime: item.departureTime,
                                          arrivalTime: item.arrivalTime,
                                        });
                                        setFormError(null);
                                        setEditorOpen(true);
                                      }}
                                      className="min-w-[38px] min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTiming(item.id)}
                                      className="min-w-[38px] min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 hover:border-red-200 dark:hover:border-red-900 hover:text-red-700 dark:hover:text-red-400 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 text-xs font-medium cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Delete</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : adminSubView === 'live' ? (
            (() => {
              const query = appliedLiveBusSearch.trim();
              const filteredLiveBuses = query
                ? liveBuses.filter((bus) => {
                    const hay = [
                      bus.busNo,
                      bus.driverName,
                      bus.driverId,
                      bus.driverPhone || '',
                      bus.startPoint,
                      bus.endPoint,
                      ...(bus.routeStops || []),
                    ].join(' ');
                    return placeMatchesQuery(hay, query);
                  })
                : liveBuses;

              return (
                <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
                  <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setAdminActionMsg(null);
                          setTrackedAdminBusId(null);
                          setSelectedLiveBusId(null);
                          setAdminSubView('dashboard');
                        }}
                        className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>{t.back}</span>
                      </button>
                      <div>
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                          {t.liveBusesMonitor}
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {trackedAdminBus
                            ? `${t.busNo} ${trackedAdminBus.busNo} · ${t.endPointLabel}: ${trackedAdminBus.endPoint}${
                                adminRoadRoute
                                  ? ` · ${formatEtaText(
                                      adminRoadRoute.durationMinutes
                                    )} (${adminRoadRoute.distanceKm.toFixed(1)} km)`
                                  : adminRouteLoading
                                  ? ' · ...'
                                  : ''
                              }`
                            : t.selectRouteToTrackHint}
                        </p>
                      </div>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setAppliedLiveBusSearch(liveBusSearchInput.trim());
                      }}
                      className="flex flex-wrap items-center gap-2 w-full sm:w-auto"
                    >
                      <input
                        type="text"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={liveBusSearchInput}
                        onChange={(e) => setLiveBusSearchInput(e.target.value)}
                        placeholder={t.searchBusPlaceholder}
                        className="flex-1 sm:w-72 min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Search className="w-4 h-4" />
                        <span>{t.searchBtn}</span>
                      </button>
                      {appliedLiveBusSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setLiveBusSearchInput('');
                            setAppliedLiveBusSearch('');
                          }}
                          className="min-h-[42px] px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                        >
                          {t.clearBtn}
                        </button>
                      )}
                    </form>
                  </div>

                  {adminActionMsg && (
                    <div className="mb-4 p-3.5 rounded-lg bg-slate-900 dark:bg-blue-950 text-white text-xs sm:text-sm flex items-center justify-between">
                      <span>{adminActionMsg}</span>
                      <button
                        type="button"
                        onClick={() => setAdminActionMsg(null)}
                        className="text-slate-300 hover:text-white cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
                      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          {t.liveBuses}
                        </h2>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {filteredLiveBuses.length} {t.active}
                        </span>
                      </div>

                      {filteredLiveBuses.length === 0 ? (
                        <div className="p-8 text-center flex-1 flex flex-col items-center justify-center">
                          <Bus className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-2" />
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            {appliedLiveBusSearch
                              ? `No live buses matching "${appliedLiveBusSearch}"`
                              : t.noLiveBuses}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {appliedLiveBusSearch
                              ? 'Try another Bus No., driver name, or click Clear.'
                              : t.noLiveBusesSub}
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 overflow-y-auto max-h-[540px]">
                          {filteredLiveBuses.map((bus) => {
                            const isTracked =
                              trackedAdminBusId?.toUpperCase() ===
                              bus.driverId.toUpperCase();
                            const isIncident =
                              bus.busStatus && bus.busStatus !== 'Normal';
                            const handleToggleTrack = () => {
                              if (isTracked) {
                                setTrackedAdminBusId(null);
                                setSelectedLiveBusId(null);
                              } else {
                                setTrackedAdminBusId(bus.driverId);
                                setSelectedLiveBusId(bus.driverId);
                              }
                            };

                            return (
                              <div
                                key={bus.driverId}
                                className={`p-4 transition-colors ${
                                  isTracked
                                    ? 'bg-blue-50/75 dark:bg-blue-950/35'
                                    : ''
                                }`}
                              >
                                <div className="flex items-start justify-between gap-3 mb-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 text-sm">
                                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                                        {bus.busNo}
                                      </span>
                                      <span className="text-slate-400">·</span>
                                      <span className="font-medium text-slate-800 dark:text-slate-200">
                                        {bus.driverName} ({bus.driverId})
                                      </span>
                                    </div>
                                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-1">
                                      {bus.startPoint} → {bus.endPoint}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={handleToggleTrack}
                                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                        isTracked
                                          ? 'bg-blue-700 dark:bg-blue-600 text-white'
                                          : 'border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60'
                                      }`}
                                    >
                                      <Navigation className="w-3 h-3" />
                                      <span>
                                        {isTracked
                                          ? t.trackingActiveBtn
                                          : t.trackRouteBtn}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStopDriverSharing(
                                          bus.driverId,
                                          bus.busNo
                                        )
                                      }
                                      className="min-h-[34px] px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                                    >
                                      <Square className="w-3 h-3" />
                                      <span>{t.stopSharing}</span>
                                    </button>
                                  </div>
                                </div>

                                {bus.routeStops.length > 0 && (
                                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                                    {t.stopsVia}: {bus.routeStops.join(' · ')}
                                  </p>
                                )}

                                {(bus.departureTime || bus.reachingTime) && (
                                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400 font-mono mb-1.5 tabular-nums">
                                    {bus.departureTime && (
                                      <span>
                                        {t.departureTime}: {bus.departureTime}
                                      </span>
                                    )}
                                    {bus.reachingTime && (
                                      <span>
                                        {t.reachingTime}: {bus.reachingTime}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {bus.driverPhone && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 mb-1.5">
                                    <span className="font-mono">
                                      {t.mobileNumber}: {bus.driverPhone}
                                    </span>
                                    <a
                                      href={toTelHref(bus.driverPhone)}
                                      className="inline-flex items-center gap-1 font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                                    >
                                      <Phone className="w-3 h-3" />
                                      <span>{t.callDriverBtn}</span>
                                    </a>
                                  </div>
                                )}

                                {isIncident && (
                                  <p
                                    className={`text-xs font-semibold my-1.5 flex items-center gap-1.5 ${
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

                                {isTracked && adminRoadRoute && (
                                  <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1.5 font-mono tabular-nums">
                                    {t.endPointLabel} ({bus.endPoint}):{' '}
                                    {formatEtaText(
                                      adminRoadRoute.durationMinutes
                                    )}{' '}
                                    · {adminRoadRoute.distanceKm.toFixed(1)} km
                                  </p>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                                  <span className="text-blue-700 dark:text-blue-400 font-medium truncate">
                                    {bus.directionText}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 shrink-0 tabular-nums">
                                    {bus.speedKmh} km/h
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden h-[440px] sm:h-[540px] lg:h-[calc(100vh-190px)] min-h-[400px]">
                      <LiveTransitMap
                        liveBuses={trackedAdminBus ? [trackedAdminBus] : []}
                        selectedBusId={trackedAdminBus?.driverId ?? null}
                        destinationLocation={adminEndPointLoc}
                        roadRoute={adminRoadRoute}
                        previewPolyline={adminFallbackPolyline}
                        onSelectBus={(id) => {
                          setTrackedAdminBusId(id);
                          setSelectedLiveBusId(id);
                        }}
                        theme={theme}
                      />
                    </section>
                  </div>
                </div>
              );
            })()
            ) : adminSubView === 'registrations' ? (
              <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAdminActionMsg(null);
                        setAdminSubView('dashboard');
                      }}
                      className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>{t.back}</span>
                    </button>
                    <div>
                      <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                        {t.newDriverRegistrations}
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                        {lang === 'kn'
                          ? 'ಚಾಲಕರು ಸಲ್ಲಿಸಿದ ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್ ಪರಿಶೀಲಿಸಿ ಅನುಮೋದಿಸಿ.'
                          : 'Inspect driving licence details and approve or reject new driver signups.'}
                      </p>
                    </div>
                  </div>
                </div>

                {adminActionMsg && (
                  <div className="mb-4 p-3.5 rounded-lg bg-slate-900 dark:bg-blue-950 text-white text-xs sm:text-sm flex items-center justify-between">
                    <span>{adminActionMsg}</span>
                    <button
                      type="button"
                      onClick={() => setAdminActionMsg(null)}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {driversLoading ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
                    Loading registrations...
                  </div>
                ) : driversList.filter((d) => d.status === 'pending').length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
                    <UserCheck className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {lang === 'kn'
                        ? 'ಯಾವುದೇ ಹೊಸ ಚಾಲಕ ನೋಂದಣಿ ಬಾಕಿ ಇಲ್ಲ'
                        : 'No pending driver registrations'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {lang === 'kn'
                        ? 'ಚಾಲಕರ ಪೋರ್ಟಲ್‌ನಿಂದ ಹೊಸ ಚಾಲಕರು ನೋಂದಾಯಿಸಿದಾಗ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.'
                        : 'New drivers who sign up from the Driver Portal will appear here with their driving licence.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {driversList
                      .filter((d) => d.status === 'pending')
                      .map((drv) => {
                        const busy = reviewingDriverId === drv.driverId;
                        return (
                          <div
                            key={drv.driverId}
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-3">
                                  {drv.driverPhoto &&
                                  isSafeDataImageUrl(drv.driverPhoto) ? (
                                    <img
                                      src={drv.driverPhoto}
                                      alt={drv.name}
                                      className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                                      <User className="w-5 h-5" />
                                    </div>
                                  )}
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400">
                                        {drv.driverId}
                                      </span>
                                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                        {t.pending}
                                      </span>
                                    </div>
                                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                                      {drv.name}
                                    </h3>
                                    <p className="text-xs text-slate-600 dark:text-slate-400">
                                      Bus No:{' '}
                                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                                        {drv.busNo}
                                      </span>
                                    </p>
                                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                                      {t.mobileNumber}:{' '}
                                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                                        {drv.phone || '—'}
                                      </span>
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[11px] font-mono text-slate-400">
                                  {new Date(drv.createdAt).toLocaleDateString()}
                                </span>
                              </div>

                              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                                  {t.drivingLicenseNumber}
                                </p>
                                <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                                  {drv.licenseNumber || 'Not provided'}
                                </p>

                                {drv.licenseImage &&
                                isSafeDataImageUrl(drv.licenseImage) ? (
                                  <div className="mt-3 flex items-center justify-between gap-3">
                                    <img
                                      src={drv.licenseImage}
                                      alt={`Driving licence for ${drv.name}`}
                                      className="h-16 w-28 object-cover rounded-md border border-slate-200 dark:border-slate-700"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setPreviewLicenseDriver(drv)}
                                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>{t.viewLicense}</span>
                                    </button>
                                  </div>
                                ) : (
                                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                                    No licence photo uploaded
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleDriverDecision(drv.driverId, 'approve')
                                }
                                className="flex-1 min-h-[42px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <UserCheck className="w-4 h-4" />
                                <span>{t.approveDriver}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleDriverDecision(drv.driverId, 'reject')
                                }
                                className="min-h-[42px] px-4 py-2 rounded-lg border border-red-200 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-60 text-red-700 dark:text-red-400 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <UserX className="w-4 h-4" />
                                <span>{t.rejectDriver}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const approvedDrivers = driversList.filter(
                  (d) => d.status === 'approved'
                );
                const query = appliedDriverSearch.trim().toLowerCase();
                const visibleDrivers = query
                  ? approvedDrivers.filter((d) =>
                      [
                        d.driverId,
                        d.name,
                        d.busNo,
                        d.phone || '',
                        d.licenseNumber || '',
                      ]
                        .join(' ')
                        .toLowerCase()
                        .includes(query)
                    )
                  : approvedDrivers;

                return (
                  <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminActionMsg(null);
                            setAdminSubView('dashboard');
                          }}
                          className="min-w-[44px] min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 text-sm font-medium cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          <span>{t.back}</span>
                        </button>
                        <div>
                          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                            {t.registeredDrivers}
                          </h1>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                            {t.totalRegisteredDriversAll}:{' '}
                            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                              {driversList.length}
                            </span>
                            {' · '}
                            {t.approved}:{' '}
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {approvedDrivers.length}
                            </span>
                          </p>
                        </div>
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setAppliedDriverSearch(driverSearchInput.trim());
                        }}
                        className="flex flex-wrap items-center gap-2 w-full sm:w-auto"
                      >
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={driverSearchInput}
                          onChange={(e) => setDriverSearchInput(e.target.value)}
                          placeholder={t.searchDriverPlaceholder}
                          className="flex-1 sm:w-72 min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <button
                          type="submit"
                          className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Search className="w-4 h-4" />
                          <span>{t.searchBtn}</span>
                        </button>
                        {appliedDriverSearch && (
                          <button
                            type="button"
                            onClick={() => {
                              setDriverSearchInput('');
                              setAppliedDriverSearch('');
                            }}
                            className="min-h-[42px] px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold rounded-lg cursor-pointer"
                          >
                            {t.clearBtn}
                          </button>
                        )}
                      </form>
                    </div>

                    {adminActionMsg && (
                      <div className="mb-4 p-3.5 rounded-lg bg-slate-900 dark:bg-blue-950 text-white text-xs sm:text-sm flex items-center justify-between">
                        <span>{adminActionMsg}</span>
                        <button
                          type="button"
                          onClick={() => setAdminActionMsg(null)}
                          className="text-slate-300 hover:text-white cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}

                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.driverId}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.driverName}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.assignedBusNo}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.mobileNumber}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.drivingLicenseNumber}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.drivingLicensePhoto}
                              </th>
                              <th className="py-3.5 px-4 whitespace-nowrap">
                                {t.status}
                              </th>
                              <th className="py-3.5 px-4 text-right whitespace-nowrap">
                                Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                            {visibleDrivers.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={8}
                                  className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400"
                                >
                                  {appliedDriverSearch
                                    ? `No approved driver details found for "${appliedDriverSearch}".`
                                    : 'No approved drivers registered yet.'}
                                </td>
                              </tr>
                            ) : (
                              visibleDrivers.map((drv) => {
                                const isLiveNow = liveBuses.some(
                                  (b) => b.driverId === drv.driverId
                                );
                                const busy = reviewingDriverId === drv.driverId;
                                return (
                                  <tr
                                    key={drv.driverId}
                                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                                  >
                                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                                      {drv.driverId}
                                    </td>
                                    <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                                      <div className="flex items-center gap-2.5">
                                        {drv.driverPhoto &&
                                        isSafeDataImageUrl(drv.driverPhoto) ? (
                                          <img
                                            src={drv.driverPhoto}
                                            alt={drv.name}
                                            className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                          />
                                        ) : (
                                          <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0">
                                            <User className="w-4 h-4" />
                                          </div>
                                        )}
                                        <span>{drv.name}</span>
                                        {isLiveNow && (
                                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                            Live
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                      {drv.busNo}
                                    </td>
                                    <td className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                      {drv.phone || '—'}
                                    </td>
                                    <td className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                      {drv.licenseNumber || '—'}
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      {drv.licenseImage &&
                                      isSafeDataImageUrl(drv.licenseImage) ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewLicenseDriver(drv)
                                          }
                                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>{t.viewLicense}</span>
                                        </button>
                                      ) : (
                                        <span className="text-xs text-slate-400">
                                          No photo
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap">
                                      <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                        {t.approved}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          handleDeleteDriver(drv.driverId)
                                        }
                                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 hover:border-red-200 dark:hover:border-red-900 hover:text-red-700 dark:hover:text-red-400 text-slate-600 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>{t.deleteDriver}</span>
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}

          {selectedStoppedAlert && (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border-2 border-red-500 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                        {t.stoppedAlertDetailsTitle}
                      </p>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        Bus No. {selectedStoppedAlert.busNo}
                      </h3>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStoppedAlert(null)}
                    aria-label={t.close}
                    className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-3 text-sm bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-xl p-4 mb-5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {t.currentLocationLabel}
                    </span>
                    <div className="text-right">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {selectedStoppedAlert.place}
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {selectedStoppedAlert.lat.toFixed(5)},{' '}
                        {selectedStoppedAlert.lng.toFixed(5)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-red-200/70 dark:border-red-900/40">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {t.stoppedForMinutesLabel}
                    </span>
                    <span className="font-mono font-bold text-red-600 dark:text-red-400">
                      {Math.max(
                        selectedStoppedAlert.stoppedMinutes,
                        Math.floor(
                          (liveClockTick - selectedStoppedAlert.stoppedSince) /
                            60000
                        )
                      )}{' '}
                      min (since{' '}
                      {new Date(
                        selectedStoppedAlert.stoppedSince
                      ).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      )
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-red-200/70 dark:border-red-900/40">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {t.driverName}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {selectedStoppedAlert.driverName} (
                      {selectedStoppedAlert.driverId})
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-red-200/70 dark:border-red-900/40">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {t.mobileNumber}
                    </span>
                    {selectedStoppedAlert.driverPhone ? (
                      <a
                        href={`tel:${selectedStoppedAlert.driverPhone}`}
                        className="font-mono font-bold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{selectedStoppedAlert.driverPhone}</span>
                      </a>
                    ) : (
                      <span className="font-mono text-slate-500">—</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-red-200/70 dark:border-red-900/40">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {t.route}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-white text-right">
                      {selectedStoppedAlert.startPoint} →{' '}
                      {selectedStoppedAlert.endPoint}
                    </span>
                  </div>

                  {selectedStoppedAlert.busStatus !== 'Normal' && (
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-red-200/70 dark:border-red-900/40">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        {t.status}
                      </span>
                      <span className="font-semibold text-red-600 dark:text-red-400 text-right">
                        {selectedStoppedAlert.busStatus}
                        {selectedStoppedAlert.statusNote
                          ? ` — ${selectedStoppedAlert.statusNote}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {selectedStoppedAlert.driverPhone && (
                    <a
                      href={toTelHref(selectedStoppedAlert.driverPhone)}
                      className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Phone className="w-4 h-4" />
                      <span>{t.callDriverBtn}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLiveBusId(selectedStoppedAlert.driverId);
                      setTrackedAdminBusId(selectedStoppedAlert.driverId);
                      setAdminSubView('live');
                      setSelectedStoppedAlert(null);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>{t.viewOnLiveMap}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleStopDriverSharing(
                        selectedStoppedAlert.driverId,
                        selectedStoppedAlert.busNo
                      );
                      setSelectedStoppedAlert(null);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>{t.stopSharing}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStoppedAlert(null)}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    {t.close}
                  </button>
                </div>
              </div>
            </div>
          )}

          {previewLicenseDriver && (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-xl">
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div>
                    <p className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                      {previewLicenseDriver.driverId} · Bus{' '}
                      {previewLicenseDriver.busNo}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                      {previewLicenseDriver.name}
                    </h3>
                    <p className="text-xs font-mono text-slate-600 dark:text-slate-400 mt-0.5">
                      {t.drivingLicenseNumber}:{' '}
                      {previewLicenseDriver.licenseNumber || '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewLicenseDriver(null)}
                    aria-label={t.close}
                    className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {previewLicenseDriver.licenseImage &&
                isSafeDataImageUrl(previewLicenseDriver.licenseImage) ? (
                  <img
                    src={previewLicenseDriver.licenseImage}
                    alt={`Driving licence for ${previewLicenseDriver.name}`}
                    className="w-full max-h-[60vh] object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  />
                ) : (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No driving licence photo attached.
                  </p>
                )}

                <div className="mt-5 flex items-center justify-end gap-2">
                  {previewLicenseDriver.status !== 'approved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const id = previewLicenseDriver.driverId;
                        await handleDriverDecision(id, 'approve');
                        setPreviewLicenseDriver(null);
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>{t.approveDriver}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewLicenseDriver(null)}
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    {t.close}
                  </button>
                </div>
              </div>
            </div>
          )}

          {editorOpen && (
            <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between mb-5">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {formState.id
                      ? 'Update Bus Timing'
                      : 'Create New Bus Timing'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditorOpen(false)}
                    aria-label="Close modal"
                    className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveTiming} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Bus No.
                    </label>
                    <input
                      type="text"
                      required
                      value={formState.busNo}
                      onChange={(e) =>
                        setFormState({ ...formState, busNo: e.target.value })
                      }
                      placeholder={t.busNo}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {t.startingPoint} / {t.endingPoint} / {t.stopsVia}
                    </span>
                    <button
                      type="button"
                      onClick={() => setKannadaInputEnabled((v) => !v)}
                      aria-pressed={kannadaInputEnabled}
                      className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        kannadaInputEnabled
                          ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-600 dark:border-blue-600'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Keyboard className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.kannadaTyping}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t.startingPoint}
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={formState.startPoint}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            startPoint: applyKannadaInput(e.target.value),
                          })
                        }
                        placeholder={t.startingPoint}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t.endingPoint}
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        value={formState.endPoint}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            endPoint: applyKannadaInput(e.target.value),
                          })
                        }
                        placeholder={t.endingPoint}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t.departureTime}
                      </label>
                      <input
                        type="time"
                        required
                        value={formState.departureTime}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            departureTime: e.target.value,
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t.arrivalTime}
                      </label>
                      <input
                        type="time"
                        required
                        value={formState.arrivalTime}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            arrivalTime: e.target.value,
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t.stopsVia}
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={formState.stopsText}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          stopsText: applyKannadaInput(e.target.value),
                        })
                      }
                      placeholder={
                        lang === 'kn'
                          ? 'ಮಧ್ಯಂತರ ನಿಲ್ದಾಣಗಳು (ಅಲ್ಪವಿರಾಮದಿಂದ ಬೇರ್ಪಡಿಸಿ)'
                          : 'Comma-separated intermediate stops'
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {formError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {formError}
                    </p>
                  )}

                  <div className="pt-2 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setEditorOpen(false)}
                      className="min-h-[44px] px-4 py-2 text-sm font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingTiming}
                      className="min-h-[44px] px-5 py-2 text-sm font-semibold bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white rounded-lg cursor-pointer"
                    >
                      {savingTiming
                        ? 'Saving...'
                        : formState.id
                        ? 'Update Timing'
                        : 'Create Timing'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </main>
      )}

      {/* Hidden inputs shared for Existing File vs Mobile Camera capture */}
      <input
        ref={photoFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handlePhotoInputChange}
        className="hidden"
      />
      <input
        ref={photoCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoInputChange}
        className="hidden"
      />

      {/* Photo Source Chooser Modal (Upload Existing File vs Capture via Camera) */}
      {photoPickerTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  {t.photoSourcePromptTitle}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  {t.photoSourcePromptDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoPickerTarget(null)}
                aria-label={t.close}
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 mt-4">
              <button
                type="button"
                onClick={handleChooseExistingFile}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 dark:hover:border-blue-500 text-slate-900 dark:text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>{t.uploadExistingFile}</span>
              </button>

              <button
                type="button"
                onClick={handleChooseMobileCamera}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>{t.captureMobileCamera}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Browser Camera Capture Modal (when using desktop/webcam camera) */}
      {cameraStreamTarget && (
        <div className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>{t.captureMobileCamera}</span>
              </h3>
              <button
                type="button"
                onClick={() => setCameraStreamTarget(null)}
                aria-label={t.close}
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cameraError ? (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-3">
                <p>{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    activePhotoTargetRef.current = cameraStreamTarget;
                    setCameraStreamTarget(null);
                    photoCameraInputRef.current?.click();
                  }}
                  className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {t.uploadExistingFile}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-video flex items-center justify-center">
                  <video
                    ref={cameraVideoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCameraStreamTarget(null)}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    {t.cancelBtn}
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureFromLiveCamera}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{t.capturePhotoBtn}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Driver Profile Pop-up Modal (View & Edit Profile — excludes Licence Photo & PIN) */}
      {profileModalOpen && driver && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-blue-600 dark:border-blue-500 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-full border-2 border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-950/60 overflow-hidden flex items-center justify-center shrink-0">
                  {(profileEditing
                    ? profileForm.driverPhoto
                    : driver.driverPhoto) &&
                  isSafeDataImageUrl(
                    profileEditing
                      ? profileForm.driverPhoto
                      : driver.driverPhoto || ''
                  ) ? (
                    <img
                      src={
                        profileEditing
                          ? profileForm.driverPhoto
                          : driver.driverPhoto
                      }
                      alt={driver.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-6 h-6 text-blue-700 dark:text-blue-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    {t.driverProfileTitle}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                    {driver.name}
                  </h3>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {driver.driverId}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!profileEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileForm({
                        name: driver.name || '',
                        busNo: driver.busNo || '',
                        phone: driver.phone || '',
                        licenseNumber: driver.licenseNumber || '',
                        driverPhoto: driver.driverPhoto || '',
                      });
                      setProfileError(null);
                      setProfileNotice(null);
                      setProfileEditing(true);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t.editProfileBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setProfileEditing(false);
                    setProfileModalOpen(false);
                  }}
                  aria-label={t.close}
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {profileNotice && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{profileNotice}</span>
              </div>
            )}

            {profileError && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-700 dark:text-red-300">
                {profileError}
              </div>
            )}

            {!profileEditing ? (
              <div className="space-y-3 text-sm bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.driverId}
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {driver.driverId}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.driverName}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {driver.name}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.assignedBusNo}
                  </span>
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                    {driver.busNo}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.mobileNumber}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {driver.phone || '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.drivingLicenseNumber}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {driver.licenseNumber || '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.status}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    {t.approved}
                  </span>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveDriverProfile} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.driverPhoto}
                  </label>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => openPhotoSourcePicker('editDriverPhoto')}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-500 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>
                        {profileForm.driverPhoto
                          ? lang === 'kn'
                            ? 'ಫೋಟೋ ಬದಲಾಯಿಸಿ'
                            : 'Change Photo'
                          : t.uploadDriverPhotoHint}
                      </span>
                    </button>
                    {profileForm.driverPhoto && (
                      <button
                        type="button"
                        onClick={() =>
                          setProfileForm((prev) => ({
                            ...prev,
                            driverPhoto: '',
                          }))
                        }
                        className="min-h-[40px] px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t.driverName}
                  </label>
                  <input
                    type="text"
                    required
                    value={profileForm.name}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, name: e.target.value })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t.assignedBusNo}
                    </label>
                    <input
                      type="text"
                      required
                      value={profileForm.busNo}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          busNo: e.target.value,
                        })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t.mobileNumber}
                    </label>
                    <input
                      type="tel"
                      required
                      value={profileForm.phone}
                      onChange={(e) =>
                        setProfileForm({
                          ...profileForm,
                          phone: e.target.value,
                        })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t.drivingLicenseNumber}
                  </label>
                  <input
                    type="text"
                    required
                    value={profileForm.licenseNumber}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        licenseNumber: e.target.value,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileEditing(false);
                      setProfileError(null);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    {t.cancelBtn}
                  </button>
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{profileSaving ? '...' : t.saveProfileBtn}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Admin Driver Profile Notifications Modal */}
      {adminToken && adminNotificationsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl max-h-[88vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {t.notificationsTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {adminNotifications.length}{' '}
                    {lang === 'kn' ? 'ಸೂಚನೆಗಳು' : 'total notifications'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {adminNotifications.some((n) => !n.read) && (
                  <button
                    type="button"
                    onClick={() => void handleMarkNotificationRead()}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    {t.markAllReadBtn}
                  </button>
                )}
                {adminNotifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearAllNotifications()}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/70 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
                  >
                    {t.clearAllBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAdminNotificationsOpen(false)}
                  aria-label={t.close}
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {adminNotifications.length === 0 ? (
              <div className="py-12 text-center">
                <Bell className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.noNotificationsText}
                </p>
              </div>
            ) : (
              <div className="space-y-3 overflow-y-auto pr-1 flex-1">
                {adminNotifications.map((notif) => {
                  const isTakeover = notif.type === 'bus_tour_takeover';
                  return (
                    <div
                      key={notif.id}
                      className={`rounded-xl border p-4 transition-colors ${
                        isTakeover
                          ? notif.read
                            ? 'border-red-300 dark:border-red-900/70 bg-red-50/50 dark:bg-red-950/20'
                            : 'border-red-500 dark:border-red-600 bg-red-50 dark:bg-red-950/40'
                          : notif.read
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
                          : 'border-blue-300 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {isTakeover ? (
                            <div className="w-10 h-10 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0">
                              <AlertTriangle className="w-5 h-5" />
                            </div>
                          ) : notif.driverPhoto &&
                            isSafeDataImageUrl(notif.driverPhoto) ? (
                            <img
                              src={notif.driverPhoto}
                              alt={notif.driverName}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                              <User className="w-5 h-5" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-bold ${
                                  isTakeover
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {isTakeover
                                  ? notif.title ||
                                    `Bus No. ${notif.toBusNo || notif.busNo} started tour of Bus No. ${notif.fromBusNo || ''}`
                                  : notif.driverName}
                              </span>
                              <span
                                className={`text-xs font-mono font-semibold ${
                                  isTakeover
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-blue-700 dark:text-blue-400'
                                }`}
                              >
                                {notif.driverId} · Bus {notif.busNo}
                              </span>
                              {!notif.read && (
                                <span
                                  className={`w-2 h-2 rounded-full inline-block ${
                                    isTakeover ? 'bg-red-600' : 'bg-blue-600'
                                  }`}
                                />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {new Date(notif.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!notif.read && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleMarkNotificationRead(notif.id)
                              }
                              className="min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                            >
                              Read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleDeleteNotification(notif.id)
                            }
                            aria-label="Delete notification"
                            className="min-w-[32px] min-h-[32px] rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isTakeover ? (
                        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-3 space-y-1.5 text-xs">
                          <p className="font-semibold text-red-700 dark:text-red-300">
                            {notif.message ||
                              `Bus No. ${notif.toBusNo || notif.busNo} started tour of Bus No. ${notif.fromBusNo || ''}.`}
                          </p>
                          <p className="text-slate-600 dark:text-slate-400">
                            {t.driverName}: {notif.driverName} ({notif.driverId})
                            {notif.route ? ` · ${notif.route}` : ''}
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            {t.updatedFieldsLabel}
                          </p>
                          {notif.changes.map((ch, idx) => (
                            <div
                              key={`${notif.id}-${ch.field}-${idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 first:pt-0 border-t first:border-t-0 border-slate-100 dark:border-slate-800"
                            >
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                {ch.label}
                              </span>
                              <div className="flex items-center gap-1.5 font-mono">
                                <span className="line-through text-slate-400">
                                  {ch.oldValue}
                                </span>
                                <span className="text-slate-400">→</span>
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  {ch.newValue}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Driver Notifications Modal (Admin Stopped Live Location Alerts) */}
      {driver && driverNotificationsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {t.driverNotificationsTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {driverNotifications.length}{' '}
                    {lang === 'kn' ? 'ಸೂಚನೆಗಳು' : 'total notifications'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {driverNotifications.some((n) => !n.read) && (
                  <button
                    type="button"
                    onClick={() => void handleMarkDriverNotificationRead()}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    {t.markAllReadBtn}
                  </button>
                )}
                {driverNotifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearAllDriverNotifications()}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/70 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
                  >
                    {t.clearAllBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDriverNotificationsOpen(false)}
                  aria-label={t.close}
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {driverNotifications.length === 0 ? (
              <div className="py-12 text-center">
                <Bell className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.noDriverNotificationsText}
                </p>
              </div>
            ) : (
              <div className="space-y-3 overflow-y-auto pr-1 flex-1">
                {driverNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      notif.read
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
                        : 'border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0 mt-0.5">
                          <AlertTriangle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              {notif.title}
                            </span>
                            {!notif.read && (
                              <span className="w-2 h-2 rounded-full bg-red-600 inline-block" />
                            )}
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                            {notif.message}
                          </p>
                          {(notif.busNo || notif.route) && (
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                              {notif.busNo ? `Bus ${notif.busNo}` : ''}
                              {notif.busNo && notif.route ? ' · ' : ''}
                              {notif.route || ''}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            {new Date(notif.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!notif.read && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleMarkDriverNotificationRead(notif.id)
                            }
                            className="min-h-[32px] px-2.5 py-1 rounded-md text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                          >
                            Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleDeleteDriverNotification(notif.id)
                          }
                          aria-label="Delete notification"
                          className="min-w-[32px] min-h-[32px] rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Driver Trips Pop-up Modal (Completed Trips & Available Trips) */}
      {driver && showCompletedTours &&
        (() => {
          const adminAddedTimings = timings.filter(
            (item) => !item.id.startsWith('bt-drv-')
          );
          const q = appliedAvailableTripSearch.trim();
          const filteredAvailableTimings = q
            ? adminAddedTimings.filter((item) => {
                const haystack = [
                  item.busNo,
                  item.route,
                  item.startPoint,
                  item.endPoint,
                  ...(item.stops || []),
                ].join(' ');
                return placeMatchesQuery(haystack, q);
              })
            : adminAddedTimings;

          return (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl max-h-[86vh] flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTripsModalTab('completed')}
                      className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                        tripsModalTab === 'completed'
                          ? 'bg-blue-700 text-white dark:bg-blue-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" />
                      <span>{t.completedTripsTab}</span>
                      <span className="font-mono text-xs opacity-85 tabular-nums">
                        ({completedTours.length})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTripsModalTab('available')}
                      className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                        tripsModalTab === 'available'
                          ? 'bg-blue-700 text-white dark:bg-blue-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Bus className="w-4 h-4 shrink-0" />
                      <span>{t.availableTripsTab}</span>
                      <span className="font-mono text-xs opacity-85 tabular-nums">
                        ({adminAddedTimings.length})
                      </span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCompletedTours(false)}
                    aria-label={t.close}
                    className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {tripsModalTab === 'completed' ? (
                  <div className="flex-1 flex flex-col min-h-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      {t.completedToursHint}
                    </p>
                    {completedTours.length === 0 ? (
                      <div className="py-12 text-center">
                        <RotateCcw className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          {t.noCompletedTours}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5 overflow-y-auto pr-1 flex-1">
                        {completedTours.map((tour) => (
                          <div
                            key={tour.id}
                            className="group flex items-start justify-between gap-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-600 dark:hover:border-blue-500 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => handleApplyCompletedTour(tour)}
                              className="flex-1 text-left min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {tour.startPoint} → {tour.endPoint}
                                </span>
                                <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 shrink-0">
                                  {tour.busNo}
                                </span>
                              </div>
                              {tour.routeStops.length > 0 && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 truncate">
                                  {tour.routeStops.join(' · ')}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400">
                                {(tour.departureTime || tour.reachingTime) && (
                                  <span>
                                    {tour.departureTime || '--:--'} →{' '}
                                    {tour.reachingTime || '--:--'}
                                  </span>
                                )}
                                <span>
                                  · {tour.completedCount}× {t.completedTimesLabel}
                                </span>
                                <span>
                                  ·{' '}
                                  {new Date(
                                    tour.lastCompletedAt
                                  ).toLocaleDateString()}
                                </span>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteCompletedTour(tour.id);
                              }}
                              aria-label="Delete saved tour"
                              className="min-w-[34px] min-h-[34px] rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col min-h-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                      {t.availableTripsHint}
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setAppliedAvailableTripSearch(availableTripSearchInput);
                      }}
                      className="flex flex-wrap items-center gap-2 mb-3"
                    >
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={availableTripSearchInput}
                          onChange={(e) => {
                            const val = applyKannadaInput(e.target.value);
                            setAvailableTripSearchInput(val);
                            setAppliedAvailableTripSearch(val);
                          }}
                          placeholder={t.searchTripsPlaceholder}
                          className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Search className="w-4 h-4" />
                        <span>{t.searchBtn}</span>
                      </button>
                      {(availableTripSearchInput || appliedAvailableTripSearch) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAvailableTripSearchInput('');
                            setAppliedAvailableTripSearch('');
                          }}
                          className="min-h-[42px] px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          {t.clearBtn}
                        </button>
                      )}
                    </form>

                    {adminAddedTimings.length === 0 ? (
                      <div className="py-12 text-center">
                        <Bus className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          {t.noAvailableTrips}
                        </p>
                      </div>
                    ) : filteredAvailableTimings.length === 0 ? (
                      <div className="py-12 text-center">
                        <Search className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          {t.noMatchingAvailableTrips}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5 overflow-y-auto pr-1 flex-1">
                        {filteredAvailableTimings.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300">
                                  Bus {item.busNo}
                                </span>
                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                  {item.startPoint} → {item.endPoint}
                                </span>
                                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                  {item.departureTime} → {item.arrivalTime}
                                </span>
                              </div>
                              {item.stops && item.stops.length > 0 && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                                  {t.stopsVia}: {item.stops.join(' · ')}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>{item.status}</span>
                                {item.frequency && <span>· {item.frequency}</span>}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleStartAvailableTour(item)}
                              className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>{t.startTourBtn}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
    </div>
  );
}
