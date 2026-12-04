'use client';
// 初期設定ウィザード（2026-11-30 初回利用評価：「ガイドを読んでから設定画面へ移って探す」往復をなくす）。
//  - 手順ごとに、本物の設定画面（管理画面のいつものタブ）をそのまま下に出し、入れる場所を光らせる。フォームを二重に作らない
//  - 上の帯で「何番目か・何をするか・あとでやる・次へ」。ウィザード中は左のメニューを隠して、目の前の1画面に集中できるようにする
//  - 終わったかどうかは lib/setup-guide.js がお店の実データから判定したものだけを使う（ウィザード用の完了フラグは持たない）
//  - いまどの手順にいるかはサーバー（provider_onboarding.setup_wizard_step）に保存し、閉じても次はそこから再開する
//  - 前半は「公開までに必要なもの」、後半は「公開後にやること」。前半が終わったら一度区切る
// 開き方：?wizard=1（はじめの質問の最後から）／window の 'pd-open-wizard' イベント（上の帯・使い方タブ・提案カードから）。
// 既存のお店に勝手に出さない（自動では開かない）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { goToTab } from './consultant-api';

export const OPEN_WIZARD_EVENT = 'pd-open-wizard';
const REFRESH_EVENT = 'pd-setup-refresh';
// 開いている間はこのタブの一時記憶にも残す。管理画面は開いた直後に店舗情報が変わっていると1回読み込み直すため
// （はじめの質問の直後など）、読み込み直してもウィザードを開いたままにする
const OPEN_FLAG = 'fineme:wizard:open';
function setFlag(v) { try { if (v) sessionStorage.setItem(OPEN_FLAG, '1'); else sessionStorage.removeItem(OPEN_FLAG); } catch {} }
function readFlag() { try { return sessionStorage.getItem(OPEN_FLAG) === '1'; } catch { return false; } }

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}
async function api(method, body) {
  const t = getToken();
  if (!t) return null;
  const res = await fetch('/api/provider/setup-guide', {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}

// 光らせる場所：画面の読み込みを待って何度か探す。見つかったら画面の真ん中に寄せて枠を付ける
const FOCUS_CLASS = 'pd-wz-focus';
function clearFocus() { document.querySelectorAll(`.${FOCUS_CLASS}`).forEach(el => el.classList.remove(FOCUS_CLASS)); }
function visible(el) { return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; }
function focusTarget(selector, tries = 0) {
  clearFocus();
  if (!selector) { window.scrollTo({ top: 0 }); return () => {}; }
  let timer;
  const run = n => {
    const el = [...document.querySelectorAll(selector)].find(visible);
    if (el) {
      const box = el.closest('.form-field') || (el.type === 'checkbox' ? el.closest('label') : null) || el;
      box.classList.add(FOCUS_CLASS);
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    if (n < 8) timer = setTimeout(() => run(n + 1), 400);
    else window.scrollTo({ top: 0 });
  };
  run(tries);
  return () => clearTimeout(timer);
}

const CSS = `
.pd-wizard-on .tab-nav, .pd-wizard-on .pd-topbar, .pd-wizard-on .pd-backdrop, .pd-wizard-on .sg, .pd-wizard-on #tab-tutorial-banner, .pd-wizard-on .cw-bubble { display: none !important; }
.pd-wizard-on .pd-main { margin-left: 0 !important; padding-top: 16px !important; max-width: 1080px; margin-right: auto !important; margin-left: auto !important; }
.${FOCUS_CLASS} { outline: 3px solid #c9a84c !important; outline-offset: 6px; border-radius: 10px; box-shadow: 0 0 0 10px rgba(201,168,76,.16); transition: box-shadow .3s; }
@media (prefers-reduced-motion: no-preference) { .${FOCUS_CLASS} { animation: pdwzPulse 1.6s ease-out 2; } }
@keyframes pdwzPulse { 0% { box-shadow: 0 0 0 0 rgba(201,168,76,.45); } 100% { box-shadow: 0 0 0 16px rgba(201,168,76,0); } }
.wz { position: sticky; top: 0; z-index: 35; background: #fff; border: 1px solid rgba(201,168,76,.5); border-radius: 14px; box-shadow: 0 6px 24px rgba(10,15,30,.10); margin-bottom: 16px; color: #1a1410; }
.wz-top { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid rgba(26,20,16,.08); flex-wrap: wrap; }
.wz-eyebrow { font-size: 11.5px; font-weight: 800; letter-spacing: .06em; color: #8a6a17; }
.wz-dots { display: flex; gap: 4px; align-items: center; flex: 1; min-width: 160px; flex-wrap: wrap; }
.wz-dot { width: 26px; height: 26px; border-radius: 50%; border: 1.5px solid rgba(26,20,16,.22); background: #fff; font-size: 11.5px; font-weight: 800; color: rgba(26,20,16,.6); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.wz-dot.is-done { background: #1f7a4d; border-color: #1f7a4d; color: #fff; }
.wz-dot.is-skipped { border-style: dashed; }
.wz-dot.is-current { border-color: #c9a84c; box-shadow: 0 0 0 3px rgba(201,168,76,.3); color: #1a1410; }
.wz-sep { font-size: 10.5px; font-weight: 800; color: rgba(26,20,16,.45); margin: 0 4px 0 8px; white-space: nowrap; }
.wz-close { border: 1px solid rgba(26,20,16,.16); background: #fff; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; color: #1a1410; min-height: 34px; }
.wz-body { display: grid; gap: 8px; padding: 12px 16px 14px; }
.wz-phase { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 99px; background: rgba(201,168,76,.16); color: #6b5212; width: fit-content; }
.wz-phase.is-later { background: rgba(47,79,143,.10); color: #2f4f8f; }
.wz-title { margin: 0; font-size: 16px; line-height: 1.45; }
.wz-why { margin: 0; font-size: 12.5px; color: rgba(26,20,16,.65); line-height: 1.6; }
.wz-hint { margin: 0; font-size: 13px; line-height: 1.6; background: #fffbeb; border: 1px solid #f3d27a; border-radius: 10px; padding: 8px 12px; }
.wz-parts { display: flex; gap: 6px; flex-wrap: wrap; }
.wz-part { border: 1px solid rgba(26,20,16,.16); background: #fff; border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 700; cursor: pointer; color: #1a1410; min-height: 32px; }
.wz-part.is-on { background: #1a1410; border-color: #1a1410; color: #fff; }
.wz-how summary { font-size: 12.5px; font-weight: 700; cursor: pointer; color: rgba(26,20,16,.7); }
.wz-how ol { margin: 6px 0 0; padding-left: 20px; font-size: 13px; line-height: 1.75; }
.wz-acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.wz-btn { border: 0; border-radius: 999px; padding: 9px 18px; font-weight: 800; font-size: 13.5px; cursor: pointer; color: #1a1410; background: linear-gradient(180deg, #e8cf7e, #c9a84c); min-height: 40px; }
.wz-btn:disabled { opacity: .6; cursor: default; }
.wz-ghost { border: 1px solid rgba(26,20,16,.16); background: #fff; border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 700; cursor: pointer; color: #1a1410; min-height: 40px; }
.wz-link { border: 0; background: none; color: rgba(26,20,16,.6); font-size: 12.5px; cursor: pointer; padding: 8px 4px; min-height: 40px; text-decoration: underline; text-underline-offset: 3px; }
.wz-msg { margin: 0; font-size: 12.5px; font-weight: 700; color: #7c2d12; }
.wz-done-mark { font-size: 12px; font-weight: 800; color: #1f7a4d; }
.wz-gate { padding: 18px 18px 16px; display: grid; gap: 10px; }
.wz-gate h2 { margin: 0; font-size: 17px; }
.wz-gate p { margin: 0; font-size: 13px; line-height: 1.7; color: rgba(26,20,16,.75); }
.wz-gate ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.8; }
.wz button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
@media (max-width: 640px) { .wz-title { font-size: 15px; } .wz-body { padding: 10px 12px 12px; } .wz-dot { width: 24px; height: 24px; } }
`;

export default function SetupWizard() {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(null);
  const [part, setPart] = useState(0);
  const [gate, setGate] = useState(null); // 'launch-done' | 'all-done'
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const cleanupRef = useRef(() => {});

  const load = useCallback(async () => {
    const d = await api('GET');
    if (!d || !Array.isArray(d.steps)) return null;
    setData(d);
    return d;
  }, []);

  const steps = data?.steps || [];
  const firstOpen = list => list.find(s => s.status === 'todo') || list.find(s => s.status === 'skipped') || null;

  const show = useCallback((d, wantKey) => {
    if (!d || !d.steps.length) return;
    const st = d.steps.find(s => s.key === wantKey) || firstOpen(d.steps);
    setOpen(true);
    setMsg('');
    if (!st) { setGate('all-done'); return; }
    setGate(null);
    setKey(st.key);
    setPart(0);
  }, []);

  // 開く合図：?wizard=1 と、帯・使い方・提案からのイベント
  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams(location.search);
    const fromUrl = params.get('wizard') === '1';
    if (fromUrl) setFlag(true);
    load().then(d => {
      if (!alive || !d) return;
      if (fromUrl || readFlag()) {
        if (!d.steps.length) { setFlag(false); return; }
        show(d, params.get('step') || d.wizard?.step);
        if (fromUrl) { try { params.delete('wizard'); params.delete('step'); history.replaceState(null, '', `?${params.toString()}`); } catch {} }
      }
    });
    const onOpen = async e => {
      const d = await load();
      const want = e?.detail?.key;
      // その手順がこのお店の初期設定に無い時（はじめの質問の答えで出していない手順）は、設定画面をそのまま開く
      if (want && d && !d.steps.some(s => s.key === want)) { if (e.detail.tab) goToTab(e.detail.tab); return; }
      if (d?.steps.length) setFlag(true);
      show(d, want || d?.wizard?.step);
    };
    window.addEventListener(OPEN_WIZARD_EVENT, onOpen);
    return () => { alive = false; window.removeEventListener(OPEN_WIZARD_EVENT, onOpen); };
  }, [load, show]);

  // ウィザード中は左のメニューなどを隠す
  useEffect(() => {
    document.body.classList.toggle('pd-wizard-on', open);
    if (!open) clearFocus();
    return () => document.body.classList.remove('pd-wizard-on');
  }, [open]);

  // 手順を開いたら：サーバーに「いまここ」を残し、その画面を開いて入れる場所を光らせる
  const current = steps.find(s => s.key === key) || null;
  useEffect(() => {
    if (!open || !current || gate) return;
    api('POST', { action: 'wizard', key: current.key });
    const p = current.parts[part] || current.parts[0];
    // 管理画面を開いた直後は、起動時の画面（予約カレンダーなど）があとから開くことがあるので、ずれていたら開き直す
    const onTab = () => document.getElementById(`tab-${p.tab === 'booking-settings' ? 'slots' : p.tab}`)?.classList.contains('active');
    let tries = 0;
    let t2;
    const ensure = () => {
      // 開き直しはメニューのボタンを押すだけ（見つからない時にページを移動して、ウィザードが閉じてしまわないように）
      if (!onTab()) { if (tries === 0) goToTab(p.tab); else document.querySelector(`.tab-btn[data-tab="${p.tab}"]`)?.click(); }
      if (++tries < 6) t2 = setTimeout(ensure, 700);
    };
    ensure();
    cleanupRef.current();
    const t = setTimeout(() => { cleanupRef.current = focusTarget(p.focus); }, 900);
    return () => { clearTimeout(t); clearTimeout(t2); cleanupRef.current(); };
  }, [open, key, part, gate]); // eslint-disable-line react-hooks/exhaustive-deps

  function close() {
    setFlag(false);
    setOpen(false);
    setGate(null);
    window.dispatchEvent(new Event(REFRESH_EVENT));
  }
  async function finish() {
    await api('POST', { action: 'wizard_finish' });
    close();
  }
  function goTo(st) { setGate(null); setMsg(''); setKey(st.key); setPart(0); }

  // 次へ：今の手順の後ろで、まだ終わっていない手順へ。前半（公開まで）の最後なら一度区切る
  function advance(d) {
    const list = d.steps;
    const i = list.findIndex(s => s.key === key);
    const cur = list[i];
    const next = list.slice(i + 1).find(s => s.status !== 'done');
    if (cur?.phase === 'launch' && (!next || next.phase === 'later')) {
      setGate('launch-done');
      return;
    }
    if (!next) { setGate('all-done'); return; }
    goTo(next);
  }
  async function checkAndNext() {
    setChecking(true); setMsg('');
    const d = await load();
    setChecking(false);
    if (!d) { setMsg('通信できませんでした。電波のよい場所でもう一度押してください。'); return; }
    const now = d.steps.find(s => s.key === key);
    if (now?.status === 'done') advance(d);
    else setMsg('まだ保存されていないようです。保存してから、もう一度押してください。この手順を飛ばす時は「あとでやる」を押してください。');
  }
  async function skip() {
    setMsg('');
    await api('POST', { action: 'skip', key });
    const d = await load();
    if (d) advance(d);
    window.dispatchEvent(new Event(REFRESH_EVENT));
  }
  function back() {
    const i = steps.findIndex(s => s.key === key);
    if (i > 0) goTo(steps[i - 1]);
  }

  if (!open || !data) return null;
  const launch = steps.filter(s => s.phase === 'launch');
  const later = steps.filter(s => s.phase === 'later');
  const launchDone = launch.filter(s => s.status === 'done').length;

  const dots = (
    <div className="wz-dots" role="list" aria-label="初期設定の手順">
      {steps.map((s, i) => (
        <span key={s.key} style={{ display: 'contents' }}>
          {i === launch.length && later.length > 0 && <span className="wz-sep">公開後</span>}
          <button type="button" role="listitem" className={`wz-dot is-${s.status}${s.key === key && !gate ? ' is-current' : ''}`}
            title={`${i + 1}. ${s.title}（${s.status === 'done' ? '済' : s.status === 'skipped' ? 'あとで' : '未'}）`}
            aria-label={`${i + 1}. ${s.title}${s.status === 'done' ? '（済）' : s.status === 'skipped' ? '（あとで）' : ''}`}
            aria-current={s.key === key && !gate ? 'step' : undefined}
            onClick={() => goTo(s)}>{s.status === 'done' ? '✓' : i + 1}</button>
        </span>
      ))}
    </div>
  );

  return (
    <div className="wz" role="region" aria-label="初期設定ウィザード">
      <style>{CSS}</style>
      <div className="wz-top">
        <span className="wz-eyebrow">初期設定 全{steps.length}項目中 {steps.filter(s => s.status === 'done').length}項目が済み（うち公開に必要な{launch.length}項目は {launchDone}項目が済み）</span>
        {dots}
        <button type="button" className="wz-close" onClick={close} title="いまの手順を覚えておきます。上の帯の「続きから」でいつでも戻れます">閉じる（続きはあとで）</button>
      </div>

      {gate === 'launch-done' && (
        <div className="wz-gate">
          <h2>公開までの設定は、ここまでです</h2>
          <p>{launchDone === launch.length ? 'ページを公開して、予約を受けられる状態になりました。' : `まだ終わっていない手順が${launch.length - launchDone}つあります（上の番号から戻れます）。`}ここから先は、公開した後でよい項目です。お店の状態に合ってきたら「あなたのお店への提案」でもお知らせします。</p>
          {later.length > 0 && <ul>{later.map(s => <li key={s.key}>{s.title}{s.status === 'done' ? '（済）' : ''}</li>)}</ul>}
          <div className="wz-acts">
            {later.some(s => s.status !== 'done') && <button type="button" className="wz-btn" onClick={() => goTo(firstOpen(later) || later[0])}>続けて進める</button>}
            <button type="button" className="wz-ghost" onClick={finish}>ここで終える</button>
          </div>
        </div>
      )}

      {gate === 'all-done' && (
        <div className="wz-gate">
          <h2>{steps.every(s => s.status === 'done') ? '初期設定がすべて終わりました' : '最後の手順まで進みました'}</h2>
          <p>{steps.every(s => s.status === 'done') ? 'これで予約・顧客管理を使い始められます。' : '「あとで」にした手順は、上の帯や「使い方」からいつでも再開できます。'}各画面を初めて開いた時は、ボタンの場所を順に案内します。</p>
          <div className="wz-acts"><button type="button" className="wz-btn" onClick={finish}>管理画面を使い始める</button></div>
        </div>
      )}

      {!gate && current && (
        <div className="wz-body">
          <span className={`wz-phase${current.phase === 'later' ? ' is-later' : ''}`}>{current.phase === 'later' ? '公開後にやること' : '公開までに必要'}・約{current.minutes}分</span>
          <h2 className="wz-title">{steps.indexOf(current) + 1}. {current.title} {current.status === 'done' && <span className="wz-done-mark">済</span>}</h2>
          <p className="wz-why">{current.why}</p>
          {current.parts.length > 1 && (
            <div className="wz-parts">
              {current.parts.map((p, i) => (
                <button key={i} type="button" className={`wz-part${i === part ? ' is-on' : ''}`} onClick={() => setPart(i)}>{i + 1}. {p.label}</button>
              ))}
            </div>
          )}
          {(current.parts[part] || current.parts[0]).hint && <p className="wz-hint">{(current.parts[part] || current.parts[0]).hint}（下の光っている場所です）</p>}
          <details className="wz-how">
            <summary>くわしい手順</summary>
            <ol>{current.how.map((h, i) => <li key={i}>{h}</li>)}</ol>
          </details>
          {msg && <p className="wz-msg" role="alert">{msg}</p>}
          <div className="wz-acts">
            {current.parts.length > 1 && part < current.parts.length - 1
              ? <button type="button" className="wz-btn" onClick={() => setPart(part + 1)}>次の画面へ（{current.parts[part + 1].label}）</button>
              : <button type="button" className="wz-btn" disabled={checking} onClick={checkAndNext}>{checking ? '確かめています…' : current.status === 'done' ? '次へ' : '保存できたので次へ'}</button>}
            {current.status !== 'done' && <button type="button" className="wz-ghost" onClick={skip}>あとでやる</button>}
            {steps.indexOf(current) > 0 && <button type="button" className="wz-link" onClick={back}>前の手順へ</button>}
          </div>
        </div>
      )}
    </div>
  );
}
