import { hasGrant } from '../lib/permissionGrantEditor';
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { BackendUser, login, logout, getCurrentUser, getAuthToken } from '../lib/api';

/**
 * Frontend user type derived from backend user.
 */
export interface FrontendUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  role: {
    id: string;
    name: string;
    description?: string;
    isActive: boolean;
  };
  permissions: string[];
  deniedPermissions?: string[];
  branches?: {
    id: string;
    name: string;
    code?: string;
  }[];
  isActive: boolean;
  isSuperAdmin: boolean;
  createdAt: string;
  updatedAt: string;
  lastLogin?: string;
  adminCode?: {
    id: string;
    code: string;
    description?: string;
  };
  repCode?: {
    id: string;
    code: string;
    description?: string;
  };
  repCodes?: {
    id: string;
    code: string;
    description?: string;
  }[];
  adminCodes?: {
    id: string;
    code: string;
    description?: string;
  }[];
  technician?: {
    id: string;
    name: string;
  };
  cellPhone?: string;
  locationTrackingEnabled: boolean;
}

interface AuthContextType {
  user: FrontendUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Converts backend user to frontend user format.
 *
 * @param backendUser - User data from backend API
 * @returns {FrontendUser} Formatted user object
 */
function transformUser(backendUser: BackendUser): FrontendUser {
  if (!backendUser?.role || typeof backendUser.role !== 'object' || !backendUser.role.name) {
    throw new Error('User role is missing from the login response. Contact your administrator.');
  }

  if (backendUser.isActive === false || backendUser.role.isActive === false) {
    throw new Error('This account or role is inactive.');
  }

  const adminCode = typeof backendUser.adminCode === 'object' && backendUser.adminCode !== null
    ? {
        id: backendUser.adminCode._id,
        code: backendUser.adminCode.code,
        description: backendUser.adminCode.description,
      }
    : undefined;

  const repCode = typeof backendUser.repCode === 'object' && backendUser.repCode !== null
    ? {
        id: backendUser.repCode._id,
        code: backendUser.repCode.code,
        description: backendUser.repCode.description,
      }
    : undefined;

  const technician = typeof backendUser.technician === 'object' && backendUser.technician !== null
    ? {
        id: backendUser.technician._id,
        name: backendUser.technician.name,
      }
    : undefined;

  const branches = backendUser.branches 
    ? backendUser.branches.map(branch => 
        typeof branch === 'object' 
          ? { id: branch._id, name: branch.name, code: branch.code }
          : { id: branch, name: '', code: '' }
      )
    : undefined;

  return {
    id: backendUser._id,
    email: backendUser.email,
    firstName: backendUser.firstName,
    lastName: backendUser.lastName,
    fullName: `${backendUser.firstName} ${backendUser.lastName}`,
    role: {
      id: backendUser.role._id,
      name: backendUser.role.name,
      description: backendUser.role.description,
      isActive: backendUser.role.isActive,
    },
    permissions: (backendUser.permissions || []).filter(key => !hasGrant(backendUser.deniedPermissions, key)),
    deniedPermissions: backendUser.deniedPermissions || [],
    branches,
    isActive: backendUser.isActive,
    isSuperAdmin: backendUser.isSuperAdmin === true && backendUser.isActive === true && backendUser.role.isActive === true,
    createdAt: backendUser.createdAt,
    updatedAt: backendUser.updatedAt,
    lastLogin: backendUser.lastLogin,
    adminCode,
    repCode,
    repCodes: backendUser.repCodes?.map(rc =>
      typeof rc === 'object' ? { id: rc._id, code: rc.code, description: rc.description } : { id: rc, code: '', description: '' }
    ),
    adminCodes: backendUser.adminCodes?.map(ac =>
      typeof ac === 'object' ? { id: ac._id, code: ac.code, description: ac.description } : { id: ac, code: '', description: '' }
    ),
    technician,
    cellPhone: backendUser.cellPhone,
    locationTrackingEnabled: backendUser.locationTrackingEnabled ?? false,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FrontendUser | null>(null);
  /** True only while restoring a session on first load — never during Sign In. */
  const [loading, setLoading] = useState(true);

  /**
   * Loads the current user from the API using stored token.
   */
  async function loadUser() {
    const token = getAuthToken();
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const backendUser = await getCurrentUser();
      setUser(transformUser(backendUser));
    } catch (error) {
      // Token might be invalid, clear it
      console.error('Error loading user:', error);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUser();
  }, []);

  // Never replace a different session or wipe an open form after a failed refresh.
  useEffect(() => {
    if (!user?.id) return;
    let disposed = false;
    let inFlight = false;
    async function refresh() {
      const token = getAuthToken();
      if (!token || inFlight) return;
      inFlight = true;
      try {
        const latest = await getCurrentUser();
        if (latest?._id === user.id && (latest.isActive === false || latest.role?.isActive === false)) {
          if (!disposed && token === getAuthToken()) setUser(current => current?.id === user.id ? null : current);
          return;
        }
        const fresh = transformUser(latest);
        if (!disposed && token === getAuthToken() && fresh.id === user.id) {
          setUser(current => current?.id === fresh.id && token === getAuthToken() &&
            JSON.stringify(current) !== JSON.stringify(fresh) ? fresh : current);
        }
      } catch {
        // The protected request still reports its own failure. Server checks remain authoritative.
      } finally { inFlight = false; }
    }
    window.addEventListener('focus', refresh);
    window.addEventListener('ars:access-refresh', refresh);
    return () => {
      disposed = true;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('ars:access-refresh', refresh);
    };
  }, [user?.id]);

  /**
   * Signs in a user with email and password.
   * Does not toggle the global session `loading` flag — that flag unmounts the
   * login form via PublicRoute and causes the browser to autofill the previous
   * (often Super Admin) email after a failed attempt.
   *
   * @param email - User email
   * @param password - User password
   * @returns {Promise<{ error: Error | null }>} Error object if login fails
   */
  async function signIn(email: string, password: string) {
    try {
      const trimmedEmail = email.trim();
      const response = await login({ email: trimmedEmail, password });
      setUser(transformUser(response.user));
      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  }

  /**
   * Signs out the current user.
   */
  async function signOut() {
    try {
      await logout();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setUser(null);
      // Allow notification onboarding again on the next login in this tab.
      try {
        sessionStorage.removeItem('ars-push-prompt-dismissed-session');
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Checks if the current user has a specific permission.
   * 
   * @param permission - Permission name (e.g., 'users.read')
   * @returns {boolean} True if user has the permission
   */
  function hasPermission(permission: string): boolean {
    if (!user) return false;
    const name = permission.trim().toLowerCase();
    if (name.endsWith('.delete')) return false;
    if (user.isSuperAdmin) return true;
    if (name === 'features.manage' || name === 'features.toggle') return false;
    return !hasGrant(user.deniedPermissions, permission) && hasGrant(user.permissions, permission);
  }

  const value: AuthContextType = {
    user,
    loading,
    signIn,
    signOut,
    isAdmin: user?.role.name === 'admin' || user?.isSuperAdmin || false,
    isSuperAdmin: user?.isSuperAdmin || false,
    hasPermission,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
