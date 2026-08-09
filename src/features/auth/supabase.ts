import { createClient } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

import { capabilities, env } from '@/config/env';
import { secureStorage } from '@/features/auth/secure-storage';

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
