'use client';
// LINE連携の手順（2026-11-30 初回利用評価：LINE側の操作が要るのに、外部ガイドへのリンクだけでは進められない）。
// 管理画面の「LINE連携」画面の中に、番号付きの手順・コピーする値と貼り付け先・専門用語の一言説明を置く。
// 通常の画面でも初期設定ウィザードでも同じものが出る（ウィザードはこの画面をそのまま開く）。
// 入力欄そのもの（チャネルアクセストークン・LIFF ID・保存して確認する）は下の既存のフォームを使う。
// 出す値は、お店のID・公開ページの名前（スラッグ）から作るURLだけ。どちらも公開ページやLINE側に貼る前提の値で、秘密ではない。
import { useEffect, useState } from 'react';

function getToken() {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token || null : null;
  } catch { return null; }
}

const TERMS = [
  { t: 'LINE公式アカウント', d: 'お店のLINE。お客様が友だち追加する相手です（無料プランでも使えます）' },
  { t: 'Messaging API', d: 'Fineme のような外のシステムから、お店のLINEでメッセージを送るための仕組み。オンにするだけで、料金は変わりません' },
  { t: 'LINE Developers', d: 'Messaging API の細かい設定をする、LINEの開発者向けの管理画面。お店のLINEと同じログインで入れます' },
  { t: 'チャネルアクセストークン', d: 'Fineme がお店のLINEとしてメッセージを送るための合い言葉（長い英数字）。お店のLINEを操作できる大事な値なので、Fineme 以外には渡さないでください' },
  { t: 'Webhook URL', d: 'お客様がLINEで押したボタン（「行きます」など）を Fineme に知らせる宛先。予約前日の来店確認を使う時だけ要ります' },
  { t: 'LIFF ID', d: 'お客様が「このお店のLINEで通知を受け取る」と一度だけ登録するページの番号（「liff-」や数字で始まる値）。作るのが難しければ Fineme が代わりに設定します' },
];

const CSS = `
.lcs { display: grid; gap: 12px; color: #1a1410; }
.lcs-h { margin: 0; font-size: 14.5px; }
.lcs-note { margin: 0; font-size: 12.5px; line-height: 1.7; color: rgba(26,20,16,.68); }
.lcs-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; counter-reset: lcs; }
.lcs-step { border: 1px solid rgba(26,20,16,.12); border-radius: 12px; padding: 12px 14px 12px 50px; position: relative; background: #fff; }
.lcs-step::before { counter-increment: lcs; content: counter(lcs); position: absolute; left: 14px; top: 12px; width: 24px; height: 24px; border-radius: 50%; background: #1a1410; color: #fff; font-size: 12.5px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.lcs-step.is-done::before { content: '✓'; background: #1f7a4d; }
.lcs-step h4 { margin: 0 0 4px; font-size: 13.5px; line-height: 1.5; }
.lcs-step ol { margin: 4px 0 0; padding-left: 18px; font-size: 12.5px; line-height: 1.8; }
.lcs-where { display: inline-block; font-size: 11px; font-weight: 800; padding: 1px 8px; border-radius: 99px; background: rgba(6,199,85,.12); color: #05733a; margin-right: 6px; vertical-align: 1px; }
.lcs-where.is-fineme { background: rgba(201,168,76,.18); color: #6b5212; }
.lcs-copy { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin: 6px 0 2px; }
.lcs-copy code { background: #f3f4f6; color: #111827; padding: 5px 8px; border-radius: 6px; font-size: 12px; word-break: break-all; flex: 1; min-width: 200px; }
.lcs-copy button { border: 1px solid rgba(26,20,16,.2); background: #fff; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; min-height: 34px; color: #1a1410; }
.lcs-paste { font-size: 12px; color: rgba(26,20,16,.7); margin: 2px 0 0; }
.lcs-opt { font-size: 11px; font-weight: 700; color: rgba(26,20,16,.55); margin-left: 4px; }
.lcs-terms summary { font-size: 12.5px; font-weight: 700; cursor: pointer; }
.lcs-terms dl { margin: 8px 0 0; display: grid; gap: 6px; font-size: 12.5px; line-height: 1.6; }
.lcs-terms dt { font-weight: 800; }
.lcs-terms dd { margin: 0 0 4px; color: rgba(26,20,16,.72); }
.lcs a { color: #2f4f8f; }
.lcs button:focus-visible { outline: 2px solid #2f4f8f; outline-offset: 2px; }
`;

function Copy({ value, label }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1800); }
    catch { window.prompt('この値をコピーしてください', value); }
  }
  return (
    <div className="lcs-copy">
      <code>{value}</code>
      <button type="button" onClick={copy} aria-label={`${label}をコピー`}>{done ? 'コピーしました' : 'コピー'}</button>
    </div>
  );
}

