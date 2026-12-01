import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User, AuthError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { PasswordChangeModal } from '../components/Auth/PasswordChangeModal';

/** Minimum time between two "last access" updates from the same browser. */
const LAST_ACCESS_THROTTLE_MS = 15 * 60 * 1000;

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  mustChangePassword: boolean;
  signInWithAzure: () => Promise<{ error: AuthError | null }>;
  signOut: () => Promise<void>;
  refreshUserProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  const syncUserProfileName = async (currentUser: User) => {
    const metadata = currentUser.user_metadata ?? {};
    const fullName = [metadata.full_name, metadata.name, metadata.display_name]
      .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
      ?.trim();

    if (!fullName) return;

    const { error } = await supabase
      .from('user_profiles')
      .update({ full_name: fullName })
      .eq('id', currentUser.id)
      .or('full_name.is.null,full_name.eq.');

    if (error) console.error('Error syncing user profile name:', error);
  };

  const checkUserProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('must_change_password, role')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;
      setMustChangePassword(data?.must_change_password ?? false);
      setIsAdmin(data?.role === 'admin');
    } catch (err) {
      console.error('Error checking user profile:', err);
      setMustChangePassword(false);
      setIsAdmin(false);
    }
  };

  /**
   * Records that the person is using the platform (user_profiles.last_login, shown as "Last access").
   * Sessions stay valid for weeks, so a fresh sign-in is rare: the date is set whenever the app is opened
   * with a session or the tab comes back to the foreground, at most every 15 minutes per browser.
   */
  const touchLastAccess = (userId: string) => {
    const key = `last-access-touch:${userId}`;
    try {
      const previous = Number(localStorage.getItem(key) || 0);
      if (Date.now() - previous < LAST_ACCESS_THROTTLE_MS) return;
      localStorage.setItem(key, String(Date.now()));
    } catch {
      // storage unavailable: update anyway
    }
    void supabase
      .from('user_profiles')
      .update({ last_login: new Date().toISOString() })
      .eq('id', userId)
      .then(({ error }) => { if (error) console.error('Error updating last access:', error); });
  };

  // Id of the user currently in state. Supabase reports the session again when the tab comes back
  // to the foreground (SIGNED_IN / TOKEN_REFRESHED) with a new user object for the same person.
  // Replacing `user` then would make every page that depends on it reload its data.
  const currentUserId = useRef<string | null>(null);

  /** Applies a session; returns true if the signed-in person changed. */
  const applySessionUser = (sessionUser: User | null, forceUpdate = false): boolean => {
    const nextId = sessionUser?.id ?? null;
    if (nextId === currentUserId.current) {
      if (forceUpdate) setUser(sessionUser); // e.g. USER_UPDATED: same person, new metadata
      return false;
    }
    currentUserId.current = nextId;
    setUser(sessionUser);
    if (sessionUser) {
      syncUserProfileName(sessionUser);
      checkUserProfile(sessionUser.id);
      touchLastAccess(sessionUser.id);
    } else {
      setIsAdmin(false);
      setMustChangePassword(false);
    }
    return true;
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      applySessionUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      applySessionUser(session?.user ?? null, event === 'USER_UPDATED');
    });

    // Coming back to the tab counts as access too (throttled in touchLastAccess).
    const onVisible = () => {
      if (document.visibilityState === 'visible' && currentUserId.current) touchLastAccess(currentUserId.current);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const signInWithAzure = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: {
        scopes: 'email',
        redirectTo: `${window.location.origin}`,
      },
    });
    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const refreshUserProfile = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await checkUserProfile(session.user.id);
    }
  };

  const handlePasswordChanged = () => {
    setMustChangePassword(false);
  };

  const value = {
    user,
    loading,
    isAdmin,
    mustChangePassword,
    signInWithAzure,
    signOut,
    refreshUserProfile,
  };

  return (
    <AuthContext.Provider value={value}>
      {mustChangePassword && user && (
        <PasswordChangeModal
          userId={user.id}
          onPasswordChanged={handlePasswordChanged}
        />
      )}
      {children}
    </AuthContext.Provider>
  );
};
