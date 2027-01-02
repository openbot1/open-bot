export interface SettingsAuthProfile {
  userId: string;
  displayName: string;
  createdAt: number;
}

export interface SettingsAuthIdentity {
  providerId: string;
  identity: { id: string; displayName?: string; email?: string } | null;
}

export interface SettingsOAuthProvider {
  id: string;
  label: string;
}

interface SettingsAuthLoadOptions {
  callOpenBot: <T>(channel: string, camel: string) => Promise<T | null>;
  isCurrent: () => boolean;
  showLoading: boolean;
  authLoadError: string;
  setAuthLoading: (loading: boolean) => void;
  setAuthError: (message: string) => void;
  setProfile: (profile: SettingsAuthProfile) => void;
  setProfileName: (name: string) => void;
  setIdentities: (identities: SettingsAuthIdentity[]) => void;
  setOAuthProviders: (providers: SettingsOAuthProvider[]) => void;
  onIdentitiesLoaded: () => void;
}

/** Run the sequential auth reads while checking request ownership after every await. */
export async function runSettingsAuthLoad(options: SettingsAuthLoadOptions): Promise<void> {
  const {
    callOpenBot,
    isCurrent,
    showLoading,
    authLoadError,
    setAuthLoading,
    setAuthError,
    setProfile,
    setProfileName,
    setIdentities,
    setOAuthProviders,
    onIdentitiesLoaded,
  } = options;

  if (showLoading) {
    setAuthLoading(true);
    setAuthError('');
  }

  try {
    try {
      const profile = await callOpenBot<SettingsAuthProfile>('auth:profile-get', 'getLocalProfile');
      if (!isCurrent()) return;
      if (profile) {
        setProfile(profile);
        setProfileName(profile.displayName ?? '');
      }
    } catch {
      if (!isCurrent()) return;
    }

    try {
      const identities = await callOpenBot<SettingsAuthIdentity[]>('auth:identities-list', 'listProviderIdentities');
      if (!isCurrent()) return;
      if (identities) {
        setIdentities(identities);
        setAuthError('');
        onIdentitiesLoaded();
      } else {
        setAuthError(authLoadError);
      }
    } catch {
      if (!isCurrent()) return;
      setAuthError(authLoadError);
    }

    try {
      const providers = await callOpenBot<SettingsOAuthProvider[]>('auth:oauth-supported', 'listOAuthProviders');
      if (!isCurrent()) return;
      if (providers) setOAuthProviders(providers);
    } catch {
      if (!isCurrent()) return;
    }
  } finally {
    if (isCurrent() && showLoading) setAuthLoading(false);
  }
}
