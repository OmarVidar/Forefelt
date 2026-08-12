import { createClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import 'react-native-url-polyfill/auto';

import { capabilities, env } from '@/config/env';
import { secureStorage } from '@/features/auth/secure-storage';

type SupabaseCryptoRuntime = {
  getRandomValues?: typeof Crypto.getRandomValues;
  subtle?: {
    digest?: (
      algorithm: string | { name: string },
      data: Parameters<typeof Crypto.digest>[1],
    ) => Promise<ArrayBuffer>;
  };
};

function installSupabaseCryptoCompatibility() {
  let runtimeCrypto = globalThis.crypto as unknown as
    | SupabaseCryptoRuntime
    | undefined;

  if (!runtimeCrypto) {
    runtimeCrypto = {};

    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: runtimeCrypto,
    });
  }

  if (typeof runtimeCrypto.getRandomValues !== 'function') {
    Object.defineProperty(runtimeCrypto, 'getRandomValues', {
      configurable: true,
      value: Crypto.getRandomValues,
    });
  }

  if (!runtimeCrypto.subtle) {
    Object.defineProperty(runtimeCrypto, 'subtle', {
      configurable: true,
      value: {},
    });
  }

  if (typeof runtimeCrypto.subtle?.digest !== 'function') {
    Object.defineProperty(runtimeCrypto.subtle, 'digest', {
      configurable: true,
      value: (
        algorithm: string | { name: string },
        data: Parameters<typeof Crypto.digest>[1],
      ) => {
        const algorithmName =
          typeof algorithm === 'string' ? algorithm : algorithm.name;

        if (algorithmName.toUpperCase() !== 'SHA-256') {
          return Promise.reject(
            new Error(`Unsupported digest algorithm: ${algorithmName}`),
          );
        }

        return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
      },
    });
  }
}

installSupabaseCryptoCompatibility();

export const supabase = capabilities.authentication
  ? createClient(env.supabaseUrl!, env.supabasePublishableKey!, {
      auth: {
        storage: secureStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    })
  : null;
