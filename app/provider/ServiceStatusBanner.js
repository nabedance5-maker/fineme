'use client';
// 一時停止中のお知らせ帯（2026-12-18 でお指示）。
// 管理画面とログイン画面の上に置く。平常時は出さない。
// 文言（2026-12-18 でお指示）：管理画面内では「サーバー側の問題」と正直に言う
// （ベンダー名など内部事情は出さない）。ログイン画面など管理画面外は従来どおり
// 「サイトのセキュリティチェックのため一時停止中」で統一する。
import { useEffect, useState } from 'react';

export default function ServiceStatusBanner({ variant = 'public' }) {
  const [maintenance, setMaintenance] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch('/api/service-status', { cache: 'no-store' });
        const d = await r.json().catch(() => ({}));
        if (alive) setMaintenance(d.status === 'maintenance');
      } catch {
        // 確かめられない時は出さない（誤って出し続けないため）
      }
    };
    check();
    const t = setInterval(check, 120000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!maintenance) return null;
  const isAdmin = variant === 'admin';
  return (
    <>
      {isAdmin && (
        <style>{`
          /* 管理画面のサイドバー（.tab-nav、幅244px・position:fixed）と帯が
             重ならないよう、サイドバーがある画面では帯をその分だけ右へずらす
             （2026-12-18 でお報告：PCで赤い警告がサイドメニューと重なっていた）。
             スマホ（768px以下）はサイドバーがドロワー化し上部バーが固定されるため、
             左ずらしをやめて上部バーの下に帯を置く。 */
          @media (min-width: 769px) {
            body:has(.tab-nav) .service-status-banner-admin { margin-left: 244px; }
          }
          @media (max-width: 768px) {
            body:has(.pd-topbar) .service-status-banner-admin { margin-top: 57px; }
          }
        `}</style>
      )}
      <div
        role="alert"
        className={isAdmin ? 'service-status-banner-admin' : undefined}
        style={{
          background: '#7a1f1f', color: '#fff', padding: '12px 16px',
          fontSize: 14, lineHeight: 1.7, textAlign: 'center',
        }}
      >
        {isAdmin
          ? '現在、サーバー側の問題により一時的に利用できません。'
          : '現在、サイトのセキュリティチェックのため一時停止中です。'}
        ログインや予約の受付ができない場合があります。復旧次第、メールでお知らせいたします。
      </div>
    </>
  );
}
