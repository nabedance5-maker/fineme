'use client';
import { useEffect, useState, use } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';

const _sb = createClient(
  'https://qsfpzlvucqzmjldshwwd.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFzZnB6bHZ1Y3F6bWpsZHNod3dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5ODM1MzIsImV4cCI6MjA4ODU1OTUzMn0.9mBlP8-0l9jotex_UkX7Ba8ZodYtailaxoK_RIy3Kq8'
);

// お客様が店舗の公式LINEを友だち追加した上でこのページを開くと、
// その店舗チャネル上のuserIdをFinemeのアカウントに連携する（フェーズ2）。
// LINEのuserIdはチャネル(公式アカウント)ごとに別の値になるため、
// Fineme公式チャネルのuserIdとは別にこの連携が必要になる。
//
// このページのURL自体がLIFFアプリの「エンドポイントURL」として登録されている必要がある
// （LINE仕様：liff.init()・liff.login()はエンドポイントURLと同じか、その配下のURLでしか
// 動作しない。でお報告：New Me Log側(/log)に埋め込んで直接連携させようとしたところ
// 「連携済みのはずなのに毎回失敗する」不具合が発生し、この制約が原因と判明）。
// そのため/log側からは「はい」を押した直後にこのページへ一度実際に画面遷移させ、
// 連携完了後は?returnで渡されたURLへ自動で戻す設計にしている。
function isSafeReturnUrl(url) {
  return typeof url === 'string' && url.startsWith('/log');
}

