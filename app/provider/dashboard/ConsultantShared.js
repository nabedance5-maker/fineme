'use client';
// AIコンサルの右下ウィジェットと専用タブで共有する、データ取得・操作・タスク表示。
import { useCallback, useEffect, useRef, useState } from 'react';
import { CHANGED_EVENT, consultantApi as api, goToTab, notifyChanged, runDashboardAction } from './consultant-api';

// 同じ画面に2つのコンポーネントがあっても、見立ての作り直しは同時に1回だけにする
let planInFlight = null;
function requestPlan(force) {
  const start = () => {
    const p = api('/plan', { method: 'POST', body: JSON.stringify({ force: !!force }) }).finally(() => { if (planInFlight === p) planInFlight = null; });
    planInFlight = p;
    return p;
  };
  if (!planInFlight) return start();
  // 強制の作り直しは、進行中の分が古いゴールで作られている可能性があるので、終わるのを待ってもう一度作る
  return force ? planInFlight.catch(() => {}).then(start) : planInFlight;
}

export function useConsultant() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [planning, setPlanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chatLog, setChatLog] = useState([]);
  const autoTried = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api('');
      setData(d);
      setChatLog(prev => (prev.length ? prev : d.messages || []));
      setError('');
      return d;
    } catch (e) { setError(e.message); return null; }
  }, []);

  const replan = useCallback(async force => {
    setPlanning(true);
    try {
      await requestPlan(force);
    } catch (e) { setError(e.message); }
    await load();
    notifyChanged();
    setPlanning(false);
  }, [load]);

  useEffect(() => {
    // ダッシュボード本体の認証・トークン更新が済んでから取得する
    const t = setTimeout(async () => {
      const d = await load();
      if (d && d.enabled !== false && d.stale && !d.needsGoal && !autoTried.current) {
        autoTried.current = true;
        replan(false);
      }
    }, 1500);
    const onChanged = () => load();
    window.addEventListener(CHANGED_EVENT, onChanged);
    return () => { clearTimeout(t); window.removeEventListener(CHANGED_EVENT, onChanged); };
  }, [load, replan]);

  const run = useCallback(async fn => {
    setBusy(true);
    try { await fn(); setError(''); } catch (e) { setError(e.message); }
    setBusy(false);
  }, []);

  const setTaskStatus = (id, status) => run(async () => {
    await api('/tasks', { method: 'PATCH', body: JSON.stringify({ id, status }) });
    await load();
    notifyChanged();
  });

  const addTask = (title, cadence) => run(async () => {
    await api('/tasks', { method: 'POST', body: JSON.stringify({ title, cadence }) });
    await load();
    notifyChanged();
  });

  const saveGoal = async note => {
    setBusy(true);
    try {
      await api('/goals', { method: 'PUT', body: JSON.stringify({ note }) });
      setError('');
      await load();
      notifyChanged();
    } catch (e) { setError(e.message); setBusy(false); return; }
    setBusy(false);
    replan(true);
  };

  const sendChat = async text => {
    const msg = String(text || '').trim();
    if (!msg || busy) return;
    setChatLog(prev => [...prev, { role: 'user', content: msg }]);
    setBusy(true);
    try {
      const res = await api('/chat', { method: 'POST', body: JSON.stringify({ message: msg }) });
      setChatLog(prev => [...prev, { role: 'assistant', content: res.reply, proposals: res.proposals || [] }]);
      if (res.changed) {
        await load();
        notifyChanged();
        if (res.goalChanged) replan(true);
      }
    } catch (e) {
      setChatLog(prev => [...prev, { role: 'assistant', content: `うまく返答できませんでした（${e.message}）。もう一度お試しください。` }]);
    }
    setBusy(false);
  };

  return { data, error, setError, planning, busy, chatLog, load, replan, run, setTaskStatus, addTask, saveGoal, sendChat };
}

const BUCKETS = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '今週' },
  { key: 'month', label: '今月' },
  { key: 'missed', label: '期間を過ぎたもの' },
];
const CADENCE_JA = { daily: '毎日', weekly: '毎週', monthly: '毎月', once: '' };

export function groupTasks(tasks) {
  return BUCKETS.map(b => ({ ...b, items: tasks.filter(t => t.bucket === b.key) })).filter(g => g.items.length);
}

