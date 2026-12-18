// 紹介コード経由でお店が登録した時、紹介パートナーへメールで知らせる（2026-12-18 渡邉指示）。
// それまではパートナー専用画面で確認できるだけで、登録に気づく手段がなかった
// （佐々木俊之さん FN031 からの相談）。登録直後にフォローできるよう即時通知する。
// お店の連絡先（メール・電話）はパートナーへ渡さない。店名と登録日だけ。
import { sendPartnerRegistrationEmail } from './email';

export async function notifyPartnerOfRegistration(supabase, { referredBy, providerName, registeredAt = new Date() }) {
  if (!referredBy) return { sent: false, reason: 'no-code' };
  const { data: partner } = await supabase
    .from('sales_partners')
    .select('id, name, email, referral_code, status, access_token')
    .eq('referral_code', referredBy)
    .maybeSingle();
  if (!partner || partner.status !== 'active') return { sent: false, reason: 'partner-not-found' };
  if (!partner.email) {
    console.warn('[partner notify] パートナーのメール未登録のため通知できません:', partner.referral_code);
    return { sent: false, reason: 'no-email' };
  }
  await sendPartnerRegistrationEmail({
    to: partner.email,
    partnerName: partner.name,
    providerName,
    referralCode: partner.referral_code,
    registeredAt,
    partnerPageUrl: partner.access_token ? `https://www.fineme.me/partner/${partner.access_token}` : null,
  });
  return { sent: true };
}
