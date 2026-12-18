'use client';
// LINE Login コールバック後のセッション確立ページ
// Supabase が URL ハッシュ (#access_token=...) を自動検出してセッションをセットする
import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { syncLocalDiagnosisToServer } from '@/lib/track';
import { syncLocalLogsToServer } from '@/lib/log-store';
import { syncLocalAttributesToServer } from '@/lib/attributes';

const sb = createClient(
  'https://qsfpzlvucqzmjldshwwd.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFzZnB6bHZ1Y3F6bWpsZHNod3dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5ODM1MzIsImV4cCI6MjA4ODU1OTUzMn0.9mBlP8-0l9jotex_UkX7Ba8ZodYtailaxoK_RIy3Kq8',
  // ハッシュの token_hash は下で明示的に verifyOtp するため、自動検出は切る。
  // 自動検出が有効だと、token_hash だけのハッシュを「トークン無し」として
  // 処理してURLを書き換える競合が起き得る（2026-12-18 再調査）。
  { auth: { detectSessionInUrl: false, persistSession: true } }
);

async function syncLocalDiagnosis(accessToken) {
  // 男性版・Belle版の両方を引き継ぐ（lib/track.js に共通化）
  await syncLocalDiagnosisToServer(accessToken);
  // New Me Log のゲスト記録も同じタイミングで引き継ぐ
  await syncLocalLogsToServer(accessToken);
  // 端末に保存済みの属性（年代）もサーバへ引き継ぐ
  await syncLocalAttributesToServer(accessToken);
}

export default function LineSessionPage() {
  const [status, setStatus] = useState('LINEログイン処理中...');

  useEffect(() => {
    let done = false;
    // URLハッシュにエラーが入って戻ってきた場合（期限切れ等）は、その理由をログイン画面へ渡す
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const hashError = hashParams.get('error_code') || hashParams.get('error');

    // 失敗の切り分け用に、トークンを含まない情報だけサーバーへ残す（2026-12-18）
    function reportFailure(code, detail) {
      try {
        const body = JSON.stringify({
          code,
          stage: 'line-session',
          detail: detail ? String(detail).slice(0, 200) : null,
          has_token_hash: !!hashParams.get('token_hash'),
          has_access_token: !!hashParams.get('access_token'),
          hash_error: hashError || null,
        });
        if (navigator.sendBeacon) navigator.sendBeacon('/api/auth/line-session-error', new Blob([body], { type: 'application/json' }));
        else fetch('/api/auth/line-session-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      } catch {}
    }

    async function handleSession() {
      // 2026-12-18：コールバックから hashed_token をハッシュで直接受け取り、
      // verifyOtp を明示実行してセッション化する。以前の「Supabase verify →
      // URLハッシュのトークンを detectSessionInUrl が自動検出」は、LINEアプリ内
      // ブラウザ等でハッシュが引き継がれず、サーバー上はサインイン済みなのに
      // 画面だけ session_not_found になるケースがあった。
      const tokenHash = hashParams.get('token_hash');
      let verifyError = null;
      if (tokenHash) {
        try {
          const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
          if (!error && data?.session) { done = true; return handleSessionReady(data.session); }
          verifyError = error?.code || error?.message || 'verify_failed';
          console.error('[line-session] verifyOtp failed:', error?.message);
        } catch (e) {
          verifyError = e?.message || 'verify_exception';
          console.error('[line-session] verifyOtp error:', e?.message);
        }
      }
      // 旧経路（action_link経由）の互換：ハッシュのトークンを明示的に setSession する
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      if (accessToken && refreshToken) {
        try {
          const { data, error } = await sb.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (!error && data?.session) { done = true; return handleSessionReady(data.session); }
        } catch {}
      }
      // Supabase JS が URL ハッシュからセッションを自動検出・保存する経路も待つ。
      // 端末や回線によってハッシュ処理の完了が遅れるため、認証状態の変化も聞きながら
      // 最大10秒待つ（2026-12-12 店舗指摘：800msで打ち切って session_not_found になっていた）
      const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
        if (session && !done) { done = true; handleSessionReady(session); }
      });
      for (let i = 0; i < 20 && !done; i++) {
        const { data: { session } } = await sb.auth.getSession();
        if (session) { done = true; sub.subscription.unsubscribe(); return handleSessionReady(session); }
        await new Promise(r => setTimeout(r, 500));
      }
      sub.subscription.unsubscribe();
      if (done) return;
      done = true;
      setStatus('ログインに失敗しました。もう一度お試しください。');
      const code = hashError === 'otp_expired' ? 'session_expired' : 'session_not_found';
      reportFailure(code, verifyError);
      setTimeout(() => { window.location.href = `/login?line_error=${code}`; }, 2000);
    }

    async function handleSessionReady(session) {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch {}
      setStatus('診断データを同期しています...');
      // 同期に失敗してもログイン自体は止めない
      try { await syncLocalDiagnosis(session.access_token); } catch {}

      const params = new URLSearchParams(window.location.search);
      const rawNext = params.get('next') || '';
      // オープンリダイレクト防止: 相対パスのみ許可
      const next = (rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\')) ? rawNext : '/mypage';
      setStatus('マイページへ移動します...');
      window.location.href = next;
    }

    handleSession();
  }, []);

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '60vh',
      gap: '16px',
    }}>
      <div style={{
        width: '40px',
        height: '40px',
        border: '3px solid #c8a45a',
        borderTop: '3px solid transparent',
        borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }} />
      <p style={{ fontSize: '14px', color: '#6b7280' }}>{status}</p>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
