import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthUser, UserRole } from '../../shared/types.js';
import { api } from './api.js';

export interface WorkshopInfo {
  id: number;
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string | null;
  logo_data_url: string | null;
  tax_label: string;
  tax_rate_bps: number;
  currency: string;
  timezone: string;
  operating_hours_json: string;
  weekly_holidays_json: string;
  appointment_slot_minutes: number;
  max_concurrent_bookings: number;
  job_prefix: string;
  invoice_prefix: string;
  estimate_prefix: string;
  job_next_number: number;
  invoice_next_number: number;
  estimate_next_number: number;
  invoice_due_days: number;
  onboarding_completed: number;
  is_demo: number;
  brand_tagline: string;
  ui_language: 'en' | 'ur';
  message_language: 'en' | 'ur';
  profile_verified_by_owner: number;
  supports_motorcycles: number;
  whatsapp_templates_json: string | null;
  google_maps_url?: string | null;
  whatsapp_phone?: string | null;
  pilot_mode_enabled?: number;
  staff_accounts_approved?: number;
  permissions_verified?: number;
  owner_activation_approved_at?: string | null;
  owner_activation_approved_by?: string | null;
}

interface SetupStatusResponse {
  needsSetup: boolean;
  demoModeEnabled: boolean;
  isDemoWorkshop: boolean;
  workshopName: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  workshop: WorkshopInfo | null;
  workshopName: string | null;
  needsSetup: boolean;
  demoModeEnabled: boolean;
  isDemoWorkshop: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  can: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workshop, setWorkshop] = useState<WorkshopInfo | null>(null);
  const [workshopName, setWorkshopName] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [demoModeEnabled, setDemoModeEnabled] = useState(false);
  const [isDemoWorkshop, setIsDemoWorkshop] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const setupStatus = await api.get<SetupStatusResponse>('/api/setup/status');
      setNeedsSetup(setupStatus.needsSetup);
      setDemoModeEnabled(setupStatus.demoModeEnabled);
      setIsDemoWorkshop(setupStatus.isDemoWorkshop);
      setWorkshopName(setupStatus.workshopName);

      if (setupStatus.needsSetup) {
        setUser(null);
        setWorkshop(null);
        return;
      }

      try {
        const data = await api.get<{ user: AuthUser; workshop: WorkshopInfo }>('/api/auth/me');
        setUser(data.user);
        setWorkshop(data.workshop);
      } catch {
        setUser(null);
        setWorkshop(null);
      }
    } catch {
      setUser(null);
      setWorkshop(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api.post<{ user: AuthUser; workshop: WorkshopInfo }>('/api/auth/login', {
      email,
      password,
    });
    setUser(data.user);
    setWorkshop(data.workshop);
    setWorkshopName(data.workshop.name);
    setNeedsSetup(false);
    setIsDemoWorkshop(data.workshop.is_demo === 1);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      setUser(null);
      setWorkshop(null);
    }
  }, []);

  const can = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      workshop,
      workshopName,
      needsSetup,
      demoModeEnabled,
      isDemoWorkshop,
      loading,
      login,
      logout,
      refreshAuth,
      can,
    }),
    [
      user,
      workshop,
      workshopName,
      needsSetup,
      demoModeEnabled,
      isDemoWorkshop,
      loading,
      login,
      logout,
      refreshAuth,
      can,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
