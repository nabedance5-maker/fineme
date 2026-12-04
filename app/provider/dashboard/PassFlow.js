'use client';
// 回数券・月額プランの「作る → 売る → 付ける」の道すじ（2026-12-04 実店舗の声：作る・売る・付与する場所がバラバラで分かりにくい）。
// 画面は今のまま（作る＝チケット・回数券／月額プラン、売る＝お店のページ・レジ・請求、付ける＝購入の記録・カルテ・入会手続き）で、
// 関係する画面の上に同じ道すじを出し、前後の画面へそのまま移れるようにする。
import { goToTab } from './consultant-api';

const STEPS = [
  { title: '作る', desc: '何回分をいくらで売るか・毎月いくらかを決める', links: [['回数券を作る', 'packages', 'tk-list'], ['月額プランを作る', 'membership-plans']] },
  { title: '売る', desc: 'お客様が買う場所。カード払いはお店のページから、店頭ではレジで', links: [['レジで売る', 'pos'], ['支払いリンクを送る', 'invoices'], ['お店のページで売る設定', 'packages', 'pkg-not-ready']] },
  { title: '付ける', desc: '店頭で売った回数券・前のサービスの残りをお客様に付ける', links: [['購入を記録する', 'packages', 'pkg-assign-user'], ['お客様のカルテから付ける', 'customers'], ['入会手続き（月額）', 'memberships']] },
];

const CSS = `
.pf { border: 1px solid rgba(26,20,16,.12); border-radius: 14px; background: #fff; padding: 14px 16px; margin-bottom: 16px; color: #1a1410; }
.pf h3 { margin: 0 0 10px; font-size: 13.5px; }
.pf ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); }
.pf li { border: 1px solid rgba(26,20,16,.1); border-radius: 10px; padding: 10px 12px; display: grid; gap: 6px; align-content: start; }
.pf li.is-here { border-color: #c9a84c; background: #fffbeb; }
.pf b { font-size: 13px; }
.pf p { margin: 0; font-size: 12px; line-height: 1.6; color: rgba(26,20,16,.65); }
.pf-links { display: flex; gap: 6px; flex-wrap: wrap; }
.pf-links button { border: 1px solid rgba(26,20,16,.2); background: #fff; border-radius: 99px; padding: 5px 11px; min-height: 32px; font-size: 12px; font-weight: 700; cursor: pointer; color: #1a1410; }
.pf-links button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
`;

export default function PassFlow({ here }) {
  const open = (tab, anchor) => {
    goToTab(tab);
    if (anchor) setTimeout(() => document.getElementById(anchor)?.closest('.card, .form-field, p')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
  };
  return (
    <section className="pf" aria-label="回数券・月額プランの流れ">
      <style>{CSS}</style>
      <h3>回数券・月額プランは「作る → 売る → 付ける」の順です</h3>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s.title} className={here === i ? 'is-here' : ''}>
            <b>{i + 1}. {s.title}{here === i ? '（この画面）' : ''}</b>
            <p>{s.desc}</p>
            <div className="pf-links">{s.links.map(([label, tab, anchor]) => <button key={label} type="button" onClick={() => open(tab, anchor)}>{label}</button>)}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
