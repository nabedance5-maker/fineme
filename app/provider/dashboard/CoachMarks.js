'use client';
// 画面の案内（コーチマーク）。2026-11-30 初回利用評価：主要画面を初めて開いた時に、ボタン・場所を光らせて吹き出しで順に案内する。
//  - 案内の中身は lib/coach-tours.js。見終えたかどうかはログインした人ごとにサーバーへ残す（/api/provider/tours）
//  - 「スキップ」「閉じる」「Esc」でいつでも終われる。終えた案内は同じ人には二度と自動で出さない
//  - 使い方タブからいつでも見直せる（window の 'pd-play-tour' イベント）
//  - 案内のある画面（とカルテ）の上には「この画面の案内を見る」ボタンを出し、2回目以降もその場で見直せる（2026-12-05）
//  - 初期設定ウィザード中・はじめの質問・お申し込みの確認が出ている間は自動で出さない
// ライブラリは使わず、光らせる枠（周りを暗くする影）と吹き出しだけを自前で描く（依存を増やさないため）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COACH_TOURS } from '@/lib/coach-tours';
import { goToTab } from './consultant-api';

export const PLAY_TOUR_EVENT = 'pd-play-tour';

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}
async function api(method, body) {
  const t = getToken();
  if (!t) return null;
  const res = await fetch('/api/provider/tours', {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return res.json().catch(() => null);
}
function currentTab() {
  return document.querySelector('.tab-btn.active[data-tab]')?.dataset.tab || new URLSearchParams(location.search).get('tab') || '';
}
function visible(el) {
  if (!el || !el.getClientRects().length) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none';
}
function findTarget(sel) { return [...document.querySelectorAll(sel)].find(visible) || null; }
// 他の大きな画面が出ている間は自動で始めない
function blocked() {
  return document.body.classList.contains('pd-wizard-on') || !!document.querySelector('.pob-overlay, .pcg-overlay');
}
function modalOpen(sel) {
  const el = document.querySelector(sel);
  return !!el && el.style.display !== 'none' && visible(el);
}

const CSS = `
.cm-spot { position: fixed; z-index: 10000; border-radius: 10px; box-shadow: 0 0 0 9999px rgba(10,15,30,.58); pointer-events: none; outline: 2px solid #c9a84c; outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { .cm-spot { transition: top .2s ease, left .2s ease, width .2s ease, height .2s ease; } }
.cm-pop { position: fixed; z-index: 10001; width: min(340px, calc(100vw - 24px)); background: #fff; color: #1a1410; border-radius: 14px; box-shadow: 0 12px 40px rgba(10,15,30,.28); padding: 14px 16px 12px; display: grid; gap: 8px; }
.cm-step { font-size: 11px; font-weight: 800; letter-spacing: .06em; color: #8a6a17; }
.cm-title { margin: 0; font-size: 15px; line-height: 1.45; }
.cm-text { margin: 0; font-size: 13px; line-height: 1.7; color: rgba(26,20,16,.8); }
.cm-acts { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
.cm-skip { border: 0; background: none; color: rgba(26,20,16,.55); font-size: 12.5px; cursor: pointer; padding: 8px 4px; min-height: 36px; margin-right: auto; text-decoration: underline; text-underline-offset: 3px; }
.cm-back { border: 1px solid rgba(26,20,16,.16); background: #fff; border-radius: 999px; padding: 7px 14px; font-size: 12.5px; font-weight: 700; cursor: pointer; color: #1a1410; min-height: 36px; }
.cm-next { border: 0; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 800; cursor: pointer; color: #1a1410; background: linear-gradient(180deg, #e8cf7e, #c9a84c); min-height: 36px; }
.cm-pop button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
`;
const REPLAY_CSS = `
.cm-replay { margin: 0 0 8px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid rgba(201,168,76,.55); background: #fffaf0; color: #6b5212; border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 700; cursor: pointer; min-height: 32px; font-family: inherit; }
.cm-replay:hover { background: #fdf1d6; }
.cm-replay:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
.cm-replay-mark { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid currentColor; font-size: 10px; line-height: 1; }
`;
// 今の画面に出す「案内を見る」ボタンの場所。カルテが開いていればカルテの見出しの下、そうでなければ今の画面の一番上
function replaySpot() {
  if (modalOpen('#customer-detail-modal')) {
    const card = document.querySelector('#customer-detail-modal .cal-modal-card');
    const before = document.getElementById('cust-modal-badges');
    if (card && before && before.parentNode === card) return { key: 'karte', parent: card, before };
    return null;
  }
  const tab = currentTab();
  const key = Object.keys(COACH_TOURS).find(k => COACH_TOURS[k].tab === tab && !COACH_TOURS[k].trigger);
  const pane = key && document.getElementById(`tab-${tab}`);
  return pane ? { key, parent: pane, before: null } : null;
}

export default function CoachMarks() {
  const [tour, setTour] = useState(null); // { key, steps:[{el, title, text}] }
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const seenRef = useRef(null);
  const pendingKarte = useRef(false);
  const popRef = useRef(null);
  const tourRef = useRef(null);
  tourRef.current = tour;
  const [replay, setReplay] = useState(null); // { key, el }
  const hostsRef = useRef({});

  // 「この画面の案内を見る」ボタンを今の画面に置き直す（画面の切り替え・カルテの開け閉めのたびに呼ぶ）
  const syncReplay = useCallback(() => {
    const spot = replaySpot();
    if (!spot) { setReplay(r => (r ? null : r)); return; }
    let el = hostsRef.current[spot.key];
    if (!el) {
      el = document.createElement('div');
      el.className = 'cm-replay-host';
      el.style.textAlign = 'right'; // 中身が無い時は高さ0（余白はボタン側に持たせる）
      hostsRef.current[spot.key] = el;
    }
    const before = spot.before || spot.parent.firstChild;
    if (el.parentNode !== spot.parent || (spot.before && el.nextSibling !== spot.before)) spot.parent.insertBefore(el, before === el ? el.nextSibling : before);
    setReplay(r => (r && r.key === spot.key && r.el === el ? r : { key: spot.key, el }));
  }, []);

  const markSeen = useCallback(key => {
    if (seenRef.current) seenRef.current.add(key);
    api('POST', { key });
  }, []);

  const start = useCallback((key, { force = false } = {}) => {
    const def = COACH_TOURS[key];
    if (!def || tourRef.current) return false;
    if (!force && (seenRef.current?.has(key) || blocked())) return false;
    const steps = def.steps.map(s => ({ ...s, el: findTarget(s.target) })).filter(s => s.el);
    if (!steps.length) return false;
    setTour({ key, steps });
    setI(0);
    return true;
  }, []);

  const end = useCallback(() => {
    const t = tourRef.current;
    if (t) markSeen(t.key);
    setTour(null);
    setRect(null);
  }, [markSeen]);

  // 見終えた案内を読み、今の画面の案内を出す。以後は画面を切り替えるたびに確かめる
  useEffect(() => {
    let alive = true;
    let timer;
    const tryTab = tab => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!alive || !seenRef.current) return;
        if (tab !== currentTab()) return;
        const key = Object.keys(COACH_TOURS).find(k => COACH_TOURS[k].tab === tab && !COACH_TOURS[k].trigger);
        if (key) start(key);
      }, 1200);
    };
    api('GET').then(d => {
      if (!alive) return;
      seenRef.current = new Set(d?.seen || []);
      // 読み込めなかった時（通信エラー）は、毎回出してしまわないよう今回は出さない
      if (d) tryTab(currentTab());
    });
    const onClick = e => {
      const btn = e.target.closest?.('.tab-btn[data-tab], [data-goto-tab]');
      if (!btn) return;
      // 案内の途中で別の画面に移った時は、その案内は終えたことにする
      if (tourRef.current) end();
      const tab = btn.dataset.tab || btn.dataset.gotoTab;
      tryTab(tab);
      setTimeout(syncReplay, 60);
    };
    document.addEventListener('click', onClick, true);

    // カルテを初めて開いた時の案内
    const modal = document.getElementById('customer-detail-modal');
    let mo;
    if (modal) {
      mo = new MutationObserver(() => {
        syncReplay();
        if (!modalOpen('#customer-detail-modal')) { if (tourRef.current?.key === 'karte') end(); return; }
        if (tourRef.current) return;
        const force = pendingKarte.current;
        setTimeout(() => {
          if (!modalOpen('#customer-detail-modal')) return;
          if (start('karte', { force }) && force) pendingKarte.current = false;
        }, 700);
      });
      mo.observe(modal, { attributes: true, attributeFilter: ['style'] });
    }

    // 使い方タブからの「もう一度見る」
    const onPlay = e => {
      const key = e?.detail?.key;
      const def = COACH_TOURS[key];
      if (!def) return;
      if (tourRef.current) end();
      if (def.trigger) {
        pendingKarte.current = true;
        goToTab(def.tab);
        window.showToast?.('お客様の名前を押してカルテを開くと、案内が始まります');
        return;
      }
      if (currentTab() !== def.tab) goToTab(def.tab);
      setTimeout(() => start(key, { force: true }), 900);
    };
    window.addEventListener(PLAY_TOUR_EVENT, onPlay);
    // 画面の切り替え（タブの active の付け外し）でもボタンを置き直す
    const paneMo = new MutationObserver(() => syncReplay());
    document.querySelectorAll('.tab-pane').forEach(p => paneMo.observe(p, { attributes: true, attributeFilter: ['class'] }));
    syncReplay();
    return () => {
      paneMo.disconnect();
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener(PLAY_TOUR_EVENT, onPlay);
      mo?.disconnect();
    };
  }, [start, end, syncReplay]);

  // 光らせる場所を画面の真ん中に寄せて、枠の位置を測る（画面の大きさが変わったら測り直す）
  const step = tour?.steps[i] || null;
  useEffect(() => {
    if (!step) return;
    if (!document.contains(step.el) || !visible(step.el)) {
      const again = findTarget(step.target);
      if (again) step.el = again;
      else { if (i < tour.steps.length - 1) setI(i + 1); else end(); return; }
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    step.el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center', inline: 'nearest' });
    const measure = () => {
      const r = step.el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    const t = setTimeout(measure, reduce ? 0 : 320);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { clearTimeout(t); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step, i]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc で終える・吹き出しに読み上げのフォーカスを移す
  useEffect(() => {
    if (!tour) return;
    const onKey = e => { if (e.key === 'Escape') end(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tour, end]);
  useEffect(() => { if (rect) popRef.current?.focus({ preventScroll: true }); }, [i, !!rect]); // eslint-disable-line react-hooks/exhaustive-deps

  const replayBtn = replay && !tour && document.contains(replay.el)
    ? createPortal(
      <>
        <style>{REPLAY_CSS}</style>
        <button type="button" className="cm-replay" onClick={() => start(replay.key, { force: true })}
          aria-label={`${COACH_TOURS[replay.key]?.label || 'この画面'}の案内をもう一度見る`}>
          <span className="cm-replay-mark" aria-hidden="true">?</span>この画面の案内を見る
        </button>
      </>,
      replay.el,
    )
    : null;

  if (!tour || !step || !rect || typeof document === 'undefined') return replayBtn;
  const pad = 6;
  const spot = { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
  // 吹き出し：下に入れば下、入らなければ上。大きい要素（画面の半分以上）は画面の下に重ねる
  const vw = window.innerWidth, vh = window.innerHeight;
  const popW = Math.min(340, vw - 24), popH = 190;
  let top;
  if (spot.top + spot.height + 12 + popH <= vh) top = spot.top + spot.height + 12;
  else if (spot.top - 12 - popH >= 0) top = spot.top - 12 - popH;
  else top = vh - popH - 12;
  const left = Math.max(12, Math.min(vw - popW - 12, spot.left + spot.width / 2 - popW / 2));
  const last = i === tour.steps.length - 1;
  const label = COACH_TOURS[tour.key]?.label || '';

  return createPortal(
    <>
      <style>{CSS}</style>
      <div className="cm-spot" style={spot} aria-hidden="true" />
      <div className="cm-pop" ref={popRef} style={{ top, left }} role="dialog" aria-modal="false" aria-labelledby="cm-title" aria-describedby="cm-text" tabIndex={-1}>
        <span className="cm-step">{label}の案内　{i + 1} / {tour.steps.length}</span>
        <h3 className="cm-title" id="cm-title">{step.title}</h3>
        <p className="cm-text" id="cm-text">{step.text}</p>
        <div className="cm-acts">
          <button type="button" className="cm-skip" onClick={end}>{last ? '閉じる' : 'スキップ'}</button>
          {i > 0 && <button type="button" className="cm-back" onClick={() => setI(i - 1)}>戻る</button>}
          <button type="button" className="cm-next" onClick={() => (last ? end() : setI(i + 1))}>{last ? 'わかった' : '次へ'}</button>
        </div>
      </div>
    </>,
    document.body,
  );
}
