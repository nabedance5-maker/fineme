'use client';
// あなたのお店への提案（2026-11-30 初回利用評価 A-3）。今日の業務の一番上に1件だけ、理由を一言添えて出す。
// 押すと初期設定ウィザードのその手順（無ければ設定画面）が開く。設定は勝手に変えない。
// 「あとで」は2週間出さない・「今はやらない」は二度と出さない（/api/provider/suggestions）。
// 右下のAIコンサルの吹き出しも同じ提案を使う（window.__finemeSuggest）。
import { useCallback, useEffect, useState } from 'react';
import { consultantApi, goToTab } from './consultant-api';
import { OPEN_WIZARD_EVENT } from './SetupWizard';

export const SUGGEST_STATE_EVENT = 'pd-suggest-state';

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}
async function api(method, body) {
  const t = getToken();
  if (!t) return null;
  const res = await fetch('/api/provider/suggestions', {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}

// 右下のAIコンサルの吹き出しなど、ほかの場所から提案を開く
export function openSuggestion(s) {
  if (!s) return;
  if (s.wizard) window.dispatchEvent(new CustomEvent(OPEN_WIZARD_EVENT, { detail: { key: s.wizard, tab: s.tab } }));
  else if (s.tab) goToTab(s.tab);
}

const CSS = `
.ss { display: grid; grid-template-columns: 1fr auto; gap: 10px 16px; align-items: center; background: #fff; border: 1px solid rgba(47,79,143,.28); border-radius: 14px; padding: 14px 16px; color: #1a1410; }
.ss-k { font-size: 11px; font-weight: 800; letter-spacing: .08em; color: #2f4f8f; display: block; margin-bottom: 4px; }
.ss-t { margin: 0; font-size: 13.5px; line-height: 1.7; }
.ss-acts { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; align-items: center; }
.ss-go { border: 0; border-radius: 999px; padding: 8px 16px; font-weight: 800; font-size: 13px; cursor: pointer; color: #fff; background: #2f4f8f; min-height: 38px; }
.ss-later { border: 1px solid rgba(26,20,16,.16); background: #fff; border-radius: 999px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; color: #1a1410; min-height: 38px; }
.ss-no { border: 0; background: none; color: rgba(26,20,16,.55); font-size: 12px; cursor: pointer; padding: 8px 4px; min-height: 38px; text-decoration: underline; text-underline-offset: 3px; }
.ss button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
@media (max-width: 640px) { .ss { grid-template-columns: 1fr; } .ss-acts { justify-content: flex-start; } }
`;

export default function StoreSuggestion() {
  const [s, setS] = useState(null);
  const [task, setTask] = useState(null); // ルールの提案が無い時の、AIコンサルの「今日やること」1件（2026-11-30 再評価）
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await api('GET');
    const next = d?.suggestion || null;
    setS(next);
    try { window.__finemeSuggest = next; window.dispatchEvent(new Event(SUGGEST_STATE_EVENT)); } catch {}
    // 今日の業務にも毎日1件出す（2026-11-30 再評価：提案がAIコンサルの中にしか無く、毎日開く今日の業務に出ていなかった）。
    // ルールの提案が無い時は、AIコンサルの「今日やること」から、今日・期限切れのものを優先して1件
    if (!next) {
      try {
        const d = await consultantApi('');
        const open = (d?.enabled === false ? [] : d?.tasks || []).filter(t => t.status === 'open');
        setTask(open.find(t => t.bucket === 'today' || t.bucket === 'missed') || open[0] || (d && d.enabled !== false ? { empty: true } : null));
      } catch { setTask(null); }
    } else setTask(null);
  }, []);

  useEffect(() => {
    load();
    // 設定画面から戻ってきた時（初期設定の帯の更新と同じ合図）にも見直す
    const onRefresh = () => load();
    window.addEventListener('pd-setup-refresh', onRefresh);
    return () => window.removeEventListener('pd-setup-refresh', onRefresh);
  }, [load]);

  async function act(action) {
    if (!s) return;
    setBusy(true);
    await api('POST', { key: s.key, action });
    setBusy(false);
    load();
  }

  if (!s && task) {
    return (
      <section className="ss" id="store-suggest" aria-labelledby="ss-k">
        <style>{CSS}</style>
        <div>
          <span className="ss-k" id="ss-k">AIコンサルの今日やること</span>
          <p className="ss-t">{task.empty ? 'お店のゴールと実データから、今日やることをAIコンサルが考えます。' : task.title}</p>
        </div>
        <div className="ss-acts">
          {!task.empty && task.tab && task.tab !== 'consultant' && <button type="button" className="ss-go" onClick={() => goToTab(task.tab)}>その画面を開く</button>}
          <button type="button" className={task.empty || !task.tab || task.tab === 'consultant' ? 'ss-go' : 'ss-later'} onClick={() => goToTab('consultant')}>AIコンサルを開く</button>
        </div>
      </section>
    );
  }
  if (!s) return null;
  return (
    <section className="ss" id="store-suggest" aria-labelledby="ss-k">
      <style>{CSS}</style>
      <div>
        <span className="ss-k" id="ss-k">あなたのお店への提案</span>
        <p className="ss-t">{s.text}</p>
      </div>
      <div className="ss-acts">
        <button type="button" className="ss-go" onClick={() => openSuggestion(s)}>{s.cta}</button>
        <button type="button" className="ss-later" disabled={busy} onClick={() => act('later')} title="2週間後にもう一度お知らせします">あとで</button>
        <button type="button" className="ss-no" disabled={busy} onClick={() => act('dismiss')} title="この提案はもう出しません">今はやらない</button>
      </div>
    </section>
  );
}
