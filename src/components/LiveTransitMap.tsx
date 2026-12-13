import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  LiveBus,
  RoadRouteInfo,
  RouteStopPoint,
  ThemeMode,
  UserLocation,
} from '../types';
import {
  formatEtaText,
  haversineDistanceKm,
  projectBusPosition,
} from '../utils/geo';

interface LiveTransitMapProps {
  userLocation?: UserLocation | null;
  destinationLocation?: { lat: number; lng: number; label: string } | null;
  liveBuses: LiveBus[];
  selectedBusId?: string | null;
  roadRoute?: RoadRouteInfo | null;
  onSelectBus?: (driverId: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
  focusLatLng?: { lat: number; lng: number } | null;
  previewPolyline?: [number, number][];
  previewStops?: RouteStopPoint[];
  showRoutePolyline?: boolean;
  theme?: ThemeMode;
  className?: string;
}

interface BusAnimState {
  currentLat: number;
  currentLng: number;
  fromLat: number;
  fromLng: number;
  targetLat: number;
  targetLng: number;
  serverLat: number;
  serverLng: number;
  serverUpdatedAt: number;
  animStart: number;
  animDuration: number;
  heading: number | null;
  renderedHeading: number | null;
  speedKmh: number;
  routeCoordinates?: [number, number][];
  statusKey: string;
  bus: LiveBus;
  isSelected: boolean;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function createUserIcon(): L.DivIcon {
  return L.divIcon({
    className: 'mybus-div-icon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `
      <div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;width:30px;height:30px;border-radius:9999px;background:rgba(37,99,235,0.26);border:1.5px solid rgba(59,130,246,0.55);"></span>
        <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.4);"></span>
      </div>
    `,
  });
}

function createDestinationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'mybus-div-icon',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `
      <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
        <span style="position:absolute;width:30px;height:30px;border-radius:9999px;background:rgba(220,38,38,0.22);border:1.5px solid rgba(220,38,38,0.55);"></span>
        <span style="position:relative;width:22px;height:22px;border-radius:9999px;background:#dc2626;color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.4);">E</span>
      </div>
    `,
  });
}

function createStopIcon(index: number, total: number): L.DivIcon {
  const isEnd = index === 0 || index === total - 1;
  const bg = index === 0 ? '#059669' : index === total - 1 ? '#dc2626' : '#0f172a';
  const label = index === 0 ? 'S' : index === total - 1 ? 'E' : String(index);
  return L.divIcon({
    className: 'mybus-div-icon',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `
      <div style="width:26px;height:26px;border-radius:9999px;background:${bg};color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.35);">
        ${isEnd ? label : index}
      </div>
    `,
  });
}

function createBusIcon(
  bus: LiveBus,
  isSelected: boolean,
  headingOverride?: number | null
): L.DivIcon {
  const effectiveHeading =
    headingOverride !== undefined ? headingOverride : bus.heading;
  const rotation =
    typeof effectiveHeading === 'number' ? Math.round(effectiveHeading) : 0;
  const hasHeading =
    typeof effectiveHeading === 'number' && !Number.isNaN(effectiveHeading);

  const isCritical =
    bus.busStatus === 'Accident' ||
    bus.busStatus === 'Breakdown' ||
    bus.busStatus === 'Punctured' ||
    bus.busStatus === 'Road Block';
  const isDelayed = bus.busStatus === 'Delayed';

  const bg = isCritical
    ? '#dc2626'
    : isDelayed
    ? '#d97706'
    : isSelected
    ? '#0f172a'
    : '#2563eb';
  const ring = isSelected ? '#f59e0b' : '#ffffff';

  return L.divIcon({
    className: 'mybus-div-icon',
    iconSize: [110, 50],
    iconAnchor: [55, 29],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:auto;">
        <div style="background:${bg};color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;padding:2px 8px;border-radius:6px;border:1.5px solid ${ring};box-shadow:0 2px 10px rgba(15,23,42,0.35);white-space:nowrap;">
          ${bus.busNo}${bus.busStatus && bus.busStatus !== 'Normal' ? ` · ${bus.busStatus}` : ''}
        </div>
        <div style="width:28px;height:28px;border-radius:9999px;background:${bg};border:2px solid ${ring};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 10px rgba(15,23,42,0.35);transform:rotate(${hasHeading ? rotation : 0}deg);">
          ${
            hasHeading
              ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 19 21 12 17 5 21 12 2"/></svg>`
              : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16"/><circle cx="8" cy="19" r="1.5"/><circle cx="16" cy="19" r="1.5"/></svg>`
          }
        </div>
      </div>
    `,
  });
}

function headingDelta(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null || b === null) return 180;
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

export function LiveTransitMap({
  userLocation,
  destinationLocation,
  liveBuses,
  selectedBusId,
  roadRoute,
  onSelectBus,
  onMapClick,
  focusLatLng,
  previewPolyline,
  previewStops,
  showRoutePolyline = false,
  theme = 'light',
  className = '',
}: LiveTransitMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const busMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const busAnimRef = useRef<Map<string, BusAnimState>>(new Map());
  const rafIdRef = useRef<number | null>(null);
  const stopMarkersRef = useRef<L.Marker[]>([]);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const userVectorCasingRef = useRef<L.Polyline | null>(null);
  const userVectorRef = useRef<L.Polyline | null>(null);
  const routeBadgeMarkerRef = useRef<L.Marker | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);
  const hasAutoFittedRef = useRef(false);
  const lastFittedRoadKeyRef = useRef<string | null>(null);

  const onSelectBusRef = useRef(onSelectBus);
  onSelectBusRef.current = onSelectBus;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const INDIA_MAP_BOUNDS = L.latLngBounds([6.4, 68.0], [37.6, 97.5]);
    const isCoordInIndia = (lat: number, lng: number) =>
      lat >= 6.4 && lat <= 37.6 && lng >= 68.0 && lng <= 97.5;

    const initialCenter: [number, number] =
      userLocation && isCoordInIndia(userLocation.lat, userLocation.lng)
        ? [userLocation.lat, userLocation.lng]
        : focusLatLng && isCoordInIndia(focusLatLng.lat, focusLatLng.lng)
        ? [focusLatLng.lat, focusLatLng.lng]
        : [12.9716, 77.5946];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 13,
      minZoom: 5,
      maxBounds: INDIA_MAP_BOUNDS,
      maxBoundsViscosity: 0.85,
      zoomControl: true,
    });

    L.tileLayer(OSM_TILE_URL, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClickRef.current?.(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;

    const t1 = window.setTimeout(() => map.invalidateSize(), 100);
    const t2 = window.setTimeout(() => map.invalidateSize(), 400);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    let active = true;
    let lastIconCheck = 0;

    const tick = (nowPerf: number) => {
      if (!active) return;
      const nowWall = Date.now();
      const shouldCheckIcon = nowPerf - lastIconCheck >= 220;
      if (shouldCheckIcon) lastIconCheck = nowPerf;

      for (const [id, state] of busAnimRef.current.entries()) {
        const marker = busMarkersRef.current.get(id);
        if (!marker) continue;

        let targetLat = state.targetLat;
        let targetLng = state.targetLng;
        let activeHeading = state.heading;

        const animElapsed = nowPerf - state.animStart;
        if (animElapsed < state.animDuration) {
          const rawT = Math.max(0, Math.min(1, animElapsed / state.animDuration));
          const eased = 1 - (1 - rawT) * (1 - rawT);
          targetLat = state.fromLat + (state.targetLat - state.fromLat) * eased;
          targetLng = state.fromLng + (state.targetLng - state.fromLng) * eased;
        } else {
          // If the bus has recorded moving speed >= 4 km/h, glide smoothly between GPS updates
          // and during low-network dead-zones (up to 10 minutes)
          const sinceUpdateMs = nowWall - state.serverUpdatedAt;
          if (
            state.speedKmh >= 4 &&
            sinceUpdateMs >= 450 &&
            sinceUpdateMs <= 10 * 60 * 1000
          ) {
            const projected = projectBusPosition({
              lat: state.serverLat,
              lng: state.serverLng,
              heading: state.heading,
              speedKmh: state.speedKmh,
              elapsedMs: sinceUpdateMs,
              routeCoordinates: state.routeCoordinates,
            });
            targetLat = projected.lat;
            targetLng = projected.lng;
            if (projected.heading !== null) {
              activeHeading = projected.heading;
            }
          }
        }

        const stepDistKm = haversineDistanceKm(
          state.currentLat,
          state.currentLng,
          targetLat,
          targetLng
        );
        if (stepDistKm > 0.00025) {
          // Gentle smoothing factor prevents visible snaps between transitions
          const lerp = animElapsed < state.animDuration ? 1 : 0.35;
          state.currentLat =
            state.currentLat + (targetLat - state.currentLat) * lerp;
          state.currentLng =
            state.currentLng + (targetLng - state.currentLng) * lerp;
          marker.setLatLng([state.currentLat, state.currentLng]);
        }

        if (
          shouldCheckIcon &&
          headingDelta(state.renderedHeading, activeHeading) >= 5
        ) {
          state.renderedHeading = activeHeading;
          marker.setIcon(
            createBusIcon(state.bus, state.isSelected, activeHeading)
          );
        }
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);

    return () => {
      active = false;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      busMarkersRef.current.clear();
      busAnimRef.current.clear();
      stopMarkersRef.current = [];
      userMarkerRef.current = null;
      destMarkerRef.current = null;
      userVectorCasingRef.current = null;
      userVectorRef.current = null;
      routeBadgeMarkerRef.current = null;
      routePolylineRef.current = null;
      hasAutoFittedRef.current = false;
      lastFittedRoadKeyRef.current = null;
    };
  }, []);

  // Sync user marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userLocation) {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      return;
    }

    const pos: [number, number] = [userLocation.lat, userLocation.lng];
    if (!userMarkerRef.current) {
      userMarkerRef.current = L.marker(pos, { icon: createUserIcon() })
        .addTo(map)
        .bindPopup(
          `<div style="font-size:12px;font-weight:600;color:#0f172a;">Your Location</div><div style="font-size:11px;color:#475569;">${userLocation.label}</div>`
        );
      if (!hasAutoFittedRef.current && liveBuses.length === 0) {
        map.setView(pos, 14);
        hasAutoFittedRef.current = true;
      }
    } else {
      userMarkerRef.current.setLatLng(pos);
    }
  }, [userLocation, liveBuses.length]);

  // Sync destination (end point) marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!destinationLocation) {
      if (destMarkerRef.current) {
        destMarkerRef.current.remove();
        destMarkerRef.current = null;
      }
      return;
    }

    const pos: [number, number] = [
      destinationLocation.lat,
      destinationLocation.lng,
    ];
    const popupHtml = `<div style="font-size:12px;font-weight:600;color:#0f172a;">End Point</div><div style="font-size:11px;color:#475569;">${destinationLocation.label}</div>`;
    if (!destMarkerRef.current) {
      destMarkerRef.current = L.marker(pos, { icon: createDestinationIcon() })
        .addTo(map)
        .bindPopup(popupHtml);
    } else {
      destMarkerRef.current.setLatLng(pos);
      destMarkerRef.current.setPopupContent(popupHtml);
    }
  }, [destinationLocation]);

  // Sync route polyline & stop markers (Driver preview or Selected Bus route)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (routePolylineRef.current) {
      routePolylineRef.current.remove();
      routePolylineRef.current = null;
    }
    for (const m of stopMarkersRef.current) {
      m.remove();
    }
    stopMarkersRef.current = [];

    const selectedBus = liveBuses.find((b) => b.driverId === selectedBusId);
    const activeCoords =
      previewPolyline && previewPolyline.length >= 2
        ? previewPolyline
        : selectedBus?.routeCoordinates &&
          selectedBus.routeCoordinates.length >= 2
        ? selectedBus.routeCoordinates
        : null;

    if (activeCoords && showRoutePolyline) {
      routePolylineRef.current = L.polyline(activeCoords, {
        color: '#059669',
        weight: 4,
        opacity: 0.88,
      }).addTo(map);
    }

    if (previewStops && previewStops.length > 0) {
      previewStops.forEach((stop, idx) => {
        const marker = L.marker([stop.lat, stop.lng], {
          icon: createStopIcon(idx, previewStops.length),
        })
          .addTo(map)
          .bindPopup(
            `<div style="font-size:12px;font-weight:600;color:#0f172a;">${
              idx === 0
                ? 'Start'
                : idx === previewStops.length - 1
                ? 'Destination'
                : `Stop ${idx}`
            }: ${stop.label}</div>`
          );
        stopMarkersRef.current.push(marker);
      });

      if (activeCoords && activeCoords.length >= 2) {
        map.fitBounds(L.latLngBounds(activeCoords), {
          padding: [42, 42],
          maxZoom: 15,
        });
      }
    }
  }, [previewPolyline, previewStops, liveBuses, selectedBusId, showRoutePolyline]);

  // Sync bus markers & connecting line to user
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeIds = new Set(liveBuses.map((b) => b.driverId));

    for (const [id, marker] of busMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        busMarkersRef.current.delete(id);
        busAnimRef.current.delete(id);
      }
    }

    const nowPerf = performance.now();

    for (const bus of liveBuses) {
      const isSelected = bus.driverId === selectedBusId;
      const existing = busMarkersRef.current.get(bus.driverId);
      const prevAnim = busAnimRef.current.get(bus.driverId);
      const statusKey = `${bus.busNo}:${bus.busStatus}:${isSelected ? 1 : 0}`;
      const effectiveSpeedKmh =
        bus.speedKmh >= 4
          ? bus.speedKmh
          : bus.lastMovingSpeedKmh &&
            bus.lastMovingSpeedKmh >= 4 &&
            bus.speedKmh > 0
          ? bus.lastMovingSpeedKmh
          : bus.speedKmh;

      const statusHtml =
        bus.busStatus && bus.busStatus !== 'Normal'
          ? `<div style="font-size:11px;color:#dc2626;font-weight:700;margin-top:3px;">Alert: ${bus.busStatus}${
              bus.statusNote ? ` — ${bus.statusNote}` : ''
            }</div>`
          : '';
      const phoneHtml = bus.driverPhone
        ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Driver Tel: ${bus.driverPhone}</div>`
        : '';
      const popupHtml = `
        <div style="font-family:'DM Sans',sans-serif;min-width:180px;">
          <div style="font-weight:700;font-size:13px;color:#0f172a;">Bus ${bus.busNo}</div>
          <div style="font-size:12px;color:#334155;margin-top:2px;">${bus.startPoint} &rarr; ${bus.endPoint}</div>
          ${phoneHtml}
          ${statusHtml}
          <div style="font-size:11px;color:#2563eb;margin-top:4px;font-weight:600;">${bus.directionText}</div>
          <div style="font-size:11px;color:#64748b;margin-top:2px;">Speed: ${effectiveSpeedKmh} km/h</div>
        </div>
      `;

      if (existing && prevAnim) {
        const distFromCurrentKm = haversineDistanceKm(
          prevAnim.currentLat,
          prevAnim.currentLng,
          bus.lat,
          bus.lng
        );
        const serverMoved =
          Math.abs(prevAnim.serverLat - bus.lat) > 1e-6 ||
          Math.abs(prevAnim.serverLng - bus.lng) > 1e-6;

        if (serverMoved) {
          // If jump is tiny (< 5 km), smoothly interpolate from current rendered position
          if (distFromCurrentKm < 5) {
            prevAnim.fromLat = prevAnim.currentLat;
            prevAnim.fromLng = prevAnim.currentLng;
            prevAnim.targetLat = bus.lat;
            prevAnim.targetLng = bus.lng;
            prevAnim.animStart = nowPerf;
            prevAnim.animDuration = 850;
          } else {
            prevAnim.currentLat = bus.lat;
            prevAnim.currentLng = bus.lng;
            prevAnim.fromLat = bus.lat;
            prevAnim.fromLng = bus.lng;
            prevAnim.targetLat = bus.lat;
            prevAnim.targetLng = bus.lng;
            prevAnim.animStart = nowPerf;
            prevAnim.animDuration = 0;
            existing.setLatLng([bus.lat, bus.lng]);
          }
        }

        prevAnim.serverLat = bus.lat;
        prevAnim.serverLng = bus.lng;
        prevAnim.serverUpdatedAt = bus.updatedAt || Date.now();
        prevAnim.heading = bus.heading;
        prevAnim.speedKmh = effectiveSpeedKmh;
        prevAnim.routeCoordinates = bus.routeCoordinates;
        prevAnim.bus = bus;
        prevAnim.isSelected = isSelected;

        if (
          prevAnim.statusKey !== statusKey ||
          headingDelta(prevAnim.renderedHeading, bus.heading) >= 5
        ) {
          prevAnim.statusKey = statusKey;
          prevAnim.renderedHeading = bus.heading;
          existing.setIcon(createBusIcon(bus, isSelected, bus.heading));
        }
        existing.setPopupContent(popupHtml);
      } else {
        const marker = L.marker([bus.lat, bus.lng], {
          icon: createBusIcon(bus, isSelected, bus.heading),
        })
          .addTo(map)
          .bindPopup(popupHtml);

        marker.on('click', () => {
          onSelectBusRef.current?.(bus.driverId);
        });
        busMarkersRef.current.set(bus.driverId, marker);
        busAnimRef.current.set(bus.driverId, {
          currentLat: bus.lat,
          currentLng: bus.lng,
          fromLat: bus.lat,
          fromLng: bus.lng,
          targetLat: bus.lat,
          targetLng: bus.lng,
          serverLat: bus.lat,
          serverLng: bus.lng,
          serverUpdatedAt: bus.updatedAt || Date.now(),
          animStart: nowPerf,
          animDuration: 0,
          heading: bus.heading,
          renderedHeading: bus.heading,
          speedKmh: effectiveSpeedKmh,
          routeCoordinates: bus.routeCoordinates,
          statusKey,
          bus,
          isSelected,
        });
      }
    }

