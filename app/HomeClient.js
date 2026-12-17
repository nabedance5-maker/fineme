'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { TRACKS, getKnownTrackId } from '@/lib/track';
import { MONITOR_CAMPAIGN, isMonitorOpen, monitorDeadlineShort } from '@/lib/monitor-campaign';


const AXIS_LABELS = { body:'体型・ボディ', eyebrow:'眉毛', fashion:'服・コーデ', hair:'髪・ヘア', skin:'肌・エステ', teeth:'歯・口元', nail:'爪' };
const AXIS_ICONS  = { body:'体', eyebrow:'眉', fashion:'服', hair:'髪', skin:'肌', teeth:'歯', nail:'爪' };

// トップページのジャンル見本市用データ。img は仮素材（Unsplash）。差し替え時は URL を置き換える。
const CATEGORIES = [
  {cat:'gym',      icon:'体',  label:'パーソナルジム',     sub:'体型・姿勢を変える',       img:'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?q=80&w=1000&auto=format&fit=crop', menus:['パーソナルトレーニング','姿勢改善','食事指導']},
  {cat:'eyebrow',  icon:'眉',  label:'眉毛サロン',         sub:'顔の印象を即日変える',     img:'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?q=80&w=1000&auto=format&fit=crop', menus:['眉スタイリング','眉ワックス','間引き']},
  {cat:'fashion',  icon:'服',  label:'ファッション',       sub:'似合う服で自信をつくる',   img:'https://images.unsplash.com/photo-1445205170230-053b83016050?q=80&w=1000&auto=format&fit=crop', menus:['同行ショッピング','コーデ提案']},
  {cat:'hair',     icon:'髪',  label:'ヘア',               sub:'毎朝の自信を変える',       img:'https://images.unsplash.com/photo-1560066984-138dadb4c035?q=80&w=1000&auto=format&fit=crop', menus:['カット','ヘッドスパ','似合わせ相談']},
  {cat:'esthetic', icon:'肌',  label:'肌・エステ',         sub:'清潔感を底上げする',       img:'https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?q=80&w=1000&auto=format&fit=crop', menus:['フェイシャル','肌診断','毛穴ケア']},
  {cat:'colordiagnosis',icon:'色', label:'パーソナルカラー診断', sub:'似合う色で印象が変わる', img:'https://images.unsplash.com/photo-1526045478516-99145907023c?q=80&w=1000&auto=format&fit=crop', menus:['16タイプ診断','シーズン診断']},
  {cat:'bonediagnosis', icon:'骨', label:'骨格診断',           sub:'自分の基準を知る',         img:'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?q=80&w=1000&auto=format&fit=crop', menus:['骨格診断','コーデ提案']},
  {cat:'diagnosis',     icon:'診', label:'診断（総合）',        sub:'複合診断・イメコン',       img:'https://images.unsplash.com/photo-1506126613408-eca07ce68773?q=80&w=1000&auto=format&fit=crop', menus:['総合診断','優先順位の設計']},
  {cat:'consulting',icon:'談', label:'外見トータルサポート', sub:'変容の全体地図を描く',     img:'https://images.unsplash.com/photo-1521791136064-7986c2920216?q=80&w=1000&auto=format&fit=crop', menus:['伴走サポート','計画設計']},
  {cat:'whitening',icon:'歯',  label:'歯のホワイトニング', sub:'笑顔への自信をつくる',     img:'https://images.unsplash.com/photo-1606811841689-23dfddce3e95?q=80&w=1000&auto=format&fit=crop', menus:['オフィスホワイトニング','ホームホワイトニング']},
  {cat:'makeup',   icon:'粧',  label:'メイクアップ',       sub:'清潔感を意図的に演出する', img:'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?q=80&w=1000&auto=format&fit=crop', menus:['メイクレッスン','眉メイク']},
  {cat:'hairremoval',icon:'毛',label:'脱毛',               sub:'なめらかさで印象を変える', img:'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?q=80&w=1000&auto=format&fit=crop', menus:['全身脱毛','髭脱毛','部位別脱毛']},
  {cat:'aga',      icon:'髪',  label:'AGA・薄毛治療',      sub:'髪の悩みと向き合う',       img:'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=1000&auto=format&fit=crop', menus:['AGA相談','内服・外用処方']},
  {cat:'orthodontics',icon:'歯',label:'歯科矯正',          sub:'笑顔の質を長期で変える',   img:'https://images.unsplash.com/photo-1588776814546-1ffcf47267a5?q=80&w=1000&auto=format&fit=crop', menus:['マウスピース矯正','ワイヤー矯正']},
  {cat:'nail',     icon:'爪',  label:'ネイル',             sub:'細部まで気を配る人になる', img:'https://images.unsplash.com/photo-1604654894610-df63bc536371?q=80&w=1000&auto=format&fit=crop', menus:['ネイルケア','甘皮ケア']},
];

// 発揮カテゴリ（出口）：変わった自分を世界に見せる
const STAGE2_CATEGORIES = [
  {cat:'photo',    icon:'写', label:'プロフィール写真撮影', sub:'変わった自分を、最高の一枚に。マッチングアプリの第一印象を決定的に変える。'},
  {cat:'marriage', icon:'婚', label:'婚活サポート',         sub:'自信がついた今が、出会いを本気にするタイミング。変容の先にある、本当の出会いへ。'},
];