export default function LineSetupSteps() {
  const [me, setMe] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    const t = getToken();
    if (!t) return;
    const h = { Authorization: `Bearer ${t}` };
    fetch('/api/provider/me', { headers: h }).then(r => (r.ok ? r.json() : null)).then(d => setMe(d && d.id ? { id: d.id, slug: d.slug } : null)).catch(() => {});
    fetch('/api/provider/line-channel', { headers: h }).then(r => (r.ok ? r.json() : null)).then(setStatus).catch(() => {});
  }, []);

  const id = me?.id;
  const slug = me?.slug;
  const connected = !!status?.connected;
  const hasLiff = !!status?.liff_id;
  const webhook = id ? `https://www.fineme.me/api/line/webhook/${id}` : '';
  const liffUrl = slug ? `https://www.fineme.me/l/${slug}` : '';

  return (
    <section className="lcs" id="lcs-steps" aria-labelledby="lcs-h">
      <style>{CSS}</style>
      <h3 className="lcs-h" id="lcs-h">ステップ1のつなぎ方（上から順に。①②③⑤が終わるとステップ2へ進めます）</h3>
      <p className="lcs-note">
        <span className="lcs-where">LINE側</span>はLINEの管理画面での操作、<span className="lcs-where is-fineme">Fineme</span>はこの画面での操作です。
        途中で分からなくなったら、無理をせず <a href="mailto:contact@fineme.me">contact@fineme.me</a> へご連絡ください。代わりに設定します。
      </p>
      <ol className="lcs-list">
        <li className={`lcs-step${connected ? ' is-done' : ''}`}>
          <h4><span className="lcs-where">LINE側</span>お店のLINEで Messaging API をオンにする</h4>
          <ol>
            <li><a href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">LINE Official Account Manager</a> に、お店のLINEのアカウントでログインする</li>
            <li>右上の「設定」を開き、左のメニューの「Messaging API」を選ぶ</li>
            <li>「Messaging APIを利用する」を押す（はじめての時は「プロバイダー」＝会社名・お店の名前を入れて作る）</li>
          </ol>
        </li>
        <li className={`lcs-step${connected ? ' is-done' : ''}`}>
          <h4><span className="lcs-where">LINE側</span>チャネルアクセストークンを発行してコピーする</h4>
          <ol>
            <li><a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developers</a> に同じアカウントでログインし、お店の名前のチャネルを選ぶ</li>
            <li>「Messaging API設定」のタブを開き、いちばん下の「チャネルアクセストークン（長期）」の「発行」を押す</li>
            <li>出てきた長い英数字をコピーする（前後に空白が入らないように）</li>
          </ol>
        </li>
        <li className={`lcs-step${connected ? ' is-done' : ''}`}>
          <h4><span className="lcs-where is-fineme">Fineme</span>トークンを貼り付けて保存する</h4>
          <p className="lcs-paste">この下の「チャネルアクセストークン」の欄に貼り付けて、「保存して確認する」を押します。{connected ? '（連携済みです）' : '「連携済み」と出れば完了です。'}</p>
        </li>
        <li className="lcs-step">
          <h4><span className="lcs-where">LINE側</span>予約前日の来店確認を使う時：Webhook URL を貼る<span className="lcs-opt">任意</span></h4>
          {webhook ? (
            <>
              <p className="lcs-paste">次のURLをコピーし、LINE Official Account Manager の「設定」→「Messaging API」の「Webhook URL」に貼り付けて保存します。続けて「応答設定」で「Webhook」をオンにします。</p>
              <Copy value={webhook} label="Webhook URL" />
            </>
          ) : <p className="lcs-paste">読み込み中…</p>}
        </li>
        <li className={`lcs-step${hasLiff ? ' is-done' : ''}`}>
          <h4><span className="lcs-where">LINE側</span>お客様の登録ページ（LIFF）を作って、LIFF ID を貼る<span className="lcs-opt">お客様の連携（ステップ2）に必要・難しければ代行します</span></h4>
          <ol>
            <li>LINE Developers で、②のチャネルが入っている「プロバイダー」を開き、「新規チャネル作成」で「LINEログイン」を作る（Messaging API のチャネルには直接作れません）</li>
            <li>作った LINEログイン のチャネルで「LIFF」タブ→「追加」。サイズは「Full」、Scope は「profile」にチェック、友だち追加オプションは「On（Normal）」</li>
            <li>エンドポイントURLには、次のURLを貼り付ける
              {liffUrl ? <Copy value={liffUrl} label="エンドポイントURL" /> : null}
            </li>
            <li>「追加」で出てきた LIFF ID をコピーし、この下の「LIFF ID」の欄に貼り付けて「保存して確認する」を押す</li>
          </ol>
        </li>
        <li className="lcs-step">
          <h4><span className="lcs-where is-fineme">Fineme</span>自分のスマホで届くか試す</h4>
          <p className="lcs-paste">お店のLINEを自分のスマホで友だち追加し、この下に出る「ちゃんと届くかテストする」の手順で「テスト送信する」を押します。</p>
        </li>
      </ol>
      <details className="lcs-terms">
        <summary>言葉の意味（Messaging API・チャネルアクセストークン・Webhook URL・LIFF ID）</summary>
        <dl>{TERMS.map(x => <div key={x.t}><dt>{x.t}</dt><dd>{x.d}</dd></div>)}</dl>
      </details>
    </section>
  );
}
