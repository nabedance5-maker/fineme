// メール送信モジュール（Resend使用）
import { Resend } from 'resend';
import { isDemoEmail } from './demo';
import { MONITOR_CAMPAIGN } from './monitor-campaign';
import { isDemoRequest } from './demo-server';

const FROM = process.env.FROM_EMAIL || 'Fineme <noreply@fineme.me>';
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://fineme.me';

let _resend = null;
function getResend() {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

async function send({ to, subject, html }) {
  // 営業用のデモ（2026-11-14）：デモのアドレス（demo.fineme.me）には送らない。デモのログインからの操作では、どこにも送らない
  if (Array.isArray(to)) to = to.filter(a => !isDemoEmail(a));
  else if (isDemoEmail(to)) to = null;
  if (!to || (Array.isArray(to) && !to.length)) return; // 宛先なし（店舗の通知先が未登録など）
  if (await isDemoRequest()) return;
  if (!process.env.RESEND_API_KEY) {
    console.warn('[email] RESEND_API_KEY が未設定のためスキップ:', subject, '→', to);
    return;
  }
  const { error } = await getResend().emails.send({ from: FROM, to, subject, html });
  if (error) throw new Error(`Resend error: ${JSON.stringify(error)}`);
}

// 予約の連絡先（user_contact）からメールアドレスだけを取り出す。
// 連絡先は「メール / 電話番号」の形で入るため、そのまま宛先にすると送れない（2026-11-09 渡邉報告：予約のメールがお客様に届かない）
export function contactEmail(contact) {
  const m = String(contact || '').match(/[^\s/<>,;]+@[^\s/<>,;]+\.[^\s/<>,;]+/);
  return m && !/@line\.fineme\.me$|@demo\.fineme\.me$|\.invalid$/i.test(m[0]) ? m[0] : null;
}

function fmtDate(d) {
  try { return new Date(d).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' }); }
  catch { return String(d); }
}

// 店舗から会員へのセグメント一斉配信用（でお要望2026-09-14：hacomono等にある
// メンバータイプ別のメール一斉配信機能。本文は店舗が自由記述するプレーンテキストを
// 受け取り、簡易的な段組みHTMLに変換するだけに留める（凝ったテンプレートは今回不要）。
function textToSimpleHtml(text) {
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="font-size:15px;line-height:1.8;color:#111;white-space:pre-wrap">${esc(text)}</div>`;
}
export async function sendProviderBroadcastEmail({ to, subject, bodyText, providerName }) {
  const html = `
    ${textToSimpleHtml(bodyText)}
    <p style="margin-top:24px;font-size:12px;color:#999">${providerName || '店舗'} からのお知らせ（Fineme経由で送信）</p>
  `;
  await send({ to, subject, html });
}

// ── New Me Log／LINEから直接送られた予約リクエスト：掲載者に通知 ──
// フォーム入力を挟まずボタン1つ・LINEのpostbackで送られてくる軽量な予約リクエスト
// （でお要望2026-09-09）。preferredDate/preferredTime は「希望」であって確定では
// ないため、その旨を明記する。未指定（LINE側でまだ日時を取れないケース）の場合は
// 「来店日はまだ決まっていません」という従来の文面にフォールバックする。
export async function sendLineBookingRequestEmail({ providerEmail, providerName, userName, note, preferredDate, preferredTime }) {
  if (!providerEmail) return;
  const whenRow = preferredDate
    ? `<tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">希望日時</td><td style="padding:10px;border-bottom:1px solid #eee">${fmtDate(preferredDate)}${preferredTime ? ` ${preferredTime}` : ''}（あくまで希望です。確定は店舗からのご連絡後になります）</td></tr>`
    : '';
  await send({
    to: providerEmail,
    subject: '【Fineme】予約リクエストが届きました',
    html: `
      <h2 style="color:#111">予約リクエスト</h2>
      <p>${providerName || '契約者'} 様</p>
      <p>New Me Logから、予約リクエストが届きました。${preferredDate ? '希望日時が届いていますが、確定ではありません。' : '来店日はまだ決まっていません。'}ご都合をご確認のうえ、直接ご連絡ください。</p>
      <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">お客様</td><td style="padding:10px;border-bottom:1px solid #eee">${userName}</td></tr>
        ${whenRow}
        <tr><td style="padding:10px;color:#666">内容</td><td style="padding:10px">${note}</td></tr>
      </table>
      <p style="margin-top:24px">
        <a href="${SITE_URL}/pages/provider/index.html" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">管理画面で対応する</a>
      </p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ① 予約リクエスト作成：掲載者に通知 ────────────────────────
// isInstant：即時予約（その場で確定）か。customerText：お客様へ送る本文（お店が編集した文面。lib/booking-messages.js）
export async function sendReservationCreatedEmails({ reservation: r, providerEmail, providerName, isInstant = false, customerText = '' }) {
  if (providerEmail) {
    await send({
      to: providerEmail,
      subject: isInstant ? '【Fineme】新しい予約が入りました（確定済み）' : '【Fineme】新規予約リクエストが届きました',
      html: `
        <h2 style="color:#111">${isInstant ? '新しい予約（確定済み）' : '新規予約リクエスト'}</h2>
        <p>${providerName || '契約者'} 様</p>
        <p>${isInstant ? 'Fineme経由で予約が入り、その場で確定しました。' : 'Fineme経由で予約リクエストが届きました。管理画面から確認・対応してください。'}</p>
        <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
          <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">お客様</td><td style="padding:10px;border-bottom:1px solid #eee">${r.user_name}</td></tr>
          ${r.same_name_warning ? `<tr><td style="padding:10px;border-bottom:1px solid #eee;color:#b45309;font-weight:700">確認</td><td style="padding:10px;border-bottom:1px solid #eee;color:#b45309;font-weight:700">${String(r.same_name_warning).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</td></tr>` : ''}
          <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">連絡先</td><td style="padding:10px;border-bottom:1px solid #eee">${r.user_contact}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">希望日</td><td style="padding:10px;border-bottom:1px solid #eee">${fmtDate(r.reserved_date)}</td></tr>
          <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">希望時間</td><td style="padding:10px;border-bottom:1px solid #eee">${r.start_time}</td></tr>
          <tr><td style="padding:10px;color:#666">メッセージ</td><td style="padding:10px">${r.note || 'なし'}</td></tr>
        </table>
        <p style="margin-top:24px">
          <a href="${SITE_URL}/pages/provider/index.html" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">管理画面で対応する</a>
        </p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
        <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
      `,
    });
  }

  // お客様への受付確認（メールアドレスの場合のみ）。本文はお店が編集できる文面（即時予約＝確定／リクエスト＝受付）
  const customerEmail = contactEmail(r.user_contact);
  if (customerEmail) {
    const body = String(customerText || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/\n/g, '<br>');
    await send({
      to: customerEmail,
      subject: isInstant ? `【${providerName || 'Fineme'}】ご予約が確定しました` : `【${providerName || 'Fineme'}】予約リクエストを受け付けました`,
      html: `
        <p style="font-size:15px;line-height:1.8">${body}</p>
        <p style="color:#666;font-size:13px;margin-top:20px">ご予約の確認・キャンセルは、Finemeのマイページ「予約」からできます：<a href="${SITE_URL}/my-reservations">${SITE_URL}/my-reservations</a></p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
        <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
      `,
    });
  }
}

// ── ② ステータス変更通知：ユーザーに通知 ──────────────────────
export async function sendReservationStatusEmail({ reservation: r, status, counterProposal, counterDate, counterTime, confirmedDate, confirmedTime, providerName, wasApproved }) {
  const to = contactEmail(r.user_contact);
  if (!to) return;

  const confirmedRow = (confirmedDate || r.confirmed_date)
    ? `<tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px;font-weight:700">確定日時</td><td style="padding:10px;border-bottom:1px solid #eee;font-weight:700">${fmtDate(confirmedDate || r.confirmed_date)} ${confirmedTime || r.confirmed_time || ''}</td></tr>`
    : '';
  const counterRow = (counterDate || r.counter_date)
    ? `<tr><td style="padding:10px;border-bottom:1px solid #eee;color:#6366f1;width:120px;font-weight:700">提案日時</td><td style="padding:10px;border-bottom:1px solid #eee;color:#6366f1;font-weight:700">${fmtDate(counterDate || r.counter_date)} ${counterTime || r.counter_time || ''}</td></tr>`
    : '';

  const statusConfig = {
    approved: {
      subject: '【Fineme】予約が承認されました',
      heading: '予約が承認されました ✓',
      body: `<strong>${providerName || '契約者'}様</strong>から予約が承認されました。確定日時を確認し、直接ご連絡ください。`,
    },
    rejected: {
      subject: '【Fineme】予約リクエストについてご連絡',
      heading: '予約リクエストについて',
      body: `申し訳ありませんが、<strong>${providerName || '契約者'}様</strong>からご希望の日時での対応が難しいとのご連絡がありました。${counterProposal ? '<br><br>契約者からのメッセージ：' + counterProposal : ''}`,
    },
    counter_proposed: {
      subject: '【Fineme】代替日時の提案が届きました',
      heading: '代替日時の提案があります',
      body: `<strong>${providerName || '契約者'}様</strong>から別の日時を提案いただきました。ご確認の上、契約者へ直接ご連絡ください。${counterProposal ? '<br><br>契約者からのメッセージ：' + counterProposal : ''}`,
    },
  };

  // 確定していた予約をお店の都合でキャンセルした時は、「リクエストへのお返事」ではなくキャンセルのお知らせにする
  if (status === 'rejected' && wasApproved) {
    statusConfig.rejected = {
      subject: `【Fineme】${providerName || '店舗'}のご予約のキャンセルのお知らせ`,
      heading: 'ご予約のキャンセルのお知らせ',
      body: `申し訳ありませんが、<strong>${escMail(providerName || '店舗')}</strong>のご都合により、${escMail(whenText(r))}のご予約がキャンセルになりました。チケット・回数券を使っていた場合はお戻ししています。${counterProposal ? '<br><br>お店からのメッセージ：' + escMail(counterProposal) : ''}`,
    };
  }
  const config = statusConfig[status];
  if (!config) return;

  await send({
    to,
    subject: config.subject,
    html: `
      <h2 style="color:#111">${config.heading}</h2>
      <p>${r.user_name} 様</p>
      <p>${config.body}</p>
      <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
        ${confirmedRow}
        ${counterRow}
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">第1希望日</td><td style="padding:10px;border-bottom:1px solid #eee">${fmtDate(r.reserved_date)} ${r.start_time || ''}</td></tr>
        <tr><td style="padding:10px;color:#666">連絡先</td><td style="padding:10px">${r.user_contact}</td></tr>
      </table>
      <p style="margin-top:20px">
        <a href="${SITE_URL}/my-reservations" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">予約履歴を確認する</a>
      </p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// 店舗が確定した予約を変更した時のお知らせ（2026-11-10。2026-12-20に終了時刻・メニュー変更も表示）
export async function sendReservationRescheduledEmail({ reservation: r, before, after, providerName }) {
  const to = contactEmail(r.user_contact);
  if (!to) return;
  const escE = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const endOf = x => x?.end_time ? `〜${String(x.end_time).slice(0, 5)}` : '';
  const menuChanged = after && (before.service_name || null) !== (after.service_name || null);
  const menuRows = menuChanged ? `
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">メニュー（変更前）</td><td style="padding:10px;border-bottom:1px solid #eee">${escE(before.service_name || 'なし')}</td></tr>
        <tr><td style="padding:10px;color:#666;font-weight:700">メニュー（変更後）</td><td style="padding:10px;font-weight:700">${escE(after.service_name || 'なし')}</td></tr>` : '';
  await send({
    to,
    subject: '【Fineme】ご予約が変更されました',
    html: `
      <h2 style="color:#111">ご予約が変更されました</h2>
      <p>${r.user_name} 様</p>
      <p><strong>${providerName || '契約者'}様</strong>で、ご予約を次のとおり変更しました。ご都合が合わない場合は、店舗へご連絡ください。</p>
      <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">変更前</td><td style="padding:10px;border-bottom:1px solid #eee">${fmtDate(before.date)} ${before.time || ''}${endOf(before)}</td></tr>
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;font-weight:700">変更後</td><td style="padding:10px;border-bottom:1px solid #eee;font-weight:700">${fmtDate(r.confirmed_date)} ${String(r.confirmed_time || '').slice(0, 5)}${endOf(after) || (r.end_time ? `〜${String(r.end_time).slice(0, 5)}` : '')}</td></tr>${menuRows}
      </table>
      <p style="margin-top:20px">
        <a href="${SITE_URL}/my-reservations" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">予約履歴を確認する</a>
      </p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ③ 来店確認後：体験談依頼メール ────────────────────────────
export async function sendVisitConfirmedEmail({ reservation: r, userEmail, userName, providerName, serviceName }) {
  if (!userEmail) return;
  const storyUrl = `${SITE_URL}/pages/user/story-submit.html?reservationId=${r.id}&providerId=${r.provider_id}`;
  await send({
    to: userEmail,
    subject: '【Fineme】来店ありがとうございます。体験談を聞かせてください',
    html: `
      <h2 style="color:#111">来店ありがとうございます！</h2>
      <p>${userName} 様</p>
      <p><strong>${providerName || '契約者'}様</strong>（${serviceName || 'サービス'}）への来店が確認されました。</p>
      <p style="margin-top:16px">あなたの体験は、同じ悩みを持つ誰かの「最初の一歩」になります。<br>良かったことも、気になったことも、率直に聞かせてください。<strong>3分で入力できます。</strong></p>
      <p style="margin-top:24px">
        <a href="${storyUrl}" style="background:#2563eb;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">体験談を書く（3分）</a>
      </p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ④ 掲載者登録時のログイン案内メール ────────────────────
// 初期パスワードは送らない（2026-10-30）。パスワードを設定するリンクを送り、設定後は管理画面の契約画面へ進む。
const escMail = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export async function sendProviderWelcomeEmail({ email, providerName, setupUrl, existingAccount = false }) {
  // 登録ページ（/provider/signup）から登録した直後に届く。問い合わせ（オンライン相談の申し込み）では送らない（渡邉方針 2026-10-30）
  await send({
    to: email,
    subject: '【Fineme】管理画面のご用意ができました',
    html: `
      <p>${escMail(providerName)} 様</p>
      <p>Finemeにご登録いただき、ありがとうございます。<br>貴店の管理画面をご用意しました。</p>
      <h3 style="color:#111;font-size:16px;margin:24px 0 8px">ご利用開始までの流れ</h3>
      <ol style="color:#374151;font-size:14px;line-height:1.9;padding-left:20px;margin:0">
        <li>下のボタンから、管理画面に入るためのパスワードを決める</li>
        <li>管理画面でプランを選び、利用規約をご確認のうえお申し込み（カード登録）</li>
        <li>お申し込みの日から、すべての機能をお使いいただけます</li>
      </ol>
      ${existingAccount ? `<p style="color:#374151;font-size:14px;line-height:1.8;margin-top:16px">このメールアドレスでは、すでにFinemeのアカウントをお持ちです。管理画面も同じアカウントでお使いいただけます（今のパスワードのままでも大丈夫です）。</p>` : ''}
      <p style="margin-top:24px">
        <a href="${setupUrl}" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">パスワードを決めて管理画面に入る</a>
      </p>
      <table style="border-collapse:collapse;width:100%;max-width:480px;margin:16px 0;background:#f9fafb;border-radius:10px">
        <tr><td style="padding:12px 16px;color:#666;width:140px">ログインID</td><td style="padding:12px 16px;font-weight:700">${escMail(email)}</td></tr>
      </table>
      <p style="color:#6b7280;font-size:13px;line-height:1.7">このボタンは一定の時間がたつと使えなくなります。使えなかった時は、<a href="${SITE_URL}/login?type=provider">ログイン画面</a>の「パスワードを忘れた方」から設定し直すか、このメールにご返信ください。お心当たりのない場合は、このメールを破棄してください。</p>
      <p style="color:#ef4444;font-size:13px;margin-top:16px">このメールは第三者に転送しないでください。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── 契約・無料モニターの開始案内（2026-11-19） ────────────────
// 申し込み直後はいちばん信頼が高い時なので、末尾に紹介制度（/sales-partner）の一節を必ず入れる。
// 金額は app/sales-partner/reward.js と同じ（初月＝プラン料金の90%・最大9,000円、2か月目以降＝契約が続く間 月500円/店舗）。
const PARTNER_INVITE_HTML = `
      <div style="margin-top:28px;padding:16px 18px;background:#f9fafb;border-radius:10px;color:#374151;font-size:14px;line-height:1.9">
        <p style="margin:0 0 6px;font-weight:700">――ご紹介のお願い――</p>
        <p style="margin:0">Finemeにはご紹介制度があります。お知り合いのお店にFinemeをご紹介いただき、そのお店が契約されると、初月はプラン料金の90%（最大9,000円）、翌月以降も契約が続く間、月500円をお支払いします。</p>
        <p style="margin:8px 0 0">詳細：<a href="https://www.fineme.me/sales-partner">https://www.fineme.me/sales-partner</a></p>
      </div>`;
const fmtJpDate = d => new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(d));
export async function sendProviderStartEmail({ to, providerName, kind, monitorUntil }) {
  const isMonitor = kind === 'monitor';
  const lines = isMonitor
    ? [
        '無料モニターを開始しました。ご協力ありがとうございます。',
        monitorUntil ? `<b>${escMail(fmtJpDate(monitorUntil))}まで</b>、${MONITOR_CAMPAIGN.planLabel}プランのすべての機能を無料でお使いいただけます。` : `モニター期間中は、${MONITOR_CAMPAIGN.planLabel}プランのすべての機能を無料でお使いいただけます。`,
        '期間が終わっても、<b>自動で課金されることはありません。</b>続けてお使いになる場合だけ、管理画面からお申し込みください。',
      ]
    : [
        'Finemeの月額プランのお申し込みと、お支払いを確認しました。ありがとうございます。',
        '本日から、ご契約のプランのすべての機能をお使いいただけます。',
      ];
  await send({
    to,
    subject: isMonitor ? '【Fineme】無料モニターを開始しました' : '【Fineme】お申し込みありがとうございます',
    html: `
      <p>${escMail(providerName)} 様</p>
      ${lines.map(l => `<p style="color:#374151;font-size:14px;line-height:1.9">${l}</p>`).join('')}
      <p style="margin-top:20px">
        <a href="${SITE_URL}/provider/dashboard" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">管理画面を開く</a>
      </p>
      <p style="color:#6b7280;font-size:13px;line-height:1.7">ご不明な点は、このメールにご返信ください。</p>
      ${PARTNER_INVITE_HTML}
      <p style="color:#374151;font-size:14px;margin-top:16px">よろしくお願いいたします。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// 予約の日時（確定・提案中・希望の順）
function whenText(r) {
  const d = r.confirmed_date || r.counter_date || r.reserved_date;
  const t = r.confirmed_time || r.counter_time || r.start_time || '';
  return d ? `${fmtDate(d)} ${String(t).slice(0, 5)}` : '';
}

// ── キャンセルの確認：お客様に通知（2026-11-12 渡邉報告：キャンセルのメールが届かないことがある）
// reason: 'customer'＝お客様がキャンセル／'store_recorded'＝お客様から連絡を受けてお店が記録／'expired'＝代替日時への返事が期限切れ
export async function sendReservationCancelledEmail({ reservation: r, providerName, reason }) {
  const to = contactEmail(r.user_contact);
  if (!to) return;
  const shop = escMail(providerName || '店舗');
  const lead = reason === 'expired'
    ? `<strong>${shop}</strong>から届いた代替日時へのお返事の期限が過ぎたため、予約リクエストは自動でキャンセルになりました。ご希望の場合は、もう一度ご予約ください。`
    : reason === 'store_recorded'
      ? `ご連絡いただいた<strong>${shop}</strong>のご予約を、キャンセルとして承りました。`
      : `<strong>${shop}</strong>のご予約をキャンセルしました。`;
  await send({
    to,
    subject: `【Fineme】${providerName || '店舗'}のご予約のキャンセル`,
    html: `
      <h2 style="color:#111">ご予約のキャンセル</h2>
      <p>${escMail(r.user_name || 'お客様')} 様</p>
      <p>${lead}</p>
      <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">お店</td><td style="padding:10px;border-bottom:1px solid #eee">${shop}</td></tr>
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">日時</td><td style="padding:10px;border-bottom:1px solid #eee">${escMail(whenText(r))}</td></tr>
      </table>
      <p style="color:#444;font-size:13px">ご予約でチケット・回数券を使っていた場合は、お戻ししています。お心当たりのない場合は、お店へご連絡ください。</p>
      <p><a href="${SITE_URL}/mypage/reservations" style="color:#111">予約の一覧を見る</a></p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ⑤ ユーザーキャンセル通知：掲載者に通知 ───────────────────
export async function sendCancelledByUserEmail({ reservation: r, providerEmail, providerName, expired, byStore }) {
  if (!providerEmail || (Array.isArray(providerEmail) && !providerEmail.length)) return;
  await send({
    to: providerEmail,
    subject: byStore ? '【Fineme】予約をキャンセルしました（控え）' : expired ? '【Fineme】代替日時の提案が期限切れでキャンセルになりました' : '【Fineme】予約がキャンセルされました',
    html: `
      <h2 style="color:#111">予約キャンセルのお知らせ</h2>
      <p>${escMail(providerName || '契約者')} 様</p>
      <p>${byStore === 'store_reason' ? '管理画面から、お店の都合で次の予約をキャンセルしました。お客様にはメール・LINEでお知らせしています。' : byStore ? '管理画面から、次の予約をキャンセルとして記録しました（お客様からのご連絡によるもの）。お客様にはキャンセルの確認をお送りしています。' : expired ? 'お送りした代替日時に、期限までにお客様からのお返事がなかったため、次の予約リクエストは自動でキャンセルになりました。' : '次の予約が、お客様によってキャンセルされました。'}</p>
      <table style="border-collapse:collapse;width:100%;max-width:500px;margin:16px 0">
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666;width:120px">お客様</td><td style="padding:10px;border-bottom:1px solid #eee">${escMail(r.user_name)}</td></tr>
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">連絡先</td><td style="padding:10px;border-bottom:1px solid #eee">${escMail(r.user_contact)}</td></tr>
        <tr><td style="padding:10px;border-bottom:1px solid #eee;color:#666">日時</td><td style="padding:10px;border-bottom:1px solid #eee">${escMail(whenText(r))}</td></tr>
        <tr><td style="padding:10px;color:#666">メッセージ</td><td style="padding:10px;white-space:pre-wrap">${escMail(r.note || 'なし')}</td></tr>
      </table>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ⑥ Mirror 購入後 24h — 声収集依頼 ──────────────────────────
// D-20260711-1 再撮影ナッジ。phase='14'(2週間) / '30'(1ヶ月)。
// 変化は「並べて初めて見える」→2枚目→毎月の変化比較(¥780サブスク)へ接続。煽らない・簡潔・温かい（ブランドボイス）。
export async function sendMirrorReshootNudgeEmail({ to, mirrorUrl, phase }) {
  if (!to) return;
  const is30 = String(phase) === '30';
  const subject = is30
    ? '【Fineme Mirror】1ヶ月。もう一度、鏡の前へ'
    : '【Fineme Mirror】2週間経ちました。変化は、比べて初めて見える';
  const heading = is30
    ? 'あれから1ヶ月。<br><span style="color:#c9a84c">前回の自分と、並べてみませんか。</span>'
    : '2週間が経ちました。<br><span style="color:#c9a84c">変化は、比べて初めて見える。</span>';
  const bodyText = is30
    ? 'あれから1ヶ月。ここで一度、前回の分析と今を並べてみると、記憶では気づけなかった「動いた場所」が見えてきます。<br><br>この“毎月の変化比較”を続けていくと、変化が一枚ずつ地図になっていく——それが Fineme Mirror の続け方（¥780/月）です。まずは今日の1枚から。'
    : 'この2週間、少しでも動けた実感はありますか。変化って、記憶ではなく「並べたとき」に初めて見えるものです。<br><br>同じ角度でもう1枚だけ撮って、前回の分析と重ねてみませんか。1枚目のときは分からなかった「動いた場所」が見えるはずです。';
  const cta = is30 ? '変化を見る（もう一度撮る）→' : 'もう一度撮る（1分）→';
  await send({
    to,
    subject,
    html: `
      <div style="background:#080d1a;color:#e8e4dc;padding:32px 24px;max-width:560px;margin:0 auto;font-family:-apple-system,sans-serif;border-radius:12px">
        <p style="font-size:14px;color:rgba(201,168,76,0.8);font-weight:800;letter-spacing:.1em;text-transform:uppercase;margin:0 0 16px">🪞 Fineme Mirror</p>
        <h2 style="font-size:20px;font-weight:900;color:#fff;margin:0 0 18px;line-height:1.45">${heading}</h2>
        <p style="font-size:14px;color:rgba(232,228,220,0.65);line-height:1.85;margin:0 0 24px">${bodyText}</p>
        <p style="text-align:center;margin:0 0 28px">
          <a href="${mirrorUrl}" style="display:inline-block;background:linear-gradient(135deg,#c9a84c,#e8c97a);color:#0a0f1e;font-weight:900;font-size:15px;padding:14px 40px;border-radius:10px;text-decoration:none">${cta}</a>
        </p>
        <p style="font-size:12px;color:rgba(232,228,220,0.3);line-height:1.7;margin:0 0 20px">
          今は必要ないと感じたら、このメールは気にせず無視してください。
        </p>
        <hr style="border:none;border-top:1px solid rgba(201,168,76,0.1);margin:0 0 16px">
        <p style="font-size:11px;color:rgba(232,228,220,0.2)">
          Fineme（<a href="${SITE_URL}" style="color:rgba(201,168,76,0.4)">${SITE_URL}</a>）
        </p>
      </div>
    `,
  });
}

export async function sendMirrorVoiceRequestEmail({ to, feedbackUrl }) {
  if (!to) return;
  await send({
    to,
    subject: '【Fineme Mirror】分析から1日。感想を1分で聞かせてください',
    html: `
      <div style="background:#080d1a;color:#e8e4dc;padding:32px 24px;max-width:560px;margin:0 auto;font-family:-apple-system,sans-serif;border-radius:12px">
        <p style="font-size:14px;color:rgba(201,168,76,0.8);font-weight:800;letter-spacing:.1em;text-transform:uppercase;margin:0 0 16px">🪞 Fineme Mirror</p>
        <h2 style="font-size:20px;font-weight:900;color:#fff;margin:0 0 18px;line-height:1.45">
          分析から1日が経ちました。<br>
          <span style="color:#c9a84c">「気づいたこと」を聞かせてください。</span>
        </h2>
        <p style="font-size:14px;color:rgba(232,228,220,0.65);line-height:1.85;margin:0 0 24px">
          あなたの声は、同じ悩みを持つ誰かの「最初の一歩」になります。<br>
          良かったことも、気になったことも、率直に聞かせてください。<strong style="color:rgba(232,228,220,0.9)">1〜2文でOKです。</strong>
        </p>
        <p style="text-align:center;margin:0 0 28px">
          <a href="${feedbackUrl}" style="display:inline-block;background:linear-gradient(135deg,#c9a84c,#e8c97a);color:#0a0f1e;font-weight:900;font-size:15px;padding:14px 40px;border-radius:10px;text-decoration:none">感想を書く（1分）→</a>
        </p>
        <p style="font-size:12px;color:rgba(232,228,220,0.3);line-height:1.7;margin:0 0 20px">
          ご感想の内容は、代表の渡邉が確認のうえ、ご本人の同意を得てからのみ公開します。<br>
          不要な場合はこのメールを無視してください。
        </p>
        <hr style="border:none;border-top:1px solid rgba(201,168,76,0.1);margin:0 0 16px">
        <p style="font-size:11px;color:rgba(232,228,220,0.2)">
          Fineme（<a href="${SITE_URL}" style="color:rgba(201,168,76,0.4)">${SITE_URL}</a>）
        </p>
      </div>
    `,
  });
}

// ── ⑧ Supabase Auth（確認メール等）を日本語で送る ──────────────
// Supabase純正の確認メールは英語固定で怪しく見えるため、
// Send Email Auth Hook（app/api/auth/send-email-hook/route.js）から呼ばれ、
// 既存のResendパイプラインで日本語メールとして送り直す。
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';

const AUTH_EMAIL_CONFIG = {
  signup: { subject: '【Fineme】メールアドレスの確認をお願いします', heading: 'ご登録ありがとうございます', body: '以下のボタンから、メールアドレスの確認を完了してください。', cta: 'メールアドレスを確認する' },
  invite: { subject: '【Fineme】招待が届いています', heading: 'Finemeへの招待', body: 'あなたはFinemeに招待されました。以下のボタンから登録を完了してください。', cta: '招待を受けて登録する' },
  magiclink: { subject: '【Fineme】ログイン用リンク', heading: 'ログインリンク', body: '以下のボタンからログインできます。', cta: 'ログインする' },
  recovery: { subject: '【Fineme】パスワード再設定のご案内', heading: 'パスワードの再設定', body: '以下のボタンからパスワードを再設定してください。', cta: 'パスワードを再設定する' },
  email_change: { subject: '【Fineme】メールアドレス変更の確認', heading: 'メールアドレス変更の確認', body: '以下のボタンから、新しいメールアドレスへの変更を確認してください。', cta: 'メールアドレスの変更を確認する' },
};

export async function sendAuthActionEmail({ to, actionType, token, tokenHash, redirectTo, emailChangeSide, otherEmail }) {
  if (!to) return;

  // reauthentication は本人確認用の6桁コード方式のためリンクではなくコードを送る
  if (actionType === 'reauthentication') {
    await send({
      to,
      subject: '【Fineme】確認コード',
      html: `
        <h2 style="color:#111">確認コード</h2>
        <p>本人確認のための確認コードです。画面に入力してください。</p>
        <p style="font-size:32px;font-weight:900;letter-spacing:6px;background:#f9fafb;border-radius:10px;padding:16px 20px;text-align:center;margin:20px 0">${token}</p>
        <p style="color:#6b7280;font-size:13px">このコードに心当たりがない場合は、このメールを無視してください。</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
        <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
      `,
    });
    return;
  }

  let config = AUTH_EMAIL_CONFIG[actionType] || AUTH_EMAIL_CONFIG.signup;
  // ログイン用メールの変更は、今のアドレスと新しいアドレスの2通とも押して初めて変わる。2通が同じ文面だと
  // 1通押せば済んだと思ってしまうため（2026-11-12 渡邉報告：変更したのに変わっていない）、どちらのメールか・もう1通が要ることを書く
  if (actionType === 'email_change' && emailChangeSide) {
    const other = escMail(otherEmail || 'もう一方のアドレス');
    config = {
      ...config,
      subject: `【Fineme】メールアドレス変更の確認（${emailChangeSide === 'current' ? '今のアドレス' : '新しいアドレス'}・2通のうち1通）`,
      body: `ログイン用メールアドレスの変更の確認です。<strong>このメールと、${other} に届いたもう1通の両方</strong>のボタンを押すと、変更が完了します。片方だけでは変わりません。<br>${emailChangeSide === 'current' ? '心当たりがない場合は、このメールのボタンを押さないでください（変更されません）。' : ''}`,
    };
  }
  const verifyUrl = `${SUPABASE_URL}/auth/v1/verify?${new URLSearchParams({
    token: tokenHash,
    type: actionType,
    redirect_to: redirectTo || SITE_URL,
  }).toString()}`;

  await send({
    to,
    subject: config.subject,
    html: `
      <h2 style="color:#111">${config.heading}</h2>
      <p>${config.body}</p>
      <p style="margin-top:24px">
        <a href="${verifyUrl}" style="background:#111;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">${config.cta}</a>
      </p>
      <p style="color:#9ca3af;font-size:12px;margin-top:16px">ボタンが押せない場合は、以下のURLをブラウザに貼り付けてください。<br><a href="${verifyUrl}" style="color:#6366f1;word-break:break-all">${verifyUrl}</a></p>
      <p style="color:#9ca3af;font-size:12px">このメールに心当たりがない場合は、無視していただいて問題ありません。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── ⑦ 承認通知（後方互換）────────────────────────────────────
export async function sendReservationApprovedEmail({ reservation: r, userEmail, userName, providerName, serviceComment }) {
  if (!userEmail) return;
  await sendReservationStatusEmail({
    reservation: { ...r, user_contact: userEmail },
    status: 'approved',
    counterProposal: serviceComment,
    providerName,
  });
}

// ── シフト希望の提出通知（でお要望2026-10-07） ──
export async function sendShiftSubmittedEmail({ to, providerName, lines }) {
  const [subject, ...rest] = lines;
  await send({
    to,
    subject: subject.replace(/^【Fineme】/, `【Fineme】${providerName ? `${providerName}：` : ''}`),
    html: textToSimpleHtml(rest.join('\n')),
  });
}

// スタッフ個別ログインの招待（でお要望 2026-10-19）。新しいアカウントには初期パスワード、
// 既にFinemeのアカウントがある人には「いつものメールとパスワードでログイン」と案内する。
export async function sendMemberInviteEmail({ to, providerName, memberName, roleLabel, password, loginUrl, passwordByStore = false }) {
  await send({
    to,
    subject: `【Fineme】${providerName}の管理画面に招待されました`,
    html: `
      <p>${memberName} 様</p>
      <p>${providerName}の管理画面（Fineme）に、<strong>${roleLabel}</strong>として招待されました。</p>
      ${passwordByStore ? `
      <p style="color:#111;font-size:14px">ログインIDはこのメールアドレス（${to}）です。パスワードは、お店の方が決めたものをお聞きください。ログイン後、「パスワード変更」からご自身のパスワードに変えられます。</p>` : password ? `
      <table style="border-collapse:collapse;width:100%;max-width:480px;margin:16px 0;background:#f9fafb;border-radius:10px">
        <tr><td style="padding:12px 16px;color:#333;width:140px">メールアドレス</td><td style="padding:12px 16px;font-weight:700">${to}</td></tr>
        <tr><td style="padding:12px 16px;color:#333">初期パスワード</td><td style="padding:12px 16px;font-weight:700;font-size:18px;letter-spacing:2px">${password}</td></tr>
      </table>
      <p style="color:#111;font-size:14px">ログイン後、管理画面の「パスワード変更」からご自身のパスワードに変更してください。</p>` : `
      <p style="color:#111;font-size:14px">このメールアドレスのFinemeアカウントを既にお持ちです。いつものメールアドレスとパスワードでログインしてください。</p>`}
      <p style="margin-top:24px"><a href="${loginUrl}" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">管理画面にログイン</a></p>
      <p style="color:#111;font-size:13px;margin-top:16px">このメールは第三者に転送しないでください。心当たりがない場合は破棄してください。</p>
    `,
  });
}

// お客様からの会員プランの休会・プラン変更・退会の申請を店舗へ知らせる（でお要望 2026-10-19）
// approved：入会を自動承認した時（2026-11-12）。「申請がありました・承認するまで変わりません」ではなく、確定した知らせにする
export async function sendMembershipRequestEmail({ to, providerName, customerName, kindLabel, lines, dashboardUrl, approved = false }) {
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  await send({
    to,
    subject: approved
      ? `【Fineme】${providerName}：${customerName}様が入会しました（自動承認）`
      : `【Fineme】${providerName}：${customerName}様から${kindLabel}の申請がありました`,
    html: `
      <p>${approved ? `${esc(customerName)}様がオンラインで入会しました。` : `${esc(customerName)}様から、会員プランの<strong>${esc(kindLabel)}</strong>の申請がありました。`}</p>
      <div style="font-size:15px;line-height:1.8;color:#111;white-space:pre-wrap;background:#f9fafb;border-radius:10px;padding:14px 16px">${esc(lines.join('\n'))}</div>
      <p style="margin-top:20px"><a href="${dashboardUrl}" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">管理画面で確認する</a></p>
      ${approved ? '' : '<p style="color:#111;font-size:13px">承認するまで、お客様の契約は変わりません。</p>'}
    `,
  });
}

// 店舗のメッセージ配信（でお要望 2026-10-19：hacomono差分 #6）。本文・計測用リンク・配信停止リンクは lib/broadcast.js で組み立てる
export async function sendBroadcastEmail({ to, subject, html }) {
  await send({ to, subject, html });
}

// POSの会計のレシート（2026-11-09 渡邉要望）。お客様を選んだ会計で、メールアドレスが分かる時に送る
export async function sendPosReceiptEmail({ to, providerName, settings = {}, tx, items = [], packages = [] }) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const yen = n => `¥${Number(n || 0).toLocaleString()}`;
  const store = settings.receipt_name || providerName || '';
  const when = new Date(tx.created_at || Date.now()).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const rate = Number(settings.tax_rate) || 10;
  const tax = Math.floor(tx.total_amount * rate / (100 + rate));
  const row = (l, r, bold) => `<tr><td style="padding:6px 0;${bold ? 'font-weight:700' : ''}">${l}</td><td style="padding:6px 0;text-align:right;${bold ? 'font-weight:700' : ''}">${r}</td></tr>`;
  const html = `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;color:#111;font-size:14px;line-height:1.7">
    <p>${esc(tx.customer_name || 'お客様')} 様</p>
    <p>${esc(store)}をご利用いただき、ありがとうございます。お会計のレシートをお送りします。</p>
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px">
      <div style="font-weight:700;font-size:15px">${esc(store)}</div>
      ${settings.receipt_address ? `<div style="font-size:12.5px;color:#555">${esc(settings.receipt_address)}</div>` : ''}
      ${settings.receipt_phone ? `<div style="font-size:12.5px;color:#555">TEL ${esc(settings.receipt_phone)}</div>` : ''}
      ${settings.invoice_number ? `<div style="font-size:12.5px;color:#555">登録番号 ${esc(settings.invoice_number)}</div>` : ''}
      <div style="font-size:12.5px;color:#555;margin-top:6px">${esc(when)}${tx.receipt_no ? `　No.${esc(tx.receipt_no)}` : ''}</div>
      <table style="width:100%;border-collapse:collapse;margin-top:10px;border-top:1px solid #e5e7eb">
        ${items.map(it => row(`${esc(it.name_snapshot)}${it.qty > 1 ? ` × ${it.qty}` : ''}${it.discount_amount ? `<br><span style="font-size:12px;color:#555">値引き −${yen(it.discount_amount)}</span>` : ''}`, yen(it.subtotal))).join('')}
        ${tx.discount_amount ? row(`お会計の値引き${tx.discount_label ? `（${esc(tx.discount_label)}）` : ''}`, `−${yen(tx.discount_amount)}`) : ''}
        ${row('合計', yen(tx.total_amount), true)}
        ${row(`（内消費税等 ${rate}%）`, yen(tax))}
        ${tx.payment_method ? row('お支払い', esc(tx.payment_method)) : ''}
        ${tx.cash_received != null ? row('お預かり', yen(tx.cash_received)) + row('おつり', yen(tx.cash_received - tx.total_amount)) : ''}
      </table>
      ${packages.length ? `<p style="font-size:13px;margin:10px 0 0">回数券「${packages.map(p => esc(p.package_name)).join('」「')}」をお付けしました。マイページから残りの回数を確かめられます。</p>` : ''}
      ${settings.receipt_footer ? `<p style="font-size:13px;margin:10px 0 0">${esc(settings.receipt_footer)}</p>` : ''}
    </div>
    <p style="font-size:12px;color:#777">このメールはFinemeから送信しています。お心当たりの無い場合は、${esc(store)}へお問い合わせください。</p>
  </div>`;
  await send({ to, subject: `【${store}】お会計のレシート（${yen(tx.total_amount)}）`, html });
}

// ── 店舗のログイン用メールの変更（2026-11-12）：新しいアドレスへの確認リンク・前のアドレスへのお知らせ
export async function sendLoginEmailChangeEmail({ to, providerName, url }) {
  await send({
    to,
    subject: '【Fineme】ログイン用メールアドレスの変更の確認',
    html: `
      <h2 style="color:#111">ログイン用メールアドレスの変更の確認</h2>
      <p>${escMail(providerName || '')}の管理画面で、ログイン用のメールアドレスをこのアドレスに変える手続きがありました。</p>
      <p>下のボタンを押すと変更が完了します（1時間以内に押してください）。押した後は、このアドレスと今までのパスワードでログインします。</p>
      <p style="margin:24px 0"><a href="${escMail(url)}" style="background:#111;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">メールアドレスの変更を完了する</a></p>
      <p style="color:#6b7280;font-size:13px">心当たりがない場合は、このメールのボタンを押さないでください（変更されません）。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

export async function sendLoginEmailChangedNoticeEmail({ to, newEmail }) {
  if (!to) return;
  await send({
    to,
    subject: '【Fineme】ログイン用メールアドレスが変更されました',
    html: `
      <h2 style="color:#111">ログイン用メールアドレスが変更されました</h2>
      <p>管理画面のログイン用メールアドレスが、${escMail(newEmail)} に変更されました。これからはこのアドレスでログインします。</p>
      <p style="color:#6b7280;font-size:13px">心当たりがない場合は、すぐにFinemeまでご連絡ください。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── お店のレジで使うカードの登録のご案内（2026-11-12）
export async function sendCardSetupLinkEmail({ to, providerName, url, days }) {
  await send({
    to,
    subject: `【Fineme】${providerName || 'お店'}のお会計用カードの登録のご案内`,
    html: `
      <h2 style="color:#111">お会計用カードの登録のご案内</h2>
      <p>${escMail(providerName || 'お店')}から、お会計用のカードの登録のご案内です。</p>
      <p>登録しておくと、お店で会員証を見せるだけでお支払いできます。登録だけでは請求されません。</p>
      <p style="margin:24px 0"><a href="${escMail(url)}" style="background:#111;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">カードを登録する</a></p>
      <p style="color:#6b7280;font-size:13px">このご案内は${Number(days) || 7}日間有効です。登録したカードは、Finemeのマイページからいつでも外せます。心当たりがない場合は、このメールは無視してください。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}

// ── 紹介パートナーへ：ご紹介のお店が登録したお知らせ（2026-12-18） ──
// お店の連絡先は載せない。店名・登録日・専用画面へのリンクだけ。
export async function sendPartnerRegistrationEmail({ to, partnerName, providerName, referralCode, registeredAt, partnerPageUrl }) {
  if (!to) return;
  const dateText = fmtJpDate(registeredAt || new Date());
  await send({
    to,
    subject: `【Fineme】ご紹介のお店「${providerName}」が登録しました`,
    html: `
      <p>${escMail(partnerName || '')} 様</p>
      <p>いつもFinemeをご紹介いただき、ありがとうございます。</p>
      <p>紹介コード「${escMail(referralCode || '')}」経由で、新しいお店のご登録がありました。</p>
      <table style="border-collapse:collapse;width:100%;max-width:480px;margin:16px 0;background:#f9fafb;border-radius:10px">
        <tr><td style="padding:12px 16px;color:#666;width:120px">お店</td><td style="padding:12px 16px;font-weight:700">${escMail(providerName)}</td></tr>
        <tr><td style="padding:12px 16px;color:#666">登録日</td><td style="padding:12px 16px">${escMail(dateText)}</td></tr>
      </table>
      <p style="color:#374151;font-size:14px;line-height:1.9">登録直後は、お店が使い方に慣れるまでのフォローがいちばん効く時期です。よろしければ、一声おかけいただけますと幸いです。</p>
      ${partnerPageUrl ? `<p style="margin-top:20px"><a href="${escMail(partnerPageUrl)}" style="background:#111;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">パートナー専用画面で確認する</a></p>` : ''}
      <p style="color:#6b7280;font-size:13px;line-height:1.7">ご紹介の実績と報酬は、パートナー専用画面でいつでもご確認いただけます。ご不明な点は、このメールにご返信ください。</p>
      <hr style="margin:32px 0;border:none;border-top:1px solid #eee">
      <p style="color:#999;font-size:12px">Fineme（<a href="${SITE_URL}">${SITE_URL}</a>）</p>
    `,
  });
}
