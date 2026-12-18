'use client';
// 一時停止中のお知らせ帯（2026-12-18 でお指示）。
// 管理画面とログイン画面の上に置く。平常時は出さない。
// 対外説明は「サイトのセキュリティチェックのため一時停止中」で統一する。
import { useEffect, useState } from 'react';

export default function ServiceStatusBanner() {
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
  return (
    <div role="alert" style={{
      background: '#7a1f1f', color: '#fff', padding: '12px 16px',
      fontSize: 14, lineHeight: 1.7, textAlign: 'center',
    }}>
      現在、サイトのセキュリティチェックのため一時停止中です。
      ログインや予約の受付ができない場合があります。復旧次第、メールでお知らせいたします。
    </div>
  );
}
