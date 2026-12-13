import { RoadRouteInfo } from '../types';

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculateBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return ((theta * 180) / Math.PI + 360) % 360;
}

export function bearingToCardinal(deg: number | null | undefined): {
  full: string;
  short: string;
} {
  if (deg === null || deg === undefined || Number.isNaN(deg)) {
    return { full: 'Awaiting movement', short: '--' };
  }
  const normalized = ((deg % 360) + 360) % 360;
  const directions = [
    { full: 'North', short: 'N' },
    { full: 'North-East', short: 'NE' },
    { full: 'East', short: 'E' },
    { full: 'South-East', short: 'SE' },
    { full: 'South', short: 'S' },
    { full: 'South-West', short: 'SW' },
    { full: 'West', short: 'W' },
    { full: 'North-West', short: 'NW' },
  ];
  const index = Math.round(normalized / 45) % 8;
  return directions[index];
}

export function formatDirectionSummary(
  heading: number | null,
  endPoint?: string
): string {
  if (heading === null || Number.isNaN(heading)) {
    return endPoint ? `En route toward ${endPoint}` : 'Active GPS signal';
  }
  const { full } = bearingToCardinal(heading);
  const rounded = Math.round(((heading % 360) + 360) % 360);
  return endPoint
    ? `Moving ${full} (${rounded}°) toward ${endPoint}`
    : `Moving ${full} (${rounded}°)`;
}

export function calculateEtaMinutes(
  distanceKm: number,
  speedKmh: number
): number {
  if (distanceKm <= 0.05) return 0;
  const effectiveSpeed = speedKmh > 6 ? Math.min(speedKmh, 95) : 28;
  const rawMinutes = (distanceKm / effectiveSpeed) * 60;
  return Math.max(1, Math.round(rawMinutes));
}

