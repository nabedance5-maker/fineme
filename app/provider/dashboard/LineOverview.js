'use client';
// LINE連携の全体像（2026-12-04 実店舗の声：「初期設定が一番わかりづらい」。3つのステップがどこにもまとまって出ていなかった）。
// 状態は /api/provider/line-channel/progress（件数と状態だけ）。ステップ2のQRは /l/[店舗]＝「お客様のLINE×Finemeアカウント」の連携ページ。
// 集客の「紹介QR」（/log?src=partner_…）は New Me Log への登録用で、役割が違う（下に説明を出す）。
import { useCallback, useEffect, useState } from 'react';
import { goToTab } from './consultant-api';

export const LINE_PROGRESS_EVENT = 'pd-line-progress';
export const OPEN_UNLINKED_EVENT = 'pd-open-unlinked';

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}

const CSS = `
.lov { display: grid; gap: 12px; color: #1a1410; }
.lov h3 { margin: 0; font-size: 15px; }
.lov p { margin: 0; font-size: 12.5px; line-height: 1.7; color: rgba(26,20,16,.7); }
.lov-steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); }
.lov-step { border: 1.5px solid rgba(26,20,16,.14); border-radius: 12px; padding: 14px; display: grid; gap: 8px; align-content: start; background: #fff; }
.lov-step.is-next { border-color: #c9a84c; background: #fffbeb; }
.lov-step.is-done { background: #f0fdf4; border-color: #86efac; }
.lov-top { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.lov-no { font-size: 11.5px; font-weight: 800; color: rgba(26,20,16,.6); }
.lov-tag { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 99px; background: rgba(26,20,16,.08); color: rgba(26,20,16,.7); white-space: nowrap; }
.lov-step.is-done .lov-tag { background: #1f7a4d; color: #fff; }
.lov-step.is-next .lov-tag { background: #c9a84c; color: #1a1410; }
.lov-step b { font-size: 13.5px; line-height: 1.5; }
.lov-btn { justify-self: start; border: 0; border-radius: 999px; padding: 8px 16px; min-height: 36px; font-weight: 800; font-size: 12.5px; cursor: pointer; color: #1a1410; background: linear-gradient(180deg, #e8cf7e, #c9a84c); }
.lov-ghost { border: 1px solid rgba(26,20,16,.2); background: #fff; border-radius: 999px; padding: 7px 14px; min-height: 34px; font-size: 12.5px; font-weight: 700; cursor: pointer; color: #1a1410; }
.lov-qr { border: 1px solid rgba(26,20,16,.14); border-radius: 12px; padding: 16px; display: flex; gap: 18px; flex-wrap: wrap; align-items: center; background: #fff; }
.lov-qr img { width: 150px; height: 150px; }
.lov-qr-main { flex: 1 1 260px; display: grid; gap: 8px; }
.lov-qr code { background: #f3f4f6; color: #111827; padding: 5px 8px; border-radius: 6px; font-size: 12px; word-break: break-all; }
.lov-acts { display: flex; gap: 8px; flex-wrap: wrap; }
.lov-invite { border: 1.5px solid #c9a84c; background: #fffbeb; border-radius: 12px; padding: 16px; display: grid; gap: 10px; }
.lov-invite b { font-size: 13.5px; }
.lov-invite label { display: grid; gap: 4px; font-size: 12px; font-weight: 700; color: rgba(26,20,16,.7); }
.lov-invite input, .lov-invite textarea { width: 100%; box-sizing: border-box; border: 1px solid rgba(26,20,16,.25); border-radius: 8px; padding: 9px 11px; font-size: 13.5px; line-height: 1.7; background: #fff; color: #1a1410; font-family: inherit; }
.lov-invite textarea { min-height: 190px; resize: vertical; }
.lov-confirm { border: 1px solid rgba(26,20,16,.2); background: #fff; border-radius: 10px; padding: 12px 14px; display: grid; gap: 6px; }
.lov-btn:disabled, .lov-ghost:disabled { opacity: .5; cursor: default; }
.lov button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
`;

const STEPS_TEXT = [
  ['お店の公式LINEとFinemeを連携する', '下の「つなぎ方」の順に、お店が一度だけ設定します。'],
  ['お客様に、お客様のLINEとFinemeアカウントを連携してもらう', 'ステップ1でできたQRコードを店頭やLINEで案内し、お客様ご自身に読み取ってもらいます。'],
  ['お客様情報を紐付ける', 'Fineme未登録のまま登録していたお客様情報を、連携してくれたお客様のアカウントと1件にまとめます。'],
];

