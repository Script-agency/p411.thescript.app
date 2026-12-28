import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { fetchPublicSettings, type PlatformSettings } from '../api';

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  filePolicy: {
    allowedExtensions: [],
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxArchiveSizeBytes: 100 * 1024 * 1024,
  },
  limits: {
    maxTagsPerEntry: 10,
    maxTagLength: 50,
    maxRoomParticipants: 200,
    maxRoomsPerUser: 20,
    restoreWindowDays: 30,
    minPasswordLength: 10,
  },
};

const PlatformSettingsContext = createContext<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);

export function PlatformSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);

  useEffect(() => {
    let active = true;

    fetchPublicSettings()
      .then((response) => {
        if (active) {
          setSettings(response);
        }
      })
      .catch(() => {
        // Keep safe defaults if the public settings endpoint is temporarily unavailable.
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <PlatformSettingsContext.Provider value={settings}>{children}</PlatformSettingsContext.Provider>
  );
}

export function usePlatformSettings(): PlatformSettings {
  return useContext(PlatformSettingsContext);
}
