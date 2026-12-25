'use client';
// 分析タブ（2026-12-25 渡邉指示でMVP実装）。今日の行動リスト→KPI→ファネルの順。
// 数字の展示場にしない：行動リストからその場で声かけ（既存の個別声かけAPI）へつなぐ。
import { useCallback, useEffect, useRef, useState } from 'react';
import { goToTab } from './consultant-api';

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}

const SNOOZE_KEY = 'fineme-analytics-snooze';
function loadSnooze() {
  try { return JSON.parse(localStorage.getItem(SNOOZE_KEY) || '{}'); } catch { return {}; }
}

const CSS = `
.an { display: flex; flex-direction: column; gap: 16px; color: #1a1410; }
.an-card { background: #fff; border: 1px solid rgba(26,20,16,.1); border-radius: 14px; padding: 16px 18px; }
.an-h { margin: 0 0 4px; font-size: 16px; font-weight: 800; }
.an-sub { margin: 0 0 12px; font-size: 12.5px; line-height: 1.7; color: rgba(26,20,16,.62); }
.an-row { display: grid; grid-template-columns: 1fr auto; gap: 8px 14px; padding: 12px 0; border-top: 1px solid rgba(26,20,16,.07); align-items: start; }
.an-row:first-of-type { border-top: 0; }
.an-name { font-weight: 800; font-size: 14.5px; }
.an-meta { font-size: 12px; color: rgba(26,20,16,.6); margin-top: 2px; line-height: 1.6; }
.an-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.an-tag { font-size: 11.5px; font-weight: 700; border-radius: 999px; padding: 3px 10px; background: rgba(201,168,76,.16); color: #7a5c14; }
.an-tag.pkg { background: rgba(239,68,68,.1); color: #b91c1c; }
.an-tag.done { background: rgba(26,20,16,.06); color: rgba(26,20,16,.55); }
.an-acts { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.an-btn { border: 0; border-radius: 999px; padding: 8px 14px; font-weight: 800; font-size: 12.5px; cursor: pointer; color: #fff; background: #2f4f8f; min-height: 36px; }
.an-btn:disabled { opacity: .5; cursor: default; }
.an-ghost { border: 1px solid rgba(26,20,16,.16); background: #fff; color: #1a1410; border-radius: 999px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; min-height: 36px; }
.an-kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
@media (min-width: 900px) { .an-kpis { grid-template-columns: repeat(4, 1fr); } }
.an-kpi { background: #fff; border: 1px solid rgba(26,20,16,.1); border-radius: 14px; padding: 14px 16px; }
.an-kpi-label { font-size: 12px; font-weight: 800; letter-spacing: .04em; color: rgba(26,20,16,.6); }
.an-kpi-rate { font-size: 30px; font-weight: 800; line-height: 1.25; }
.an-kpi-rate small { font-size: 14px; font-weight: 700; }
.an-kpi-n { font-size: 12px; color: rgba(26,20,16,.62); line-height: 1.6; }
.an-kpi-def { font-size: 11px; color: rgba(26,20,16,.48); line-height: 1.6; margin-top: 6px; }
.an-funnel-row { display: grid; grid-template-columns: 64px 1fr 150px; gap: 10px; align-items: center; padding: 6px 0; font-size: 13px; }
.an-bar { height: 18px; border-radius: 6px; background: rgba(47,79,143,.12); overflow: hidden; }
.an-bar i { display: block; height: 100%; background: #2f4f8f; border-radius: 6px; }
.an-note { font-size: 12px; line-height: 1.7; color: rgba(26,20,16,.6); }
.an-compose { grid-column: 1 / -1; background: rgba(47,79,143,.05); border-radius: 12px; padding: 12px; }
.an-compose textarea { width: 100%; box-sizing: border-box; border: 1px solid rgba(26,20,16,.18); border-radius: 10px; padding: 10px; font-size: 13.5px; line-height: 1.7; min-height: 84px; font-family: inherit; }
.an-err { color: #b91c1c; font-size: 12.5px; margin-top: 6px; }
.an-ok { color: #166534; font-size: 12.5px; margin-top: 6px; font-weight: 700; }
@media (max-width: 640px) { .an-row { grid-template-columns: 1fr; } .an-acts { justify-content: flex-start; } .an-funnel-row { grid-template-columns: 52px 1fr 110px; } }
`;