export default function LineOverview() {
  const [d, setD] = useState(null);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  // 連携案内メール（2026-12-18）：宛先・下書きは自動で用意され、店主は確認・編集・承認だけ
  const [invite, setInvite] = useState(null);
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');

  const loadInvite = useCallback(async () => {
    const t = getToken();
    if (!t) return;
    try {
      const r = await fetch('/api/provider/line-channel/invite-email', { headers: { Authorization: `Bearer ${t}` } });
      if (!r.ok) { setInvite(null); return; }
      const j = await r.json();
      setInvite(j);
      setSubject(s => s || j.subject || '');
      setBodyText(s => s || j.body_text || '');
    } catch { setInvite(null); }
  }, []);

  const load = useCallback(async () => {
    const t = getToken();
    if (!t) return;
    try {
      const r = await fetch('/api/provider/line-channel/progress', { headers: { Authorization: `Bearer ${t}` } });
      if (r.ok) setD(await r.json());
    } catch { /* 状態が取れない時は、手順の説明だけを出す */ }
  }, []);
  useEffect(() => {
    load();
    const onClick = e => { if (e.target.closest?.('[data-tab="line-channel"]')) load(); };
    document.addEventListener('click', onClick, true);
    window.addEventListener(LINE_PROGRESS_EVENT, load);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener(LINE_PROGRESS_EVENT, load); };
  }, [load]);

  const url = d?.slug ? `https://www.fineme.me/l/${d.slug}` : '';
  const s1 = !!(d?.token && d?.liff);
  useEffect(() => {
    if (!url || !s1) { setQr(''); return; }
    let off = false;
    import('qrcode').then(m => (m.default || m).toDataURL(url, { width: 300, margin: 1, color: { dark: '#0a0f1e', light: '#ffffff' } })).then(x => { if (!off) setQr(x); }).catch(() => {});
    return () => { off = true; };
  }, [url, s1]);

  useEffect(() => { if (s1) loadInvite(); }, [s1, loadInvite]);

  const sendInvite = async () => {
    const t = getToken();
    if (!t || sending) return;
    setSending(true); setInviteMsg('送信しています…（人数が多いと1分ほどかかります）');
    try {
      const r = await fetch('/api/provider/line-channel/invite-email', {
        method: 'POST',
        headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: subject.trim(), body_text: bodyText.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setInviteMsg(j.error || '送信できませんでした'); setConfirming(false); return; }
      setConfirming(false);
      setInviteMsg(`送信しました：メール ${j.email_sent}名${j.skipped + j.failed ? `（届けられなかった方 ${j.skipped + j.failed}名）` : ''}。配信履歴にも残っています。`);
      loadInvite();
    } catch { setInviteMsg('送信できませんでした。時間をおいてもう一度お試しください'); setConfirming(false); }
    finally { setSending(false); }
  };

  const s2 = s1 && d.linked > 0;
  const s3 = s2 && d.unlinked === 0;
  const next = !d ? 0 : !s1 ? 1 : !s2 ? 2 : !s3 ? 3 : 0;
  const state = [
    s1 ? ['済', ''] : d?.token ? ['あと1つ', 'トークンは登録済みです。お客様の連携ページ（LIFF ID）を入れると、ステップ2のQRコードが使えるようになります。'] : ['未', ''],
    s2 ? [`済（${d.linked}人）`, 'お客様が増えるたびに、同じQRコードをご案内ください。'] : ['未', s1 ? 'まだ連携したお客様がいません。' : 'ステップ1が終わるとQRコードが出ます。'],
    s3 ? ['済', ''] : d?.unlinked ? [`未登録 ${d.unlinked}人`, 'お客様がFinemeを使わない場合は、紐付けなくてもカルテ・予約はそのまま使えます。'] : ['未', ''],
  ];
  const go = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const acts = [
    { label: s1 ? '設定を見直す' : '設定を進める', run: () => go('lcs-steps') },
    { label: 'お客様用のQRコードを出す', run: () => go('lov-qr'), off: !s1 },
    { label: '未登録のお客様を開いて紐付ける', run: () => { goToTab('customers'); window.dispatchEvent(new Event(OPEN_UNLINKED_EVENT)); } },
  ];

  return (
    <section className="lov" aria-labelledby="lov-h">
      <style>{CSS}</style>
      <h3 id="lov-h">LINE連携の全体像（3ステップ）</h3>
      <p>3つ終わると、予約の確認や次回のお知らせがお店のLINEから届き、お客様ご自身も予約・回数券の残りを見られるようになります。</p>
      <ol className="lov-steps">
        {STEPS_TEXT.map(([t, desc], i) => {
          const done = [s1, s2, s3][i];
          return (
            <li key={t} className={`lov-step${done ? ' is-done' : ''}${next === i + 1 ? ' is-next' : ''}`}>
              <div className="lov-top"><span className="lov-no">ステップ{i + 1}（{['お店', 'お客様', 'お店'][i]}がやること）</span><span className="lov-tag">{d ? state[i][0] : '—'}</span></div>
              <b>{t}</b>
              <p>{desc}{d && state[i][1] ? ` ${state[i][1]}` : ''}</p>
              {!acts[i].off && <button type="button" className={next === i + 1 ? 'lov-btn' : 'lov-ghost'} style={{ justifySelf: 'start' }} onClick={acts[i].run}>{next === i + 1 ? `次はここ：${acts[i].label}` : acts[i].label}</button>}
            </li>
          );
        })}
      </ol>
      <div className="lov-qr" id="lov-qr">
        {s1 && qr ? <img src={qr} alt="お客様のLINE連携用QRコード" /> : null}
        <div className="lov-qr-main">
          <b>ステップ2：お客様用のLINE連携QRコード</b>
          {s1 ? (
            <>
              <p>お客様がスマホで読み取り、Finemeにログイン（はじめての方は登録）すると、お店のLINEとの連携が終わります。終わったお客様はメンバー一覧に出ます。</p>
              <code>{url}</code>
              <div className="lov-acts">
                <button type="button" className="lov-ghost" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { window.prompt('このURLをコピーしてください', url); } }}>{copied ? 'コピーしました' : 'URLをコピー'}</button>
                <button type="button" className="lov-ghost" onClick={() => window.open('/provider/log-toolkit?kind=line', '_blank', 'noopener')}>店頭用に印刷する</button>
              </div>
            </>
          ) : <p>ステップ1（トークンと、お客様の連携ページのLIFF ID）の設定が終わると、ここにQRコードとURLが出ます。</p>}
          <p>「集客」＞「紹介QR」は、お客様にNew Me Log（来店の記録帳）へ登録してもらうための別のQRコードです。LINEの連携には、こちらのQRコードを使ってください。</p>
        </div>
      </div>
      {s1 && invite && (
        <div className="lov-invite" id="lov-invite">
          <b>来店を待たずに案内する：連携案内をメールで一斉送信</b>
          {invite.target_count > 0 ? (
            <>
              <p>送る相手は自動で絞っています：LINE未連携でメールアドレスがあるお客様 <b>{invite.target_count}名</b>
                {invite.excluded_recent > 0 ? `（直近${invite.recent_days}日以内に案内済みの${invite.excluded_recent}名は除いています）` : ''}。
                件名と本文は下書きを用意しました。確認して、必要なら直して、送信を承認するだけです。</p>
              <label>件名
                <input value={subject} onChange={e => setSubject(e.target.value)} maxLength={120} disabled={sending} />
              </label>
              <label>本文
                <textarea value={bodyText} onChange={e => setBodyText(e.target.value)} maxLength={4000} disabled={sending} />
              </label>
              {!confirming ? (
                <div className="lov-acts">
                  <button type="button" className="lov-btn" disabled={sending || !subject.trim() || !bodyText.trim()} onClick={() => setConfirming(true)}>送る前の確認へ</button>
                </div>
              ) : (
                <div className="lov-confirm">
                  <b>この内容で今すぐ送信しますか？</b>
                  <p>送る相手：{invite.target_count}名（LINE未連携でメールアドレスがあるお客様）</p>
                  <p>件名：{subject.trim()}</p>
                  <p>送ったあとは取り消せません。</p>
                  <div className="lov-acts">
                    <button type="button" className="lov-btn" disabled={sending} onClick={sendInvite}>{sending ? '送信しています…' : `${invite.target_count}名に送信する`}</button>
                    <button type="button" className="lov-ghost" disabled={sending} onClick={() => setConfirming(false)}>戻って直す</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p>いま送る相手はいません（LINE未連携でメールアドレスがあるお客様がいないか、直近{invite.recent_days}日以内に案内済みです）。新しいお客様が増えたら、ここから同じように送れます。</p>
          )}
          {inviteMsg && <p role="status">{inviteMsg}</p>}
        </div>
      )}
    </section>
  );
}
