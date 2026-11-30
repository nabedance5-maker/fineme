'use client';
import { useEffect, useRef } from 'react';
import { contractActive } from '@/lib/provider-contract';
import { MONITOR_CAMPAIGN } from '@/lib/monitor-campaign';
import { PREFECTURES } from '@/lib/customer-profile';

export default function AdminProvidersPage() {
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const style = document.createElement('style');
    style.textContent = `
      .badge { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 99px; }
      .badge-green { background: #d1fae5; color: #065f46; }
      .badge-gray { background: #f3f4f6; color: #111; }
      .badge-red { background: #fee2e2; color: #991b1b; }
      .provider-row { border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; margin-bottom: 10px; background: #fff; color: #111; text-shadow: none; }
      .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 100; display: flex; align-items: center; justify-content: center; padding: 20px; }
      .modal-box { background: #fff; border-radius: 18px; padding: 28px; width: 100%; max-width: 700px; max-height: 90vh; overflow-y: auto; color: #111; text-shadow: none; }
      .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      @media(max-width:600px){ .form-grid { grid-template-columns: 1fr; } }
      .form-field { display: flex; flex-direction: column; gap: 4px; }
      .form-field label { font-size: 12px; font-weight: 700; color: #111; text-shadow: none; }
      .form-field input, .form-field textarea, .form-field select { padding: 8px 12px; border: 1.5px solid #e5e7eb; border-radius: 8px; font-size: 14px; width: 100%; box-sizing: border-box; color: #111; background: #fff; text-shadow: none; }
      .form-field textarea { min-height: 80px; resize: vertical; }
      .form-field-full { grid-column: 1 / -1; }
      .checkbox-group { display: flex; flex-wrap: wrap; gap: 8px; }
      .checkbox-item { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #111; text-shadow: none; }
      .kpi-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 12px; margin-bottom: 20px; }
      .kpi-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; text-align: center; text-shadow: none; }
      .kpi-value { font-size: 28px; font-weight: 800; color: #111; }
      .kpi-label { font-size: 12px; color: #111; margin-top: 2px; font-weight: 600; }
    `;
    document.head.appendChild(style);

    let ADMIN_KEY = sessionStorage.getItem('fineme:admin:key') || '';
    if (!ADMIN_KEY) {
      ADMIN_KEY = prompt('管理APIキーを入力してください：') || '';
      if (ADMIN_KEY) sessionStorage.setItem('fineme:admin:key', ADMIN_KEY);
    }

    const listEl = document.getElementById('list');
    const modal = document.getElementById('modal');
    const form = document.getElementById('pform');
    let providers = [];

    function h() { return { 'Content-Type': 'application/json', 'x-admin-key': ADMIN_KEY }; }
    function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    // 契約の状態（2026-10-30）：特例無料／プラン契約中／引き落とし失敗／未契約（お店の申し込み待ち）
    // 登録名（2026-11-28）：お店が表示名を変えても、運営がどこのお店か分かるように
    function nameNote(p) {
      const parts = [];
      if (p.registered_name && p.registered_name !== p.name) parts.push(`登録名：${esc(p.registered_name)}`);
      if (p.name_changed_at && p.previous_name && p.previous_name !== p.name) {
        const d = new Date(new Date(p.name_changed_at).getTime() + 9 * 3600000);
        parts.push(`${d.getUTCMonth() + 1}/${d.getUTCDate()}にお店が表示名を変更（前：${esc(p.previous_name)}）`);
      }
      return parts.length ? `<div style="font-size:12px;color:#92400e;margin-top:4px">${parts.join(' ・ ')}</div>` : '';
    }

    function contractBadge(p) {
      const planName = { A: 'プランA', B: 'プランB', C: 'プランC' }[p.plan] || 'プランA';
      if (p.plan === 'special') {
        // 特例無料のお試し（期限つき・2026-11-26）
        if (!p.special_until) return '<span class="badge badge-green">特例無料</span>';
        const su = new Date(p.special_until).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });
        return contractActive(p) ? `<span class="badge badge-green">特例無料のお試し（${su}まで）</span>` : `<span class="badge badge-gray">特例無料のお試し終了（${su}・未契約に戻す処理待ち）</span>`;
      }
      if (p.special_trial_ended_at && !contractActive(p)) return '<span class="badge badge-gray">特例無料のお試し終了・未契約</span>';
      if (p.billing_status === 'monitor') {
        const until = p.monitor_until ? new Date(p.monitor_until).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' }) : '';
        return contractActive(p) ? `<span class="badge badge-green">無料モニター（${until}まで）</span>` : `<span class="badge badge-gray">無料モニター終了（${until}・未契約に戻す処理待ち）</span>`;
      }
      if (p.billing_status === 'past_due') return `<span class="badge badge-red">${planName}・引き落とし失敗</span>`;
      if (contractActive(p) && p.monitor_until && !p.billing_started && new Date(p.monitor_until).getTime() > Date.now()) {
        return `<span class="badge badge-green">無料モニター・${planName}を申し込み済み（${new Date(p.monitor_until).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' })}の次の日から課金）</span>`;
      }
      if (contractActive(p)) return `<span class="badge badge-green">${planName} 契約中</span>`;
      return `<span class="badge badge-gray">未契約（${planName}を案内中）</span>`;
    }
    function catLabel(c) { return { gym: 'ジム', eyebrow: '眉毛', hair: 'ヘア', skin: '肌', fashion: 'ファッション', photo: '写真', consulting: 'コンサル', makeup: 'メイク', nail: 'ネイル', hairremoval: '脱毛', whitening: 'ホワイトニング', orthodontics: '矯正', marriage: '婚活' }[c] || c; }

    // 一覧の検索・絞り込み・並べ替え（渡邉要望 2026-11-06）
    const fv = id => document.getElementById(id)?.value || '';
    const norm = v => String(v || '').toLowerCase().replace(/\s+/g, '');
    function contractState(p) {
      if (p.plan === 'special') return contractActive(p) ? 'special' : 'none';
      if (p.billing_status === 'monitor') return contractActive(p) ? 'monitor' : 'none';
      if (p.billing_status === 'past_due') return 'past_due';
      return contractActive(p) ? 'active' : 'none';
    }
    function applyProviderFilters(list) {
      const q = norm(fv('pv-q'));
      const pub = fv('pv-pub'); const con = fv('pv-contract'); const kind = fv('pv-kind'); const cat = fv('pv-cat'); const sort = fv('pv-sort') || 'new';
      const out = list.filter(p => {
        if (q && ![p.name, p.registered_name, p.previous_name, p.email, p.slug, p.referral_code, p.referred_by, p.area].some(x => norm(x).includes(q))) return false;
        if (pub === 'published' && !(p.published && !p.admin_hidden)) return false;
        if (pub === 'unpublished' && (p.published || p.admin_hidden)) return false;
        if (pub === 'hidden' && !p.admin_hidden) return false;
        if (con && contractState(p) !== con) return false;
        if (kind && (p.entity_type || 'provider') !== kind) return false;
        if (cat && p.main_category !== cat) return false;
        return true;
      });
      const by = {
        new: (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')),
        old: (a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')),
        name: (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'),
        code: (a, b) => String(a.referral_code || '~').localeCompare(String(b.referral_code || '~')),
      }[sort];
      return by ? out.sort(by) : out;
    }

    ['pv-q', 'pv-pub', 'pv-contract', 'pv-kind', 'pv-cat', 'pv-sort'].forEach(id => document.getElementById(id)?.addEventListener(id === 'pv-q' ? 'input' : 'change', () => load(false)));

    async function load(refetch = true) {
      if (refetch) listEl.innerHTML = '<p class="muted">読み込み中…</p>';
      try {
        if (refetch) {
          const res = await fetch('/api/admin/providers', { headers: h() });
          if (!res.ok) { listEl.innerHTML = '<p class="muted" style="color:#b91c1c">取得エラー。APIキーを確認してください。</p>'; return; }
          providers = await res.json();
          const cats = [...new Set(providers.map(p => p.main_category).filter(Boolean))];
          const catSel = document.getElementById('pv-cat');
          if (catSel && catSel.options.length <= 1) cats.forEach(c => catSel.insertAdjacentHTML('beforeend', `<option value="${esc(c)}">${esc(catLabel(c))}</option>`));
        }
        const kpiTotal = document.getElementById('kpi-total'); if (kpiTotal) kpiTotal.textContent = providers.length;
        const kpiPub = document.getElementById('kpi-pub'); if (kpiPub) kpiPub.textContent = providers.filter(p => p.published && !p.admin_hidden).length;
        const kpiBilling = document.getElementById('kpi-billing'); if (kpiBilling) kpiBilling.textContent = providers.filter(p => p.plan !== 'special' && p.billing_status !== 'monitor' && contractActive(p)).length;
        if (!providers.length) { listEl.innerHTML = '<p class="muted">契約者がいません。「契約者を登録」から追加してください。</p>'; return; }
        const shown = applyProviderFilters(providers);
        const cnt = document.getElementById('pv-count'); if (cnt) cnt.textContent = `${shown.length}件 / 全${providers.length}件`;
        if (!shown.length) { listEl.innerHTML = '<p class="muted">条件に合う契約者がいません。</p>'; return; }
        listEl.innerHTML = '';
        shown.forEach(p => {
          const row = document.createElement('div'); row.className = 'provider-row';
          const statusLabel = p.admin_hidden ? '強制非公開' : p.published ? '公開中' : '非公開';
          const statusClass = p.admin_hidden ? 'badge-red' : p.published ? 'badge-green' : 'badge-gray';
          row.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
              <div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  ${p.referral_code ? `<span style="font-size:13px;font-weight:800;padding:3px 10px;background:#111;color:#fff;border-radius:99px">${esc(p.referral_code)}</span>` : ''}
                  <strong style="font-size:15px;color:#111">${esc(p.name)}</strong>
                  <span class="badge ${statusClass}">${statusLabel}</span>
                  <span class="badge badge-gray">${catLabel(p.main_category)}</span>
                  ${contractBadge(p)}
                </div>
                ${nameNote(p)}
                <div style="font-size:12px;color:#111;margin-top:4px">
                  ${p.area ? `📍 ${esc(p.area)} ` : ''}${p.price_from ? `¥${Number(p.price_from).toLocaleString()}〜 ` : ''}
                  <a href="/provider/${esc(p.slug)}" target="_blank" style="color:#4338ca">/provider/${esc(p.slug)}</a>
                </div>
                ${p.referred_by ? `<div style="font-size:11px;margin-top:4px;color:#4338ca"><span style="background:#eef2ff;padding:1px 7px;border-radius:99px;font-weight:700">紹介: ${esc(p.referred_by)}</span></div>` : ''}
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px" data-edit="${p.id}">編集</button>
                <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px" data-send-login="${p.id}" data-name="${esc(p.name)}" data-email="${esc(p.email || '')}">ログイン案内を送り直す</button>
                <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px" data-line-channel="${p.id}" data-name="${esc(p.name)}">LINE連携（代行設定）</button>
                <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px" data-toggle="${p.id}" data-pub="${p.published}" data-hidden="${p.admin_hidden}">
                  ${p.admin_hidden ? '強制非公開解除' : p.published ? '非公開にする' : '公開する'}
                </button>
                ${!p.admin_hidden ? `<button class="btn btn-ghost" style="font-size:12px;padding:5px 10px;color:#b91c1c" data-force-hide="${p.id}">強制非公開</button>` : ''}
                <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px;color:#b91c1c" data-delete="${p.id}" data-name="${esc(p.name)}">削除</button>
              </div>
            </div>
          `;
          listEl.appendChild(row);
        });

        listEl.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => { const p = providers.find(x => x.id === btn.dataset.edit); if (p) openModal(p); }));
        listEl.querySelectorAll('[data-toggle]').forEach(btn => btn.addEventListener('click', async () => {
          const id = btn.dataset.toggle; const isHidden = btn.dataset.hidden === 'true'; const isPub = btn.dataset.pub === 'true';
          if (isHidden) { alert('強制非公開を解除してから操作してください'); return; }
          const res = await fetch(`/api/admin/providers/${id}`, { method: 'PATCH', headers: h(), body: JSON.stringify({ published: !isPub }) });
          if (!res.ok) { const err = await res.json().catch(() => ({})); alert(err.error || '更新できませんでした'); }
          load();
        }));
        listEl.querySelectorAll('[data-send-login]').forEach(btn => btn.addEventListener('click', async () => {
          if (!btn.dataset.email) { alert('メールアドレスが登録されていません。「編集」から入れてください'); return; }
          if (!confirm(`「${btn.dataset.name}」（${btn.dataset.email}）に、パスワード設定のリンクをメールで送りますか？`)) return;
          btn.disabled = true;
          const res = await fetch(`/api/admin/providers/${btn.dataset.sendLogin}/send-login`, { method: 'POST', headers: h() });
          const data = await res.json().catch(() => ({}));
          btn.disabled = false;
          alert(res.ok ? `送りました（${data.email}）` : 'エラー: ' + (data.error || '不明'));
        }));
        listEl.querySelectorAll('[data-force-hide]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm('強制非公開にしますか？')) return;
          await fetch(`/api/admin/providers/${btn.dataset.forceHide}`, { method: 'PATCH', headers: h(), body: JSON.stringify({ admin_hidden: true }) }); load();
        }));
        listEl.querySelectorAll('[data-line-channel]').forEach(btn => btn.addEventListener('click', async () => {
          const id = btn.dataset.lineChannel;
          const name = btn.dataset.name;
          const channel_access_token = prompt(`${name}\nLINE Official Account Managerで発行したチャネルアクセストークンを入力してください（伴走型オンボーディング）`);
          if (!channel_access_token) return;
          const channel_id = prompt('チャネルID（任意・分かれば入力）') || '';
          const liff_id = prompt('LIFF ID（お客様連携ページ用・未作成なら空欄でOK）') || '';
          const res = await fetch(`/api/admin/providers/${id}/line-channel`, {
            method: 'PATCH', headers: h(),
            body: JSON.stringify({ channel_access_token, channel_id, liff_id }),
          });
          const data = await res.json();
          if (res.ok) alert(`連携できました（${data.botDisplayName || ''}）`);
          else alert('エラー: ' + (data.error || '不明'));
        }));
        listEl.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', async () => {
          if (!confirm(`「${btn.dataset.name}」を完全に削除しますか？\nこの操作は元に戻せません。`)) return;
          const res = await fetch(`/api/admin/providers/${btn.dataset.delete}`, { method: 'DELETE', headers: h() });
          if (res.ok) { load(); } else { const err = await res.json(); alert('削除エラー: ' + (err.error || '不明')); }
        }));
      } catch (e) { listEl.innerHTML = `<p class="muted" style="color:#b91c1c">接続エラー: ${e.message}</p>`; }
    }

    function openModal(data) {
      form.reset();
      const modalTitle = document.getElementById('modal-title'); if (modalTitle) modalTitle.textContent = data ? '契約者を編集' : '契約者を登録';
      const modalSubmit = document.getElementById('modal-submit'); if (modalSubmit) modalSubmit.textContent = data ? '更新する' : '登録する';
      if (data) {
        Object.entries(data).forEach(([k, v]) => { const el = form.elements[k]; if (!el || el.type === 'checkbox') return; el.value = v ?? ''; });
        form.querySelectorAll('[name=suitable_triggers]').forEach(cb => { cb.checked = (data.suitable_triggers || []).includes(cb.value); });
        form.querySelectorAll('[name=handles_failure_patterns]').forEach(cb => { cb.checked = (data.handles_failure_patterns || []).includes(cb.value); });
        form.elements['_id'].value = data.id;
        // 都道府県：「東京」のような書き方で入っている店舗も「東京都」に合わせる。どれにも当てはまらなければ空欄（保存しても今のエリアは変えない）
        const prefSel = form.querySelector('select[name="prefecture"]');
        if (prefSel) {
          const raw = String(data.prefecture || (data.area === 'オンライン' ? 'オンライン' : '') || String(data.area || '').split('・')[0] || '').trim();
          prefSel.value = raw === 'オンライン' ? 'オンライン' : (PREFECTURES.find(x => raw && (x === raw || x.replace(/[都道府県]$/, '') === raw.replace(/[都道府県]$/, ''))) || '');
        }
        // プランセレクトの初期値を billing_status と plan から正しく復元
        const planSel = form.querySelector('select[name="plan"]');
        if (planSel) {
          planSel.value = data.billing_status === 'monitor' ? 'monitor' : ['A', 'B', 'C', 'special'].includes(data.plan) ? data.plan : 'A';
        }
        const suEl = form.querySelector('input[name="special_until"]');
        if (suEl) suEl.value = data.plan === 'special' && data.special_until ? new Date(new Date(data.special_until).getTime() + 9 * 3600000).toISOString().slice(0, 10) : '';
      }
      syncSpecialUntil();
      modal.style.display = 'flex';
    }

    // 特例無料の期限（2026-11-26 渡邉要望「特例無料に1個だけ期限を付けられるように」）：プランが特例無料の時だけ出す
    function syncSpecialUntil() {
      const row = document.getElementById('special-until-row');
      const sel = form.querySelector('select[name="plan"]');
      if (row) row.style.display = sel?.value === 'special' ? '' : 'none';
    }
    form.querySelector('select[name="plan"]')?.addEventListener('change', syncSpecialUntil);
    document.querySelectorAll('[data-special-days]').forEach(btn => btn.addEventListener('click', () => {
      const el = form.querySelector('input[name="special_until"]');
      if (!el) return;
      const d = new Date(Date.now() + 9 * 3600000 + Number(btn.dataset.specialDays) * 86400000);
      el.value = d.toISOString().slice(0, 10);
    }));
    document.getElementById('btn-new').addEventListener('click', () => openModal(null));
    document.getElementById('modal-close').addEventListener('click', () => modal.style.display = 'none');
    document.getElementById('modal-cancel').addEventListener('click', () => modal.style.display = 'none');

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const data = Object.fromEntries(fd);
      data.suitable_triggers = [...form.querySelectorAll('[name=suitable_triggers]:checked')].map(el => el.value);
      data.handles_failure_patterns = [...form.querySelectorAll('[name=handles_failure_patterns]:checked')].map(el => el.value);
      // price_from: 空文字はnullに（Supabase integer型エラー対策）
      data.price_from = data.price_from ? Number(data.price_from) : null;
      // plan: select要素から明示的に取得（FormData取りこぼし対策）
      const planEl = form.querySelector('select[name="plan"]');
      if (planEl) data.plan = planEl.value || 'A';
      // 特例無料の期限（2026-11-26）：特例無料の時だけ送る（空欄＝期限なし）
      if (data.plan === 'special') data.special_until = form.querySelector('input[name="special_until"]')?.value || '';
      else delete data.special_until;
      // エリア（2026-11-26）：都道府県を選んだ時だけ area・prefecture・city を送る。選んでいなければ今のエリアのまま（空で上書きしない）
      if (data.prefecture === 'オンライン') { data.area = 'オンライン'; data.prefecture = null; data.city = null; }
      else if (data.prefecture) { data.city = String(data.city || '').trim() || null; data.area = [data.prefecture, data.city].filter(Boolean).join('・'); }
      else { delete data.prefecture; delete data.city; }
      // billing_status は Stripe（A/B/C）とサーバー（特例無料）が決めるため、ここからは送らない
      const id = data._id; delete data._id;
      const res = await fetch(id ? `/api/admin/providers/${id}` : '/api/admin/providers', { method: id ? 'PATCH' : 'POST', headers: h(), body: JSON.stringify(data) });
      if (res.ok) {
        const result = await res.json();
        modal.style.display = 'none'; load();
        if (id && result.referrer_note) alert(result.referrer_note);
        if (!id) alert(result.invite_sent ? '登録しました。お店にパスワード設定のメールを送りました' : `登録しました。ただしメールを送れませんでした（${result.invite_error || '不明'}）。一覧の「ログイン案内を送り直す」から送ってください`);
      } else { const err = await res.json(); alert('エラー: ' + (err.error || '不明')); }
    });

    load();

    return () => {
      try { document.head.removeChild(style); } catch {}
    };
  }, []);

  return (
    <main className="section" style={{textShadow:'none',color:'#111'}}>
      <div>
        <section className="stack">
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:'12px'}}>
            <h1 className="section-title" style={{margin:'0'}}>契約者管理</h1>
            <button className="btn" id="btn-new" type="button">＋ 契約者を登録</button>
          </div>
          <div className="kpi-grid">
            <div className="kpi-card"><div className="kpi-value" id="kpi-total">—</div><div className="kpi-label">登録者数</div></div>
            <div className="kpi-card"><div className="kpi-value" id="kpi-pub">—</div><div className="kpi-label">公開中</div></div>
            <div className="kpi-card"><div className="kpi-value" id="kpi-billing">—</div><div className="kpi-label">課金中</div></div>
          </div>
          <div className="ad-toolbar" style={{display:'flex',gap:'8px',flexWrap:'wrap',alignItems:'center'}}>
            <input id="pv-q" type="search" placeholder="表示名・登録名・前の名前・メール・URL・紹介コード・エリアで探す" style={{flex:'1 1 260px',padding:'8px 10px',border:'1.5px solid #ddd',borderRadius:'8px',fontSize:'14px'}} />
            <select id="pv-pub" style={{padding:'8px',borderRadius:'8px',border:'1.5px solid #ddd'}}><option value="">公開：すべて</option><option value="published">公開中</option><option value="unpublished">非公開</option><option value="hidden">強制非公開</option></select>
            <select id="pv-contract" style={{padding:'8px',borderRadius:'8px',border:'1.5px solid #ddd'}}><option value="">契約：すべて</option><option value="active">契約中</option><option value="none">未契約</option><option value="past_due">引き落とし失敗</option><option value="special">特例無料</option><option value="monitor">無料モニター</option></select>
            <select id="pv-kind" style={{padding:'8px',borderRadius:'8px',border:'1.5px solid #ddd'}}><option value="">種類：すべて</option><option value="provider">契約者</option><option value="affiliate">アフィリエイト掲載</option></select>
            <select id="pv-cat" style={{padding:'8px',borderRadius:'8px',border:'1.5px solid #ddd'}}><option value="">カテゴリ：すべて</option></select>
            <select id="pv-sort" style={{padding:'8px',borderRadius:'8px',border:'1.5px solid #ddd'}}><option value="new">新しい順</option><option value="old">古い順</option><option value="name">名前順</option><option value="code">紹介コード順</option></select>
            <span id="pv-count" className="muted" style={{fontSize:'12px'}}></span>
          </div>
          <div id="list"><p className="muted">読み込み中…</p></div>
        </section>
      </div>

      <div className="modal-overlay" id="modal" style={{display:'none'}}>
        <div className="modal-box">
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'20px'}}>
            <h2 style={{margin:'0',fontSize:'18px'}} id="modal-title">契約者を登録</h2>
            <button type="button" id="modal-close" style={{background:'none',border:'none',fontSize:'20px',cursor:'pointer',color:'#111'}}>✕</button>
          </div>
          <form id="pform" className="stack">
            <div className="form-grid">
              <div className="form-field"><label>表示名 *（お客様に見える名前。お店も変えられます）</label><input name="name" required maxLength={80} placeholder="パーソナルジム TOKYO" /></div>
              <div className="form-field"><label>登録名（運営用。お店が表示名を変えてもこちらは変わりません。空欄なら表示名と同じ）</label><input name="registered_name" maxLength={80} placeholder="例）株式会社〇〇 パーソナルジム TOKYO 渋谷店" /></div>
              <input type="hidden" name="slug" value="" />
              <div className="form-field"><label>メインカテゴリ *</label>
                <select name="main_category" required>
                  <option value="">選択</option>
                  <option value="gym">パーソナルジム</option>
                  <option value="eyebrow">眉毛サロン</option>
                  <option value="hair">ヘア・美容院</option>
                  <option value="skin">肌・エステ</option>
                  <option value="fashion">ファッション</option>
                  <option value="photo">写真撮影</option>
                  <option value="consulting">外見トータルサポート</option>
                  <option value="makeup">メイク</option>
                  <option value="nail">ネイル</option>
                  <option value="hairremoval">脱毛</option>
                  <option value="whitening">ホワイトニング</option>
                  <option value="orthodontics">歯科矯正</option>
                  <option value="marriage">結婚関連サービス</option>
                </select>
              </div>
              {/* エリア（2026-11-26 渡邉要望：全国47都道府県から選べるように）。都道府県と市区町村を選ぶと、area は「大阪府・枚方市」の形で保存し、
                  市区町村までの位置（緯度・経度）も入れる。番地までの正しい位置は、お店が管理画面の「プロフィール」で住所を入れた時に更新される */}
              <div className="form-field"><label>都道府県</label>
                <select name="prefecture">
                  <option value="">選択してください</option>
                  {PREFECTURES.map(p => <option key={p} value={p}>{p}</option>)}
                  <option value="オンライン">オンラインのみ（店舗なし）</option>
                </select>
              </div>
              <div className="form-field"><label>市区町村（任意）</label><input name="city" placeholder="例：枚方市、渋谷区" maxLength={40} /></div>
              <div className="form-field"><label>最低価格（円）</label><input name="price_from" type="number" placeholder="10000" /></div>
              <div className="form-field form-field-full"><label>メールアドレス * （ログイン・通知用）</label><input name="email" type="email" required placeholder="provider@example.com" /><small style={{color:'#111',fontSize:'11px'}}>登録すると契約者にパスワード設定メールが自動送信されます</small></div>
              <div className="form-field"><label>LINE User ID（通知用）</label><input name="line_user_id" placeholder="Uxxxxxxxxxxxxxxxxx" /></div>
              <div className="form-field"><label>写真URL</label><input name="photo_url" type="url" placeholder="https://..." /></div>
              <div className="form-field"><label>プラン</label>
                <select name="plan">
                  <option value="A">A・ライト（¥5,000/月）</option>
                  <option value="B">B・スタンダード（¥7,000/月）</option>
                  <option value="C">C・プレミアム（¥10,000/月）</option>
                  <option value="special">【特例無料】有料機能すべて使用可（支払いなし・期限も付けられる）</option>
                  <option value="monitor">【無料モニター】{MONITOR_CAMPAIGN.planKey}を無料（12/15までの応募は3か月・12/16からの応募は1か月）・終わると自動で未契約に（課金なし）</option>
                </select>
              </div>
              <div className="form-field" id="special-until-row" style={{ display: 'none' }}><label htmlFor="special-until-input">特例無料の期限（空欄なら期限なし）</label>
                <input id="special-until-input" name="special_until" type="date" />
                <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost" data-special-days="7" style={{ fontSize: '12px', padding: '5px 10px' }}>今日から1週間</button>
                  <button type="button" className="btn btn-ghost" data-special-days="14" style={{ fontSize: '12px', padding: '5px 10px' }}>今日から2週間</button>
                </div>
                <small style={{ color: '#111', fontSize: '11px' }}>その日の23:59まで全機能が使えます。過ぎると未契約に戻り、お店が申し込むまで止まります（自動で課金はされません）</small>
              </div>
              <div className="form-field form-field-full"><label>キャッチコピー</label><input name="catchphrase" placeholder="初デートで堂々としていたい男性のための3ヶ月プログラム" /></div>
              <div className="form-field form-field-full"><label>サービス説明文</label><textarea name="description" placeholder="サービスの詳細・料金・メニューなど"></textarea></div>
              <div className="form-field form-field-full"><label>こんな人に向いています</label><textarea name="target_desc" placeholder="どんな悩みを持つ方に向いているか"></textarea></div>
              <div className="form-field form-field-full"><label>大切にしていること（哲学）</label><textarea name="philosophy" placeholder="サービスの考え方・スタイル・強みなど"></textarea></div>
              <div className="form-field form-field-full">
                <label>提供スタイル</label>
                <select name="provider_style">
                  <option value="">未設定</option>
                  <option value="explanation">納得してから動く人向け（理由を丁寧に説明）</option>
                  <option value="consultation">相談しながら進めたい人向け</option>
                  <option value="delegate">任せて結果を出してほしい人向け</option>
                  <option value="cautious">小さく試したい人向け</option>
                </select>
              </div>
              <div className="form-field form-field-full">
                <label>得意なきっかけ（複数選択可）</label>
                <div className="checkbox-group">
                  <label className="checkbox-item"><input type="checkbox" name="suitable_triggers" value="matching_app" />マッチングアプリ</label>
                  <label className="checkbox-item"><input type="checkbox" name="suitable_triggers" value="love" />恋愛・告白前</label>
                  <label className="checkbox-item"><input type="checkbox" name="suitable_triggers" value="career" />就職・転職前</label>
                  <label className="checkbox-item"><input type="checkbox" name="suitable_triggers" value="word" />一言が刺さった</label>
                  <label className="checkbox-item"><input type="checkbox" name="suitable_triggers" value="vague" />ずっと気になっていた</label>
                </div>
              </div>
              <div className="form-field form-field-full">
                <label>得意な「来た道」の類型（New Me Navi連動・複数選択可）</label>
                <div className="checkbox-group">
                  <label className="checkbox-item"><input type="checkbox" name="handles_failure_patterns" value="lost_direction" />再開タイプ（以前やっていた）</label>
                  <label className="checkbox-item"><input type="checkbox" name="handles_failure_patterns" value="no_continuation" />継続タイプ（続かなかった）</label>
                  <label className="checkbox-item"><input type="checkbox" name="handles_failure_patterns" value="no_result" />非客観視タイプ（やっているが評価がない）</label>
                  <label className="checkbox-item"><input type="checkbox" name="handles_failure_patterns" value="cost" />コスト断念</label>
                  <label className="checkbox-item"><input type="checkbox" name="handles_failure_patterns" value="awkward" />関係性の問題</label>
                </div>
              </div>
              <div className="form-field"><label>紹介者コード（この契約者を紹介した人のFN番号。あとから入れても、これまでのお支払いから紹介報酬が記録されます）</label><input name="referred_by" placeholder="例: FN001" /></div>
              <input type="hidden" name="referral_code" value="" />
            </div>
            <input type="hidden" name="_id" />
            <div style={{display:'flex',gap:'10px',justifyContent:'flex-end',marginTop:'16px'}}>
              <button type="button" className="btn btn-ghost" id="modal-cancel">キャンセル</button>
              <button type="submit" className="btn" id="modal-submit">登録する</button>
            </div>
          </form>
        </div>
      </div>
    </main>
  );
}