function defaultMessage(a) {
  const first = String(a.name || '').split(/[\s　]/)[0];
  return `${first}さん、こんにちは。\n前回のご来店から少し間が空いていたので、ご様子が気になってご連絡しました。\nまたお会いできるのを楽しみにしています。ご都合のよい日があれば、こちらからご予約いただけます。`;
}

export default function AnalyticsPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [snooze, setSnooze] = useState({});
  const [composeKey, setComposeKey] = useState(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentKeys, setSentKeys] = useState({});
  const [sendError, setSendError] = useState(null);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    const t = getToken();
    if (!t) return;
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/provider/analytics', { headers: { Authorization: `Bearer ${t}` } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || '読み込みに失敗しました');
      setData(body);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, []);

  useEffect(() => {
    setSnooze(loadSnooze());
    // タブを開いた時に初めて読み込む（ダッシュボード表示のたびに集計しない）
    const pane = document.getElementById('tab-analytics');
    if (!pane) { load(); return; }
    const check = () => {
      if (pane.classList.contains('active') && !loadedRef.current) { loadedRef.current = true; load(); }
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(pane, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [load]);

  const snoozeAction = key => {
    const next = { ...snooze, [key]: Date.now() + 14 * 86400000 };
    setSnooze(next);
    try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(next)); } catch {}
  };

  const sendNudge = async a => {
    const t = getToken();
    if (!t || !a.user_id) return;
    setSending(true); setSendError(null);
    try {
      const res = await fetch(`/api/provider/customers/${a.user_id}/nudge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
        body: JSON.stringify({ message: message.trim(), with_booking_button: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || '送信に失敗しました');
      setSentKeys(s => ({ ...s, [a.key]: true }));
      setComposeKey(null);
    } catch (e) { setSendError(e.message); }
    setSending(false);
  };

  if (loading && !data) return <div className="an"><style>{CSS}</style><p className="an-note">集計しています…</p></div>;
  if (error) return (
    <div className="an"><style>{CSS}</style>
      <div className="an-card"><p className="an-err" style={{ margin: 0 }}>{error}</p>
      <button type="button" className="an-ghost" style={{ marginTop: 10 }} onClick={load}>もう一度読み込む</button></div>
    </div>
  );
  if (!data) return <div className="an"><style>{CSS}</style><p className="an-note">読み込み中…</p></div>;

  const now = Date.now();
  const actions = (data.actions || []).filter(a => !(snooze[a.key] > now));
  const funnelMax = Math.max(1, ...(data.funnel || []).map(f => f.reached));

  return (
    <div className="an">
      <style>{CSS}</style>

      <section className="an-card">
        <h2 className="an-h">今日の行動リスト</h2>
        <p className="an-sub">
          声をかけるべき方を優先順位順に最大10人まで出しています（対象は全部で{data.actionTotal}人）。
          次回予約が入っている方は除いています。
        </p>
        {actions.length === 0 && <p className="an-note">今すぐ声をかけるべき方はいません。周期を過ぎた方が出てきたら、ここに表示されます。</p>}
        {actions.map(a => (
          <div className="an-row" key={a.key}>
            <div>
              <span className="an-name">{a.name}</span>
              <div className="an-meta">
                最終来店 {a.lastVisit}（{a.daysSince}日前）・来店{a.visitCount}回{a.staffName ? `・担当 ${a.staffName}` : ''}
              </div>
              <div className="an-tags">
                {a.reasons.map((r, i) => <span key={i} className={`an-tag${r.kind === 'package' ? ' pkg' : ''}`}>{r.text}</span>)}
                {a.nudgedRecently && <span className="an-tag done">直近14日に声かけ済み</span>}
                {sentKeys[a.key] && <span className="an-tag done">声かけ送信済み</span>}
              </div>
            </div>
            <div className="an-acts">
              {a.user_id && !sentKeys[a.key] && (
                <button type="button" className="an-btn" onClick={() => { setComposeKey(composeKey === a.key ? null : a.key); setMessage(defaultMessage(a)); setSendError(null); }}>
                  声かけを送る
                </button>
              )}
              <button type="button" className="an-ghost" onClick={() => goToTab('customers')}>メンバーで見る</button>
              <button type="button" className="an-ghost" onClick={() => snoozeAction(a.key)}>今回は見送る</button>
            </div>
            {composeKey === a.key && (
              <div className="an-compose">
                <textarea value={message} onChange={e => setMessage(e.target.value)} aria-label="声かけメッセージ" />
                <p className="an-note" style={{ margin: '6px 0' }}>予約ボタン付きでLINEに送ります。文面は自由に書き換えられます。</p>
                {sendError && <p className="an-err">{sendError}</p>}
                <div className="an-acts" style={{ justifyContent: 'flex-start' }}>
                  <button type="button" className="an-btn" disabled={sending || !message.trim()} onClick={() => sendNudge(a)}>
                    {sending ? '送信中…' : 'この文面で送る'}
                  </button>
                  <button type="button" className="an-ghost" onClick={() => setComposeKey(null)}>やめる</button>
                </div>
              </div>
            )}
          </div>
        ))}
        <p className="an-note" style={{ marginTop: 10 }}>
          「今回は見送る」を押した方は14日間このリストから外れます（この端末での表示だけに効きます）。
          {!actions.some(a => a.user_id) && actions.length > 0 ? ' LINE連携が無い方には声かけボタンが出ません。' : ''}
        </p>
      </section>

      <section>
        <h2 className="an-h" style={{ marginBottom: 10 }}>リピートの健康診断</h2>
        <div className="an-kpis">
          {(data.kpis || []).map(k => (
            <div className="an-kpi" key={k.key}>
              <div className="an-kpi-label">{k.label}</div>
              {k.n === 0
                ? <div className="an-kpi-rate" style={{ fontSize: 16, padding: '8px 0' }}>まだ判定できません</div>
                : <div className="an-kpi-rate" style={k.small ? { color: 'rgba(26,20,16,.45)' } : undefined}>{k.rate}<small>%</small></div>}
              <div className="an-kpi-n">
                {k.n > 0 && <>{k.n}人中{k.hit}人{k.small ? '（人数が少ないため参考値）' : ''}</>}
                {k.diff != null && <><br />前期間より{k.diff >= 0 ? '+' : ''}{k.diff}ポイント</>}
              </div>
              <div className="an-kpi-def">{k.def}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="an-card">
        <h2 className="an-h">新規から常連への転換</h2>
        <p className="an-sub">何回目で離れているかが見えます。転換率は、判定できる期間が過ぎた方だけで計算しています。</p>
        {(data.funnel || []).map(f => (
          <div className="an-funnel-row" key={f.stage}>
            <span>{f.stage}回目</span>
            <div className="an-bar"><i style={{ width: `${Math.round((f.reached / funnelMax) * 100)}%` }} /></div>
            <span>{f.reached}人{f.conv && f.conv.rate != null ? `（転換 ${f.conv.rate}%）` : ''}</span>
          </div>
        ))}
        {data.funnelNote && <p className="an-note" style={{ marginTop: 8 }}>{data.funnelNote}</p>}
      </section>

      <p className="an-note">
        来店履歴のある{data.customerCount}人で集計しています（来店済み予約とカルテ記録、同じ日は1来店）。
        推奨周期は{data.cycleDays}日、休眠判定は{data.noVisitDays}日で計算しています（顧客＞来店設定で変更できます）。
        {data.noHistory > 0 && ` 来店履歴が無く判定できない方が${data.noHistory}人いるため、分母から外しています。`}
        {data.reviewPackageCount > 0 && ` 推測・要確認の回数券${data.reviewPackageCount}件は、確定していないため期限の行動リストから外しています。`}
        売上の推移は売上タブでご覧ください。
      </p>
      <div>
        <button type="button" className="an-ghost" onClick={load} disabled={loading}>{loading ? '集計中…' : '最新の数字に更新'}</button>
      </div>
    </div>
  );
}
