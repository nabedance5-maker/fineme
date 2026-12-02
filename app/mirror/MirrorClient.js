'use client';
import { useState, useRef, useEffect, useCallback, Suspense } from 'react';
import PixelPurchase from './_PixelPurchase';
import { setTrackOnce, syncTrackWithServer } from '@/lib/track';
import { getLocalAttributes, hasRequiredAttributes, syncAttributesWithServer } from '@/lib/attributes';
import AttributeStep from '@/app/_components/AttributeStep';
import MirrorReportCard from '@/app/_components/MirrorReportCard';
import ReferralInvite from '@/app/_components/ReferralInvite';
import { axisGlyph } from '@/lib/axis-glyph';

const LS_SESSIONS_KEY = 'fineme:mirror:sessions'; // ['session_id1', 'session_id2', ...]
const LS_TRIAL_MONTH_KEY = 'fineme:mirror:freeTrialMonth';
const LS_LAST_ACTIVE_KEY = 'fineme:mirror:lastActiveAt';
const RESTORE_WINDOW_MS = 10 * 60 * 1000; // 直近10分以内のセッションのみ自動復元（それ以前は新規分析の邪魔になる）

function currentMonthJST() {
  const jst = new Date(Date.now() + 9 * 3600000);
  return `${jst.getUTCFullYear()}-${String(jst.getUTCMonth() + 1).padStart(2, '0')}`;
}

function saveSessionToLocal(sessionId) {
  try {
    const existing = JSON.parse(localStorage.getItem(LS_SESSIONS_KEY) || '[]');
    if (!existing.includes(sessionId)) {
      existing.unshift(sessionId);
      localStorage.setItem(LS_SESSIONS_KEY, JSON.stringify(existing.slice(0, 10)));
    }
    localStorage.setItem(LS_LAST_ACTIVE_KEY, String(Date.now()));
  } catch {}
}

function getLocalSessionIds() {
  try { return JSON.parse(localStorage.getItem(LS_SESSIONS_KEY) || '[]'); } catch { return []; }
}

function parseCompassAction(text) {
  const urlMatch = text.match(/→\s*(\/[^\s」\n]+)/);
  const url = urlMatch ? urlMatch[1].replace(/」/g, '') : null;
  const cleanText = url ? text.slice(0, text.indexOf('→')).trim() : text;
  return { cleanText, url };
}

const POTENTIAL_COLORS = {
  '高': { bg: 'rgba(200,164,90,0.12)', border: 'rgba(236,232,223,0.275)', text: '#c8a45a', label: '変容余地 高' },
  '中': { bg: 'rgba(100,160,255,0.10)', border: 'rgba(100,160,255,0.4)', text: '#7aadff', label: '変容余地 中' },
  '低': { bg: 'rgba(80,200,140,0.10)', border: 'rgba(80,200,140,0.4)', text: '#50c88c', label: 'すでに整っている' },
};

// 画像をCanvas経由で多段階圧縮・base64化（最終出力 < 4MB を保証）
async function compressImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);

      function drawToCanvas(maxPx) {
        let { width, height } = img;
        if (width > maxPx || height > maxPx) {
          if (width > height) { height = Math.round(height * maxPx / width); width = maxPx; }
          else { width = Math.round(width * maxPx / height); height = maxPx; }
        }
        const c = document.createElement('canvas');
        c.width = width; c.height = height;
        c.getContext('2d').drawImage(img, 0, 0, width, height);
        return c;
      }

      const LIMIT = 4 * 1024 * 1024; // 4MB
      // 段階: [最大辺px, JPEG品質]
      const passes = [[1200, 0.85], [1200, 0.65], [900, 0.65], [720, 0.55], [600, 0.45]];
      for (const [maxPx, q] of passes) {
        const canvas = drawToCanvas(maxPx);
        const base64 = canvas.toDataURL('image/jpeg', q).split(',')[1];
        if (base64.length <= LIMIT) { resolve({ base64, media_type: 'image/jpeg' }); return; }
      }
      // フォールバック（ほぼ到達しないが念のため）
      const canvas = drawToCanvas(480);
      resolve({ base64: canvas.toDataURL('image/jpeg', 0.40).split(',')[1], media_type: 'image/jpeg' });
    };
    img.onerror = reject;
    img.src = url;
  });
}