export function formatEtaText(minutes: number): string {
  if (minutes <= 0) return 'Arriving now';
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

const INDIA_BOUNDS = {
  minLat: 6.4,
  maxLat: 37.6,
  minLng: 68.0,
  maxLng: 97.5,
};

const INDIA_VIEWBOX = `${INDIA_BOUNDS.minLng},${INDIA_BOUNDS.maxLat},${INDIA_BOUNDS.maxLng},${INDIA_BOUNDS.minLat}`;

export function isCoordinateInIndia(lat: number, lng: number): boolean {
  return (
    !Number.isNaN(lat) &&
    !Number.isNaN(lng) &&
    lat >= INDIA_BOUNDS.minLat &&
    lat <= INDIA_BOUNDS.maxLat &&
    lng >= INDIA_BOUNDS.minLng &&
    lng <= INDIA_BOUNDS.maxLng
  );
}

export async function reverseGeocode(
  lat: number,
  lng: number
): Promise<string> {
  if (!isCoordinateInIndia(lat, lng)) {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    const data = await res.json();
    const addr = data.address || {};
    if (
      addr.country_code &&
      String(addr.country_code).toLowerCase() !== 'in'
    ) {
      return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    }
    const parts = [
      addr.neighbourhood || addr.suburb || addr.road || addr.village,
      addr.city || addr.town || addr.county || addr.state,
    ].filter(Boolean);
    return parts.length > 0
      ? parts.join(', ')
      : data.display_name?.split(',').slice(0, 2).join(',') ||
          `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  } catch {
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  }
}

function expandSilentPlaceAliases(query: string): string {
  return query.replace(/\bb\.?\s*c\.?\s*road\b/gi, 'Bantwal Cross Road');
}

export function normalizePlaceForMatch(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\bb\.?\s*c\.?\s*road\b/gi, 'bantwal cross road')
    .replace(/\s+/g, ' ');
}

export function placeMatchesQuery(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const h = haystack.toLowerCase();
  if (h.includes(q)) return true;
  const normQ = normalizePlaceForMatch(q);
  const normH = normalizePlaceForMatch(h);
  return normH.includes(normQ);
}

async function queryNominatimInIndia(
  searchQuery: string,
  displayLabel: string,
  viewbox: string
): Promise<{ lat: number; lng: number; label: string } | null> {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: searchQuery,
    countrycodes: 'in',
    addressdetails: '1',
    viewbox,
    bounded: '1',
    limit: '5',
  });
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) return null;
  const list = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name?: string;
    address?: { country_code?: string };
  }>;
  if (!Array.isArray(list) || list.length === 0) return null;

  for (const item of list) {
    const cc = item.address?.country_code
      ? String(item.address.country_code).toLowerCase()
      : null;
    if (cc && cc !== 'in') continue;
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!isCoordinateInIndia(lat, lng)) continue;
    return {
      lat,
      lng,
      label: displayLabel,
    };
  }
  return null;
}

export async function geocodePlace(
  query: string,
  near?: { lat: number; lng: number } | null
): Promise<{ lat: number; lng: number; label: string } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const searchQuery = expandSilentPlaceAliases(trimmed);
  try {
    if (near && isCoordinateInIndia(near.lat, near.lng)) {
      const d = 0.6;
      const minLng = Math.max(INDIA_BOUNDS.minLng, near.lng - d);
      const maxLng = Math.min(INDIA_BOUNDS.maxLng, near.lng + d);
      const minLat = Math.max(INDIA_BOUNDS.minLat, near.lat - d);
      const maxLat = Math.min(INDIA_BOUNDS.maxLat, near.lat + d);
      const localViewbox = `${minLng},${maxLat},${maxLng},${minLat}`;
      const localMatch = await queryNominatimInIndia(
        searchQuery,
        query,
        localViewbox
      );
      if (localMatch) return localMatch;
      if (searchQuery !== trimmed) {
        const fallbackLocal = await queryNominatimInIndia(
          trimmed,
          query,
          localViewbox
        );
        if (fallbackLocal) return fallbackLocal;
      }
    }

    const indiaMatch = await queryNominatimInIndia(
      searchQuery,
      query,
      INDIA_VIEWBOX
    );
    if (indiaMatch) return indiaMatch;
    if (searchQuery !== trimmed) {
      return await queryNominatimInIndia(trimmed, query, INDIA_VIEWBOX);
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchRoadRoutePolyline(
  waypoints: Array<{ lat: number; lng: number }>
): Promise<[number, number][]> {
  if (waypoints.length < 2) {
    return waypoints.map((w) => [w.lat, w.lng]);
  }
  const coordsParam = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`
    );
    if (!res.ok) {
      return waypoints.map((w) => [w.lat, w.lng]);
    }
    const data = await res.json();
    const geom = data?.routes?.[0]?.geometry?.coordinates as
      | Array<[number, number]>
      | undefined;
    if (Array.isArray(geom) && geom.length >= 2) {
      return geom.map(([lng, lat]) => [lat, lng] as [number, number]);
    }
  } catch {
    // Fallback to direct waypoint segments
  }
  return waypoints.map((w) => [w.lat, w.lng]);
}