// Fineme/Belle Journalの各ブロック。記事の取得有無に関わらず見出し＋「一覧を見る」は
// 常に描画する（JS実行前のクローラーにもリンクが見えるようにするため・2026-10-01）。
// カード一覧は記事が取得できた時だけ表示する。
function JournalBlock({ label, listHref, articles }) {
  return (
    <div className="stack" style={{ marginBottom: '32px' }}>
      <div className="cluster space-between">
        <h2 className="section-title">{label}</h2>
        <Link className="btn btn-ghost" href={listHref}>一覧を見る</Link>
      </div>
      {articles.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px' }}>
          {articles.map(a => (
            <Link key={a.id} href={a._track === 'belle' ? `/belle/journal/${a.slug}` : `/feature/${a.slug}`} style={{ textDecoration: 'none', color: 'inherit' }}>
              <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(236,232,223,0.083)', background: 'rgba(255,255,255,0.03)', transition: 'border-color 0.2s' }}
                onMouseEnter={e => e.currentTarget.style.borderColor = 'rgba(200,164,90,0.4)'}
                onMouseLeave={e => e.currentTarget.style.borderColor = 'rgba(200,164,90,0.15)'}
              >
                {a.thumbnail && (
                  <img src={a.thumbnail} alt={a.title} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', display: 'block' }} />
                )}
                <div style={{ padding: '16px' }}>
                  {a.category && (
                    <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--color-gold)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>{a.category}</span>
                  )}
                  <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.5, margin: '8px 0 6px', fontFamily: 'var(--font-serif)' }}>{a.title}</p>
                  <p style={{ fontSize: '12px', color: 'var(--color-muted)', lineHeight: 1.6, margin: 0 }}>{a.description || a.summary}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

// トップページのジャンル見本市。このセクションの目的は個人向けナビではなく、
// 「このサイトでどんなジャンルの店舗が扱われているか」を示すこと。掲載店舗数は出さない。
// ステージは約4.5秒で自動切替し、タイルのタップでも切り替わる。遷移はステージのボタンからのみ。
function GenreShowcase() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e) => setReduced(e.matches);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', onChange); };
  }, []);

  // index が変わるたびにタイマーを張り直す（タイル選択時も次の自動切替まで4.5秒あく）
  useEffect(() => {
    if (paused || reduced) return undefined;
    timerRef.current = setInterval(() => {
      setIndex((i) => (i + 1) % CATEGORIES.length);
    }, 4500);
    return () => clearInterval(timerRef.current);
  }, [paused, reduced, index]);

  // 次の2件を先読みして、切り替え時に写真が白まないようにする
  useEffect(() => {
    [1, 2].forEach((n) => {
      const im = new Image();
      im.src = CATEGORIES[(index + n) % CATEGORIES.length].img;
    });
  }, [index]);

  const current = CATEGORIES[index];

  return (
    <div>
      <p className="categories-eyebrow">Finemeで探せるお店</p>
      <h2 className="categories-title">外見磨きの専門店、15ジャンル</h2>

      <div
        className="gs-stage"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        onTouchEnd={() => setPaused(false)}
      >
        <img key={current.cat} src={current.img} alt="" className="gs-stage-img" />
        <div className="gs-stage-shade" />
        <div className="gs-stage-body">
          <div className="gs-stage-row">
            <span className="gs-stage-kanji">{current.icon}</span>
            <div>
              <p className="gs-stage-name">{current.label}</p>
              <p className="gs-stage-sub">{current.sub}</p>
            </div>
            <span className="gs-stage-count">{index + 1} / {CATEGORIES.length}</span>
          </div>
          <div className="gs-chips">
            {current.menus.map((m) => (
              <span key={m} className="gs-chip">{m}</span>
            ))}
          </div>
          <Link href={`/search?category=${current.cat}`} className="gs-cta">
            このジャンルの店舗を見る →
          </Link>
        </div>
        {!reduced && (
          <div className="gs-bar">
            <div key={index} className="gs-bar-fill" style={{ opacity: paused ? 0 : 1 }} />
          </div>
        )}
      </div>

      <div className="gs-grid">
        {CATEGORIES.map((c, i) => (
          <button
            key={c.cat}
            type="button"
            className={`gs-tile${i === index ? ' gs-tile-active' : ''}`}
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            <span className="gs-tile-kanji">{c.icon}</span>
            <span className="gs-tile-name">{c.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function HomePage({ initialFinemeArticles = [], initialBelleArticles = [] }) {
  const [diagnosis, setDiagnosis] = useState(null);
  const [diagnosisType, setDiagnosisType] = useState(null); // 'male' | 'belle'
  // 未診断セクションのリンク用。diagnosisTypeは診断データの有無しか見ないため
  // Mirrorだけ経由した人を拾えない。lib/track.js の単一の真実を別途引く
  const [knownTrack, setKnownTrack] = useState(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [stories, setStories] = useState([]);
  // Fineme/Belleで別配列にする（以前は1本のfeaturedArticlesに混在させていたため、
  // クローラーにJournalセクション自体が「男女どちらか不明な1本」にしか見えなかった）
  const [finemeArticles, setFinemeArticles] = useState(initialFinemeArticles);
  const [belleArticles, setBelleArticles] = useState(initialBelleArticles);
  const [isLateNight, setIsLateNight] = useState(false);

  // 深夜帯（22時〜3時JST）だけ迎える言葉を変える。
  // vision.md「競合は夜の沈黙」——一人で自分を責める夜に開かれる前提でトーン設計する
  useEffect(() => {
    const jstHour = (new Date().getUTCHours() + 9) % 24;
    setIsLateNight(jstHour >= 22 || jstHour < 3);
  }, []);

  // 特集記事取得（Supabase経由）。トラック未確定の訪問者（大半の初回訪問者）に
  // 男性向け記事だけを見せていた不具合を修正（でお指摘 2026-09-02）。
  // トラックが分かっている場合はそのトラックの記事のみ、未確定の場合は両トラックを
  // 別々に取得する（Fineme Journal / Belle Journalの2ブロックを常に出す設計のため・
  // Google AIがBelleをほぼ認知していなかった件の対策 2026-10-01）。
  useEffect(() => {
    const kt = getKnownTrackId();
    if (kt === 'fineme') setBelleArticles([]);
    if (kt === 'belle') setFinemeArticles([]);
    if ((kt === 'fineme' || !kt) && !initialFinemeArticles.length) {
      fetch('/api/features?track=fineme')
        .then(r => r.ok ? r.json() : [])
        .then(data => { if (Array.isArray(data) && data.length) setFinemeArticles(data.slice(0, 3).map(a => ({ ...a, _track: 'fineme' }))); })
        .catch(() => {});
    }
    if ((kt === 'belle' || !kt) && !initialBelleArticles.length) {
      fetch('/api/features?track=belle')
        .then(r => r.ok ? r.json() : [])
        .then(data => { if (Array.isArray(data) && data.length) setBelleArticles(data.slice(0, 3).map(a => ({ ...a, _track: 'belle' }))); })
        .catch(() => {});
    }
  }, []);

  // スクリプト（おすすめ・最近閲覧）
  useEffect(() => {
    const srcs = [
      '/scripts/home-reco.js?v=20251016',
      '/scripts/home-recent.js?v=20251016',
    ];
    let loaded = 0;
    srcs.forEach(src => {
      if (document.querySelector(`script[src="${src}"]`)) { loaded++; return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => {
        loaded++;
        if (loaded === srcs.length) document.dispatchEvent(new Event('DOMContentLoaded'));
      };
      document.body.appendChild(s);
    });
  }, []);

  // ログイン状態 + 診断データ読み込み
  useEffect(() => {
    try {
      const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      if (sbKey) {
        const obj = JSON.parse(localStorage.getItem(sbKey) || 'null');
        if (obj?.user?.id) setLoggedIn(true);
      }
    } catch {}
    try {
      const maleRaw = localStorage.getItem('fineme:diagnosis:latest');
      if (maleRaw) {
        setDiagnosis(JSON.parse(maleRaw));
        setDiagnosisType('male');
      } else {
        const belleRaw = localStorage.getItem('fineme:diagnosis:belle');
        if (belleRaw) {
          setDiagnosis(JSON.parse(belleRaw));
          setDiagnosisType('belle');
        }
      }
    } catch {}
    setKnownTrack(getKnownTrackId());
  }, []);

  // 体験談取得
  useEffect(() => {
    fetch('/api/stories?status=approved&limit=3')
      .then(r => r.ok ? r.json() : [])
      .then(data => { if (Array.isArray(data) && data.length) setStories(data.slice(0, 3)); })
      .catch(() => {});
  }, []);

  const compass = diagnosis?.compass_first;

  return (
    <>
      <style>{`
        /* ── Nautical Hero ── */
        .hero-nav {
          position: relative;
          padding: 120px 20px 100px;
          background:
            #0d1117 url('/images/hero-top-pc.svg') center / cover no-repeat;
          overflow: hidden;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
        }
        .hero-nav::after {
          content: '';
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -55%);
          width: 700px;
          height: 700px;
          background: radial-gradient(circle, rgba(13,17,23,0.45) 0%, transparent 65%);
          pointer-events: none;
        }
        @media (max-width: 768px) {
          .hero-nav { background-image: url('/images/hero-top-sp.svg'); }
        }
        .hero-nav-inner { position: relative; z-index: 1; max-width: 640px; margin: 0 auto; }
        .hero-nav-brand {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: .22em;
          color: rgba(200,164,90,0.45);
          text-transform: uppercase;
          margin: 0 0 16px;
        }
        .hero-nav-h1 {
          margin: 0 0 12px;
          line-height: 1;
        }
        .hero-nav-logo {
          width: clamp(220px, 48vw, 420px);
          height: auto;
          display: block;
          margin: 0 auto;
          filter:
            drop-shadow(0 1px 2px rgba(0,0,0,0.65))
            drop-shadow(0 4px 18px rgba(0,0,0,0.55))
            drop-shadow(0 2px 24px rgba(200,164,90,0.30));
        }
        .hero-nav-guide {
          font-family: 'Shippori Mincho', 'Noto Serif', Georgia, serif;
          font-size: clamp(14px, 2vw, 17px);
          color: rgba(232,228,220,0.70);
          line-height: 1.8;
          margin: 0 0 32px;
        }
        .hero-nav-resolve {
          font-family: 'Shippori Mincho', 'Noto Serif', Georgia, serif;
          font-size: clamp(13px, 1.8vw, 15px);
          color: rgba(232,228,220,0.55);
          line-height: 1.85;
          margin: 28px 0 0;
        }
        .hero-nav-resolve strong {
          color: rgba(232,228,220,0.80);
          font-weight: 700;
        }
        .hero-nav-catchcopy {
          font-family: 'Shippori Mincho', 'Noto Serif', Georgia, serif;
          font-size: clamp(18px, 3vw, 24px);
          font-weight: 700;
          color: rgba(232,228,220,0.90);
          margin: 0 0 32px;
          line-height: 1.6;
          letter-spacing: .02em;
        }
        .hero-nav-cta-pair {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          max-width: 560px;
          margin: 0 auto;
        }
        @media (max-width: 480px) {
          .hero-nav-cta-pair { grid-template-columns: 1fr; }
        }
        .hero-gender-col {
          background: rgba(10,13,18,0.42);
          -webkit-backdrop-filter: blur(10px);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255,255,255,0.14);
          border-radius: 12px;
          padding: 16px 14px 14px;
          box-shadow: 0 4px 24px rgba(0,0,0,0.25);
        }
        .hero-gender-col--male { border-color: rgba(236,232,223,0.138); }
        .hero-gender-col--female { border-color: rgba(200,100,140,0.25); }
        .hero-gender-label {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: .1em;
          text-transform: uppercase;
          margin: 0 0 10px;
          text-align: center;
        }
        .hero-gender-label { text-shadow: 0 1px 6px rgba(0,0,0,0.65); }
        .hero-gender-col--male .hero-gender-label { color: rgba(216,182,106,0.95); }
        .hero-gender-col--female .hero-gender-label { color: rgba(232,150,180,0.95); }
        .hero-gender-btns { display: flex; flex-direction: column; gap: 6px; }
        .hero-nav-cta {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
          padding: 10px 12px;
          border-radius: 8px;
          text-decoration: none;
          transition: opacity .18s;
        }
        .hero-nav-cta:hover { opacity: .82; }
        .hero-nav-cta--scan-m {
          background: #c8a45a;
          color: #0d1117;
          border: 1.5px solid rgba(236,232,223,0.3);
        }
        .hero-nav-cta--mirror-m {
          background: rgba(13,17,23,0.45);
          -webkit-backdrop-filter: blur(6px);
          backdrop-filter: blur(6px);
          border: 1.5px solid rgba(200,164,90,0.55);
          color: #d8b66a;
          text-shadow: 0 1px 4px rgba(0,0,0,0.5);
        }
        .hero-nav-cta--scan-f {
          background: rgba(200,100,140,0.85);
          color: #fff;
          border: 1.5px solid rgba(200,100,140,0.85);
        }
        .hero-nav-cta--mirror-f {
          background: rgba(13,17,23,0.45);
          -webkit-backdrop-filter: blur(6px);
          backdrop-filter: blur(6px);
          border: 1.5px solid rgba(200,100,140,0.6);
          color: rgba(240,170,195,1);
          text-shadow: 0 1px 4px rgba(0,0,0,0.5);
        }
        .hero-nav-cta-main { font-size: 13px; font-weight: 700; }
        .hero-nav-cta-sub { font-size: 10px; font-weight: 500; opacity: .75; letter-spacing: .03em; }
        .hero-nav-badges {
          display: flex;
          justify-content: center;
          gap: 8px;
          flex-wrap: wrap;
          margin: 18px 0 20px;
        }
        .hero-nav-badge {
          font-size: 11px;
          font-weight: 600;
          padding: 4px 12px;
          border: 1px solid rgba(236,232,223,0.11);
          color: rgba(200,164,90,0.55);
          border-radius: 2px;
          letter-spacing: .06em;
        }
        /* ── Compass banner (diagnosed) ── */
        .compass-banner { max-width: 580px; margin: 0 auto; display: flex; align-items: center; gap: 14px; padding: 14px 20px; background: rgba(200,164,90,0.06); border: 1px solid rgba(236,232,223,0.138); border-radius: 4px; text-decoration: none; transition: background .15s; margin-top: 32px; }
        .compass-banner:hover { background: rgba(200,164,90,0.12); }
        .compass-banner-body { flex: 1; text-align: left; }
        .compass-banner-label { font-size: 10px; font-weight: 800; color: rgba(200,164,90,0.5); letter-spacing: .12em; text-transform: uppercase; margin: 0 0 3px; }
        .compass-banner-main { font-size: 14px; font-weight: 700; color: rgba(255,255,255,0.85); margin: 0; }
        .compass-banner-arrow { font-size: 14px; color: rgba(200,164,90,0.5); }

        /* ── Steps section ── */
        .steps-section { padding: 72px 20px; background: #151b24; }
        .steps-inner { max-width: 800px; margin: 0 auto; }
        .steps-eyebrow { font-size: 11px; font-weight: 800; color: var(--color-gold, #c8a45a); letter-spacing: .1em; text-transform: uppercase; margin: 0 0 10px; text-align: center; }
        .steps-title { font-family: 'Shippori Mincho', Georgia, serif; font-size: clamp(20px, 3.5vw, 26px); font-weight: 700; color: var(--color-fg, #0d1117); text-align: center; margin: 0 0 8px; }
        .steps-sub { font-size: 14px; color: var(--color-muted, #7a6e65); text-align: center; margin: 0 0 48px; line-height: 1.7; }
        .steps-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; }
        @media (max-width: 640px) { .steps-grid { grid-template-columns: 1fr; gap: 16px; } }
        .step-card { position: relative; padding: 28px 22px 22px; border-radius: 12px; border: 1.5px solid var(--color-border-gold, rgba(236,232,223,0.154)); background: #151b24; box-shadow: 0 4px 24px rgba(0,0,0,0.4); backdrop-filter: blur(8px); }
        .step-card:nth-child(2) { background: var(--color-bg-dark, #0d1117); border-color: rgba(236,232,223,0.193); }
        .step-card:nth-child(2) .step-name { color: #fff; }
        .step-card:nth-child(2) .step-desc { color: rgba(255,255,255,0.6); }
        .step-num { position: absolute; top: -14px; left: 20px; width: 28px; height: 28px; background: var(--color-gold, #c8a45a); color: var(--color-bg-dark, #0d1117); border-radius: 50%; font-size: 12px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
        .step-card:nth-child(2) .step-num { background: var(--color-gold, #c8a45a); color: var(--color-bg-dark, #0d1117); }
        .step-icon { font-size: 32px; margin: 0 0 12px; }
        .step-name { font-size: 15px; font-weight: 800; color: rgba(232,228,220,0.90); margin: 0 0 8px; }
        .step-desc { font-size: 13px; color: rgba(232,228,220,0.55); line-height: 1.65; margin: 0; }
        .steps-cta-wrap { text-align: center; margin-top: 40px; }

        /* ── Sample output ── */
        .sample-section { padding: 64px 20px; background: #151b24; }
        .sample-inner { max-width: 720px; margin: 0 auto; }
        .sample-eyebrow { font-size: 11px; font-weight: 800; color: rgba(200,164,90,0.6); letter-spacing: .1em; text-transform: uppercase; margin: 0 0 10px; text-align: center; }
        .sample-title { font-family: 'Shippori Mincho', Georgia, serif; font-size: clamp(18px,3vw,24px); font-weight: 700; color: #fff; text-align: center; margin: 0 0 32px; }
        .sample-mockup { background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.1); border-radius: 20px; padding: 24px; }
        .sample-compass { display: flex; align-items: flex-start; gap: 14px; background: rgba(255,255,255,.08); border-radius: 14px; padding: 16px 18px; margin-bottom: 16px; border: 1px solid rgba(236,232,223,0.138); }
        .sample-vectors { display: flex; flex-direction: column; gap: 8px; }
        .sample-vec { display: flex; align-items: center; gap: 10px; }
        .sample-vec-bar-track { flex: 1; height: 6px; background: rgba(255,255,255,.1); border-radius: 99px; overflow: hidden; }
        .sample-vec-bar-fill { height: 100%; border-radius: 99px; }
        .sample-vec-label { font-size: 12px; color: rgba(255,255,255,.6); width: 72px; flex-shrink: 0; }
        .sample-vec-gap { font-size: 11px; font-weight: 700; color: rgba(200,164,90,0.8); width: 32px; text-align: right; flex-shrink: 0; }

        /* ── Stories ── */
        .stories-section { padding: 64px 20px; background: #151b24; }
        .stories-inner { max-width: 880px; margin: 0 auto; }
        .stories-eyebrow { font-size: 11px; font-weight: 800; color: var(--color-gold, #c8a45a); letter-spacing: .1em; text-transform: uppercase; margin: 0 0 10px; text-align: center; }
        .stories-title { font-family: 'Shippori Mincho', Georgia, serif; font-size: clamp(18px,3vw,24px); font-weight: 700; color: var(--color-fg, #0d1117); text-align: center; margin: 0 0 32px; }
        .stories-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px,1fr)); gap: 16px; }
        .story-card { background: #151b24; backdrop-filter: blur(8px); border-radius: 12px; padding: 20px; border: 1px solid rgba(232,228,220,0.15); box-shadow: 0 4px 24px rgba(0,0,0,0.4); }
        .story-axis { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; padding: 3px 10px; background: rgba(200,164,90,0.1); color: var(--color-gold, #c8a45a); border-radius: 99px; margin-bottom: 12px; border: 1px solid rgba(236,232,223,0.138); }
        .story-before { font-size: 12px; color: var(--color-muted, #7a6e65); margin: 0 0 6px; }
        .story-after { font-size: 14px; font-weight: 700; color: rgba(232,228,220,0.90); line-height: 1.6; margin: 0; }
        .story-milestone { margin-top: 10px; font-size: 12px; font-weight: 600; color: #c8a45a; background: rgba(200,164,90,0.15); border: 1px solid rgba(236,232,223,0.165); padding: 4px 10px; border-radius: 8px; display: inline-block; }

        /* ── Categories ── */
        .categories-section { padding: 64px 20px 48px; background: #151b24; }
        .categories-inner { max-width: 960px; margin: 0 auto; }
        .categories-eyebrow { font-size: 11px; font-weight: 800; color: var(--color-muted, #7a6e65); letter-spacing: .1em; text-transform: uppercase; margin: 0 0 8px; text-align: center; }
        .categories-title { font-family: 'Shippori Mincho', Georgia, serif; font-size: clamp(16px,2.5vw,20px); font-weight: 700; color: var(--color-fg, #0d1117); text-align: center; margin: 0 0 28px; }
        .cat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
        .cat-card { display: flex; flex-direction: column; align-items: center; padding: 16px 8px; border: 1px solid rgba(232,228,220,0.15); border-radius: 12px; background: #151b24; backdrop-filter: blur(8px); text-decoration: none; color: inherit; transition: background .15s, border-color .15s, box-shadow .15s, transform .12s; gap: 6px; }
        .cat-card:hover { background: rgba(245,240,232,0.92); border-color: var(--color-gold, rgba(236,232,223,0.3)); box-shadow: var(--shadow-gold); transform: translateY(-2px); }
        .cat-icon { font-size: 24px; }
        .cat-label { font-size: 12px; font-weight: 700; color: var(--color-fg, #0d1117); text-align: center; line-height: 1.3; }
        .cat-sub { font-size: 10px; color: var(--color-muted, #7a6e65); text-align: center; line-height: 1.4; }

        /* ── Genre Showcase ── */
        .gs-stage { position: relative; border-radius: 14px; overflow: hidden; border: 1px solid rgba(232,228,220,0.15); background: #0d1420; height: 260px; }
        .gs-stage-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; animation: gs-fade .45s ease; }
        @keyframes gs-fade { from { opacity: 0; } to { opacity: 1; } }
        .gs-stage-shade { position: absolute; inset: 0; background: linear-gradient(200deg, rgba(6,12,22,0.05) 35%, rgba(6,12,22,0.92)); }
        .gs-stage-body { position: absolute; left: 0; right: 0; bottom: 0; padding: 18px 20px 16px; }
        .gs-stage-row { display: flex; align-items: center; gap: 14px; }
        .gs-stage-kanji { font-family: 'Shippori Mincho', Georgia, serif; font-size: 46px; line-height: 1; color: #fff; text-shadow: 0 2px 12px rgba(0,0,0,0.7); }
        .gs-stage-name { font-family: 'Shippori Mincho', Georgia, serif; font-size: 20px; font-weight: 700; color: #fff; margin: 0; }
        .gs-stage-sub { font-size: 12px; color: rgba(232,228,220,0.75); margin: 3px 0 0; }
        .gs-stage-count { margin-left: auto; font-size: 12px; color: var(--color-gold, #c8a45a); border: 1px solid rgba(200,164,90,0.6); padding: 4px 9px; border-radius: 99px; white-space: nowrap; }
        .gs-chips { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
        .gs-chip { font-size: 11px; color: #e6ecf3; background: rgba(255,255,255,0.13); border: 1px solid rgba(255,255,255,0.18); padding: 4px 9px; border-radius: 99px; }
        .gs-cta { display: inline-block; margin-top: 14px; background: var(--color-gold, #c8a45a); color: #14100a; font-weight: 700; font-size: 13px; padding: 10px 18px; border-radius: 10px; text-decoration: none; }
        .gs-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,0.15); }
        .gs-bar-fill { height: 100%; background: var(--color-gold, #c8a45a); animation: gs-progress 4.5s linear forwards; transition: opacity .3s; }
        @keyframes gs-progress { from { width: 0%; } to { width: 100%; } }
        .gs-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 14px; }
        @media (min-width: 641px) { .gs-grid { grid-template-columns: repeat(5, 1fr); } .gs-stage { height: 300px; } }
        .gs-tile { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border-radius: 9px; cursor: pointer; border: 1px solid rgba(232,228,220,0.14); background: rgba(255,255,255,0.04); color: inherit; text-align: left; transition: border-color .15s, background .15s; font-family: inherit; }
        .gs-tile:hover { border-color: rgba(200,164,90,0.6); }
        .gs-tile-active { border-color: var(--color-gold, #c8a45a); background: rgba(200,164,90,0.13); }
        .gs-tile-kanji { font-family: 'Shippori Mincho', Georgia, serif; font-size: 19px; line-height: 1; color: var(--color-fg, #f0ece4); }
        .gs-tile-name { font-size: 11px; font-weight: 700; line-height: 1.3; color: var(--color-fg, #f0ece4); }
      `}</style>

      <main>
        {/* ── Nautical Hero ── */}
        <section className="hero-nav fm-contour">
          <div className="hero-nav-inner">
            <h1 className="hero-nav-h1">
              <img
                src="/assets/images/fineme-logo-final.png"
                alt="Fineme"
                className="hero-nav-logo"
              />
            </h1>
            <p className="hero-nav-catchcopy">{isLateNight ? 'こんな時間に、ひとりで開いてくれてありがとう。' : 'なんとなく、外見がひっかかっている。'}</p>

            <p className="hero-nav-guide">{isLateNight
              ? <>眠れない夜に、少しだけ。<br />質問に答えるか、写真を送るだけで大丈夫です。</>
              : <>質問に答えるか、写真を送るか。<br />それだけで外見の現在地がわかります。</>}</p>

            <div className="hero-nav-cta-pair">
              {/* 男性 */}
              <div className="hero-gender-col hero-gender-col--male">
                <p className="hero-gender-label">男性の外見を変える</p>
                <div className="hero-gender-btns">
                  <Link href="/mirror" className="hero-nav-cta hero-nav-cta--mirror-m">
                    <span className="hero-nav-cta-main">Mirror</span>
                    <span className="hero-nav-cta-sub">写真から他者目線を分析</span>
                  </Link>
                  <Link href="/diagnosis" className="hero-nav-cta hero-nav-cta--scan-m">
                    <span className="hero-nav-cta-main">Me Scan</span>
                    <span className="hero-nav-cta-sub">8軸で外見を自己診断</span>
                  </Link>
                </div>
                <p style={{ fontSize: '9px', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(200,164,90,0.30)', margin: '10px 0 0', textAlign: 'center' }}>Fineme</p>
              </div>
              {/* 女性 */}
              <div className="hero-gender-col hero-gender-col--female">
                <p className="hero-gender-label">女性の外見を変える</p>
                <div className="hero-gender-btns">
                  <Link href="/belle/mirror" className="hero-nav-cta hero-nav-cta--mirror-f">
                    <span className="hero-nav-cta-main">Mirror</span>
                    <span className="hero-nav-cta-sub">写真から他者目線を分析</span>
                  </Link>
                  <Link href="/belle/diagnosis" className="hero-nav-cta hero-nav-cta--scan-f">
                    <span className="hero-nav-cta-main">Me Scan</span>
                    <span className="hero-nav-cta-sub">女性向け外見磨きタイプ診断</span>
                  </Link>
                </div>
                <p style={{ fontSize: '9px', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(200,100,140,0.30)', margin: '10px 0 0', textAlign: 'center' }}>Fineme Belle</p>
              </div>
            </div>

            {/* 診断済みユーザー向けバナー（ログイン済みのみ） */}
            {loggedIn && compass && (
              <Link href={diagnosisType === 'belle' ? '/belle/diagnosis/result' : '/diagnosis/result'} className="compass-banner">
                <span style={{ fontSize: '22px', color: '#c8a45a' }}>◎</span>
                <div className="compass-banner-body">
                  <p className="compass-banner-label">あなたのFineme Compass</p>
                  <p className="compass-banner-main">
                    最初の一手：{AXIS_LABELS[compass]} — New Me Naviを見る →
                  </p>
                </div>
                <span className="compass-banner-arrow">→</span>
              </Link>
            )}

          </div>
        </section>

        {/* ── 3ステップ or 診断済みパネル ── */}
        {diagnosis && loggedIn ? (
          /* 診断済み：Map / Navi へのナビゲーション */
          <section className="steps-section" style={{ background: '#151b24' }}>
            <div className="steps-inner">
              <p className="steps-eyebrow">あなたの変容の旅、進行中</p>
              <h2 className="steps-title">New Me Naviが生成されています</h2>
              <p className="steps-sub">変容プロファイルを確認して、次の一手へ進みましょう。</p>
              <div className="steps-grid" style={{ gridTemplateColumns: '1fr 1fr', maxWidth: '520px', margin: '0 auto' }}>
                <Link href={diagnosisType === 'belle' ? '/belle/diagnosis/result' : '/diagnosis/result'} className="step-card" style={{ textDecoration: 'none', cursor: 'pointer' }}>
                  <div className="step-icon"></div>
                  <p className="step-name">New Me Navi</p>
                  <p className="step-desc">8軸変容プロファイルとFineme Compassを確認する</p>
                </Link>
                <Link href="/mypage/navi" className="step-card" style={{ textDecoration: 'none', cursor: 'pointer' }}>
                  <div className="step-icon"></div>
                  <p className="step-name">New Me Map</p>
                  <p className="step-desc">軸ごとの変容ロードマップと中継地点を確認する</p>
                </Link>
              </div>
              <div className="steps-cta-wrap">
                <Link href={diagnosisType === 'belle' ? '/belle/diagnosis' : '/diagnosis'} className="btn btn-ghost" style={{ fontSize: '13px', padding: '9px 22px' }}>
                  診断をやり直す
                </Link>
              </div>
            </div>
          </section>
        ) : (
          /* 未診断：3ステップ説明（Mirror→Me Scan→Map の推奨フロー） */
          <section className="steps-section">
            <div className="steps-inner">
              <p className="steps-eyebrow">Fineme の使い方</p>
              <h2 className="steps-title">まず「今どう見えているか」を知る。<br />次に「何から変えるか」を決める。</h2>
              <p className="steps-sub">外見改善の最大の障壁は「迷い」だ。Mirror と Me Scan の2ステップで迷いを消し、Map で今日から動き始める。</p>
              <div className="steps-grid">
                <div className="step-card">
                  <div className="step-num">1</div>
                  <div className="step-icon"></div>
                  <p className="step-name">Mirror</p>
                  <p className="step-desc">写真を撮るだけで、他人の目線での外見分析が届く。<strong style={{color:'#c8a45a'}}>「今どう見えているか」の事実</strong>を、正確に把握するところから始める。</p>
                </div>
                <div className="step-card">
                  <div className="step-num">2</div>
                  <div className="step-icon"></div>
                  <p className="step-name">Me Scan</p>
                  <p className="step-desc">8軸の自己診断でゴールと現在地を地図化。Mirrorと照合して<strong style={{color:'#c8a45a'}}>「何を・どの順で変えるか」</strong>を決める。Fineme Compass が最初の一手を指す。</p>
                </div>
                <div className="step-card">
                  <div className="step-num">3</div>
                  <div className="step-icon"></div>
                  <p className="step-name">New Me Map</p>
                  <p className="step-desc">「今日から一人でできること」から積み上げる変容ロードマップ。自走できる習慣と行動の設計図が、軸ごとに整理されて届く。</p>
                </div>
              </div>
              <div className="steps-cta-wrap">
                <Link href={knownTrack ? TRACKS[knownTrack].mirror : '/choose-track?dest=mirror'} className="btn" style={{ fontSize: '15px', padding: '12px 28px' }}>
                  まずMirrorを試す
                </Link>
                <p style={{ marginTop: '10px' }}>
                  <Link href={knownTrack ? TRACKS[knownTrack].diagnosis : '/choose-track?dest=diagnosis'} style={{ fontSize: '13px', color: 'rgba(200,164,90,0.7)', textDecoration: 'none' }}>
                    Me Scanから始める（無料・約3分）→
                  </Link>
                </p>
              </div>
            </div>
          </section>
        )}

        {/* ── サンプル出力プレビュー（ログイン済み診断済み以外） ── */}
        {!(diagnosis && loggedIn) && <section className="sample-section">
          <div className="sample-inner">
            <p className="sample-eyebrow">出力サンプル</p>
            <h2 className="sample-title">こんな「地図」が生成されます</h2>
            <div className="sample-mockup">
              {/* Compass */}
              <div className="sample-compass">
                <span style={{ fontSize: '28px', flexShrink: 0 }}></span>
                <div>
                  <p style={{ fontSize: '10px', fontWeight: 800, color: 'rgba(255,255,255,.4)', margin: '0 0 4px', textTransform: 'uppercase', letterSpacing: '.08em' }}>Fineme Compass — 最初の一手</p>
                  <p style={{ fontSize: '18px', fontWeight: 900, color: '#fff', margin: '0 0 4px' }}>ヘア・髪型</p>
                  <p style={{ fontSize: '12px', color: 'rgba(255,255,255,.55)', margin: 0 }}>→ 客観的なフィードバックを得ることから始める</p>
                </div>
              </div>

              {/* Vector bars */}
              <div className="sample-vectors">
                {[
                  { id: 'hair',    pct: 30, gap: '+5', color: '#6366f1' },
                  { id: 'body',    pct: 55, gap: '+3', color: '#3b82f6' },
                  { id: 'fashion', pct: 45, gap: '+4', color: '#3b82f6' },
                  { id: 'eyebrow', pct: 70, gap: '+2', color: '#6b7280' },
                  { id: 'skin',    pct: 60, gap: '+2', color: '#6b7280' },
                ].map(v => (
                  <div key={v.id} className="sample-vec">
                    <span className="sample-vec-label">{AXIS_LABELS[v.id]}</span>
                    <div className="sample-vec-bar-track">
                      <div className="sample-vec-bar-fill" style={{ width: `${v.pct}%`, background: v.color }} />
                    </div>
                    <span className="sample-vec-gap">{v.gap}</span>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: '16px', textAlign: 'center' }}>
                <p style={{ fontSize: '11px', color: 'rgba(255,255,255,.3)', margin: 0 }}>※ これはサンプルです。あなたの実際の結果は診断後に生成されます。</p>
              </div>
            </div>
          </div>
        </section>}

        {/* ── 変容ストーリー（体験談） ── */}
        <section className="stories-section">
          <div className="stories-inner">
            <p className="stories-eyebrow">変容ストーリー</p>
            <h2 className="stories-title">実際に変わった人たちの記録</h2>
            {stories.length > 0 ? (
              <div className="stories-grid">
                {stories.map(s => (
                  <div key={s.id} className="story-card">
                    {s.axis_id && (
                      <span className="story-axis">
                        {AXIS_LABELS[s.axis_id]}
                      </span>
                    )}
                    {s.concern_before && (
                      <p className="story-before">
                        「{s.concern_before.slice(0, 50)}{s.concern_before.length > 50 ? '…' : ''}」
                      </p>
                    )}
                    {s.change_after && (
                      <p className="story-after">
                        {s.change_after.slice(0, 80)}{s.change_after.length > 80 ? '…' : ''}
                      </p>
                    )}
                    {s.milestone_reached && (
                      <span className="story-milestone">{s.milestone_reached.slice(0, 40)}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="stories-grid">
                {[
                  { axis: 'eyebrow', before: 'Mirrorで「眉の左右差が顔全体をアンバランスに見せている」と指摘された', after: '眉サロンで形を整えた翌日、鏡を見て初めて「あ、整っている」と思えた。小さな変化なのに全然違う。', milestone: '眉サロン初回' },
                  { axis: 'skin',    before: 'スキンケアを何年もしてきたのに、何が正解かずっとわからなかった', after: 'Mapの「洗顔後3分以内に保湿」を1ヶ月続けたら、Mirrorで「肌のツヤが改善」と出た。やっと実感できた。', milestone: '習慣1ヶ月達成' },
                  { axis: 'fashion', before: '服を買っても似合わない気がして、ずっと同じ服を着ていた', after: '体型が変わると、選べる服の幅が広がった。それだけで外出が楽しくなった。', milestone: '3ヶ月継続達成' },
                ].map((s, i) => (
                  <div key={i} className="story-card">
                    <span className="story-axis">{AXIS_LABELS[s.axis]}</span>
                    <p className="story-before">「{s.before}」</p>
                    <p className="story-after">{s.after}</p>
                    <span className="story-milestone">{s.milestone}</span>
                  </div>
                ))}
              </div>
            )}
            <p style={{ textAlign: 'center', fontSize: '12px', color: 'var(--color-muted)', marginTop: '24px' }}>
              <a href="/mypage/story-submit" style={{ color: 'var(--color-gold)', fontWeight: '700', textDecoration: 'none' }}>あなたの変容ストーリーを記録する →</a>
            </p>
          </div>
        </section>

        {/* ── 継続価値：Map の中身を見せる ── */}
        <section style={{ padding: 'clamp(56px,8vw,80px) 20px', background: '#151b24' }}>
          <div style={{ maxWidth: 800, margin: '0 auto' }}>
            <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.18em', color: 'rgba(200,164,90,0.6)', textTransform: 'uppercase', textAlign: 'center', margin: '0 0 10px' }}>
              続けると何が起きるか
            </p>
            <h2 style={{ fontFamily: "'Shippori Mincho', Georgia, serif", fontSize: 'clamp(20px,3.5vw,26px)', fontWeight: 700, color: '#fff', textAlign: 'center', margin: '0 0 8px', lineHeight: 1.5 }}>
              Finemeは「診断で終わる」サービスじゃない。
            </h2>
            <p style={{ fontSize: 14, color: 'rgba(232,228,220,0.55)', textAlign: 'center', margin: '0 0 44px', lineHeight: 1.8 }}>
              Map・チェックイン・Mirror——3つの仕組みが連動して、変化が目に見えていく。
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 16 }}>
              {[
                { icon: '', title: 'New Me Map', sub: '毎日の自走ロードマップ', desc: '「今日家でできること」から積み上げる25〜35ステップ。一人でコツコツ続けられる行動設計図が届く。' },
                { icon: '', title: '週次チェックイン', sub: '7日ごとの振り返り', desc: '先週やれたこと・やれなかったことを確認。できなかったステップは翌週に最適化される。習慣が育まれる。' },
                { icon: '', title: '月次変化レポート', sub: 'Mirrorで変化を確認', desc: '1ヶ月前のMirrorと今のMirrorを比較。外見の変化が数値と言葉で記録される。「変わっている」が見える。' },
              ].map((item, i) => (
                <div key={i} style={{ background: 'rgba(200,164,90,0.04)', border: '1px solid rgba(236,232,223,0.11)', borderRadius: 14, padding: 'clamp(18px,3vw,24px)' }}>
                  <div className="fm-seal" style={{ fontSize: 28, marginBottom: 10 }}>{item.icon}</div>
                  <p style={{ fontSize: 14, fontWeight: 800, color: '#fff', margin: '0 0 4px' }}>{item.title}</p>
                  <p style={{ fontSize: 11, fontWeight: 700, color: 'rgba(200,164,90,0.7)', margin: '0 0 10px', letterSpacing: '0.05em' }}>{item.sub}</p>
                  <p style={{ fontSize: 13, color: 'rgba(232,228,220,0.55)', lineHeight: 1.7, margin: 0 }}>{item.desc}</p>
                </div>
              ))}
            </div>
            <style>{`@media(max-width:640px){.cont-grid{grid-template-columns:1fr!important}}`}</style>
          </div>
        </section>

        {/* ── カテゴリ（ログイン+診断済み：補助ナビ / それ以外：Me Scan誘導） ── */}
        {(loggedIn && diagnosis) ? (
        <section className="categories-section">
          <div className="categories-inner">
            <GenreShowcase />

            {/* ── STEP 2：発揮のステージ ── */}
            <div style={{
              marginTop: '56px',
              paddingTop: '48px',
              borderTop: '1px solid rgba(236,232,223,0.11)',
            }}>
              {/* sec-label */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '20px', height: '1.5px', background: '#c8a45a', borderRadius: '1px', flexShrink: 0 }} />
                <p style={{ fontSize: '9px', fontWeight: 800, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(200,164,90,0.75)', margin: 0, fontFamily: 'var(--font-sans)' }}>
                  Next Stage
                </p>
                <div style={{ flex: 1, height: '1px', background: 'repeating-linear-gradient(90deg,rgba(200,164,90,0.25) 0,rgba(200,164,90,0.25) 4px,transparent 4px,transparent 9px)' }} />
              </div>
              <h3 style={{ fontSize: 'clamp(17px, 3vw, 22px)', fontWeight: 800, fontFamily: 'var(--font-serif)', color: 'var(--color-fg)', marginBottom: '6px' }}>
                自信がついてきたら、発揮するステージへ
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--color-muted)', marginBottom: '24px', lineHeight: 1.75 }}>
                変容は外見を変えることで完結しない。変わった自分を世界に見せて、初めて完成する。
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}>
                {STAGE2_CATEGORIES.map(({ cat, icon, label, sub }) => (
                  <Link key={cat} href={`/search?category=${cat}`} style={{ textDecoration: 'none' }}>
                    <div style={{
                      display: 'flex', gap: '18px', alignItems: 'flex-start',
                      padding: '22px 24px',
                      background: 'linear-gradient(135deg, rgba(200,164,90,0.06) 0%, rgba(13,17,23,0.4) 100%)',
                      border: '1px solid rgba(236,232,223,0.165)',
                      borderRadius: '16px',
                      transition: 'border-color 0.2s, transform 0.2s',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(200,164,90,0.7)'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(200,164,90,0.3)'; e.currentTarget.style.transform = ''; }}
                    >
                      <span style={{ fontSize: '28px', flexShrink: 0, marginTop: '2px' }}>{icon}</span>
                      <div>
                        <p style={{ fontSize: '15px', fontWeight: 800, color: 'var(--color-fg)', margin: '0 0 6px', fontFamily: 'var(--font-serif)' }}>{label}</p>
                        <p style={{ fontSize: '12px', color: 'var(--color-muted)', margin: 0, lineHeight: 1.7 }}>{sub}</p>
                      </div>
                      <span style={{ marginLeft: 'auto', color: 'rgba(200,164,90,0.6)', fontSize: '16px', alignSelf: 'center', flexShrink: 0 }}>→</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

          </div>
        </section>
        ) : (
        /* 未診断：Me Scan への強い誘導 */
        <section style={{ padding: '72px 20px', background: '#151b24', textAlign: 'center' }}>
          <div style={{ maxWidth: '640px', margin: '0 auto' }}>
            <p style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '.16em', color: 'rgba(200,164,90,0.6)', textTransform: 'uppercase', margin: '0 0 16px', fontFamily: 'var(--font-sans)' }}>地図なき旅は迷う</p>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(20px,3.5vw,28px)', fontWeight: 700, color: '#f0ece4', margin: '0 0 16px', lineHeight: 1.5 }}>
              「何を変えるか」を決める前に、<br />あなたの「変容地図」を描く。
            </h2>
            <p style={{ fontSize: '15px', color: 'rgba(255,255,255,0.6)', margin: '0 0 36px', lineHeight: 1.9 }}>
              カテゴリから選ぶことはできる。でも何から始めるべきかは、<br />あなたの現在地を測ってから分かる。<br />
              Me Scanが、8軸の中で「今のあなたに効く順番」を教えてくれる。
            </p>
            <Link href={knownTrack ? TRACKS[knownTrack].diagnosis : '/choose-track?dest=diagnosis'} className="hero-nav-cta">
              Me Scanで地図を描く
            </Link>
            <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.25)', margin: '16px 0 0' }}>約3分 · 匿名 · 登録不要</p>
            <div style={{ marginTop: '48px', paddingTop: '36px', borderTop: '1px solid rgba(255,255,255,0.06)', textAlign: 'left' }}>
              <GenreShowcase />
            </div>
          </div>
        </section>
        )}

        {/* ── おすすめサービス ── */}
        <section className="section">
          <div className="container stack">
            <div className="cluster space-between">
              <h2 className="section-title">おすすめのガイド</h2>
              <Link className="btn btn-ghost" href="/search">もっと見る</Link>
            </div>
            <div className="features-grid">
              <div id="top-reco"></div>
            </div>
          </div>
        </section>

        {/* ── 最近閲覧 ── */}
        <section className="section" id="recent-section" style={{ display: 'none' }}>
          <div className="container stack">
            <div className="cluster space-between">
              <h2 className="section-title">最近見たガイド</h2>
              <Link className="btn btn-ghost" href="/mypage/history">履歴を見る</Link>
            </div>
            <div className="features-grid">
              <div id="top-recent"></div>
            </div>
          </div>
        </section>

        {/* ── 特集（Fineme Journal / Belle Journal） ── */}
        {/* トラック未確定・取得前でも見出し＋一覧リンクは必ず描画する（クローラー対策） */}
        <section className="section">
          <div className="container stack">
            {(!knownTrack || knownTrack === 'fineme') && (
              <JournalBlock label="Fineme Journal" listHref="/feature" articles={finemeArticles} />
            )}
            {(!knownTrack || knownTrack === 'belle') && (
              <JournalBlock label="Belle Journal" listHref="/belle/journal" articles={belleArticles} />
            )}
          </div>
        </section>

        {/* 店舗の方へ：無料モニター店舗の募集（2026-11-16。切り替え・締切は lib/monitor-campaign.js） */}
        {isMonitorOpen() && (
          <aside aria-label="店舗の方へのお知らせ" style={{ padding: '0 20px', margin: '8px 0 40px' }}>
            <Link href="/provider/join#monitor" style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px', padding: '14px 20px', border: '1px solid rgba(200,164,90,0.35)', borderRadius: '12px', background: 'rgba(200,164,90,0.06)', textDecoration: 'none' }}>
              <span style={{ display: 'grid', gap: '2px', minWidth: 0 }}>
                <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.12em', color: 'rgba(200,164,90,0.85)' }}>店舗の方へ</span>
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#f0ece4', lineHeight: 1.6 }}>無料モニター店舗を募集しています（{MONITOR_CAMPAIGN.slots}店限定・{monitorDeadlineShort()}）</span>
              </span>
              <span style={{ fontSize: '13px', color: 'rgba(200,164,90,0.9)', whiteSpace: 'nowrap' }}>詳しく見る →</span>
            </Link>
          </aside>
        )}

        {/* FAQ Section */}
        <section style={{ padding: '80px 24px', background: '#11161e', borderTop: '1px solid rgba(236,232,223,0.066)' }}>
          <div style={{ maxWidth: '720px', margin: '0 auto' }}>
            <p style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.18em', color: 'rgba(200,164,90,0.7)', textTransform: 'uppercase', margin: '0 0 12px', textAlign: 'center' }}>FAQ</p>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(22px, 4vw, 32px)', fontWeight: 700, color: 'var(--color-heading)', textAlign: 'center', margin: '0 0 48px', lineHeight: 1.4 }}>よくある質問</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[
                { q: 'Finemeとは何ですか？', a: 'Finemeは外見を起点に自信を再設計するプラットフォームです。男性向けのFinemeと女性向けのBelleの2トラックで構成され、診断・AI分析・ガイドマッチングを提供しています。' },
                { q: 'Fineme Belleとは何ですか？', a: 'Fineme Belleは女性向けの外見磨きタイプ診断・変容ロードマップサービスです。眉・ヘア・ファッション・スキンなど8軸のMe Scanから、あなただけのBelleコンパス（最初の一手）を生成します。/belleからアクセスできます。' },
                { q: 'Me Scanとは何ですか？料金はかかりますか？', a: 'Me Scanは無料の外見磨きタイプ診断です。複数軸の問診形式でスキャンし、あなたの「最優先の一手（コンパス）」を特定します。男性版・女性版Belle それぞれに用意しています（どちらも8軸）。無料でご利用いただけます。' },
                { q: 'Fineme Mirrorとは何ですか？', a: '写真1枚でAIが外見を最大7軸で分析するサービスです。眉・目元／肌・清潔感／ヘア／表情・雰囲気／姿勢／体型／服装などの改善点を具体的にフィードバックします。写真は非公開のストレージに保存されます。無料プレビューのみの場合は7日を目安に写真が自動削除され、残るのは分析結果のテキストのみです。購入済みの分析は、レポートの再表示のため写真も保存されます。' },
                { q: 'Fineme Mirrorの料金は？', a: '¥500（単発）または¥780/月（月額）でご利用いただけます。' },
                { q: '外見を改善するには何から始めればいいですか？', a: 'まずはMe Scan（無料の外見磨きタイプ診断）で自分の「コンパス（最優先の一手）」を把握することをおすすめします。一般的には眉毛の整えが最もコストパフォーマンスが高く、最初の一手に最適です。' },
                { q: '清潔感を出すにはどうすればいいですか？', a: '清潔感の土台は眉毛・髪・肌の3つです。特に眉毛は最も即効性が高く、1〜2回のサロン施術で劇的に印象が変わります。次に髪型を整え、肌のスキンケアを日課にすることをおすすめします。' },
                { q: '眉毛を整えるにはどうすればいいですか？', a: '初回は眉サロンに行くことを強くおすすめします。自己流では左右差や形の失敗リスクが高いためです。サロンで形を作ってもらった後、自宅でのメンテナンスに移行するのが最短で綺麗な眉を手に入れる方法です。' },
                { q: '外見改善にかかる費用はどのくらいですか？', a: '眉サロン（初回¥3,000〜）から始めれば最低限の費用で大きな変化が得られます。全体的には月¥10,000〜¥30,000程度の継続投資でかなりの変化が期待できます。' },
                { q: '外見と自己肯定感の関係は？', a: '外見改善は自己肯定感を高める有効な手段の一つです。鏡を見るたびに「なんか違う」という感覚が消えることで、行動の自信につながります。見た目を変えることは「自分が変われる」という体験を積むことでもあります。' },
              ].map(({ q, a }, i) => (
                <details key={i} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(236,232,223,0.083)', borderRadius: '10px', overflow: 'hidden' }}>
                  <summary style={{ padding: '18px 20px', fontWeight: 700, fontSize: '15px', color: 'var(--color-heading)', cursor: 'pointer', listStyle: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <span>{q}</span>
                    <span style={{ fontSize: '18px', color: 'var(--color-gold)', flexShrink: 0, lineHeight: 1 }}>+</span>
                  </summary>
                  <div style={{ padding: '0 20px 18px', fontSize: '14px', lineHeight: 1.8, color: 'var(--color-text)' }}>{a}</div>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