export default function LineConnectPage(props) {
  const params = use(props.params);
  const { slug } = params;
  const searchParams = useSearchParams();
  const returnUrl = isSafeReturnUrl(searchParams.get('return')) ? searchParams.get('return') : null;
  const [status, setStatus] = useState('loading'); // loading | confirm | need-login | not-connected | connecting | done | error
  const [providerName, setProviderName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [lineLoginLinked, setLineLoginLinked] = useState(true);
  const [linkingLogin, setLinkingLogin] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const infoRes = await fetch(`/api/providers/${slug}/liff-id`);
      const info = await infoRes.json();
      if (cancelled) return;
      setProviderName(info.providerName || '');

      if (!info.connected) {
        setStatus('not-connected');
        return;
      }

      const { data: { session } } = await _sb.auth.getSession();
      if (!session) {
        setStatus('need-login');
        return;
      }

      // 何がお店に伝わるかを見せてから連携する（2026-12-04：連携した方がお店のメンバー一覧に出るようになったため）。
      // New Me Logで「はい」を押して来た時・LINEログインから戻ってきた時は、もう確かめているので聞かない
      let ok = agreed || !!returnUrl;
      try { ok = ok || sessionStorage.getItem(`fineme:l-agreed:${slug}`) === '1'; } catch {}
      if (!ok) { setStatus('confirm'); return; }

      setStatus('connecting');
      try {
        await loadLiffSdk();
        // eslint-disable-next-line no-undef
        await liff.init({ liffId: info.liffId });
        // eslint-disable-next-line no-undef
        if (!liff.isLoggedIn()) {
          // eslint-disable-next-line no-undef
          liff.login({ redirectUri: window.location.href });
          return;
        }
        // eslint-disable-next-line no-undef
        const profile = await liff.getProfile();

        const res = await fetch('/api/me/line-links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
          body: JSON.stringify({ provider_slug: slug, store_line_user_id: profile.userId }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(d.error || '連携に失敗しました');
        }
        setLineLoginLinked(!!d.line_login_linked);
        try { sessionStorage.removeItem(`fineme:l-agreed:${slug}`); } catch {}
        if (!cancelled) setStatus('done');
      } catch (e) {
        // 切り分け用に、トークンを含まない情報だけサーバーへ残す（2026-12-18 再調査：
        // 店舗側LIFFチャネルが「開発中」のままだと店主以外はここで失敗するが、
        // 従来は画面の文言しか手がかりが無かった）
        try {
          const body = JSON.stringify({
            code: 'store_line_link_failed',
            stage: 'liff-link',
            slug,
            detail: `${e?.code || ''} ${e?.message || ''}`.trim().slice(0, 200),
            // eslint-disable-next-line no-undef
            is_in_client: typeof liff !== 'undefined' && liff.isInClient ? liff.isInClient() : null,
          });
          if (navigator.sendBeacon) navigator.sendBeacon('/api/auth/line-session-error', new Blob([body], { type: 'application/json' }));
        } catch {}
        if (!cancelled) { setStatus('error'); setErrorMsg(e.code ? `${e.message}（${e.code}）` : e.message); }
      }
    })();

    return () => { cancelled = true; };
  }, [slug, agreed]);

  // 連携完了後、呼び出し元（New Me Log）へ自動で戻す。少しだけ完了メッセージを見せてから遷移する
  useEffect(() => {
    if (status !== 'done' || !returnUrl || !lineLoginLinked) return;
    const t = setTimeout(() => { window.location.href = returnUrl; }, 1400);
    return () => clearTimeout(t);
  }, [status, returnUrl, lineLoginLinked]);

  // 店舗連携のあと、Finemeへの「LINEでログイン」用連携も続けて行う。
  // 店舗の公式LINEとの連携だけではLINEログインで同じアカウントに入れないため
  // （2026-12-18 店舗報告：連携できてもLINEログインできない）。
  async function startLineLoginLink() {
    setLinkingLogin(true);
    try {
      const { data: { session } } = await _sb.auth.getSession();
      if (!session) throw new Error('ログインし直してください');
      const r = await fetch('/api/me/line-connect', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) throw new Error(d.error || 'LINE連携を開始できませんでした');
      window.location.href = d.url;
    } catch (e) {
      setLinkingLogin(false);
      setStatus('error'); setErrorMsg(e.message);
    }
  }

  function loadLiffSdk() {
    return new Promise((resolve, reject) => {
      if (window.liff) return resolve();
      const s = document.createElement('script');
      s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('LIFF SDKの読み込みに失敗しました'));
      document.head.appendChild(s);
    });
  }

  return (
    <main className="section">
      <div className="container stack" style={{ maxWidth: '420px', margin: '0 auto', textAlign: 'center', padding: '48px 0' }}>
        {status === 'loading' && <p>確認中…</p>}

        {status === 'not-connected' && (
          <p>このお店はまだLINE連携に対応していません。New Me Logへの登録は<a href="/log">こちら</a>から続けられます。</p>
        )}

        {status === 'need-login' && (
          <>
            <p>{providerName}の公式LINEと連携するには、先にFinemeにログインしてください。</p>
            <p><a className="btn" href={`/user/login?next=${encodeURIComponent(returnUrl ? `/l/${slug}?return=${encodeURIComponent(returnUrl)}` : `/l/${slug}`)}`}>ログインする</a></p>
            <p className="muted" style={{ fontSize: '13px' }}>ログイン後、このページに自動で戻ります。</p>
            {/* メール登録済みの方は、初回だけメールでログインして連携すると、以後はLINEログインでも
                同じアカウントに入れる（2026-12-12 根本修正） */}
            <p className="muted" style={{ fontSize: '13px', lineHeight: 1.8 }}>
              すでにメールアドレスでFinemeに登録済みの方は、登録したメールアドレスとパスワードでログインしてください。
              ログイン後にマイページでLINEを連携すると、次回からは「LINEでログイン」でも同じアカウントに入れます。
            </p>
          </>
        )}

        {status === 'confirm' && (
          <>
            <p>{providerName}の公式LINEと、あなたのFinemeアカウントを連携します。</p>
            <p className="muted" style={{ fontSize: '13px', textAlign: 'left', lineHeight: 1.8 }}>
              連携すると、予約の確認や次回のお知らせがお店のLINEから届きます。お店のお客様一覧には、あなたのお名前とFinemeに登録した連絡先が表示されます。予約や会員登録などでお店をご利用になると、接客に使うため、Me Scanのタイプなどもお店に表示されます。
            </p>
            <p><button type="button" className="btn" onClick={() => { try { sessionStorage.setItem(`fineme:l-agreed:${slug}`, '1'); } catch {} setAgreed(true); }}>連携する</button></p>
          </>
        )}

        {status === 'connecting' && <p>連携中…</p>}

        {status === 'done' && (
          <>
            <p>{providerName}の公式LINEと連携しました。</p>
            <p className="muted" style={{ fontSize: '13px' }}>
              これで、New Me Logの次回タイミングのお知らせがこの店舗の公式LINEから届くようになります。
              {returnUrl && lineLoginLinked ? '（自動的に元の画面へ戻ります…）' : ''}
            </p>
            {!lineLoginLinked && (
              <>
                <p className="muted" style={{ fontSize: '13px', lineHeight: 1.8 }}>
                  あわせて、Finemeへの「LINEでログイン」も使えるようにしておくと、次回からはパスワードなしで同じアカウントに入れます。
                </p>
                <p>
                  <button type="button" className="btn" disabled={linkingLogin} onClick={startLineLoginLink}>
                    {linkingLogin ? '移動中…' : 'LINEでログインできるようにする'}
                  </button>
                </p>
                {returnUrl && <p><a href={returnUrl}>あとで設定する（元の画面へ戻る）</a></p>}
              </>
            )}
          </>
        )}

        {status === 'error' && (
          <p style={{ color: '#ef4444' }}>連携に失敗しました：{errorMsg}</p>
        )}
      </div>
    </main>
  );
}