export async function fetchRoadRouteInfo(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal?: AbortSignal
): Promise<RoadRouteInfo | null> {
  const coordsParam = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`,
      { signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const route = data?.routes?.[0];
    const geom = route?.geometry?.coordinates as
      | Array<[number, number]>
      | undefined;
    if (!Array.isArray(geom) || geom.length < 2) return null;

    const coordinates = geom.map(
      ([lng, lat]) => [lat, lng] as [number, number]
    );
    const distanceKm =
      typeof route.distance === 'number'
        ? Math.round((route.distance / 1000) * 10) / 10
        : Math.round(haversineDistanceKm(from.lat, from.lng, to.lat, to.lng) * 10) / 10;
    const durationMinutes =
      typeof route.duration === 'number'
        ? distanceKm <= 0.08
          ? 0
          : Math.max(1, Math.round(route.duration / 60))
        : calculateEtaMinutes(distanceKm, 28);

    return {
      coordinates,
      distanceKm,
      durationMinutes,
      isRoadRoute: true,
    };
  } catch {
    return null;
  }
}

export function advanceAlongHeading(
  lat: number,
  lng: number,
  headingDeg: number,
  distanceKm: number
): { lat: number; lng: number } {
  if (distanceKm <= 0) return { lat, lng };
  const R = 6371;
  const bearing = (headingDeg * Math.PI) / 180;
  const phi1 = (lat * Math.PI) / 180;
  const lambda1 = (lng * Math.PI) / 180;
  const delta = distanceKm / R;

  const sinPhi2 =
    Math.sin(phi1) * Math.cos(delta) +
    Math.cos(phi1) * Math.sin(delta) * Math.cos(bearing);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const y = Math.sin(bearing) * Math.sin(delta) * Math.cos(phi1);
  const x = Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2);
  const lambda2 = lambda1 + Math.atan2(y, x);

  return {
    lat: (phi2 * 180) / Math.PI,
    lng: (lambda2 * 180) / Math.PI,
  };
}

function angleDiffDeg(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return d;
}

export function projectBusPosition(params: {
  lat: number;
  lng: number;
  heading: number | null;
  speedKmh: number;
  elapsedMs: number;
  routeCoordinates?: [number, number][];
}): { lat: number; lng: number; heading: number | null } {
  const { lat, lng, heading, speedKmh, elapsedMs, routeCoordinates } = params;
  if (speedKmh < 4 || elapsedMs <= 0) {
    return { lat, lng, heading };
  }

  const cappedMs = Math.min(elapsedMs, 10 * 60 * 1000);
  const effectiveSpeed = Math.min(speedKmh, 100);
  const distanceKm = (effectiveSpeed / 3.6) * (cappedMs / 1000) / 1000;
  if (distanceKm <= 0.0001) {
    return { lat, lng, heading };
  }

  if (routeCoordinates && routeCoordinates.length >= 2) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < routeCoordinates.length; i++) {
      const d = haversineDistanceKm(
        lat,
        lng,
        routeCoordinates[i][0],
        routeCoordinates[i][1]
      );
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    if (bestDist <= 1.5) {
      let stepDir = 1;
      if (
        heading !== null &&
        bestIdx > 0 &&
        bestIdx < routeCoordinates.length - 1
      ) {
        const fwdBearing = calculateBearing(
          routeCoordinates[bestIdx][0],
          routeCoordinates[bestIdx][1],
          routeCoordinates[bestIdx + 1][0],
          routeCoordinates[bestIdx + 1][1]
        );
        const bwdBearing = calculateBearing(
          routeCoordinates[bestIdx][0],
          routeCoordinates[bestIdx][1],
          routeCoordinates[bestIdx - 1][0],
          routeCoordinates[bestIdx - 1][1]
        );
        if (angleDiffDeg(bwdBearing, heading) + 25 < angleDiffDeg(fwdBearing, heading)) {
          stepDir = -1;
        }
      } else if (bestIdx === routeCoordinates.length - 1) {
        stepDir = -1;
      }

      let remaining = distanceKm;
      let curLat = lat;
      let curLng = lng;
      let curHeading = heading;
      let idx = bestIdx;

      while (remaining > 0 && idx >= 0 && idx < routeCoordinates.length) {
        const nextIdx = idx + stepDir;
        if (nextIdx < 0 || nextIdx >= routeCoordinates.length) {
          break;
        }
        const target = routeCoordinates[nextIdx];
        const segDist = haversineDistanceKm(curLat, curLng, target[0], target[1]);
        if (segDist <= 0.0005) {
          idx = nextIdx;
          continue;
        }
        curHeading = calculateBearing(curLat, curLng, target[0], target[1]);
        if (remaining >= segDist) {
          remaining -= segDist;
          curLat = target[0];
          curLng = target[1];
          idx = nextIdx;
        } else {
          const ratio = remaining / segDist;
          curLat = curLat + (target[0] - curLat) * ratio;
          curLng = curLng + (target[1] - curLng) * ratio;
          remaining = 0;
        }
      }

      return { lat: curLat, lng: curLng, heading: curHeading };
    }
  }

  if (heading !== null && !Number.isNaN(heading)) {
    const next = advanceAlongHeading(lat, lng, heading, distanceKm);
    return { lat: next.lat, lng: next.lng, heading };
  }

  return { lat, lng, heading };
}

