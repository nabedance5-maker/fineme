// お店の顧客の人数（2026-11-30）。管理画面の顧客一覧「すべて（N）」と同じ数え方にする：
//   会員（Fineme登録あり）＝ New Me Log・予約・入会・回数券・カルテ・基本情報・お店のLINE連携のどれかでこのお店とつながっているお客様（1人1回）
//   ＋ Fineme未登録のお客様（会員と紐付けていないもの）
//   − お店がメンバー一覧から外したお客様（lib/customer-removals.js）・一覧で非表示にしたお客様
// 集め方は /api/provider/customers（会員の一覧）・/api/provider/customers/manual と同じ表から。名前などは読まず、IDの数だけ数える。
// お店への提案（lib/store-suggestions.js）の「お客様がN人」と、初期設定の「お客様の情報を移す」の判定に使う。
// lineLinked：そのうち、お店の公式LINEと連携済みの会員（顧客一覧の「お店のLINE」の印・絞り込み「お店のLINEと連携中」と同じ方）
import { removedUserIds } from '@/lib/customer-removals';

export async function countCustomers(db, provider) {
  const pid = provider.id;
  const [logs, res, mem, pkg, kar, prof, manual, hidden, removed, links] = await Promise.all([
    provider.slug
      ? db.from('user_service_logs').select('user_id').eq('provider_slug', provider.slug).eq('active', true).limit(5000)
      : Promise.resolve({ data: [] }),
    db.from('reservations').select('user_id').eq('provider_id', pid).not('user_id', 'is', null).limit(5000),
    db.from('provider_memberships').select('user_id').eq('provider_id', pid).neq('status', 'draft'),
    db.from('customer_packages').select('user_id').eq('provider_id', pid).not('user_id', 'is', null),
    db.from('provider_karte_entries').select('user_id').eq('provider_id', pid).not('user_id', 'is', null).limit(5000),
    db.from('provider_customer_profiles').select('user_id').eq('provider_id', pid).not('user_id', 'is', null),
    db.from('provider_manual_customers').select('id').eq('provider_id', pid).is('linked_user_id', null),
    db.from('provider_hidden_customers').select('user_id, manual_customer_id').eq('provider_id', pid).limit(5000),
    removedUserIds(db, pid),
    db.from('provider_customer_line_links').select('user_id').eq('provider_id', pid).limit(5000),
  ]);
  const hiddenUsers = new Set((hidden.data || []).map(r => r.user_id).filter(Boolean));
  const hiddenManual = new Set((hidden.data || []).map(r => r.manual_customer_id).filter(Boolean));
  const users = new Set();
  [logs, res, mem, pkg, kar, prof, links].forEach(q => (q.data || []).forEach(r => { if (r.user_id) users.add(r.user_id); }));
  let members = 0;
  const shown = new Set();
  users.forEach(u => { if (!removed.has(u) && !hiddenUsers.has(u)) { members++; shown.add(u); } });
  const lineLinked = new Set((links.data || []).map(r => r.user_id).filter(u => shown.has(u))).size;
  const manualN = (manual.data || []).filter(m => !hiddenManual.has(m.id)).length;
  return { total: members + manualN, members, manual: manualN, lineLinked };
}
