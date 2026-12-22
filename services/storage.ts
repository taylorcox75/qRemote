import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { ServerConfig } from '@/types/api';
import { AppPreferences } from '@/types/preferences';
import { parseStoredCustomHeaders, sanitizeCustomHeaders } from '@/utils/customHeaders';

const STORAGE_KEYS = {
  SERVERS: 'servers',
  CURRENT_SERVER_ID: 'current_server_id',
  PREFERENCES: 'preferences',
  MANUAL_DISCONNECT: 'manual_disconnect',
} as const;

const stripProtocol = (host: string): string =>
  (host || '').replace(/^(https?:\/\/)/i, '').replace(/\/+$/, '');

/** Serializes updatePreferences calls (see there). */
let preferencesWriteQueue: Promise<void> = Promise.resolve();

export const storageService = {
  /**
   * Save server configuration
   * Password is stored securely in SecureStore
   */
  async saveServer(server: ServerConfig): Promise<void> {
    const servers = await this.getServers();
    const existingIndex = servers.findIndex((s) => s.id === server.id);

    let updatedServers: ServerConfig[];
    if (existingIndex >= 0) {
      updatedServers = [...servers];
      updatedServers[existingIndex] = server;
    } else {
      updatedServers = [...servers, server];
    }

    // Store server config without password
    const serversWithoutPasswords = updatedServers.map((s) => ({
      id: s.id,
      name: s.name,
      host: stripProtocol(s.host || ''),
      port: s.port && s.port > 0 ? s.port : undefined,
      basePath: s.basePath || '/',
      username: s.username,
      password: '', // Don't store password in AsyncStorage
      useHttps: s.useHttps || false,
      bypassAuth: s.bypassAuth || false,
      // Fallback endpoint (optional). Only persisted when a fallback host
      // is configured; absent fields naturally mean fallback is disabled.
      useFallback: s.useFallback || false,
      fallbackHost: stripProtocol(s.fallbackHost || ''),
      fallbackPort: s.fallbackPort && s.fallbackPort > 0 ? s.fallbackPort : undefined,
      fallbackUseHttps: s.fallbackUseHttps || false,
      fallbackBasePath: s.fallbackBasePath || undefined,
      // Proxy Basic Auth (password stored separately in SecureStore)
      useBasicAuth: s.useBasicAuth || false,
      basicAuthUsername: s.basicAuthUsername || '',
      basicAuthPassword: '', // Don't store password in AsyncStorage
      // API key auth (key stored separately in SecureStore)
      useApiKey: s.useApiKey || false,
      apiKey: '', // Don't store API key in AsyncStorage
      // qui Client Proxy (#272). The flag must be listed here or it is dropped on
      // cold launch (same trap as allowInsecureCert below); the key is part of
      // every request URL, so it lives only in SecureStore.
      useQuiProxy: s.useQuiProxy || false,
      quiProxyKey: '', // Don't store the qui proxy key in AsyncStorage
      // Self-signed cert opt-in (#206). This map enumerates fields explicitly
      // to keep secrets out of AsyncStorage, so a flag added later is silently
      // dropped unless listed here — which is exactly what happened to this
      // one (#256): it survived in memory for the session, then vanished on
      // every cold launch and the native TLS allowlist came up empty.
      allowInsecureCert: s.allowInsecureCert || false,
      // Custom headers (#228) — values are treated as secrets, stored separately in SecureStore
      useCustomHeaders: s.useCustomHeaders || false,
      customHeaders: [],
      // Icon badge customization (#224)
      icon: s.icon || undefined,
      iconColor: s.iconColor || undefined,
    }));

    await AsyncStorage.setItem(STORAGE_KEYS.SERVERS, JSON.stringify(serversWithoutPasswords));

    // Store passwords securely
    await SecureStore.setItemAsync(`server_password_${server.id}`, server.password);
    await SecureStore.setItemAsync(
      `server_basic_auth_password_${server.id}`,
      server.basicAuthPassword ?? '',
    );
    await SecureStore.setItemAsync(`server_api_key_${server.id}`, server.apiKey ?? '');
    await SecureStore.setItemAsync(`server_qui_proxy_key_${server.id}`, server.quiProxyKey ?? '');
    // Sanitized at the chokepoint rather than trusting callers: settings import
    // (app/(tabs)/settings/advanced.tsx) spreads arbitrary JSON into a
    // ServerConfig, so this is the one place guaranteed to see every write.
    await SecureStore.setItemAsync(
      `server_custom_headers_${server.id}`,
      JSON.stringify(sanitizeCustomHeaders(server.customHeaders)),
    );
  },

  /**
   * Get all servers
   */
  async getServers(): Promise<ServerConfig[]> {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEYS.SERVERS);
      if (!data) return [];

      const servers: Omit<ServerConfig, 'password'>[] = JSON.parse(data);

      // Retrieve passwords from SecureStore, normalize host (strip protocol from legacy data)
      // Each secret is read in its own try/catch: SecureStore throws (rather than
      // resolving null) when an item can't be decrypted — e.g. after a device
      // restore or a keychain migration. Letting that reject would take down the
      // whole Promise.all and drop the caller into the outer catch, so a single
      // unreadable password would make *every* saved server disappear from the UI.
      // Degrading to an empty password keeps the server listed; the connect
      // attempt then fails with a credential error the user can actually act on.
      const readSecret = async (key: string): Promise<string> => {
        try {
          return (await SecureStore.getItemAsync(key)) || '';
        } catch {
          return '';
        }
      };

      const serversWithPasswords = await Promise.all(
        servers.map(async (server) => {
          const [password, basicAuthPassword, apiKey, quiProxyKey, storedHeaders] =
            await Promise.all([
              readSecret(`server_password_${server.id}`),
              readSecret(`server_basic_auth_password_${server.id}`),
              readSecret(`server_api_key_${server.id}`),
              readSecret(`server_qui_proxy_key_${server.id}`),
              readSecret(`server_custom_headers_${server.id}`),
            ]);
          const customHeaders = parseStoredCustomHeaders(storedHeaders);
          return {
            ...server,
            password,
            basicAuthPassword,
            apiKey,
            quiProxyKey,
            customHeaders,
            host: stripProtocol(server.host || ''),
            fallbackHost: server.fallbackHost
              ? stripProtocol(server.fallbackHost)
              : server.fallbackHost,
          };
        }),
      );

      return serversWithPasswords;
    } catch {
      return [];
    }
  },

  /**
   * Get server by ID
   */
  async getServer(id: string): Promise<ServerConfig | null> {
    const servers = await this.getServers();
    return servers.find((s) => s.id === id) || null;
  },

  /**
   * Delete server
   */
  async deleteServer(id: string): Promise<void> {
    const servers = await this.getServers();
    const filtered = servers.filter((s) => s.id !== id);

    // getServers() rehydrates every secret from SecureStore, so every field that
    // holds a credential has to be blanked again before this goes back into
    // AsyncStorage — see saveServer above, which does the same. Missing
    // basicAuthPassword here leaked the proxy password of every surviving server
    // into unencrypted storage on each delete.
    await AsyncStorage.setItem(
      STORAGE_KEYS.SERVERS,
      JSON.stringify(
        filtered.map((s) => ({
          ...s,
          password: '',
          basicAuthPassword: '',
          apiKey: '',
          quiProxyKey: '',
          customHeaders: [],
        })),
      ),
    );

    // Remove secrets from SecureStore
    await SecureStore.deleteItemAsync(`server_password_${id}`);
    await SecureStore.deleteItemAsync(`server_basic_auth_password_${id}`);
    await SecureStore.deleteItemAsync(`server_api_key_${id}`);
    await SecureStore.deleteItemAsync(`server_qui_proxy_key_${id}`);
    await SecureStore.deleteItemAsync(`server_custom_headers_${id}`);

    // If this was the current server, clear it
    const currentId = await this.getCurrentServerId();
    if (currentId === id) {
      await this.setCurrentServerId(null);
    }
  },

  /**
   * Set current server ID
   */
  async setCurrentServerId(id: string | null): Promise<void> {
    if (id) {
      await AsyncStorage.setItem(STORAGE_KEYS.CURRENT_SERVER_ID, id);
    } else {
      await AsyncStorage.removeItem(STORAGE_KEYS.CURRENT_SERVER_ID);
    }
  },

  /**
   * Get current server ID
   */
  async getCurrentServerId(): Promise<string | null> {
    return await AsyncStorage.getItem(STORAGE_KEYS.CURRENT_SERVER_ID);
  },

  /**
   * Get current server
   */
  async getCurrentServer(): Promise<ServerConfig | null> {
    const id = await this.getCurrentServerId();
    if (!id) return null;
    return await this.getServer(id);
  },

  /**
   * Remember that the user explicitly disconnected, so startup auto-connect
   * doesn't immediately re-establish the session. Cleared on any successful
   * connect.
   */
  async setManualDisconnect(value: boolean): Promise<void> {
    if (value) {
      await AsyncStorage.setItem(STORAGE_KEYS.MANUAL_DISCONNECT, 'true');
    } else {
      await AsyncStorage.removeItem(STORAGE_KEYS.MANUAL_DISCONNECT);
    }
  },

  /**
   * Whether the last session ended with an explicit user disconnect
   */
  async getManualDisconnect(): Promise<boolean> {
    return (await AsyncStorage.getItem(STORAGE_KEYS.MANUAL_DISCONNECT)) === 'true';
  },

  /**
   * Save preferences
   */
  /**
   * Merge `patch` into the stored preferences. Calls are queued, and each one
   * reads the blob fresh inside the queue, so two quick updates can't overwrite
   * each other's keys the way two overlapping getPreferences → savePreferences
   * pairs can. Pass a function to derive the patch from the fresh blob (e.g. to
   * merge into a nested map) inside the same queued read-modify-write.
   */
  updatePreferences(
    patch:
      Partial<AppPreferences> | ((current: Partial<AppPreferences>) => Partial<AppPreferences>),
  ): Promise<void> {
    const run = preferencesWriteQueue.then(async () => {
      const current = await this.getPreferences();
      const resolved = typeof patch === 'function' ? patch(current) : patch;
      await this.savePreferences({ ...current, ...resolved });
    });
    // Keep the queue alive after a failed write; the caller still sees the error.
    preferencesWriteQueue = run.catch(() => undefined);
    return run;
  },

  async savePreferences(preferences: Partial<AppPreferences>): Promise<void> {
    await AsyncStorage.setItem(STORAGE_KEYS.PREFERENCES, JSON.stringify(preferences));
  },

  /**
   * Get preferences
   */
  async getPreferences(): Promise<Partial<AppPreferences>> {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEYS.PREFERENCES);
      return data ? (JSON.parse(data) as Partial<AppPreferences>) : {};
    } catch {
      return {};
    }
  },
};
