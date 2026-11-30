// Supabase client singleton for the GST Billing app.
//
// URL and anon key are public (they ship inside the app anyway); data is
// protected by Row Level Security. Project: "GST Billing" org, qcpxjbbpgbsmccxgwsgl.
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://qcpxjbbpgbsmccxgwsgl.supabase.co';

export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjcHhqYmJwZ2JzbWNjeGd3c2dsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMTEwMDEsImV4cCI6MjExMTU4NzAwMX0.PId6aicd0k2spmwA2pbK6k_Qqd4nmvZKeu9R-B2B4aM';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Native app: there is no URL to detect a session from.
    detectSessionInUrl: false,
  },
});
