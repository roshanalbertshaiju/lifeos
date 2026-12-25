/// Public client-side configuration for Daily OS production API & Supabase Auth.
/// Only the public publishable key is stored here — never secret/service_role keys.
class SupabaseConfig {
  static const String productionApiBaseUrl = 'https://lifeos-six-gules-58.vercel.app/api';

  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://xdbojzehrjstzlmcpniu.supabase.co',
  );

  static const String supabasePublishableKey = String.fromEnvironment(
    'SUPABASE_PUBLISHABLE_KEY',
    defaultValue: 'sb_publishable_pEWnBxkZlunpNDH-ryApug_bPxcJKDl',
  );

  static const String oauthRedirectUrl = 'com.dailyos.app://login-callback/';

  static bool get isConfigured => supabaseUrl.isNotEmpty && supabasePublishableKey.isNotEmpty;
}
