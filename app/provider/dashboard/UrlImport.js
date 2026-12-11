'use client';
// URLからの初期設定の下書き（2026-12-11 第3段 MVP）。
// お店の公開URL（公式サイト・掲載ページ）を貼る → サーバーが店舗基本情報・営業時間・メニューを抽出 →
// 項目ごとに「抽出値（編集可）／出典／今の設定値／反映チェック」を並べて確認 → チェックした分だけ反映する。
// 抽出値は確定まで本番設定に書かれない。電話番号・ジャンル・写真は提示のみ（自動反映しない）。
import { useState } from 'react';
import { freshAccessToken } from '@/lib/browser-auth';
import { DRAFT_FIELDS, WEEKDAYS, WEEKDAY_LABEL, initialChecked, formatHours, squashName, isEmptyValue } from '@/lib/url-import-normalize';

const CSS = `
.uid { display: grid; gap: 14px; }
.uid-note { margin: 0; font-size: 12px; color: rgba(26,20,16,.7); line-height: 1.7; }
.uid-warn { margin: 0; padding: 10px 12px; border-radius: 10px; background: #fff7ed; border: 1px solid #fdba74; color: #7c2d12; font-size: 12.5px; font-weight: 700; line-height: 1.7; }
.uid-urls { display: grid; gap: 8px; }
.uid-urls input { width: 100%; box-sizing: border-box; padding: 9px 10px; border-radius: 8px; border: 1px solid rgba(26,20,16,.2); font-size: 13px; background: #fff; color: #1a1410; }
.uid-box { border: 1px solid rgba(26,20,16,.12); border-radius: 12px; padding: 14px 16px; display: grid; gap: 10px; background: #fff; }
.uid-field { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid rgba(26,20,16,.1); border-radius: 10px; }
.uid-field.off { opacity: .62; }
.uid-field-h { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; font-weight: 700; color: #1a1410; }
.uid-field input[type=text], .uid-field input[type=number], .uid-field textarea { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(26,20,16,.2); font-size: 13px; background: #fff; color: #1a1410; font-family: inherit; }
.uid-cur { font-size: 12px; color: rgba(26,20,16,.65); line-height: 1.6; }
.uid-src { font-size: 11.5px; color: rgba(26,20,16,.55); word-break: break-all; }
.uid-src a { color: #2f4f8f; }
.uid-badge { display: inline-block; padding: 1px 7px; border-radius: 99px; font-size: 11px; font-weight: 800; background: #fef3c7; color: #92400e; }
.uid-badge.done { background: #dcfce7; color: #14532d; }
.uid-alt { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; font-size: 12px; }
.uid-alt button { padding: 4px 10px; border-radius: 99px; border: 1px solid rgba(26,20,16,.25); background: #fff; font-size: 12px; cursor: pointer; color: #1a1410; }
.uid-hours { display: grid; gap: 6px; }
.uid-hours-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; color: #1a1410; }
.uid-hours-row input[type=time] { padding: 6px 8px; border-radius: 8px; border: 1px solid rgba(26,20,16,.2); font-size: 13px; background: #fff; color: #1a1410; }
.uid-svc { display: grid; grid-template-columns: auto 1fr 110px 90px; gap: 8px; align-items: center; font-size: 13px; color: #1a1410; padding: 6px 0; border-bottom: 1px solid #eef0f2; }
.uid-svc input[type=text], .uid-svc input[type=number] { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 8px; border: 1px solid rgba(26,20,16,.2); font-size: 13px; background: #fff; color: #1a1410; }
.uid-svc small { display: block; font-size: 11px; color: rgba(26,20,16,.55); }
.uid-done { padding: 12px 14px; border-radius: 12px; background: #f0fdf4; border: 1px solid #86efac; color: #14532d; font-size: 13px; line-height: 1.8; }
.uid-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
@media (max-width: 640px) { .uid-svc { grid-template-columns: auto 1fr 90px; } .uid-svc .uid-dur { display: none; } }
`;

async function authH() {
  const t = await freshAccessToken();
  return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) };
}

const displayValue = (key, v) => {
  if (isEmptyValue(v)) return '（未設定）';
  if (key === 'price_from') return `${Number(v).toLocaleString()}円`;
  if (key === 'trial_available') return v ? 'あり' : '（未設定）';
  if (Array.isArray(v)) return v.join('、');
  return String(v);
};
const inputValue = (key, v) => {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.join('、');
  return String(v);
};
const sourceLabel = url => {
  if (!url) return '';
  try { const u = new URL(url); return u.hostname + (u.pathname === '/' ? '' : u.pathname); } catch { return url; }
};

