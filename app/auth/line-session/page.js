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
  { auth: { detectSessionInUrl: true, persistSession: true } }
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

    async function handleSession() {
      // Supabase JS が URL ハッシュからセッションを自動検出・保存する。
      // 端末や回線によってハッシュ処理の完了が遅れるため、認証状態の変化も聞きながら
      // 最大5秒待つ（2026-12-12 店舗指摘：800msで打ち切って session_not_found になっていた）
      const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
        if (session && !done) { done = true; handleSessionReady(session); }
      });
      for (let i = 0; i < 10 && !done; i++) {
        const { data: { session } } = await sb.auth.getSession();
        if (session) { done = true; sub.subscription.unsubscribe(); return handleSessionReady(session); }
        await new Promise(r => setTimeout(r, 500));
      }
      sub.subscription.unsubscribe();
      if (done) return;
      done = true;
      setStatus('ログインに失敗しました。もう一度お試しください。');
      const code = hashError === 'otp_expired' ? 'session_expired' : 'session_not_found';
      setTimeout(() => { window.location.href = `/login?line_error=${code}`; }, 2000);
    }

    async function handleSessionReady(session) {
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
