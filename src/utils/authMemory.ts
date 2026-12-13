import { DriverProfile } from '../types';

interface AuthMemoryState {
  driverToken: string | null;
  driverProfile: DriverProfile | null;
  adminToken: string | null;
  adminEmail: string;
}

const memoryAuth: AuthMemoryState = {
  driverToken: null,
  driverProfile: null,
  adminToken: null,
  adminEmail: '',
};

let fallbackDeviceId = '';
let fallbackTabId = '';

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getClientDeviceIdentifiers(): {
  deviceId: string;
  tabId: string;
} {
  let deviceId = fallbackDeviceId;
  try {
    const existing = localStorage.getItem('mybus_device_id');
    if (existing && existing.trim()) {
      deviceId = existing.trim();
    } else {
      deviceId = generateClientUuid();
      localStorage.setItem('mybus_device_id', deviceId);
    }
    fallbackDeviceId = deviceId;
  } catch {
    if (!deviceId) {
      deviceId = generateClientUuid();
      fallbackDeviceId = deviceId;
    }
  }

  let tabId = fallbackTabId;
  try {
    const existingTab = sessionStorage.getItem('mybus_tab_id');
    if (existingTab && existingTab.trim()) {
      tabId = existingTab.trim();
    } else {
      tabId = generateClientUuid();
      sessionStorage.setItem('mybus_tab_id', tabId);
    }
    fallbackTabId = tabId;
  } catch {
    if (!tabId) {
      tabId = generateClientUuid();
      fallbackTabId = tabId;
    }
  }

  return { deviceId, tabId };
}

export function getMemoryDriverSession(): {
  token: string | null;
  profile: DriverProfile | null;
} {
  return {
    token: memoryAuth.driverToken,
    profile: memoryAuth.driverProfile,
  };
}

export function setMemoryDriverSession(
  token: string | null,
  profile: DriverProfile | null
): void {
  memoryAuth.driverToken = token;
  memoryAuth.driverProfile = profile;
}

export function clearMemoryDriverSession(): void {
  memoryAuth.driverToken = null;
  memoryAuth.driverProfile = null;
}

export function getMemoryAdminSession(): {
  token: string | null;
  email: string;
} {
  return {
    token: memoryAuth.adminToken,
    email: memoryAuth.adminEmail,
  };
}

export function setMemoryAdminSession(
  token: string | null,
  email: string
): void {
  memoryAuth.adminToken = token;
  memoryAuth.adminEmail = email;
}

export function clearMemoryAdminSession(): void {
  memoryAuth.adminToken = null;
  memoryAuth.adminEmail = '';
}
