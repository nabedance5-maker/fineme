// 診断の結果画面（Me Scan・Mirror）の最下部に置く、紹介パートナー制度の案内（2026-12-03）。
// 金額は app/sales-partner/reward.js と同じ（初月はプラン料金の90%・最大9,000円、翌月以降は月500円）
const ACCENT = {
  male: { text: '#c8a45a', line: 'rgba(200,164,90,0.45)' },
  belle: { text: '#e8a0b8', line: 'rgba(232,160,184,0.45)' },
};

export default function ReferralInvite({ track = 'male', className = '', style }) {
  const c = ACCENT[track] || ACCENT.male;
  return (
    <section className={className} aria-label="紹介パートナー制度" style={{ marginTop: '40px', padding: '28px 4px 8px', borderTop: '1px solid rgba(232,228,220,0.12)', textAlign: 'center', ...style }}>
      <h2 style={{ fontSize: '15px', fontWeight: 800, color: '#e8e4dc', margin: '0 0 10px', lineHeight: 1.6 }}>行きつけのお店に、紹介するだけ。</h2>
      <p style={{ fontSize: '13px', color: 'rgba(232,228,220,0.75)', margin: '0 auto 18px', lineHeight: 1.9, maxWidth: '520px', textAlign: 'left' }}>
        あなたの行きつけのお店にFinemeを紹介してみませんか。そのお店がFinemeを契約された場合、初月最大¥9,000、翌月以降は契約が続く間、毎月¥500を紹介報酬としてお支払いします。紹介パートナーへの登録は無料です。
      </p>
      <a href="/sales-partner" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: '44px', boxSizing: 'border-box', padding: '10px 22px', border: `1px solid ${c.line}`, borderRadius: '10px', color: c.text, fontSize: '13px', fontWeight: 700, textDecoration: 'none' }}>紹介パートナーについて</a>
    </section>
  );
}