    if (userVectorCasingRef.current) {
      userVectorCasingRef.current.remove();
      userVectorCasingRef.current = null;
    }
    if (userVectorRef.current) {
      userVectorRef.current.remove();
      userVectorRef.current = null;
    }
    if (routeBadgeMarkerRef.current) {
      routeBadgeMarkerRef.current.remove();
      routeBadgeMarkerRef.current = null;
    }

    const selectedBus = liveBuses.find((b) => b.driverId === selectedBusId);
    const routeTarget = userLocation ?? destinationLocation ?? null;
    if (
      selectedBus &&
      routeTarget &&
      roadRoute &&
      roadRoute.coordinates.length >= 2
    ) {
      userVectorCasingRef.current = L.polyline(roadRoute.coordinates, {
        color: '#1e1b4b',
        weight: 9,
        opacity: 0.35,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      userVectorRef.current = L.polyline(roadRoute.coordinates, {
        color: theme === 'dark' ? '#60a5fa' : '#1d4ed8',
        weight: 5,
        opacity: 0.96,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      const midIdx = Math.floor(roadRoute.coordinates.length / 2);
      const midPoint = roadRoute.coordinates[midIdx];
      const etaLabel = formatEtaText(roadRoute.durationMinutes);
      const distLabel = `${roadRoute.distanceKm.toFixed(1)} km`;

      routeBadgeMarkerRef.current = L.marker(midPoint, {
        interactive: false,
        icon: L.divIcon({
          className: 'mybus-div-icon',
          iconSize: [120, 44],
          iconAnchor: [60, 44],
          html: `
            <div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">
              <div style="background:#1d4ed8;color:#ffffff;padding:5px 10px;border-radius:8px;border:2px solid #ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.38);font-family:'DM Sans',sans-serif;text-align:center;white-space:nowrap;">
                <div style="font-size:12px;font-weight:700;line-height:1.15;">${etaLabel}</div>
                <div style="font-family:'JetBrains Mono',monospace;font-size:10px;opacity:0.92;line-height:1.2;">${distLabel}</div>
              </div>
              <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:6px solid #1d4ed8;margin-top:-1px;"></div>
            </div>
          `,
        }),
      }).addTo(map);

      const roadKey = `${selectedBus.driverId}:${routeTarget.lat.toFixed(
        4
      )},${routeTarget.lng.toFixed(4)}`;
      if (lastFittedRoadKeyRef.current !== roadKey) {
        map.fitBounds(L.latLngBounds(roadRoute.coordinates), {
          padding: [56, 56],
          maxZoom: 15,
        });
        lastFittedRoadKeyRef.current = roadKey;
      }
    } else {
      lastFittedRoadKeyRef.current = null;
    }

    if (
      !hasAutoFittedRef.current &&
      (liveBuses.length > 0 || userLocation || destinationLocation)
    ) {
      const points: [number, number][] = liveBuses.map((b) => [b.lat, b.lng]);
      if (userLocation) points.push([userLocation.lat, userLocation.lng]);
      if (destinationLocation)
        points.push([destinationLocation.lat, destinationLocation.lng]);
      if (points.length === 1) {
        map.setView(points[0], 14);
      } else if (points.length > 1) {
        map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 15 });
      }
      hasAutoFittedRef.current = true;
    }
  }, [
    liveBuses,
    selectedBusId,
    userLocation,
    destinationLocation,
    roadRoute,
    theme,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusLatLng) return;
    map.flyTo([focusLatLng.lat, focusLatLng.lng], Math.max(map.getZoom(), 14), {
      duration: 0.6,
    });
  }, [focusLatLng]);

  return (
    <div
      style={{ width: '100%', height: '100%', minHeight: '380px' }}
      className={`relative bg-slate-100 dark:bg-slate-900 ${className}`}
    >
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%' }}
        aria-label="Interactive OpenStreetMap live bus map"
      />
    </div>
  );
}