export default function MirrorPage() {
  const [state, setState] = useState('idle'); // idle | analyzing | preview | full
  const [sessionId, setSessionId] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [error, setError] = useState('');
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [pastSessions, setPastSessions] = useState([]);
  const [subStatus, setSubStatus] = useState(null); // { isActive, mirrorFreeRemaining }
  const [fbAccuracy, setFbAccuracy] = useState(0);
  const [fbRevisit, setFbRevisit] = useState(0);
  const [fbComment, setFbComment] = useState('');
  const [fbSent, setFbSent] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [myUserId, setMyUserId] = useState(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [curatedPosts, setCuratedPosts] = useState({});
  const [needsAttrs, setNeedsAttrs] = useState(false);
  const [attrsChecked, setAttrsChecked] = useState(false);
  const [photoType, setPhotoType] = useState(null); // null | 'face' | 'body'
  const [mirrorConsent, setMirrorConsent] = useState(false);
  const [mirrorConsentChecked, setMirrorConsentChecked] = useState(false); // 初回判定が終わるまでチェックボックスの誤表示を防ぐ
  const [trialUsedThisMonth, setTrialUsedThisMonth] = useState(false);
  const [trialApplied, setTrialApplied] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportContent, setReportContent] = useState(null);
  const [reportPhotoUrl, setReportPhotoUrl] = useState(null);
  const [tierComparison, setTierComparison] = useState(null);
  // 再読み込み・過去の結果を開いた時は「分析中」でなく「前回の結果を表示中」と出す（2026-11-22）
  const [restoring, setRestoring] = useState(false);
  // レポート生成が失敗した時に何も出ない穴を塞ぐ（2026-11-22）
  const [reportFailed, setReportFailed] = useState(false);
  const fileInputRef = useRef(null);
  // 直前に分析へ送った写真（圧縮済み）。失敗した時に「同じ写真でもう一度試す」で選び直さずに送り直す
  // （分析中の表示に切り替わる時に写真の選択欄が作り直され、選んだファイルが消えるため）
  const lastPhotoRef = useRef(null);
  const dropRef = useRef(null);

  // Stripe支払い完了後のリダイレクト処理 + 過去セッション読み込み
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sid = params.get('session_id');
    const purchased = params.get('purchased');

    // 友達紹介リンク（?ref=uuid）を捕捉して保存
    const refParam = params.get('ref');
    if (refParam) { try { localStorage.setItem('fineme:mirror:ref', refParam); } catch {} }

    if (sid && purchased === '1') {
      setState('analyzing');
      setRestoring(true);
      setSessionId(sid);
      saveSessionToLocal(sid);
      fetch(`/api/mirror/result?session_id=${sid}`)
        .then(r => r.json())
        .then(data => {
          if (data.paid && data.analysis) {
            setAnalysis(data.analysis);
            setTrialApplied(!!data.trial_applied);
            // state='analyzing'のまま維持し、レポート生成完了で初めて'full'にする
            // （コンテナが切り替わって表示が途切れて見えるのを防ぐ）
            triggerReportGeneration(sid).then(() => setState('full'));
            window.history.replaceState({}, '', '/mirror');
          } else {
            setError('支払確認中にエラーが発生しました。しばらくしてから再度お試しください。');
            setState('idle');
          }
        })
        .catch(() => { setError('通信エラーが発生しました。'); setState('idle'); });
      return;
    }

    if (sid) {
      // ログイン後のリダイレクト等でsession_idが付いている場合、プレビューを復元
      setState('analyzing');
      setRestoring(true);
      setSessionId(sid);
      saveSessionToLocal(sid);
      fetch(`/api/mirror/result?session_id=${sid}`)
        .then(r => r.json())
        .then(data => {
          if (data.analysis) {
            setAnalysis(data.analysis);
            setTrialApplied(!!data.trial_applied);
            if (data.paid) {
              triggerReportGeneration(sid).then(() => setState('full'));
            } else {
              setState('preview');
            }
          } else {
            setState('idle');
          }
        })
        .catch(() => setState('idle'));
      window.history.replaceState({}, '', '/mirror');
    } else {
      // URLにsession_idが無い通常訪問時も、直前（10分以内）の分析結果があれば復元する
      // （別ページへ移動して戻ってきた際に結果が消えたように見えるのを防ぐ。ただし
      // 時間が経った再訪問では新規分析の邪魔になるため、直近だけに限定する）
      let lastActiveRecent = false;
      try {
        const lastActiveAt = Number(localStorage.getItem(LS_LAST_ACTIVE_KEY) || 0);
        lastActiveRecent = lastActiveAt > 0 && (Date.now() - lastActiveAt) < RESTORE_WINDOW_MS;
      } catch {}
      const lastId = lastActiveRecent ? getLocalSessionIds()[0] : null;
      if (lastId) {
        setState('analyzing');
        setRestoring(true);
        setSessionId(lastId);
        fetch(`/api/mirror/result?session_id=${lastId}`)
          .then(r => r.json())
          .then(data => {
            if (data.analysis) {
              setAnalysis(data.analysis);
              setTrialApplied(!!data.trial_applied);
              if (data.paid) {
                triggerReportGeneration(lastId).then(() => setState('full'));
              } else {
                setState('preview');
              }
            } else {
              setState('idle');
            }
          })
          .catch(() => setState('idle'));
      }
    }

    let authUserId = null, authToken = null;
    try {
      const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      if (sbKey) {
        const obj = JSON.parse(localStorage.getItem(sbKey) || 'null');
        authUserId = obj?.user?.id || null;
        authToken = obj?.access_token || null;
      }
    } catch {}
    if (authUserId) setMyUserId(authUserId);

    // 属性（年代）が必須（でお指摘 2026-08-01）。写真アップロードの前に確認する
    (async () => {
      const attrs = authToken ? await syncAttributesWithServer() : getLocalAttributes();
      setNeedsAttrs(!hasRequiredAttributes(attrs));
      setAttrsChecked(true);
    })();

    // Mirror初回同意（でお指摘 2026-08-12: 顔写真の第三者AI送信・保存を伴うため
    // 明示的な同意チェックを一度だけ取る）。localStorageに無くてもログイン済みなら
    // サーバー側の同意記録（他端末での同意）を確認する
    (async () => {
      let consented = false;
      try { consented = localStorage.getItem('fineme:mirror:privacyConsent') === '1'; } catch {}
      if (!consented && authToken) {
        try {
          const res = await fetch('/api/me/profile', { headers: { Authorization: `Bearer ${authToken}` } });
          if (res.ok) {
            const data = await res.json();
            if (data.mirror_privacy_consent_at) {
              consented = true;
              try { localStorage.setItem('fineme:mirror:privacyConsent', '1'); } catch {}
            }
          }
        } catch {}
      }
      setMirrorConsent(consented);
      setMirrorConsentChecked(true);
    })();

    // ゲスト時代（未ログイン決済）のMirrorセッションをログイン中のアカウントに紐付ける
    if (authUserId && authToken) {
      const localIdsForClaim = getLocalSessionIds();
      if (localIdsForClaim.length) {
        fetch('/api/mirror/claim-sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
          body: JSON.stringify({ session_ids: localIdsForClaim }),
        }).catch(() => {});
      }
    }

    const loadPastSessions = async () => {
      const localIds = getLocalSessionIds();
      if (!authUserId && !localIds.length) return;
      const url = authUserId
        ? `/api/mirror/sessions?user_id=${authUserId}`
        : `/api/mirror/sessions?ids=${localIds.join(',')}`;
      try {
        const res = await fetch(url, { headers: authUserId && authToken ? { Authorization: `Bearer ${authToken}` } : {} });
        const data = await res.json();
        if (data.sessions?.length) setPastSessions(data.sessions);
      } catch {}
    };

    const loadSubStatus = async () => {
      if (!authToken) return;
      try {
        const res = await fetch('/api/subscription/status', {
          headers: { 'Authorization': `Bearer ${authToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          setSubStatus({ isActive: data.isActive, mirrorFreeRemaining: data.mirrorFreeRemaining ?? 0 });
        }
      } catch {}
    };

    loadPastSessions();
    loadSubStatus();

    try { setTrialUsedThisMonth(localStorage.getItem(LS_TRIAL_MONTH_KEY) === currentMonthJST()); } catch {}
    try { if (localStorage.getItem('fineme:mirror:feedback:sent') === '1') setFbSent(true); } catch {}
  }, []);

  // 各軸の内容に合う投稿があれば取得（New Me Mapと同じ仕組み。2026-08-12）
  useEffect(() => {
    const ids = [...new Set((analysis?.axes || []).map(a => a.related_post_id).filter(Boolean))];
    if (!ids.length) { setCuratedPosts({}); return; }
    fetch(`/api/curated-posts?ids=${ids.join(',')}`)
      .then(r => r.ok ? r.json() : [])
      .then(rows => {
        const byId = {};
        if (Array.isArray(rows)) rows.forEach(r => { byId[r.id] = r; });
        setCuratedPosts(byId);
      })
      .catch(() => setCuratedPosts({}));
  }, [analysis]);

  const handleFile = useCallback((file) => {
    if (!file || !file.type.startsWith('image/')) {
      setError('画像ファイルを選択してください（JPEG/PNG/WebP）');
      return;
    }
    setPreviewFile(URL.createObjectURL(file));
    // 写真を選び直したら、前の写真での「もう一度試す」は出さない
    lastPhotoRef.current = null;
    setErrorRetryable(false);
    setError('');
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleConsentChange = useCallback((checked) => {
    setMirrorConsent(checked);
    if (!checked) return;
    try { localStorage.setItem('fineme:mirror:privacyConsent', '1'); } catch {}
    try {
      const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      const token = sbKey ? JSON.parse(localStorage.getItem(sbKey) || 'null')?.access_token : null;
      if (token) {
        fetch('/api/me/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ mirror_privacy_consent: true }),
        }).catch(() => {});
      }
    } catch {}
  }, []);

  const triggerReportGeneration = useCallback(async (sid) => {
    if (!sid) return;
    setReportContent(null); // 前回セッションの古いレポートが残って一瞬表示されるのを防ぐ
    setReportPhotoUrl(null);
    setTierComparison(null);
    setReportLoading(true);
    setReportFailed(false);
    let ok = false;
    try {
      const res = await fetch('/api/mirror/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sid }),
      });
      const data = await res.json();
      if (res.ok && data.status === 'ready') {
        setReportContent(data.report_content);
        setReportPhotoUrl(data.photo_url);
        setTierComparison(data.tier_comparison || null);
        ok = true;
      }
    } catch {} finally {
      if (!ok) setReportFailed(true);
      setReportLoading(false);
      setRestoring(false);
    }
  }, []);

  const handleAnalyze = async (opts) => {
    const reuse = opts?.reuse === true && lastPhotoRef.current;
    const file = fileInputRef.current?.files[0];
    if (!file && !reuse) { setError('写真を選択してください'); return; }
    setError('');
    setErrorRetryable(false);

    let base64, media_type;
    if (reuse) {
      ({ base64, media_type } = lastPhotoRef.current);
    } else {
      setCompressing(true);
      try {
        ({ base64, media_type } = await compressImage(file));
      } catch {
        setError('画像の読み込みに失敗しました。別の画像をお試しください。');
        setCompressing(false);
        return;
      }
      setCompressing(false);
      lastPhotoRef.current = { base64, media_type };
    }
    setState('analyzing');
    setRestoring(false);

    try {
      const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      let userId = null, accessToken = null;
      if (sbKey) {
        const obj = JSON.parse(localStorage.getItem(sbKey) || 'null');
        userId = obj?.user?.id || null;
        accessToken = obj?.access_token || null;
      }

      // Me Scan診断データ確認（ユーザー状態の判定）
      let diagnosisInfo = null;
      try {
        const diagRaw = localStorage.getItem('fineme:diagnosis:latest');
        if (diagRaw) {
          const diag = JSON.parse(diagRaw);
          diagnosisInfo = {
            compass_first: diag.compass_first || null,
            priority_order: (diag.priority_order || []).slice(0, 3),
          };
        }
      } catch {}
      const userState = !userId ? 'guest' : diagnosisInfo ? 'diagnosed' : 'member';

      let ref = null;
      try { ref = localStorage.getItem('fineme:mirror:ref') || null; } catch {}

      const res = await fetch('/api/mirror/analyze', {
        method: 'POST',
        // 本人はログインの印から決める（本文の user_id は送らない・サーバー側も見ない）
        headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify({ photo_base64: base64, media_type, user_state: userState, diagnosis_info: diagnosisInfo, ref, photo_type: photoType, age_band: getLocalAttributes()?.age_band || null }),
      });
      // 応答が JSON でない時（時間切れ等）にブラウザの英語のエラー文が出ないようにする（2026-11-22）
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorRetryable(true);
        throw new Error(data.error || '分析中にエラーが起きました。料金はかかっていません。もう一度お試しください。');
      }

      setSessionId(data.session_id);
      setAnalysis(data.analysis);
      saveSessionToLocal(data.session_id);
      if (data.trial_applied) {
        setTrialApplied(true);
        try { localStorage.setItem(LS_TRIAL_MONTH_KEY, currentMonthJST()); } catch {}
        setTrialUsedThisMonth(true);
      }
      // トラックを初回確定（すでに確定済みなら何もしない）
      setTrackOnce('fineme');
      syncTrackWithServer().catch(() => {});
      if (data.paid) {
        // state='analyzing'のまま維持し、レポート生成まで一貫したローディング表示にする
        // （でお指摘: 「分析中」→「レポート作成中」でコンテナが切り替わり途切れて見えていた）
        await triggerReportGeneration(data.session_id);
        setState('full');
      } else {
        setState('preview');
      }
    } catch (e) {
      // 通信が切れた時などの英語のエラー文は出さない
      const msg = /[ぁ-んァ-ン一-龥]/.test(e?.message || '') ? e.message : '通信が途切れました。料金はかかっていません。もう一度お試しください。';
      setError(msg);
      setErrorRetryable(true);
      setState('idle');
    }
  };

  const handlePurchase = async () => {
    if (!sessionId) return;
    // 未ログインなら決済前にアカウント作成/ログインへ誘導（払い損防止）
    if (!myUserId) {
      window.location.href = '/login?redirect=' + encodeURIComponent('/mirror?session_id=' + sessionId);
      return;
    }
    setPurchasing(true);
    try {
      const res = await fetch('/api/mirror/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '決済エラー');
      window.location.href = data.url;
    } catch (e) {
      setError(e.message);
      setPurchasing(false);
    }
  };

  const handleSubscribeCheckout = async () => {
    setSubscribing(true);
    try {
      const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      const token = sbKey ? JSON.parse(localStorage.getItem(sbKey) || 'null')?.access_token : null;
      if (!token) {
        // ログイン後にMirrorのセッションを引き継いで戻れるようにsession_idをredirectに含める
        const redirectTarget = sessionId
          ? `/mirror?session_id=${sessionId}`
          : '/mypage/subscription';
        window.location.href = `/login?redirect=${encodeURIComponent(redirectTarget)}`;
        return;
      }
      const res = await fetch('/api/subscription/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setError('サブスク申込みに失敗しました');
    } catch (e) { setError(e.message); }
    finally { setSubscribing(false); }
  };

  const submitFeedback = async () => {
    if (!fbAccuracy && !fbRevisit && !fbComment.trim()) return;
    try {
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page: 'mirror',
          rating_accuracy: fbAccuracy || null,
          rating_revisit: fbRevisit || null,
          comment: fbComment.trim() || null,
        }),
      });
    } catch {}
    try { localStorage.setItem('fineme:mirror:feedback:sent', '1'); } catch {}
    setFbSent(true);
  };

  const shareUrl = () => `${window.location.origin}/mirror/s/${sessionId}`;
  const SHARE_TEXT = '写真1枚で、AIが「変われる余白」を地図にしてくれた。あなたの変容余地マップも見てみて';
  const shareX = () => window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(SHARE_TEXT)}&url=${encodeURIComponent(shareUrl())}`, '_blank', 'noopener');
  const shareLINE = () => window.open(`https://line.me/R/msg/text/?${encodeURIComponent(SHARE_TEXT + '\n' + shareUrl())}`, '_blank', 'noopener');
  const copyShareLink = async () => {
    try { await navigator.clipboard.writeText(shareUrl()); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2000); } catch {}
  };

  const inviteUrl = () => `${window.location.origin}/mirror?ref=${myUserId}`;
  const copyInvite = async () => {
    try { await navigator.clipboard.writeText(inviteUrl()); setInviteCopied(true); setTimeout(() => setInviteCopied(false), 2000); } catch {}
  };

  return (
    <main style={{ minHeight: '100vh', background: '#151b24', paddingBottom: '80px' }}>
      <Suspense fallback={null}><PixelPurchase /></Suspense>
      <style>{`
        .mirror-hero { padding: 64px 20px 40px; text-align: center; }
        .mirror-badge { display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: .18em; color: rgba(200,164,90,0.7); text-transform: uppercase; margin-bottom: 16px; }
        .mirror-title { font-family: Georgia, serif; font-size: clamp(32px, 7vw, 52px); font-weight: 900; color: #e8e4dc; line-height: 1.1; margin: 0 0 16px; }
        .mirror-subtitle { font-size: clamp(14px, 2.5vw, 16px); color: rgba(232,228,220,0.55); line-height: 1.8; max-width: 520px; margin: 0 auto 12px; }
        .privacy-note { font-size: 11px; color: rgba(232,228,220,0.35); max-width: 480px; margin: 0 auto; line-height: 1.6; }
        .upload-area { max-width: 560px; margin: 0 auto 32px; padding: 0 20px; }
        .drop-zone { border: 2px dashed rgba(200,164,90,0.35); border-radius: 16px; padding: 48px 20px; text-align: center; cursor: pointer; transition: border-color .2s, background .2s; background: rgba(200,164,90,0.03); }
        .drop-zone:hover, .drop-zone.dragover { border-color: rgba(236,232,223,0.385); background: rgba(200,164,90,0.06); }
        .drop-icon { font-size: 48px; margin-bottom: 16px; }
        .drop-text { font-size: 15px; color: rgba(232,228,220,0.6); margin-bottom: 8px; }
        .drop-sub { font-size: 12px; color: rgba(232,228,220,0.35); }
        .preview-img { width: 100%; max-height: 280px; object-fit: contain; border-radius: 12px; margin-top: 16px; }
        .analyze-btn { display: block; width: 100%; padding: 16px; background: linear-gradient(135deg,#c8a45a,#e8c97a); border: none; border-radius: 12px; font-size: 16px; font-weight: 800; color: #0d1117; cursor: pointer; margin-top: 16px; transition: opacity .2s; }
        .analyze-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .error-msg { color: #f87171; font-size: 13px; text-align: center; margin-top: 10px; }
        .analyzing-wrap { max-width: 400px; margin: 60px auto; text-align: center; padding: 0 20px; }
        .analyzing-spinner { width: 56px; height: 56px; border: 3px solid rgba(200,164,90,0.2); border-top-color: rgba(236,232,223,0.3); border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto 24px; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .report-loading-wrap { max-width: 480px; margin: 24px auto; text-align: center; padding: 28px 24px; background: rgba(200,164,90,0.05); border: 1px solid rgba(236,232,223,0.11); border-radius: 16px; }
        .report-loading-spinner { width: 40px; height: 40px; border: 3px solid rgba(200,164,90,0.2); border-top-color: rgba(236,232,223,0.3); border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto 14px; }
        .report-progress-track { width: 100%; height: 6px; border-radius: 99px; background: rgba(232,228,220,0.08); overflow: hidden; margin-top: 16px; }
        .report-progress-bar { width: 35%; height: 100%; border-radius: 99px; background: linear-gradient(90deg, transparent, #c8a45a, transparent); animation: reportProgress 1.7s ease-in-out infinite; }
        @keyframes reportProgress { 0% { transform: translateX(-120%); } 100% { transform: translateX(320%); } }
        .results-wrap { max-width: 680px; margin: 0 auto; padding: 0 20px; }
        .first-impression { background: rgba(200,164,90,0.06); border: 1px solid rgba(236,232,223,0.11); border-radius: 16px; padding: 24px; margin-bottom: 32px; font-size: 15px; color: rgba(232,228,220,0.85); line-height: 1.8; }
        .axis-card { background: #151b24; border-radius: 14px; padding: 20px; margin-bottom: 16px; position: relative; overflow: hidden; }
        .axis-header { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
        .axis-icon { font-size: 24px; font-family: var(--font-serif); }
        .axis-name { font-size: 15px; font-weight: 800; color: #e8e4dc; flex: 1; }
        .axis-badge { font-size: 10px; font-weight: 800; padding: 3px 10px; border-radius: 20px; letter-spacing: .06em; white-space: nowrap; }
        .axis-summary { font-size: 14px; color: rgba(232,228,220,0.7); line-height: 1.75; margin-bottom: 14px; }
        .axis-detail { font-size: 14px; color: rgba(232,228,220,0.7); line-height: 1.75; margin-bottom: 14px; }
        .curated-post-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: #151b24; border: 1px solid rgba(232,228,220,0.12); border-radius: 10px; text-decoration: none; margin-bottom: 14px; }
        .curated-post-card:hover { border-color: rgba(236,232,223,0.165); }
        .curated-post-thumb { width: 44px; height: 44px; border-radius: 8px; object-fit: cover; flex-shrink: 0; }
        .curated-post-body { flex: 1; min-width: 0; }
        .curated-post-label { font-size: 10px; color: rgba(232,228,220,0.40); margin: 0 0 2px; }
        .curated-post-caption { font-size: 12px; font-weight: 700; color: rgba(232,228,220,0.75); margin: 0; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .axis-hints { list-style: none; padding: 0; margin: 0 0 14px; display: flex; flex-direction: column; gap: 6px; }
        .axis-hints li { font-size: 13px; color: rgba(232,228,220,0.65); padding-left: 18px; position: relative; line-height: 1.6; }
        .axis-hints li::before { content: '→'; position: absolute; left: 0; color: #c8a45a; font-weight: 700; }
        .compass-action { background: rgba(200,164,90,0.07); border-left: 3px solid rgba(200,164,90,0.5); padding: 10px 14px; border-radius: 0 8px 8px 0; font-size: 13px; color: rgba(232,228,220,0.75); line-height: 1.6; transition: background .15s; }
        a:hover .compass-action { background: rgba(200,164,90,0.14); }
        .compass-action-label { font-size: 10px; font-weight: 800; color: rgba(200,164,90,0.6); letter-spacing: .12em; text-transform: uppercase; margin-bottom: 4px; }
        .paywall-overlay { position: relative; margin-top: -8px; }
        .paywall-blur { filter: blur(5px); user-select: none; pointer-events: none; opacity: 0.5; max-height: 120px; overflow: hidden; }
        .paywall-cta { background: linear-gradient(to bottom, transparent, rgba(13,17,23,0.97) 40%); padding: 40px 24px 24px; text-align: center; }
        .paywall-title { font-family: Georgia, serif; font-size: 18px; font-weight: 800; color: #e8e4dc; margin-bottom: 8px; }
        .paywall-desc { font-size: 13px; color: rgba(232,228,220,0.55); margin-bottom: 20px; line-height: 1.7; }
        .purchase-btn { display: inline-flex; align-items: center; gap: 8px; padding: 15px 32px; background: linear-gradient(135deg,#c8a45a,#e8c97a); border: none; border-radius: 12px; font-size: 15px; font-weight: 800; color: #0d1117; cursor: pointer; transition: opacity .2s; box-shadow: 0 0 32px rgba(0,0,0,0.36); }
        .purchase-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .purchase-note { font-size: 11px; color: rgba(232,228,220,0.35); margin-top: 10px; }
        .full-badge { display: inline-flex; align-items: center; gap: 6px; background: rgba(200,164,90,0.1); border: 1px solid rgba(236,232,223,0.165); border-radius: 20px; padding: 6px 16px; font-size: 12px; color: #c8a45a; font-weight: 700; margin-bottom: 24px; }
        .overall-msg { background: rgba(200,164,90,0.05); border: 1px solid rgba(236,232,223,0.083); border-radius: 14px; padding: 24px; text-align: center; margin-top: 32px; font-family: 'Shippori Mincho', Georgia, serif; font-size: 16px; color: rgba(232,228,220,0.85); line-height: 1.8; }
        .retry-btn { display: block; margin: 24px auto 0; padding: 12px 28px; background: transparent; border: 1px solid rgba(232,228,220,0.2); border-radius: 10px; color: rgba(232,228,220,0.5); font-size: 13px; cursor: pointer; }
        .retry-btn:hover { border-color: rgba(232,228,220,0.4); color: rgba(232,228,220,0.7); }
      `}</style>

      {/* ヒーロー（fullではFV最上部をビジュアルレポートに譲るため非表示） */}
      {state !== 'full' && (
        <div className="mirror-hero">
          <p className="mirror-badge">Fineme Mirror — STOIC MIRROR</p>
          <p className="mirror-subtitle">
            これは、優しいだけの鏡じゃない。<br />
            AIがあなたの伸びしろを、遠慮なく言葉にする。
          </p>
          <p className="privacy-note" style={{ marginBottom: '10px' }}>
            誰にでも平等に厳しい鏡です。だからこそ最後は、ちゃんと未来まで見せます。
          </p>
          <p className="privacy-note" style={{ marginBottom: '10px' }}>
            この分析はAIが写真から視覚的に読み取った内容です。写真の角度・光・表情などによって結果がぶれたり、実際の印象と異なる場合があります。
          </p>
          {state === 'idle' && (
            <>
              <p className="privacy-note" style={{ marginBottom: '10px' }}>
                月1回は無料でまるごと見られます。まずは試して、気に入ったら続けてください。
              </p>
              <p className="privacy-note">
                写真はAI分析・ビジュアルレポート生成に使用されます。<br />
                無料プレビューのみの場合は数日以内に自動削除、購入・お試し解放後の分析は写真ごとレポートとして保存されます。
              </p>
            </>
          )}
        </div>
      )}

      {/* 属性（年代）ゲート：写真アップロードの前に必須（でお指摘 2026-08-01） */}
      {state === 'idle' && attrsChecked && needsAttrs && (
        <AttributeStep mode="register" onDone={() => setNeedsAttrs(false)} />
      )}

      {/* アップロード */}
      {state === 'idle' && attrsChecked && !needsAttrs && (
        <div className="upload-area">
          {/* 顔写真 / 全身写真の選択（軸のブレを防ぐため事前申告） */}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '14px' }}>
            {[['face', '顔写真で見る'], ['body', '全身写真で見る']].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPhotoType(photoType === val ? null : val)}
                style={{
                  padding: '9px 16px', borderRadius: '99px', fontSize: '13px', fontWeight: 700,
                  cursor: 'pointer', fontFamily: 'inherit', transition: 'all .15s',
                  border: `1px solid ${photoType === val ? 'rgba(200,164,90,0.6)' : 'rgba(232,228,220,0.15)'}`,
                  background: photoType === val ? 'rgba(200,164,90,0.14)' : 'rgba(255,255,255,0.02)',
                  color: photoType === val ? '#c8a45a' : 'rgba(232,228,220,0.55)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            ref={dropRef}
            className="drop-zone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); dropRef.current?.classList.add('dragover'); }}
            onDragLeave={() => dropRef.current?.classList.remove('dragover')}
            onDrop={(e) => { dropRef.current?.classList.remove('dragover'); handleDrop(e); }}
          >
            {previewFile ? (
              <img src={previewFile} alt="プレビュー" className="preview-img" />
            ) : (
              <>
                <div className="drop-icon"></div>
                <p className="drop-text">写真をドラッグ＆ドロップ<br />またはタップして選択</p>
                <p className="drop-sub">顔写真 or 全身写真（JPEG/PNG/WebP）</p>
              </>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files[0]; if (f) handleFile(f); }}
          />
          {/* 月1回無料お試しバッジ（非サブスク向け） */}
          {!subStatus?.isActive && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: '14px', marginBottom: '4px' }}>
              {trialUsedThisMonth ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: 'rgba(232,228,220,0.05)', border: '1px solid rgba(232,228,220,0.12)',
                  borderRadius: '20px', padding: '5px 14px',
                  fontSize: '12px', fontWeight: '700', color: 'rgba(232,228,220,0.4)',
                }}>
                  今月の無料お試しは使用済み（¥500/回 or サブスクで解除）
                </span>
              ) : (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: 'rgba(200,164,90,0.10)', border: '1px solid rgba(236,232,223,0.22)',
                  borderRadius: '20px', padding: '5px 14px',
                  fontSize: '12px', fontWeight: '800', color: '#c8a45a',
                }}>
                  今月はまだ無料でまるごと試せます
                </span>
              )}
            </div>
          )}

          {/* サブスク残回数バッジ */}
          {subStatus?.isActive && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
              marginTop: '14px', marginBottom: '4px',
            }}>
              {subStatus.mirrorFreeRemaining > 0 ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: 'rgba(80,200,140,0.10)', border: '1px solid rgba(80,200,140,0.35)',
                  borderRadius: '20px', padding: '5px 14px',
                  fontSize: '12px', fontWeight: '800', color: '#50c88c',
                }}>
                  ✓ 今月あと<span style={{ fontSize: '15px' }}>{subStatus.mirrorFreeRemaining}</span>回無料
                </span>
              ) : (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: 'rgba(232,228,220,0.05)', border: '1px solid rgba(232,228,220,0.12)',
                  borderRadius: '20px', padding: '5px 14px',
                  fontSize: '12px', fontWeight: '700', color: 'rgba(232,228,220,0.4)',
                }}>
                  今月の無料枠を使い切りました（¥500/回）
                </span>
              )}
            </div>
          )}

          {/* 初回のみ: プライバシーポリシー同意（でお指摘 2026-08-12。顔写真の第三者AI送信・
              保存を伴うため明示的な同意チェックを一度だけ取る。同意済みなら以降は非表示） */}
          {mirrorConsentChecked && !mirrorConsent && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', margin: '16px 0 4px', fontSize: '12px', color: 'rgba(232,228,220,0.6)', lineHeight: 1.6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={mirrorConsent}
                onChange={(e) => handleConsentChange(e.target.checked)}
                style={{ marginTop: '3px', flexShrink: 0 }}
              />
              <span>
                <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#c8a45a', textDecoration: 'underline' }}>プライバシーポリシー</a>
                に同意します（写真はAI分析に使用され、購入・お試し解放後は保存されます）
              </span>
            </label>
          )}

          <button
            className="analyze-btn"
            onClick={handleAnalyze}
            disabled={!previewFile || compressing || !mirrorConsent}
          >
            {compressing ? '画像を最適化中…' : '変容余地を分析する'}
          </button>
          {error && <p className="error-msg">{error}</p>}
          {error && errorRetryable && lastPhotoRef.current && (
            <button
              type="button"
              className="retry-btn"
              style={{ marginTop: '12px' }}
              onClick={() => handleAnalyze({ reuse: true })}
              disabled={compressing || !mirrorConsent}
            >
              同じ写真でもう一度試す
            </button>
          )}

          <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.3)', textAlign: 'center', marginTop: '16px', lineHeight: '1.6' }}>
            Me Scanを受けた方は、Compassとの連動アクション提案も表示されます。
          </p>

          {/* 過去セッション */}
          {pastSessions.length > 0 && (
            <div style={{ marginTop: '32px', borderTop: '1px solid rgba(232,228,220,0.08)', paddingTop: '24px' }}>
              <p style={{ fontSize: '11px', fontWeight: '800', color: 'rgba(232,228,220,0.35)', letterSpacing: '.12em', textTransform: 'uppercase', marginBottom: '12px', textAlign: 'center' }}>
                過去の分析結果
              </p>
              {pastSessions.map(s => (
                <button
                  key={s.id}
                  onClick={() => {
                    setState('analyzing');
                    setRestoring(true);
                    const endpoint = s.paid
                      ? `/api/mirror/result?session_id=${s.id}`
                      : null;
                    if (!endpoint) {
                      // 未購入プレビューを再表示するには analyze API の結果が必要（session_idだけでは取得不可）
                      // → 再分析を促す
                      setError('この結果の無料プレビューは再表示できません。新しい写真で再分析してください。');
                      setState('idle');
                      return;
                    }
                    fetch(endpoint)
                      .then(r => r.json())
                      .then(data => {
                        if (data.paid && data.analysis) {
                          setAnalysis(data.analysis);
                          setTrialApplied(!!data.trial_applied);
                          setSessionId(s.id);
                          triggerReportGeneration(s.id).then(() => setState('full'));
                        } else {
                          setError('読み込みエラーが発生しました。');
                          setState('idle');
                        }
                      })
                      .catch(() => { setError('読み込みエラーが発生しました。'); setState('idle'); });
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    width: '100%', background: '#151b24',
                    border: '1px solid rgba(232,228,220,0.1)', borderRadius: '10px',
                    padding: '12px 16px', marginBottom: '8px', cursor: 'pointer', textAlign: 'left',
                  }}
                >
                  <div>
                    <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.5)', margin: '0 0 4px' }}>
                      {new Date(s.created_at).toLocaleDateString('ja-JP')} — {s.axes_count}軸分析
                    </p>
                    <p style={{ fontSize: '13px', color: 'rgba(232,228,220,0.75)', margin: 0, lineHeight: '1.5',
                      overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                      {s.first_impression}
                    </p>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: '800', marginLeft: '12px', flexShrink: 0,
                    color: s.paid ? '#50c88c' : 'rgba(200,164,90,0.6)',
                    background: s.paid ? 'rgba(80,200,140,0.1)' : 'rgba(200,164,90,0.08)',
                    border: `1px solid ${s.paid ? 'rgba(80,200,140,0.3)' : 'rgba(200,164,90,0.2)'}`,
                    borderRadius: '20px', padding: '3px 10px' }}>
                    {s.paid ? '購入済み' : '無料版'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 分析中〜レポート作成中（paidの場合はレポート生成完了までstateを切り替えず、
          同じコンテナ・同じアニメーションで一貫して表示する） */}
      {state === 'analyzing' && (
        <div className="analyzing-wrap">
          <div className="analyzing-spinner" />
          {restoring ? (
            <>
              <p style={{ color: 'rgba(232,228,220,0.6)', fontSize: '15px', marginBottom: '8px' }}>
                前回の結果を表示しています…
              </p>
              <p style={{ color: 'rgba(232,228,220,0.35)', fontSize: '12px' }}>
                保存済みの分析を読み込んでいます。新しく分析し直すことはありません。
              </p>
            </>
          ) : !reportLoading ? (
            <>
              <p style={{ color: 'rgba(232,228,220,0.6)', fontSize: '15px', marginBottom: '8px' }}>
                AIが外見を分析中…
              </p>
              <p style={{ color: 'rgba(232,228,220,0.35)', fontSize: '12px' }}>
                30〜60秒ほどかかります。そのままお待ちください。
              </p>
            </>
          ) : (
            <>
              <p style={{ color: 'rgba(232,228,220,0.6)', fontSize: '15px', marginBottom: '8px' }}>
                ビジュアルレポートを作成中…
              </p>
              <p style={{ color: 'rgba(232,228,220,0.35)', fontSize: '12px', marginBottom: '16px' }}>
                情報量が多いため1〜2分ほどかかります。そのままお待ちください。
              </p>
              <div className="report-progress-track">
                <div className="report-progress-bar" />
              </div>
            </>
          )}
        </div>
      )}

      {/* 結果（preview / full 共通） */}
      {(state === 'preview' || state === 'full') && analysis && (
        <div className="results-wrap">

          {/* ビジュアルレポート（fullのみ・FVはこれが最優先。他コンテンツより先に出す。
              生成中は state==='analyzing' のまま表示するため、ここに来る時点で常に生成済み） */}
          {state === 'full' && reportContent && (
            <MirrorReportCard reportContent={reportContent} photoUrl={reportPhotoUrl} gender="male" tierComparison={tierComparison} />
          )}
          {state === 'full' && reportContent && (
            <p className="privacy-note" style={{ margin: '10px auto 0' }}>
              この分析はAIが写真から視覚的に読み取った内容です。写真の角度・光・表情などによって結果がぶれたり、実際の印象と異なる場合があります。
            </p>
          )}

          {state === 'full' && !reportContent && (
            <div style={{ margin: '8px 0 20px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(232,228,220,0.14)', borderRadius: '14px', padding: '24px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: '15px', fontWeight: 800, color: '#e8e4dc', margin: '0 0 8px' }}>
                {reportLoading ? 'レポートを作り直しています…' : 'レポートの作成が途中で止まりました'}
              </p>
              <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.55)', margin: '0 0 16px', lineHeight: 1.7 }}>
                写真と今回の分析枠はそのまま残っています。追加の料金はかかりません。
              </p>
              <button
                onClick={() => triggerReportGeneration(sessionId)}
                disabled={reportLoading || !sessionId}
                style={{ padding: '12px 28px', background: reportLoading ? 'rgba(232,228,220,0.12)' : '#c8a45a', border: 'none', borderRadius: '10px', fontSize: '14px', fontWeight: 800, color: reportLoading ? 'rgba(232,228,220,0.5)' : '#0d1117', cursor: reportLoading ? 'wait' : 'pointer', fontFamily: 'inherit' }}
              >
                {reportLoading ? '作成中…（1〜2分）' : 'もう一度レポートを作る'}
              </button>
            </div>
          )}

          {state === 'full' && reportContent && (
            <div style={{ textAlign: 'center', margin: '20px 0 8px' }}>
              <span className="full-badge">
                {trialApplied ? '今月の無料お試し — 全軸の詳細分析' : 'フル版 — 全軸の詳細分析'}
              </span>
            </div>
          )}

          {/* 第一印象・軸カード（previewのみ。fullは新ビジュアルレポートに統合済み） */}
          {state === 'preview' && (
            <>
              {previewFile && (
                <div style={{ position: 'relative', width: '96px', margin: '0 auto 24px' }}>
                  <img
                    src={previewFile}
                    alt="分析した写真"
                    style={{ width: '96px', height: '96px', objectFit: 'cover', objectPosition: 'center top', borderRadius: '50%', border: '2px solid rgba(200,164,90,0.4)', display: 'block' }}
                  />
                  <span style={{ position: 'absolute', bottom: 0, right: 0, fontSize: '16px', lineHeight: 1 }}></span>
                </div>
              )}

              <div className="first-impression">
                <p style={{ fontSize: '11px', fontWeight: '800', color: 'rgba(200,164,90,0.6)', letterSpacing: '.12em', textTransform: 'uppercase', marginBottom: '10px' }}>First Impression</p>
                {analysis.first_impression}
              </div>

              {analysis.axes?.map((axis, i) => {
                const pot = POTENTIAL_COLORS[axis.potential_level] || POTENTIAL_COLORS['中'];
                const isPaywalled = i >= 1;

                return (
                  <div
                    key={axis.id || i}
                    className="axis-card"
                    style={{ border: `1px solid ${pot.border}` }}
                  >
                    <div className="axis-header">
                      <span className="axis-icon">{axisGlyph(axis.id)}</span>
                      <span className="axis-name">{axis.name}</span>
                      <span
                        className="axis-badge"
                        style={{ background: pot.bg, border: `1px solid ${pot.border}`, color: pot.text }}
                      >
                        {pot.label}
                      </span>
                    </div>

                    <p className="axis-summary">{axis.summary}</p>

                    {isPaywalled ? (
                      <div className="paywall-overlay">
                        <div className="paywall-blur">
                          <p className="axis-detail">{axis.detail}</p>
                          <ul className="axis-hints">
                            {(axis.hints || []).map((h, j) => <li key={j}>{h}</li>)}
                          </ul>
                        </div>
                      </div>
                    ) : (
                      <>
                        {axis.detail && <p className="axis-detail">{axis.detail}</p>}
                        {axis.related_post_id && curatedPosts[axis.related_post_id] && (() => {
                          const cp = curatedPosts[axis.related_post_id];
                          const platformIcon = cp.platform === 'tiktok' ? '' : '';
                          const platformLabel = cp.platform === 'tiktok' ? 'TikTok' : 'Instagram';
                          return (
                            <a href={cp.post_url} target="_blank" rel="noopener noreferrer" className="curated-post-card">
                              {cp.permission_confirmed && cp.thumbnail_url && (
                                <img src={cp.thumbnail_url} alt="" className="curated-post-thumb" />
                              )}
                              <div className="curated-post-body">
                                <p className="curated-post-label">{platformIcon} {platformLabel}で見る</p>
                                <p className="curated-post-caption">{cp.caption}</p>
                              </div>
                            </a>
                          );
                        })()}
                        {axis.hints?.length > 0 && (
                          <ul className="axis-hints">
                            {axis.hints.map((h, j) => <li key={j}>{h}</li>)}
                          </ul>
                        )}
                        {axis.compass_action && (() => {
                          const { cleanText, url } = parseCompassAction(axis.compass_action);
                          const inner = (
                            <div className="compass-action" style={url ? { cursor: 'pointer' } : {}}>
                              <p className="compass-action-label">Compass アクション {url && '→'}</p>
                              {cleanText}
                            </div>
                          );
                          return url
                            ? <a href={url} style={{ textDecoration: 'none', display: 'block' }}>{inner}</a>
                            : inner;
                        })()}
                      </>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {/* ペイウォールCTA（previewのみ） */}
          {state === 'preview' && (() => {
            const lockedAxes = (analysis.axes || []).filter((_, i) => i >= 1 && (_ => true)(_));
            const teaserAxis = lockedAxes.find(a => a.potential_level === '高') || lockedAxes[0];
            const teaserText = teaserAxis?.summary ? teaserAxis.summary.slice(0, 44) : '';
            return (
              <div style={{ background: '#151b24', borderRadius: '20px', border: '1px solid rgba(236,232,223,0.099)', marginTop: '8px', overflow: 'hidden' }}>

                {/* Section 1: フック（価格なし） */}
                <div style={{ padding: '28px 24px 24px', textAlign: 'center' }}>
                  {/* ロック軸ミニカード */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', marginBottom: '20px' }}>
                    {lockedAxes.map((ax, i) => {
                      const col = POTENTIAL_COLORS[ax.potential_level] || POTENTIAL_COLORS['中'];
                      return (
                        <div key={i} style={{
                          display: 'inline-flex', alignItems: 'center', gap: '6px',
                          padding: '6px 12px',
                          background: col.bg,
                          border: `1px solid ${col.border}`,
                          borderRadius: '99px',
                          fontSize: '12px', fontWeight: '700',
                          color: col.text,
                          filter: 'blur(0px)',
                        }}>
                          <span>{ax.name}</span>
                          <span style={{ fontSize: '10px', opacity: 0.7 }}>· {col.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* 見出し */}
                  <p style={{
                    fontFamily: "'Shippori Mincho', Georgia, serif",
                    fontSize: 'clamp(18px,3.5vw,22px)',
                    fontWeight: 700,
                    color: 'rgba(232,228,220,0.92)',
                    margin: '0 0 16px',
                    lineHeight: 1.5,
                  }}>
                    まだ、{lockedAxes.length}軸が見えていない。
                  </p>

                  {/* ティーザー：最高potential軸のsummaryをフェードアウト */}
                  {teaserText && (
                    <div style={{ maxWidth: '400px', margin: '0 auto 8px', textAlign: 'left' }}>
                      <p style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.1em', color: 'rgba(200,164,90,0.5)', textTransform: 'uppercase', margin: '0 0 6px' }}>
                        {teaserAxis?.name} — AIの観察
                      </p>
                      <div style={{ position: 'relative', maxHeight: '2.8em', overflow: 'hidden' }}>
                        <p style={{ fontSize: '14px', color: 'rgba(232,228,220,0.75)', lineHeight: 1.8, margin: 0 }}>
                          {teaserText}…
                        </p>
                        <div style={{
                          position: 'absolute', bottom: 0, left: 0, right: 0, height: '1.8em',
                          background: 'linear-gradient(transparent, rgba(13,17,23,0.97))',
                          pointerEvents: 'none',
                        }} />
                      </div>
                    </div>
                  )}
                </div>

                {/* 区切り */}
                <div style={{ height: '1px', background: 'rgba(200,164,90,0.12)', margin: '0 24px' }} />

                {/* Section 2: 価格提示 */}
                <div style={{ padding: '24px', textAlign: 'center' }}>
                  {trialUsedThisMonth && !subStatus?.isActive && (
                    <p style={{ fontSize: '11px', color: 'rgba(232,228,220,0.32)', margin: '0 0 12px', lineHeight: 1.6 }}>
                      今月の無料お試しは使用済みです。来月また無料でまるごと見られます。
                    </p>
                  )}
                  <p style={{ fontSize: '13px', color: 'rgba(232,228,220,0.50)', margin: '0 0 16px', lineHeight: 1.7 }}>
                    この地図の解像度を上げると、今日何をするかが決まります。
                  </p>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
                    {/* ¥780 primary */}
                    {!subStatus?.isActive && (
                      <button
                        className="purchase-btn"
                        onClick={handleSubscribeCheckout}
                        disabled={subscribing}
                        style={{ width: '100%', maxWidth: '340px' }}
                      >
                        {subscribing ? '処理中…' : '¥780/月 — 地図を完成させる（月3回）'}
                      </button>
                    )}

                    {/* ¥500 secondary */}
                    <button
                      onClick={handlePurchase}
                      disabled={purchasing}
                      style={{
                        background: 'none', border: 'none', cursor: purchasing ? 'not-allowed' : 'pointer',
                        fontSize: '13px', color: 'rgba(200,164,90,0.6)', fontFamily: 'inherit',
                        padding: '4px 0', textDecoration: 'underline', textUnderlineOffset: '3px',
                      }}
                    >
                      {purchasing ? '決済画面に移動中…' : '¥500で今回だけ見る →'}
                    </button>
                  </div>

                  <p style={{ fontSize: '11px', color: 'rgba(232,228,220,0.28)', marginTop: '14px', lineHeight: 1.7 }}>
                    いつでも解約可 · クレカ決済 · 写真はレポート表示のため保存
                  </p>
                  {error && <p className="error-msg" style={{ marginTop: '10px' }}>{error}</p>}
                </div>
              </div>
            );
          })()}

          {/* 結果はここまで、を明示する区切り。ここから下は結果を活かす案内（2026-11-22：
              スクロールすると結果が消えて売り込みが主役に見える、という指摘への対応） */}
          {state === 'full' && reportContent && (
            <div style={{ margin: '28px 0 4px', textAlign: 'center' }}>
              <button
                onClick={() => { try { document.querySelector('.results-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {} }}
                style={{ background: 'none', border: '1px solid rgba(232,228,220,0.18)', borderRadius: '20px', padding: '7px 16px', fontSize: '12px', color: 'rgba(232,228,220,0.6)', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                レポートの最初に戻る
              </button>
              <p style={{ fontSize: '11px', color: 'rgba(232,228,220,0.35)', margin: '18px 0 0', letterSpacing: '.08em' }}>
                ここまでがあなたの分析結果です
              </p>
            </div>
          )}

          {/* フィードバック収集（任意・非ブロッキング） */}
          {state === 'full' && (
            <div style={{ marginTop: '20px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(232,228,220,0.1)', borderRadius: '14px', padding: '22px 20px' }}>
              {fbSent ? (
                <p style={{ textAlign: 'center', fontSize: '13px', color: 'rgba(80,200,140,0.85)', margin: 0 }}>
                  フィードバックありがとうございました。
                </p>
              ) : (
                <>
                  <p style={{ fontSize: '13px', fontWeight: '800', color: 'rgba(232,228,220,0.8)', margin: '0 0 4px', textAlign: 'center' }}>
                    この分析は役に立ちましたか？
                  </p>
                  <p style={{ fontSize: '11px', color: 'rgba(232,228,220,0.4)', margin: '0 0 16px', textAlign: 'center' }}>
                    あなたの一言が、同じ悩みを持つ誰かの背中を押します（任意）
                  </p>
                  {[
                    ['分析の的確さ', fbAccuracy, setFbAccuracy],
                    ['また使いたい', fbRevisit, setFbRevisit],
                  ].map(([label, val, setter]) => (
                    <div key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <span style={{ fontSize: '12px', color: 'rgba(232,228,220,0.6)' }}>{label}</span>
                      <span style={{ display: 'inline-flex', gap: '4px' }}>
                        {[1, 2, 3, 4, 5].map(n => (
                          <button
                            key={n}
                            onClick={() => setter(n)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '20px', lineHeight: 1, padding: 0, color: n <= val ? '#c8a45a' : 'rgba(232,228,220,0.2)' }}
                            aria-label={`${label} ${n}`}
                          >
                            ★
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                  <textarea
                    value={fbComment}
                    onChange={(e) => setFbComment(e.target.value)}
                    placeholder="一番の気づきは？（例：清潔感がない理由が肌だと初めて分かった）"
                    maxLength={300}
                    rows={2}
                    style={{ width: '100%', boxSizing: 'border-box', marginTop: '8px', background: '#151b24', border: '1px solid rgba(232,228,220,0.15)', borderRadius: '10px', padding: '10px 12px', fontSize: '13px', color: 'rgba(232,228,220,0.88)', fontFamily: 'inherit', resize: 'vertical', outline: 'none' }}
                  />
                  <button
                    onClick={submitFeedback}
                    disabled={!fbAccuracy && !fbRevisit && !fbComment.trim()}
                    style={{ display: 'block', width: '100%', marginTop: '12px', padding: '11px', background: (!fbAccuracy && !fbRevisit && !fbComment.trim()) ? 'rgba(200,164,90,0.15)' : 'rgba(200,164,90,0.9)', border: 'none', borderRadius: '10px', fontSize: '13px', fontWeight: '800', color: (!fbAccuracy && !fbRevisit && !fbComment.trim()) ? 'rgba(232,228,220,0.4)' : '#0d1117', cursor: (!fbAccuracy && !fbRevisit && !fbComment.trim()) ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
                  >
                    フィードバックを送る
                  </button>
                </>
              )}
            </div>
          )}

          {/* シェア（preview / full 共通・sessionIdがある時） */}
          {sessionId && (
            <div style={{ marginTop: '24px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(232,228,220,0.1)', borderRadius: '14px', padding: '20px', textAlign: 'center' }}>
              <p style={{ fontSize: '13px', fontWeight: '800', color: 'rgba(232,228,220,0.8)', margin: '0 0 4px' }}>
                この結果をシェアする
              </p>
              <p style={{ fontSize: '11px', color: 'rgba(232,228,220,0.4)', margin: '0 0 16px', lineHeight: 1.6 }}>
                共有されるのは概要のみ。写真や詳細分析は表示されません。
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button onClick={shareX} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(232,228,220,0.18)', borderRadius: '10px', color: 'rgba(232,228,220,0.85)', fontSize: '13px', fontWeight: '700', cursor: 'pointer', fontFamily: 'inherit' }}>
                  𝕏 でシェア
                </button>
                <button onClick={shareLINE} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', background: 'rgba(6,199,85,0.12)', border: '1px solid rgba(6,199,85,0.4)', borderRadius: '10px', color: '#06c755', fontSize: '13px', fontWeight: '700', cursor: 'pointer', fontFamily: 'inherit' }}>
                  LINEで送る
                </button>
                <button onClick={copyShareLink} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px', background: 'rgba(200,164,90,0.08)', border: '1px solid rgba(236,232,223,0.193)', borderRadius: '10px', color: '#c8a45a', fontSize: '13px', fontWeight: '700', cursor: 'pointer', fontFamily: 'inherit' }}>
                  {linkCopied ? '✓ コピーしました' : 'リンクをコピー'}
                </button>
              </div>
            </div>
          )}

          {/* New Me Map 生成CTA（fullのみ） */}
          {state === 'full' && (
            <div style={{ marginTop: '24px', background: 'rgba(200,164,90,0.05)', border: '1px solid rgba(236,232,223,0.11)', borderRadius: '16px', padding: '28px 24px', textAlign: 'center' }}>
              <p style={{ fontSize: '11px', fontWeight: '800', color: 'rgba(200,164,90,0.6)', letterSpacing: '.12em', textTransform: 'uppercase', marginBottom: '12px' }}>
                次のステップ
              </p>
              <p style={{ fontFamily: "Georgia, serif", fontSize: '17px', fontWeight: '800', color: '#e8e4dc', marginBottom: '8px' }}>
                このデータで New Me Map を生成する
              </p>
              <p style={{ fontSize: '13px', color: 'rgba(232,228,220,0.5)', marginBottom: '20px', lineHeight: '1.7' }}>
                Mirror の変容余地データが、あなた専用の行動ロードマップに変わります。
              </p>
              <button
                onClick={() => {
                  let loggedIn = false;
                  try {
                    const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
                    if (sbKey) loggedIn = !!JSON.parse(localStorage.getItem(sbKey) || 'null')?.user?.id;
                  } catch {}
                  window.location.href = loggedIn ? '/mypage/navi?from=mirror' : '/login?redirect=/mypage/navi?from=mirror';
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '15px 32px', background: 'linear-gradient(135deg,#c8a45a,#e8c97a)', border: 'none', borderRadius: '12px', fontSize: '15px', fontWeight: '800', color: '#0d1117', cursor: 'pointer', boxShadow: '0 0 24px rgba(0,0,0,0.3)' }}
              >
                New Me Map を生成する →
              </button>
            </div>
          )}

          {/* サブスク案内（full・非サブスク加入者のみ）。結果より目立たないよう小さく置く（2026-11-22） */}
          {state === 'full' && !subStatus?.isActive && (
            <div style={{ marginTop: '16px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(232,228,220,0.1)', borderRadius: '14px', padding: '18px 20px', textAlign: 'center' }}>
              <p style={{ fontSize: '13px', fontWeight: 800, color: 'rgba(232,228,220,0.85)', margin: '0 0 6px' }}>
                来月の自分と比べたくなったら
              </p>
              <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.5)', margin: '0 0 12px', lineHeight: 1.7 }}>
                ¥780/月で毎月3回まで分析でき、前回の写真と並べて変化を記録できます。いつでも解約できます。
              </p>
              <button
                onClick={handleSubscribeCheckout}
                disabled={subscribing}
                style={{ padding: '9px 20px', background: 'none', border: '1px solid rgba(80,200,140,0.4)', borderRadius: '10px', fontSize: '13px', fontWeight: 700, color: '#50c88c', cursor: subscribing ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
              >
                {subscribing ? '処理中…' : '毎月続けるプランを見る'}
              </button>
            </div>
          )}

          {/* 友達紹介（ログイン済み・fullのみ） */}
          {state === 'full' && myUserId && (
            <div style={{ marginTop: '20px', background: 'rgba(200,164,90,0.06)', border: '1px solid rgba(236,232,223,0.138)', borderRadius: '14px', padding: '22px 20px', textAlign: 'center' }}>
              <div style={{ fontSize: '24px', marginBottom: '8px' }}></div>
              <p style={{ fontSize: '14px', fontWeight: '800', color: '#e8e4dc', margin: '0 0 6px' }}>
                友達を招待して、おたがい1回無料
              </p>
              <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.5)', margin: '0 0 16px', lineHeight: 1.7 }}>
                招待リンク経由で友達が初めて分析すると、<br />あなたと友達の両方に詳細分析の無料チケットが1枚届きます。
              </p>
              <button
                onClick={copyInvite}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '12px 28px', background: 'linear-gradient(135deg,#c8a45a,#e8c97a)', border: 'none', borderRadius: '10px', fontSize: '14px', fontWeight: '800', color: '#0d1117', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                {inviteCopied ? '✓ 招待リンクをコピーしました' : '招待リンクをコピー'}
              </button>
            </div>
          )}

          {/* アカウント保存CTA（未ログイン・fullのみ） */}
          {state === 'full' && !myUserId && sessionId && (
            <div style={{ marginTop: '20px', background: 'linear-gradient(160deg, rgba(12,18,38,0.98), rgba(8,12,26,0.98))', border: '1px solid rgba(236,232,223,0.154)', borderRadius: '18px', padding: '28px 24px', textAlign: 'center', boxShadow: '0 0 40px rgba(0,0,0,0.072)' }}>
              <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'rgba(200,164,90,0.1)', border: '1px solid rgba(236,232,223,0.165)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px', fontSize: '20px' }}>
                
              </div>
              <p style={{ fontFamily: "Georgia, serif", fontSize: '16px', fontWeight: '800', color: '#e8e4dc', margin: '0 0 8px', lineHeight: 1.4 }}>
                この地図を保存して、変化を続ける
              </p>
              <p style={{ fontSize: '12px', color: 'rgba(232,228,220,0.45)', margin: '0 0 20px', lineHeight: 1.75 }}>
                Mirror の分析 · New Me Map · 30日コンパスが<br />すべて1か所に集まります
              </p>
              <button
                onClick={() => { window.location.href = '/login?redirect=' + encodeURIComponent('/mirror?session_id=' + sessionId + '&from=map_save'); }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '14px 32px', background: 'linear-gradient(135deg,#c8a45a,#e8c97a)', border: 'none', borderRadius: '12px', fontSize: '14px', fontWeight: '800', color: '#0d1117', cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 0 28px rgba(0,0,0,0.264)', marginBottom: '10px' }}
              >
                無料アカウントを作る →
              </button>
              <p style={{ fontSize: '10px', color: 'rgba(232,228,220,0.22)', margin: 0, letterSpacing: '.05em' }}>
                登録1分 · クレカ不要 · いつでも削除可
              </p>
            </div>
          )}

          {/* やり直しボタン */}
          <button
            className="retry-btn"
            onClick={() => {
              setState('idle');
              setAnalysis(null);
              setSessionId(null);
              setPreviewFile(null);
              setReportContent(null);
              setReportPhotoUrl(null);
              setReportLoading(false);
              setReportFailed(false);
              setRestoring(false);
              setError('');
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
          >
            別の写真で再分析する
          </button>

          {/* 紹介パートナーの案内（結果ページの最下部・2026-12-03） */}
          <ReferralInvite track="male" />
        </div>
      )}
    </main>
  );
}
