import type {SupabaseClient} from '@supabase/supabase-js';

export async function loadUserName(
  client: SupabaseClient,
  userId: string,
  authUser: {user_metadata?: Record<string, unknown>; email?: string},
): Promise<string> {
  const {data, error} = await client
    .from('profiles')
    .select('full_name')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    throw new Error(`Could not load user profile: ${error.message}`);
  }
  const metadataName =
    authUser.user_metadata?.full_name || authUser.user_metadata?.name;
  const name = data?.full_name || metadataName || authUser.email || 'CycloneSafe user';
  return String(name).trim().slice(0, 120);
}

export async function loadFamilyProfileNames(
  client: SupabaseClient,
  recipientIds: string[],
): Promise<Map<string, string>> {
  if (recipientIds.length === 0) return new Map();
  const {data, error} = await client
    .from('profiles')
    .select('id, full_name')
    .in('id', recipientIds);
  if (error) {
    throw new Error(`Could not load family display names: ${error.message}`);
  }
  return new Map(
    (data ?? []).map((profile) => [
      profile.id,
      profile.full_name || 'Family member',
    ]),
  );
}