export default function UrlImport() {
  const [urls, setUrls] = useState(['', '', '']);
  const [phase, setPhase] = useState('idle'); // idle | analyzing | review | committing | done
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [fields, setFields] = useState({}); // key → { checked, value }
  const [hours, setHours] = useState(null); // { checked, value: { mon: {closed, open, close}, ... } }
  const [services, setServices] = useState([]);
  const [done, setDone] = useState(null);

  async function analyze() {
    const list = urls.map(u => u.trim()).filter(Boolean);
    if (!list.length) { setError('お店のページのURLを1つ以上貼ってください'); return; }
    setError(''); setDone(null); setPhase('analyzing');
    try {
      const res = await fetch('/api/provider/import/url/analyze', { method: 'POST', headers: await authH(), body: JSON.stringify({ urls: list }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || '読み取りに失敗しました'); setPhase('idle'); return; }
      setResult(d);
      const draft = d.draft;
      if (!draft) { setPhase('review'); return; }
      const fs = {};
      for (const def of DRAFT_FIELDS) {
        const f = draft.fields?.[def.key];
        if (!f) continue;
        fs[def.key] = {
          checked: initialChecked({ current: d.current?.[def.key], value: f.value, confidence: f.confidence }),
          value: inputValue(def.key, f.value),
        };
      }
      setFields(fs);
      if (draft.business_hours) {
        const currentHours = d.current?.business_hours || {};
        setHours({
          checked: initialChecked({
            current: Object.keys(currentHours).length ? currentHours : null,
            value: draft.business_hours.value,
            confidence: draft.business_hours.confidence,
          }),
          value: { ...currentHours, ...draft.business_hours.value },
        });
      } else setHours(null);
      const existing = new Set((d.existing_service_names || []).map(squashName));
      setServices((draft.services || []).map((s, i) => ({
        ...s,
        exists: existing.has(squashName(s.name)),
        checked: !existing.has(squashName(s.name)) && s.price !== null && s.confidence !== 'low' && i < 50,
        priceInput: s.price === null ? '' : String(s.price),
        durationInput: s.duration_minutes ? String(s.duration_minutes) : '',
      })));
      setPhase('review');
    } catch {
      setError('通信に失敗しました。時間をおいてもう一度お試しください');
      setPhase('idle');
    }
  }

  async function commit() {
    const outFields = {};
    for (const def of DRAFT_FIELDS) {
      const f = fields[def.key];
      if (!f?.checked) continue;
      if (def.key === 'trial_available') outFields[def.key] = true;
      else if (def.key === 'price_from') outFields[def.key] = Number(String(f.value).replace(/[^\d]/g, '')) || 0;
      else if (def.key === 'payment_methods') outFields[def.key] = String(f.value).split(/[、,／/・]/).map(s => s.trim()).filter(Boolean);
      else outFields[def.key] = f.value;
    }
    const payload = {
      fields: outFields,
      business_hours: hours?.checked ? hours.value : null,
      services: services.filter(s => s.checked).map(s => ({
        name: s.name,
        price: s.priceInput === '' ? null : Number(s.priceInput),
        duration_minutes: s.durationInput === '' ? null : Number(s.durationInput),
        description: s.description, category: s.category,
      })),
    };
    if (!Object.keys(outFields).length && !payload.business_hours && !payload.services.length) {
      setError('反映する項目にチェックを入れてください');
      return;
    }
    setError(''); setPhase('committing');
    try {
      const res = await fetch('/api/provider/import/url/commit', { method: 'POST', headers: await authH(), body: JSON.stringify(payload) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || '反映に失敗しました'); setPhase('review'); return; }
      setDone(d);
      setPhase('done');
      try { window.dispatchEvent(new Event('pd-setup-refresh')); } catch {}
    } catch {
      setError('通信に失敗しました。時間をおいてもう一度お試しください');
      setPhase('review');
    }
  }

  const draft = result?.draft;
  const failedSources = (result?.sources || []).filter(s => !s.ok);

  return (
    <div className="uid">
      <style>{CSS}</style>
      <p className="uid-note">
        お店の公式サイトや掲載ページのURLを貼ると、店名・住所・営業時間・メニューなどを読み取って下書きを作ります。
        確認画面でチェックした項目だけが反映されるので、そのまま公開されることはありません。
        ログインが必要なページのURLは読めません。お客様の情報は下のCSV取り込みで移せます。
      </p>
      <div className="uid-urls">
        {urls.map((u, i) => (
          <input key={i} type="url" inputMode="url" placeholder={i === 0 ? 'https://（公式サイトや掲載ページのURL）' : '（任意）もう1つのURL'}
            value={u} onChange={e => setUrls(us => us.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
      <div className="uid-row">
        <button type="button" className="btn" disabled={phase === 'analyzing' || phase === 'committing'} onClick={analyze}>
          {phase === 'analyzing' ? 'ページを読んでいます…' : 'URLから下書きを作る'}
        </button>
        <span className="uid-note">10分に1回・1日5回まで</span>
      </div>
      {error && <p className="uid-warn">{error}</p>}

      {phase === 'done' && done && (
        <div className="uid-done">
          反映しました（店舗情報 {done.updated_fields?.length || 0}項目／メニュー {done.services_created}件追加
          {done.services_skipped ? `・${done.services_skipped}件は登録済みなどのため入れていません` : ''}）。
          公開ページで見え方を確かめてください。
          {(done.errors || []).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}

      {(phase === 'review' || phase === 'committing') && result && (
        <>
          {failedSources.map((s, i) => (
            <p key={i} className="uid-warn">読めませんでした：{sourceLabel(s.url)}（{s.reason}）</p>
          ))}
          {!draft && (
            <p className="uid-note">どのURLからも読み取れませんでした。公式サイトのURLを貼り直すか、手入力・CSVの取り込みをご利用ください。</p>
          )}
          {draft && (
            <>
              <p className="uid-warn">掲載ページの情報が古いことがあります。営業時間と料金は特に確かめてください。</p>
              {(draft.notes || []).map((n, i) => <p key={i} className="uid-note">・{n}</p>)}

              <div className="uid-box">
                <b style={{ fontSize: '14px' }}>店舗基本情報</b>
                {DRAFT_FIELDS.filter(def => draft.fields?.[def.key]).map(def => {
                  const f = draft.fields[def.key];
                  const st = fields[def.key] || { checked: false, value: '' };
                  const set = patch => setFields(fs => ({ ...fs, [def.key]: { ...st, ...patch } }));
                  return (
                    <div key={def.key} className={`uid-field${st.checked ? '' : ' off'}`}>
                      <label className="uid-field-h">
                        <input type="checkbox" checked={st.checked} onChange={e => set({ checked: e.target.checked })} />
                        {def.label}
                        {f.confidence === 'low' && <span className="uid-badge">確かめてください</span>}
                      </label>
                      {def.key === 'trial_available'
                        ? <span style={{ fontSize: '13px' }}>体験・初回メニューあり</span>
                        : def.textarea
                          ? <textarea rows={4} value={st.value} onChange={e => set({ value: e.target.value })} />
                          : <input type={def.type === 'number' ? 'number' : 'text'} value={st.value} onChange={e => set({ value: e.target.value })} />}
                      {f.derived && <span className="uid-cur">{f.derived}</span>}
                      <span className="uid-cur">今の設定：{displayValue(def.key, result.current?.[def.key])}</span>
                      {f.source && <span className="uid-src">出典：<a href={f.source} target="_blank" rel="noreferrer">{sourceLabel(f.source)}</a></span>}
                      {(f.alternatives || []).length > 0 && (
                        <span className="uid-alt">
                          ページによって違う値があります：
                          {f.alternatives.map((alt, i) => (
                            <button key={i} type="button" onClick={() => set({ value: inputValue(def.key, alt.value), checked: true })}>
                              {displayValue(def.key, alt.value)}（{sourceLabel(alt.source)}）
                            </button>
                          ))}
                        </span>
                      )}
                    </div>
                  );
                })}
                {!Object.keys(draft.fields || {}).length && <p className="uid-note">店舗基本情報は読み取れませんでした。</p>}
              </div>

              {draft.business_hours && hours && (
                <div className="uid-box">
                  <label className="uid-field-h">
                    <input type="checkbox" checked={hours.checked} onChange={e => setHours(h => ({ ...h, checked: e.target.checked }))} />
                    営業時間・定休日
                    {draft.business_hours.confidence === 'low' && <span className="uid-badge">確かめてください</span>}
                  </label>
                  <div className="uid-hours">
                    {WEEKDAYS.map(day => {
                      const d = hours.value[day] || { closed: false, open: '', close: '' };
                      const setDay = patch => setHours(h => ({ ...h, value: { ...h.value, [day]: { ...d, ...patch } } }));
                      return (
                        <div key={day} className="uid-hours-row">
                          <b style={{ width: '2em' }}>{WEEKDAY_LABEL[day]}</b>
                          <label><input type="checkbox" checked={!!d.closed} onChange={e => setDay({ closed: e.target.checked })} /> 定休日</label>
                          {!d.closed && (
                            <>
                              <input type="time" value={d.open || ''} onChange={e => setDay({ open: e.target.value })} />
                              〜
                              <input type="time" value={d.close === '24:00' ? '23:59' : (d.close || '')} onChange={e => setDay({ close: e.target.value })} />
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <span className="uid-cur">今の設定：{formatHours(result.current?.business_hours) || '（未設定）'}</span>
                  {draft.business_hours.source && <span className="uid-src">出典：<a href={draft.business_hours.source} target="_blank" rel="noreferrer">{sourceLabel(draft.business_hours.source)}</a></span>}
                  {(draft.business_hours.alternatives || []).map((alt, i) => (
                    <span key={i} className="uid-alt">
                      ページによって違う営業時間があります：{formatHours(alt.value)}（{sourceLabel(alt.source)}）
                      <button type="button" onClick={() => setHours(h => ({ ...h, checked: true, value: { ...h.value, ...alt.value } }))}>こちらを使う</button>
                    </span>
                  ))}
                  {(draft.business_hours.notes || []).map((n, i) => <span key={i} className="uid-cur">・{n}</span>)}
                </div>
              )}

              {services.length > 0 && (
                <div className="uid-box">
                  <b style={{ fontSize: '14px' }}>メニュー（{services.length}件）</b>
                  <p className="uid-note">チェックしたメニューが追加されます。同じ名前のメニューは上書きされません。料金が空のメニューは入れられません。</p>
                  {services.slice(0, 50).map((s, i) => (
                    <ServiceRow key={i} s={s} onChange={patch => setServices(ss => ss.map((x, j) => (j === i ? { ...x, ...patch } : x)))} />
                  ))}
                  {services.length > 50 && (
                    <details>
                      <summary style={{ fontSize: '13px', cursor: 'pointer' }}>残り{services.length - 50}件を見る</summary>
                      {services.slice(50).map((s, i) => (
                        <ServiceRow key={i + 50} s={s} onChange={patch => setServices(ss => ss.map((x, j) => (j === i + 50 ? { ...x, ...patch } : x)))} />
                      ))}
                    </details>
                  )}
                </div>
              )}

              {(draft.phone || draft.genre_candidate || draft.og_image) && (
                <div className="uid-box">
                  <b style={{ fontSize: '14px' }}>参考（自動では反映されません）</b>
                  {draft.phone && <span className="uid-cur">電話番号：{draft.phone.value}（出典：{sourceLabel(draft.phone.source)}）</span>}
                  {draft.genre_candidate && (
                    <span className="uid-cur">ジャンルの候補：{draft.genre_candidate.value}
                      {result.current?.main_category ? `（今の設定：${result.current.main_category}）` : ''}</span>
                  )}
                  {draft.og_image && (
                    <span className="uid-cur">ページの代表画像：<a href={draft.og_image.url} target="_blank" rel="noreferrer">{sourceLabel(draft.og_image.url)}</a>
                      （写真は店舗設定から選んでください）</span>
                  )}
                </div>
              )}

              <div className="uid-row">
                <button type="button" className="btn" disabled={phase === 'committing'} onClick={commit}>
                  {phase === 'committing' ? '反映しています…' : 'チェックした項目を反映する'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => { setPhase('idle'); setResult(null); }}>やめる</button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function ServiceRow({ s, onChange }) {
  return (
    <div className="uid-svc">
      <input type="checkbox" checked={s.checked} onChange={e => onChange({ checked: e.target.checked })} />
      <span>
        <input type="text" value={s.name} onChange={e => onChange({ name: e.target.value })} />
        <small>
          {s.exists && <span className="uid-badge done">登録済み</span>}
          {s.confidence === 'low' && <span className="uid-badge">確かめてください</span>}
          {s.category ? `${s.category}　` : ''}{s.price_note || ''}{s.source ? `　出典：${sourceLabel(s.source)}` : ''}
        </small>
      </span>
      <span><input type="number" placeholder="料金（円）" value={s.priceInput} onChange={e => onChange({ priceInput: e.target.value })} /></span>
      <span className="uid-dur"><input type="number" placeholder="分" value={s.durationInput} onChange={e => onChange({ durationInput: e.target.value })} /></span>
    </div>
  );
}
