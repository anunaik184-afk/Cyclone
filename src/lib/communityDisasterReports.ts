import type {SupabaseClient} from '@supabase/supabase-js';
import type {DisasterReport} from './supabase';

export interface CommunityDisasterReport extends DisasterReport {
  reporter_name: string | null;
}

export interface CommunityDisasterReportResult {
  reports: CommunityDisasterReport[];
  reporterNamesError: string | null;
}

export async function fetchCommunityDisasterReports(
  client: SupabaseClient,
): Promise<CommunityDisasterReportResult> {
  const {data, error} = await client
    .from('disaster_reports')
    .select(
      'id, user_id, disaster_category, locality, description, latitude, longitude, incident_photo_url, incident_photo_path, status, created_at, updated_at',
    )
    .order('created_at', {ascending: false});

  if (error) {
    throw new Error(error.message);
  }

  const {data: reporterRows, error: reporterError} = await client.rpc(
    'get_disaster_reporter_names',
  );
  const reporterNames = new Map<string, string>(
    (reporterRows ?? []).map((row: {user_id: string; full_name: string | null}) => [
      row.user_id,
      row.full_name?.trim() || '',
    ]),
  );

  return {
    reports: ((data ?? []) as DisasterReport[]).map((report) => ({
      ...report,
      reporter_name: reporterNames.get(report.user_id) || null,
    })),
    reporterNamesError: reporterError?.message ?? null,
  };
}
