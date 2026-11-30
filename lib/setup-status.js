// 初期設定の「終わったかどうか」を決める数字を、お店の実データから集める（2026-11-30 /api/provider/setup-guide から切り出し）。
// 初期設定ガイド・ウィザード（/api/provider/setup-guide）と、お店への提案（/api/provider/suggestions）が同じものを使う＝状態の正は1つ。
// 件数の有無だけを数え、お客様の名前などの個人情報は読まない。
import { hasFeature } from '@/lib/feature-flags';
import { normalizeAnswers } from '@/lib/onboarding';
import { buildSetupSteps } from '@/lib/setup-guide';

const head = { count: 'exact', head: true };
const n = r => r?.count || 0;

export async function loadSetupState(supabase, pid) {
  const [{ data: p }, { data: ob }, services, staff, manual, profiles, packages, { data: line }] = await Promise.all([
    supabase.from('providers').select('plan, enabled_features, photo_url, catchphrase, address, lat, no_fixed_address, business_hours, booking_unit, stripe_connect_status, published, google_review_url, created_at').eq('id', pid).single(),
    supabase.from('provider_onboarding').select('answers, completed_at, setup_skipped, setup_hidden_at, setup_wizard_step, setup_wizard_started_at, setup_wizard_finished_at, suggestion_state').eq('provider_id', pid).maybeSingle(),
    supabase.from('provider_services').select('id', head).eq('provider_id', pid),
    supabase.from('provider_staff').select('id', head).eq('provider_id', pid),
    supabase.from('provider_manual_customers').select('id', head).eq('provider_id', pid),
    supabase.from('provider_customer_profiles').select('id', head).eq('provider_id', pid),
    supabase.from('service_packages').select('id', head).eq('provider_id', pid),
    supabase.from('provider_line_channels').select('verified_at').eq('provider_id', pid).maybeSingle(),
  ]);
  if (!p) return null;
  const status = {
    photo: !!p.photo_url,
    catchphrase: !!String(p.catchphrase || '').trim(),
    address: !!String(p.address || '').trim(),
    located: p.lat !== null && p.lat !== undefined,
    noFixedAddress: !!p.no_fixed_address,
    businessHours: !!p.business_hours && Object.keys(p.business_hours).length > 0,
    bookingSet: !!p.booking_unit,
    services: n(services),
    staff: n(staff),
    customers: n(manual) + n(profiles),
    packages: n(packages),
    payments: p.stripe_connect_status === 'active',
    line: !!line?.verified_at,
    published: !!p.published,
  };
  const answers = ob?.answers && Object.keys(ob.answers).length ? normalizeAnswers(ob.answers) : null;
  const canUse = key => hasFeature(p, key);
  const steps = buildSetupSteps(status, answers, { skipped: ob?.setup_skipped || [], canUse });
  return { provider: p, onboarding: ob || null, status, answers, steps, canUse };
}