export function TaskList({ tasks, tabLabels, busy, onStatus, compact }) {
  const groups = groupTasks(tasks);
  if (!groups.length) return <p className="cc-muted">いまのタスクはありません。</p>;
  return (
    <div className="cc-groups">
      {groups.map(g => (
        <div key={g.key} className="cc-group">
          <div className="cc-group-label">{g.label}<span>{g.items.length}</span></div>
          <ul className="cc-tasks">
            {g.items.map(t => (
              <li key={t.id} className="cc-task">
                <input type="checkbox" className="cc-check" disabled={busy} checked={false} onChange={() => onStatus(t.id, 'done')} aria-label={`${t.title} を完了にする`} />
                <div className="cc-task-main">
                  <div className="cc-task-title">{t.title}{CADENCE_JA[t.cadence] && <span className="cc-chip">{CADENCE_JA[t.cadence]}</span>}</div>
                  {!compact && t.why && <div className="cc-task-why">{t.why}</div>}
                  <div className="cc-task-actions">
                    {t.tab && tabLabels?.[t.tab] && <button type="button" className="cc-link" onClick={() => goToTab(t.tab)}>{tabLabels[t.tab]}を開く</button>}
                    <button type="button" className="cc-link cc-link-quiet" disabled={busy} onClick={() => onStatus(t.id, 'skipped')}>見送る</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// AIが用意した声かけを、その段階のお客様全員へ送るカード（送るのは店舗が押した時だけ）
export function OutreachCard({ stage, label, body: initialBody, onSent }) {
  const [body, setBody] = useState(initialBody || '');
  const [channel, setChannel] = useState('line_then_email');
  const [when, setWhen] = useState('');
  const [info, setInfo] = useState(null);
  const [state, setState] = useState('idle');
  const [msg, setMsg] = useState('');

  useEffect(() => { setBody(initialBody || ''); }, [initialBody]);
  useEffect(() => {
    let alive = true;
    api('/send', { method: 'POST', body: JSON.stringify({ stage, preview: true }) })
      .then(d => { if (alive) setInfo(d); }).catch(e => { if (alive) setMsg(e.message); });
    return () => { alive = false; };
  }, [stage]);

  async function send() {
    if (!info?.count || !body.trim()) return;
    const target = when ? `${when.replace('T', ' ')}に` : '今すぐ';
    if (!window.confirm(`「${label}」の${info.count}人に、${target}送ります。よろしいですか？`)) return;
    setState('sending'); setMsg('');
    try {
      const r = await api('/send', { method: 'POST', body: JSON.stringify({ stage, body_text: body, channel, scheduled_at: when ? new Date(when).toISOString() : null }) });
      setState('done');
      setMsg(r.scheduled ? `${r.count}人に送る予約をしました。` : `送りました（LINE ${r.line_sent}人・メール ${r.email_sent}人${r.skipped ? `・届け先が無い ${r.skipped}人` : ''}）。その後に予約が入ったかは、AIコンサルが数えて次の提案に使います。`);
      notifyChanged();
      onSent?.(r);
    } catch (e) { setState('idle'); setMsg(e.message); }
  }

  if (state === 'done') return <div className="cc-send is-done"><p className="cc-send-msg">{msg}</p></div>;
  return (
    <div className="cc-send">
      <div className="cc-send-head">
        <strong>「{label}」の方へ送る</strong>
        <span>{info ? `${info.count}人${info.excluded ? `（${info.cooldownDays}日以内に送った${info.excluded}人は除く）` : ''}` : '人数を確かめています…'}</span>
      </div>
      <textarea className="cc-send-body" rows={4} maxLength={4000} value={body} onChange={e => setBody(e.target.value)} aria-label="送る文面" />
      <p className="cc-muted">{'{name}'}はお客様ごとのお名前に置き換わります。文面は自由に直せます。</p>
      <div className="cc-send-row">
        <select value={channel} onChange={e => setChannel(e.target.value)} aria-label="送り方">
          <option value="line_then_email">LINE（届かない方はメール）</option>
          <option value="line">LINEだけ</option>
          <option value="email">メールだけ</option>
        </select>
        <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="送る日時（空なら今すぐ）" />
      </div>
      <div className="cc-send-row">
        <button type="button" className="cc-send-btn" disabled={state === 'sending' || !info?.count || !body.trim()} onClick={send}>
          {state === 'sending' ? '送っています…' : when ? `${info?.count || 0}人に送る予約をする` : `${info?.count || 0}人に送る`}
        </button>
        {when && <button type="button" className="cc-link cc-link-quiet" onClick={() => setWhen('')}>今すぐにする</button>}
      </div>
      {msg && <p className="cc-send-msg">{msg}</p>}
    </div>
  );
}

// AIコンサルが会話の中で用意した作業のカード（2026-11-12 渡邉要望：相談役だけでなく、管理画面の作業を代わりにやる）。
// 変える作業は「実行」を押した時だけ動く。お客様を探す結果は、名前を押すと顧客情報が開く
export function ProposalCard({ p }) {
  if (!p) return null;
  if (!p.kind || p.kind === 'outreach') return <OutreachCard stage={p.stage} label={p.label} body={p.body} />;
  if (p.kind === 'find') return <FindCard p={p} />;
  if (p.kind === 'api') return <ApiCard p={p} />;
  if (p.kind === 'notice') return <div className="cc-send is-done"><div className="cc-send-head"><strong>{p.title}</strong></div><p className="cc-send-msg">{p.text}</p></div>;
  if (p.kind === 'nav') return (
    <div className="cc-send-row" style={{ marginTop: '6px' }}>
      <button type="button" className="cc-link" onClick={() => goToTab(p.tab)}>{p.path || p.label}を開く</button>
    </div>
  );
  return <ActCard p={p} />;
}

// 予約を入れる・日時を変える・回数券を付ける・設定を変える など（候補が複数なら選んでもらう）
// 選択肢のお客様名を押したら、メンバー詳細のポップアップを開く（閉じたらチャットに戻る）
function openCustomer(c) {
  if (!c) return;
  if (window.openCustomerModal) window.openCustomerModal(c.manual_id || c.user_id, c.manual_id ? 'manual' : 'member', c.name);
  else goToTab('customers');
}
const AFTER_LABEL = { calendar: '予約＞予約カレンダーを開く', customers: '顧客＞メンバーを開く', 'visit-settings': '顧客＞来店設定を開く' };
function ApiCard({ p }) {
  const opts = p.options || [];
  const [pick, setPick] = useState(opts.length === 1 ? 0 : opts.findIndex(o => o.preselect));
  const [state, setState] = useState('idle');
  const [msg, setMsg] = useState('');
  async function go() {
    const o = opts[pick];
    if (!o) { setMsg('どれにするか選んでください'); return; }
    if (!window.confirm(`${p.title}${o.label ? `（${o.label}）` : ''}。よろしいですか？`)) return;
    setState('running'); setMsg('');
    try {
      await runDashboardAction(p.method, o.path || p.path, o.body);
      setState('done'); setMsg('できました。');
      notifyChanged();
      if (p.after === 'calendar') window.__calReloadWeek?.();
    } catch (e) { setState('idle'); setMsg(e.message); }
  }
  return (
    <div className={`cc-send${state === 'done' ? ' is-done' : ''}`}>
      <div className="cc-send-head"><strong>{p.title}</strong></div>
      {(p.lines || []).length > 0 && <ul className="cc-results">{p.lines.map(([k, v], i) => <li key={i}><span>{k}</span><span>{v}</span></li>)}</ul>}
      {opts.length > 1 && state !== 'done' && (
        <div className="cc-send-row" role="radiogroup" aria-label="対象を選ぶ" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          {opts.map((o, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '13px' }}>
              <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="radio" name={`cc-pick-${p.title}`} checked={pick === i} onChange={() => setPick(i)} style={{ width: 'auto' }} aria-label={o.label} />
                {o.customer ? (
                  <button type="button" className="cc-link" style={{ fontSize: '13px' }} onClick={() => openCustomer(o.customer)}>{o.label}</button>
                ) : o.label}
                {o.preselect && <span className="cc-chip">すでに持っている方</span>}
              </span>
              {o.detail && <span className="cc-muted" style={{ paddingLeft: '24px' }}>{o.detail}</span>}
            </div>
          ))}
          <p className="cc-muted">名前を押すと、その方の会員情報が開きます。</p>
        </div>
      )}
      {opts.length === 1 && opts[0].label && (
        <p className="cc-muted">対象：{opts[0].customer ? (
          <button type="button" className="cc-link" onClick={() => openCustomer(opts[0].customer)}>{opts[0].label}</button>
        ) : opts[0].label}{opts[0].detail ? `（${opts[0].detail}）` : ''}</p>
      )}
      {state !== 'done' ? (
        <div className="cc-send-row"><button type="button" className="cc-send-btn" disabled={state === 'running'} onClick={go}>{state === 'running' ? '実行しています…' : p.button || '実行する'}</button></div>
      ) : (
        AFTER_LABEL[p.after] && <div className="cc-send-row"><button type="button" className="cc-link" onClick={() => goToTab(p.after)}>{AFTER_LABEL[p.after]}</button></div>
      )}
      {msg && <p className="cc-send-msg">{msg}</p>}
    </div>
  );
}

function FindCard({ p }) {
  return (
    <div className="cc-send">
      <div className="cc-send-head"><strong>{p.label}</strong><span>{p.total}人{p.total > p.people.length ? `（先頭の${p.people.length}人）` : ''}</span></div>
      {p.people.length ? (
        <ul className="cc-results">
          {p.people.map(c => (
            <li key={c.user_id}>
              <button type="button" className="cc-link" onClick={() => (window.openCustomerModal ? window.openCustomerModal(c.user_id, 'member', c.name) : goToTab('customers'))}>{c.name}</button>
              <span>顧客情報を開く</span>
            </li>
          ))}
        </ul>
      ) : <p className="cc-muted">該当するお客様はいません。</p>}
      <div className="cc-send-row"><button type="button" className="cc-link" onClick={() => goToTab('customers')}>メンバーの画面を開く</button></div>
    </div>
  );
}

function ActCard({ p }) {
  const [state, setState] = useState('idle');
  const [msg, setMsg] = useState('');
  const [warn, setWarn] = useState([]);
  const isShift = p.kind === 'shift';
  const title = isShift ? `${p.from}〜${p.to}のシフトを自動で作る` : `${p.date}の予約${p.count}件を来店済みにする`;
  const note = isShift
    ? '確定していない日だけ作ります。作った後、シフトの画面で確かめてから確定してください。'
    : '確定済みで時間が始まった予約だけが対象です。お礼の連絡・チケットの消化は、いつもの来店確認と同じように行われます。';
  async function go() {
    if (!window.confirm(`${title}。よろしいですか？`)) return;
    setState('running'); setMsg('');
    try {
      const r = await api('/act', { method: 'POST', body: JSON.stringify(isShift ? { kind: 'shift', from: p.from, to: p.to } : { kind: 'visit', date: p.date }) });
      setState('done'); setMsg(r.message || '終わりました'); setWarn(r.warnings || []);
      notifyChanged();
      if (isShift) window.dispatchEvent(new Event('shift:changed'));
      else window.__calReloadWeek?.();
    } catch (e) { setState('idle'); setMsg(e.message); }
  }
  if (!isShift && !p.count) return <div className="cc-send is-done"><p className="cc-send-msg">{p.date}は、来店済みにできる予約がありません。</p></div>;
  return (
    <div className={`cc-send${state === 'done' ? ' is-done' : ''}`}>
      <div className="cc-send-head"><strong>{title}</strong>{isShift && <span>{p.days}日</span>}</div>
      {!isShift && p.people?.length > 0 && (
        <ul className="cc-results">{p.people.map(c => <li key={c.id}><span>{c.time}</span><span>{c.name}</span></li>)}</ul>
      )}
      {state !== 'done' && <p className="cc-muted">{note}</p>}
      {state !== 'done' ? (
        <div className="cc-send-row">
          <button type="button" className="cc-send-btn" disabled={state === 'running'} onClick={go}>{state === 'running' ? '実行しています…' : isShift ? 'シフトを作る' : '来店済みにする'}</button>
        </div>
      ) : (
        <div className="cc-send-row"><button type="button" className="cc-link" onClick={() => goToTab(isShift ? 'shift' : 'calendar')}>{isShift ? 'シフトの画面を開く' : '予約カレンダーを開く'}</button></div>
      )}
      {msg && <p className="cc-send-msg">{msg}</p>}
      {warn.length > 0 && <ul className="cc-results">{warn.map((w, i) => <li key={i}><span>{w}</span></li>)}</ul>}
    </div>
  );
}

// 送った声かけと、その後に予約が入った人数
export function OutreachResults({ list }) {
  if (!list?.length) return null;
  const fmt = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
  return (
    <ul className="cc-results">
      {list.slice(0, 6).map(o => (
        <li key={o.id}>
          <span>{o.when ? fmt(o.when) : ''} {o.label}</span>
          <span>{o.status === 'scheduled' ? `${o.planned}人に送る予定` : o.status === 'sent' ? `${o.delivered}人に届いた / 予約 ${o.booked}人` : '送れませんでした'}</span>
        </li>
      ))}
    </ul>
  );
}

export const SHARED_CSS = `
  .cc-send { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid rgba(26,20,16,0.16); border-radius: 10px; background: #fff; margin-top: 6px; }
  .cc-send-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 13px; color: #1a1410; }
  .cc-send-head span { color: rgba(26,20,16,0.6); font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .cc-send-body { width: 100%; box-sizing: border-box; font: inherit; font-size: 13.5px; line-height: 1.7; padding: 8px 10px; border: 1px solid rgba(26,20,16,0.2); border-radius: 8px; resize: vertical; }
  .cc-send-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cc-send-row select, .cc-send-row input { font: inherit; font-size: 13px; padding: 7px 8px; border: 1px solid rgba(26,20,16,0.2); border-radius: 8px; background: #fff; min-height: 36px; }
  .cc-send-btn { font: inherit; font-size: 13.5px; font-weight: 700; padding: 9px 16px; border-radius: 8px; border: none; background: #1a1410; color: #fff; cursor: pointer; min-height: 40px; }
  .cc-send-btn:disabled { opacity: .45; cursor: default; }
  .cc-send-msg { margin: 0; font-size: 12.5px; line-height: 1.7; color: #1a1410; }
  .cc-send.is-done { background: rgba(26,20,16,0.03); }
  .cc-results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .cc-results li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; font-size: 12.5px; padding: 7px 10px; border-radius: 8px; background: rgba(26,20,16,0.04); font-variant-numeric: tabular-nums; }
  .cc-muted { margin: 0; color: rgba(26,20,16,0.55); font-size: 12.5px; line-height: 1.7; }
  .cc-groups { display: flex; flex-direction: column; gap: 14px; }
  .cc-group-label { display: flex; align-items: baseline; gap: 6px; font-size: 12px; font-weight: 700; letter-spacing: .04em; color: rgba(26,20,16,0.62); margin-bottom: 6px; }
  .cc-group-label span { font-variant-numeric: tabular-nums; font-weight: 600; color: rgba(26,20,16,0.4); }
  .cc-tasks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .cc-task { display: flex; gap: 10px; align-items: flex-start; padding: 9px 11px; border: 1px solid rgba(26,20,16,0.12); border-radius: 10px; background: #fff; }
  .cc-check { width: 18px; height: 18px; margin: 2px 0 0; flex-shrink: 0; cursor: pointer; }
  .cc-task-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .cc-task-title { font-weight: 700; font-size: 13.5px; line-height: 1.55; color: #1a1410; }
  .cc-task-why { font-size: 12.5px; line-height: 1.6; color: rgba(26,20,16,0.66); }
  .cc-chip { margin-left: 8px; font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 99px; background: rgba(26,20,16,0.07); color: rgba(26,20,16,0.7); vertical-align: 1px; }
  .cc-task-actions { display: flex; gap: 14px; }
  .cc-link { background: none; border: none; padding: 0; color: #1d4ed8; font-size: 12.5px; font-weight: 700; cursor: pointer; text-align: left; }
  .cc-link-quiet { color: rgba(26,20,16,0.5); font-weight: 600; }
  .cc-link:disabled { opacity: .5; cursor: default; }
  .cc-check:focus-visible, .cc-link:focus-visible { outline: 2px solid #1d4ed8; outline-offset: 2px; }
`;
