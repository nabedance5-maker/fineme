'use client';

// 店舗の公式LINE連携ガイド（掲載者向け）。
// 2026-12-18: 資料「Fineme公式LINE連携ガイド」と同じ構成・図解に統一。
// 全体像 → 準備と4つの値 → 手順1〜5 → ステップ2・3 → 完了チェック/FAQ。
// 画面図は実画面のラベルに合わせた図解（モック）で、実スクリーンショットではない。

const NAVY = '#16283f';
const GOLD = '#b08a4f';
const CREAM = '#f2ead9';
const BG = '#fbf9f5';
const GREEN = '#04803f';
const DGREEN = '#036b34';
const INK = '#2b2418';
const MUTED = '#57503f';
const GOLD_TEXT = '#8a6a35';

function StepNum({ n, tone }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 30, height: 30, borderRadius: 999, flex: '0 0 auto',
      background: tone === 'green' ? GREEN : GOLD,
      color: tone === 'green' ? '#fff' : NAVY, fontWeight: 700, fontSize: 15,
    }}>{n}</span>
  );
}

function BrowserMock({ url, title, children }) {
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, overflow: 'hidden', background: '#fff', color: INK }}>
        <div style={{ background: NAVY, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'flex', gap: 5 }}>
            {['#dc786e', '#e8c98a', '#8cc8a0'].map((c) => (
              <span key={c} style={{ width: 10, height: 10, borderRadius: 999, background: c, display: 'inline-block' }} />
            ))}
          </span>
          <span style={{ background: '#fff', borderRadius: 999, padding: '2px 14px', fontSize: 12, color: '#57503f', flex: 1 }}>{url}</span>
        </div>
        <div style={{ padding: '14px 16px 16px' }}>
          <div style={{ fontWeight: 700, color: NAVY, marginBottom: 10 }}>{title}</div>
          {children}
        </div>
      </div>
      <figcaption style={{ fontSize: 11.5, color: '#57503f', textAlign: 'center', marginTop: 6 }}>
        画面の図解（実際の表示と少し違う場合があります）
      </figcaption>
    </figure>
  );
}

function Badge({ n }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 20, height: 20, borderRadius: 999, background: '#b24036', color: '#fff',
      fontSize: 11, fontWeight: 700, marginLeft: 8, verticalAlign: 'middle',
    }}>{n}</span>
  );
}

function PhoneMock() {
  return (
    <div style={{ background: NAVY, borderRadius: 26, padding: 10, maxWidth: 300, margin: '0 auto' }}>
      <div style={{ background: '#eef4f0', borderRadius: 18, overflow: 'hidden', color: INK }}>
        <div style={{ background: '#fff', padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{ width: 30, height: 30, borderRadius: 999, background: GREEN, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>L</span>
          <span>
            <strong style={{ display: 'block', fontSize: 14 }}>お店の公式LINE</strong>
            <span style={{ fontSize: 11, color: '#57503f' }}>公式アカウント</span>
          </span>
        </div>
        <div style={{ padding: 14, display: 'grid', gap: 12 }}>
          <div style={{ background: '#fff', borderRadius: 12, padding: '10px 12px', fontSize: 13, lineHeight: 1.6 }}>
            次のご来店の目安です。<br />ご予約はこちらからどうぞ。
          </div>
          <span style={{ background: GREEN, color: '#fff', borderRadius: 999, padding: '6px 18px', fontSize: 13, fontWeight: 700, justifySelf: 'start' }}>予約する</span>
          <div style={{ background: '#fff', borderRadius: 12, padding: '10px 12px', fontSize: 13, lineHeight: 1.6 }}>
            明日のご予約の確認です。<br />ご来店をお待ちしています。
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ border: `1px solid ${GREEN}`, color: DGREEN, background: '#fff', borderRadius: 999, padding: '5px 14px', fontSize: 12.5, fontWeight: 700 }}>行きます</span>
            <span style={{ border: '1px solid #ddd3c2', color: '#57503f', background: '#fff', borderRadius: 999, padding: '5px 14px', fontSize: 12.5 }}>予定が変わりそう</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LineConnectGuideContent() {
  return (
    <main className="section lcg-main" style={{ background: BG, color: INK }}>
      <style>{`
        @media print {
          .navbar, .footer, .no-print { display: none !important; }
          main.section { padding: 0 !important; }
        }
        .lcg-h { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; color: ${NAVY}; }
        .lcg-main { color: ${INK}; }
        .lcg-main .muted { color: ${MUTED}; }
        .lcg-main a { color: ${NAVY}; text-decoration: underline; text-underline-offset: 3px; }
        .lcg-main .btn { color: ${NAVY}; border-color: ${GOLD_TEXT}; background: #f0eade; }
        .lcg-card { background:#fff; border:1px solid #ddd3c2; border-radius:14px; padding:22px; color: ${INK}; }
        .lcg-grid2 { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
        .lcg-grid3 { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
        .lcg-step { display:grid; grid-template-columns:1fr 1fr; gap:20px; align-items:start; }
        @media (max-width: 760px) {
          .lcg-grid2, .lcg-grid3, .lcg-step { grid-template-columns:1fr; }
        }
        .lcg-code { background:#f3f4f6; color:#111827; padding:2px 6px; border-radius:4px; word-break:break-all; }
        .lcg-faq dt { font-weight:700; margin-top:14px; color:${NAVY}; }
        .lcg-faq dd { margin:4px 0 0; color:#57503f; line-height:1.7; }
      `}</style>

      <div className="container stack" style={{ maxWidth: 980, margin: '0 auto', gap: 22 }}>
        {/* ヒーロー（資料の表紙と同構成） */}
        <section className="lcg-card" style={{ padding: '30px 30px 24px' }}>
          <div className="lcg-step" style={{ alignItems: 'center' }}>
            <div>
              <div style={{ letterSpacing: 4, color: GOLD_TEXT, fontSize: 13, marginBottom: 14 }}>F I N E M E</div>
              <p style={{ margin: '0 0 6px', color: '#57503f' }}>お店のLINEから、お客様へ届ける</p>
              <h1 className="lcg-h" style={{ margin: '0 0 14px', fontSize: 42, lineHeight: 1.3 }}>公式LINE連携ガイド</h1>
              <div style={{ width: 54, height: 3, background: GOLD, marginBottom: 14 }} />
              <p style={{ margin: 0, lineHeight: 1.8 }}>
                通知の送り主を、Fineme公式LINEからお店の公式LINEへ。
                すでに友だち追加しているお客様には、お店の名前で届く分、気づいてもらいやすくなります。
              </p>
              <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>
                対象：Fineme契約者様（プレミアムプランでご利用いただけます）。
                未連携でも通知自体はFineme公式LINEから届きます。
              </p>
              <button className="btn no-print" onClick={() => window.print()} style={{ marginTop: 14 }}>PDFを保存 / 印刷する</button>
            </div>
            <PhoneMock />
          </div>
          <div className="lcg-grid3" style={{ marginTop: 22 }}>
            {[
              ['1', 'お店の設定', 'トークンとLIFF IDを入れる', true],
              ['2', 'お客様の連携', 'QRコードで登録してもらう', false],
              ['3', '情報の紐付け', '登録済み情報とまとめる', false],
            ].map(([n, t, b, first]) => (
              <div key={n} style={{
                borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'center',
                background: first ? NAVY : '#fff', border: first ? 'none' : '1px solid #ddd3c2',
              }}>
                <StepNum n={n} />
                <span>
                  <strong style={{ display: 'block', color: first ? '#fff' : NAVY }}>{t}</strong>
                  <span style={{ fontSize: 12.5, color: first ? '#e8c98a' : '#57503f' }}>{b}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 全体像 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>全体像：連携は3ステップ</h2>
          <div className="lcg-grid2">
            {[
              ['連携前', 'Fineme公式LINE', '#f0eade', '#57503f'],
              ['連携後', 'お店の公式LINE', '#e8f8ee', DGREEN],
            ].map(([t, shop, bg, c]) => (
              <div key={t} style={{ background: bg, border: '1px solid #ddd3c2', borderRadius: 12, padding: 16 }}>
                <div style={{ textAlign: 'center', fontWeight: 700, color: c, marginBottom: 10 }}>{t}</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ width: 34, height: 34, borderRadius: 999, background: t === '連携後' ? GREEN : '#57503f', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>L</span>
                  <span><strong style={{ display: 'block', color: NAVY }}>{shop}</strong><span style={{ fontSize: 12.5, color: '#57503f' }}>から通知が届きます</span></span>
                </div>
                <div style={{ background: '#fff', borderRadius: 10, padding: '8px 12px', fontSize: 13 }}>そろそろ次のご来店の目安です。</div>
              </div>
            ))}
          </div>
          <ol className="stack" style={{ gap: 8, marginLeft: 18, lineHeight: 1.8 }}>
            <li><strong>ステップ1（お店）：お店の公式LINEとFinemeを連携する</strong> ― 下の手順1〜5です。管理画面の初期設定「お店のLINEをつなぐ」も、このステップ1にあたります。</li>
            <li><strong>ステップ2（お客様）：QRコードで、お客様のLINEとFinemeアカウントを連携してもらう</strong> ― 手順6です。</li>
            <li><strong>ステップ3（お店）：お客様情報を紐付ける</strong> ― 手順7です。Fineme未登録のまま登録していたお客様情報を、お客様のアカウントと1件にまとめます。</li>
          </ol>
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>進み具合は、管理画面の「顧客」＞「LINE連携」の一番上に表示されます。途中で止まっても、そこから再開できます。</p>
        </section>

        {/* 準備と4つの値 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>準備と、4つの値の扱い</h2>
          <div className="lcg-grid2">
            <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 18 }}>
              <strong style={{ color: NAVY }}>用意するもの</strong>
              <ul style={{ lineHeight: 1.9, margin: '10px 0 0', paddingLeft: 18 }}>
                <li>お店のLINE公式アカウント（無料プランでも可）</li>
                <li>管理者としてログインできること</li>
                <li>LINE Developersアカウント（同じログインで使えます）</li>
                <li>ご自身のスマホ（テスト送信用）</li>
              </ul>
            </div>
            <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 18 }}>
              <strong style={{ color: NAVY }}>Finemeに入力する2つ</strong>
              <ul style={{ lineHeight: 1.9, margin: '10px 0 0', paddingLeft: 18 }}>
                <li>チャネルアクセストークン（手順2で発行）</li>
                <li>LIFF ID（手順4で発行）</li>
                <li>この2つだけを管理画面に貼り付けます</li>
                <li>入力先：顧客 ＞ LINE連携</li>
              </ul>
            </div>
          </div>
          <div className="lcg-grid2">
            {[
              ['チャネルID', 'チャネルの番号', false],
              ['チャネルシークレット', 'チャネルの秘密の値', false],
              ['チャネルアクセストークン（長期）', 'お店のLINEとして送るための合い言葉', true],
              ['LIFF ID', 'お客様の登録ページの番号', true],
            ].map(([a, b, need]) => (
              <div key={a} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
                background: need ? '#e8f8ee' : '#f0eade', border: '1px solid #ddd3c2', borderRadius: 10, padding: '12px 16px',
              }}>
                <span><strong style={{ display: 'block', color: NAVY, fontSize: 14.5 }}>{a}</strong>
                  <span style={{ fontSize: 12.5, color: '#57503f' }}>{b}</span></span>
                <span style={{
                  background: need ? DGREEN : '#57503f', color: '#fff', borderRadius: 999,
                  padding: '4px 14px', fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap',
                }}>{need ? '入力する' : '入力しない'}</span>
              </div>
            ))}
          </div>
          <div style={{ background: '#fcf0ee', border: '1px solid #e8c4be', borderRadius: 10, padding: '12px 16px', lineHeight: 1.8 }}>
            <strong style={{ color: '#b24036' }}>注意：</strong>
            アクセストークンはお店のLINEを操作できる値です。LINEやメールにそのまま貼って送らず、管理画面に直接貼り付けてください。
            チャネルIDとチャネルシークレットは、Finemeへの入力・送付は不要です。代行を頼む場合も、受け渡し方法を先に決めます。
          </div>
          <p style={{ margin: 0, lineHeight: 1.8 }}>
            難しく感じたら、無理に進めずFinemeサポートへ。トークンの発行から代行できます
            （<a href="mailto:contact@fineme.me">contact@fineme.me</a>）。
          </p>
        </section>

        {/* 手順1 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>手順1：Messaging APIを有効にする</h2>
          <div className="lcg-step">
            <ol className="stack" style={{ gap: 14, listStyle: 'none', margin: 0, padding: 0, lineHeight: 1.8 }}>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="1" /><span><strong>管理画面にログイン</strong><br />
                <a href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">LINE Official Account Manager</a> を開き、お店の公式アカウントでログインします。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="2" /><span><strong>「設定 ＞ Messaging API」</strong><br />
                右上の「設定」を開き、左メニューの「Messaging API」を選びます。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="3" /><span><strong>「利用する」を押す</strong><br />
                「Messaging APIを利用する」を押して有効化します。無料プランでも有効化でき、一度きりの設定です。</span></li>
            </ol>
            <BrowserMock url="manager.line.biz" title="LINE Official Account Manager">
              <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 14 }}>
                <div style={{ background: '#f0eade', borderRadius: 8, padding: 8, display: 'grid', gap: 6, fontSize: 12.5 }}>
                  <span style={{ padding: '5px 8px' }}>ホーム</span>
                  <span style={{ padding: '5px 8px' }}>応答設定</span>
                  <span style={{ padding: '5px 8px', background: NAVY, color: '#fff', borderRadius: 6, fontWeight: 700 }}>設定</span>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  <strong style={{ color: NAVY }}>設定</strong>
                  <span style={{ border: '1px solid #ddd3c2', borderRadius: 8, padding: '7px 12px', fontSize: 13 }}>アカウント設定</span>
                  <span style={{ border: `1.5px solid ${GREEN}`, background: '#e8f8ee', borderRadius: 8, padding: '7px 12px', fontSize: 13, fontWeight: 700, color: DGREEN }}>
                    Messaging API<Badge n="2" />
                  </span>
                  <span style={{ background: GREEN, color: '#fff', borderRadius: 999, padding: '8px 12px', fontSize: 13, fontWeight: 700, textAlign: 'center' }}>
                    Messaging APIを利用する<Badge n="3" />
                  </span>
                </div>
              </div>
            </BrowserMock>
          </div>
        </section>

        {/* 手順2 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>手順2：チャネルアクセストークンを発行する</h2>
          <div className="lcg-step">
            <ol className="stack" style={{ gap: 14, listStyle: 'none', margin: 0, padding: 0, lineHeight: 1.8 }}>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="1" /><span><strong>お店のチャネルを選ぶ</strong><br />
                <a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developersコンソール</a> に同じアカウントでログインし、お店の名前のチャネルを選びます。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="2" /><span><strong>「発行」を押す</strong><br />
                「Messaging API設定」タブの下の方、「チャネルアクセストークン（長期）」の「発行」を押します。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="3" /><span><strong>全体をコピー</strong><br />
                表示された長い英数字を、最初から最後までコピーします。前後に空白を入れないでください。</span></li>
            </ol>
            <BrowserMock url="developers.line.biz/console" title="LINE Developers コンソール">
              <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
                <span style={{ background: '#f0eade', borderRadius: 6, padding: '5px 12px', fontSize: 12.5, color: '#57503f' }}>チャネル基本設定</span>
                <span style={{ background: NAVY, color: '#fff', borderRadius: 6, padding: '5px 12px', fontSize: 12.5, fontWeight: 700 }}>Messaging API設定</span>
                <span style={{ background: '#f0eade', borderRadius: 6, padding: '5px 12px', fontSize: 12.5, color: '#57503f' }}>LIFF</span>
              </div>
              <strong style={{ color: NAVY }}>チャネルアクセストークン（長期）</strong>
              <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
                <span style={{ flex: 1, border: '1px solid #ddd3c2', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#57503f' }}>（まだ発行されていません）</span>
                <span style={{ background: GREEN, color: '#fff', borderRadius: 999, padding: '8px 22px', fontWeight: 700, fontSize: 13.5 }}>発行</span>
                <Badge n="2" />
              </div>
              <div style={{ background: '#e8f8ee', border: '1px solid #ddd3c2', borderRadius: 8, padding: '10px 14px', marginTop: 12, fontSize: 13 }}>
                <strong style={{ color: DGREEN }}>発行後：長い英数字が表示されます</strong><br />
                <span style={{ color: '#57503f' }}>xK9f…（例）　← 全体をコピー</span>
              </div>
            </BrowserMock>
          </div>
          <p style={{ margin: 0, lineHeight: 1.8 }}>
            <strong style={{ color: '#b24036' }}>注意：</strong>
            この値はお店のLINEを操作できる合い言葉です。Fineme管理画面への貼り付け以外には使わないでください。
          </p>
        </section>

        {/* 手順3 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>手順3：Fineme管理画面に貼り付ける</h2>
          <div className="lcg-step">
            <ol className="stack" style={{ gap: 14, listStyle: 'none', margin: 0, padding: 0, lineHeight: 1.8 }}>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="1" /><span><strong>「顧客 ＞ LINE連携」を開く</strong><br />
                <a href="/provider/dashboard?tab=line-channel">Fineme管理画面</a>にログインし、顧客メニューの「LINE連携」を開きます。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="2" /><span><strong>トークンを貼り付ける</strong><br />
                手順2でコピーした値を「チャネルアクセストークン」欄に貼り付けます。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="3" /><span><strong>「保存して確認する」</strong><br />
                「連携済み」と出れば、お店のLINEの登録は完了です。次は手順4へ。</span></li>
            </ol>
            <BrowserMock url="fineme.me/provider/dashboard" title="顧客 ＞ LINE連携">
              <strong style={{ color: NAVY, fontSize: 14 }}>チャネルアクセストークン</strong>
              <div style={{ border: `1.5px solid ${GREEN}`, borderRadius: 8, padding: '9px 12px', marginTop: 8, fontSize: 13.5 }}>
                xK9f…（貼り付けた値）<Badge n="2" />
              </div>
              <div style={{ marginTop: 12 }}>
                <span style={{ background: NAVY, color: '#fff', borderRadius: 999, padding: '8px 22px', fontWeight: 700, fontSize: 13.5 }}>保存して確認する</span>
                <Badge n="3" />
              </div>
              <div style={{ background: '#e8f8ee', border: `1px solid ${GREEN}`, borderRadius: 8, padding: '10px 14px', marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
                <span style={{ width: 24, height: 24, borderRadius: 999, background: DGREEN, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>✓</span>
                <span><strong style={{ display: 'block', color: DGREEN }}>連携済み</strong>
                  <span style={{ fontSize: 12.5, color: '#57503f' }}>お店のLINEの登録が完了しました</span></span>
              </div>
            </BrowserMock>
          </div>
          <p style={{ margin: 0, lineHeight: 1.8 }}>
            エラーになる時は、コピーの前後に空白が入っていないか確かめ、もう一度コピーし直してください。
          </p>
        </section>

        {/* 手順4 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>手順4：お客様の登録ページ（LIFF）を作る</h2>
          <p style={{ margin: 0, lineHeight: 1.85 }}>
            LINEのアカウント識別ID（userId）は、公式LINEアカウントごとに別の値になる仕組みです。
            お客様に「このお店のLINEで通知を受け取る」と一度だけ登録してもらう専用ページ（LIFF＝LINE公式アカウント内で開けるWebページ）が必要です。
          </p>
          <div className="lcg-step">
            <ol className="stack" style={{ gap: 14, listStyle: 'none', margin: 0, padding: 0, lineHeight: 1.8 }}>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="1" /><span><strong>なぜもう1つ作るのか</strong><br />
                2019年の仕様変更で、Messaging APIチャネルには直接LIFFを追加できません。同じプロバイダー内に「LINEログイン」を作ります。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="2" /><span><strong>プロバイダーを開く</strong><br />
                <a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developers</a> で、手順2のチャネルが入っている「プロバイダー」（会社名・店舗名の見出し）をクリックします。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="3" /><span><strong>「LINEログイン」を新規作成</strong><br />
                「新規チャネル作成」→ 種類「LINEログイン」。必須項目を入れて作成します。</span></li>
              <li style={{ display: 'flex', gap: 12 }}><StepNum n="4" /><span><strong>LIFFを追加して、LIFF IDを登録</strong><br />
                右の入力値で「追加」すると「liff-」で始まるLIFF IDが出ます。コピーして、管理画面「顧客 ＞ LINE連携」のLIFF ID欄に貼り付け、「保存して確認する」を押します。</span></li>
            </ol>
            <div className="stack" style={{ gap: 16 }}>
              <figure style={{ margin: 0 }}>
                <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, background: '#fff', padding: 16 }}>
                  <strong style={{ color: NAVY }}>LINE Developers の中身</strong>
                  <div style={{ background: '#f0eade', border: `1px solid ${GOLD}`, borderRadius: 10, padding: 14, marginTop: 10 }}>
                    <strong style={{ fontSize: 13.5, color: NAVY }}>プロバイダー（会社名・店舗名の見出し）</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 10, alignItems: 'center', marginTop: 10 }}>
                      <div style={{ background: '#fff', border: '1px solid #ddd3c2', borderRadius: 8, padding: 10, fontSize: 13 }}>
                        <strong style={{ display: 'block', color: NAVY }}>Messaging API</strong>
                        手順2のチャネル<br />
                        <strong style={{ color: '#b24036' }}>LIFFは直接作れません</strong>
                      </div>
                      <span style={{ color: GOLD, fontWeight: 700, fontSize: 18 }}>→</span>
                      <div style={{ background: '#e8f8ee', border: `1.5px solid ${GREEN}`, borderRadius: 8, padding: 10, fontSize: 13 }}>
                        <strong style={{ display: 'block', color: DGREEN }}>LINEログイン</strong>
                        新しく作る<br />
                        <strong style={{ color: DGREEN }}>こちらにLIFFを追加</strong>
                      </div>
                    </div>
                    <div style={{ background: NAVY, color: '#fff', borderRadius: 8, padding: '9px 14px', marginTop: 12, fontSize: 13, fontWeight: 700 }}>
                      同じプロバイダーの中なら、お客様のIDは自動で同じになります
                    </div>
                  </div>
                </div>
                <figcaption style={{ fontSize: 11.5, color: '#57503f', textAlign: 'center', marginTop: 6 }}>図解（実際の表示と少し違う場合があります）</figcaption>
              </figure>
              <BrowserMock url="developers.line.biz/console" title="LINEログイン ＞ LIFF ＞ 追加">
                <div style={{ display: 'grid', gap: 9 }}>
                  {[
                    ['LIFFアプリ名', '任意（例：Fineme連携）'],
                    ['サイズ', 'Full'],
                    ['エンドポイントURL', 'https://www.fineme.me/l/（貴店のスラッグ）'],
                    ['Scope', 'profile にチェック'],
                    ['友だち追加オプション', 'On（Normal）'],
                  ].map(([a, b]) => (
                    <div key={a} style={{ display: 'grid', gridTemplateColumns: '128px 1fr', gap: 10, alignItems: 'center' }}>
                      <strong style={{ fontSize: 13, color: NAVY }}>{a}</strong>
                      <span style={{
                        border: '1px solid #ddd3c2', borderRadius: 8, padding: '6px 12px', fontSize: 13,
                        background: a === 'エンドポイントURL' ? '#e8f8ee' : '#fff', wordBreak: 'break-all',
                      }}>{b}</span>
                    </div>
                  ))}
                </div>
              </BrowserMock>
            </div>
          </div>
          <p style={{ margin: 0, lineHeight: 1.85 }}>
            <strong>スラッグの調べ方：</strong>
            管理画面に出る公開ページ「fineme.me/provider/◯◯◯」の◯◯◯だけを使います。URL全体を貼らないでください。
            Scopeは「profile」にチェック（chat_message.write・openidも合わせてチェックして問題ありません）。
          </p>
          <p style={{ margin: 0, lineHeight: 1.85 }}>
            （推奨）作成した「LINEログイン」チャネルの「リンクされたLINE公式アカウント」に、お店の公式アカウントを指定すると、
            お客様がページを開いた時に友だち追加も案内され、通知が届きやすくなります。
            ここが一番つまずきやすい所です。難しければ、ここから先はFinemeサポートが代行します。
          </p>
        </section>

        {/* 手順5 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>手順5：ちゃんと届くかテストする</h2>
          <p style={{ margin: 0, lineHeight: 1.85 }}>
            「保存して確認する」は値が有効かどうかの確認までで、実際にお客様のスマホに届くかまでは確認できていません。
            ご自身のスマホで、お客様と同じ手順を先に試してください。
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 14 }}>
            {[
              ['1', '友だち追加', 'ご自身のスマホで、お店の公式LINEを友だち追加します。'],
              ['2', '連携ページを開く', '管理画面「ちゃんと届くかテストする」のリンク（fineme.me/l/スラッグ）を開きます。'],
              ['3', '連携を完了', 'Finemeにログインし、「公式LINEと連携しました」が出れば成功です。'],
              ['4', 'テスト送信', '管理画面で「テスト送信する」を押し、数秒で届けば完了です。'],
            ].map(([n, t, b]) => (
              <div key={n} style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 16, textAlign: 'center', background: '#fff' }}>
                <StepNum n={n} />
                <strong style={{ display: 'block', color: NAVY, margin: '10px 0 6px' }}>{t}</strong>
                <span style={{ fontSize: 13, color: '#57503f', lineHeight: 1.7 }}>{b}</span>
              </div>
            ))}
          </div>
          <div style={{ background: '#fcf0ee', border: '1px solid #e8c4be', borderRadius: 10, padding: '12px 16px', lineHeight: 1.85 }}>
            <strong style={{ color: '#b24036' }}>届かない時の見分け方：</strong>
            「まだ連携されていません」→ 手順2・3が未完了です。
            「送信に失敗しました」→ 多くは友だち追加がまだです（友だち追加していない相手には送れません）。
            画面の案内に従ってやり直してください。
          </div>
        </section>

        {/* ステップ2・3 */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>ステップ2・3と、任意の設定</h2>
          <div className="lcg-grid3">
            <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 18 }}>
              <div style={{ textAlign: 'center' }}><StepNum n="6" /></div>
              <strong style={{ display: 'block', textAlign: 'center', color: NAVY, margin: '10px 0 8px' }}>ステップ2：QRコードで案内する</strong>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.85, color: '#57503f' }}>
                管理画面「顧客 ＞ LINE連携」のお客様用QRコードを店頭に置きます
                （<a href="/provider/log-toolkit?kind=line">店頭用に印刷</a>もできます）。
                お客様が読み取りFinemeにログイン（はじめての方は登録）すると連携され、
                メンバー一覧に「お店のLINE 済」と出ます。
              </p>
            </div>
            <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 18 }}>
              <div style={{ textAlign: 'center' }}><StepNum n="7" /></div>
              <strong style={{ display: 'block', textAlign: 'center', color: NAVY, margin: '10px 0 8px' }}>ステップ3：情報を紐付ける</strong>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.85, color: '#57503f' }}>
                「顧客 ＞ メンバー」で「Fineme 未」のお客様を開き、「Fineme会員と紐付ける」でまとめます。
                カルテ・姿勢分析・契約書・メモ・タグ・お会計は引き継がれ、予約は選んで引き継げます。
                会員側の回数券・月額プラン・入力済み情報は上書きされません。
                紐付けは取り消せないため、ご本人か確かめてから行ってください。
                Finemeを使わないお客様は、紐付けなくてもそのまま使えます。
              </p>
            </div>
            <div style={{ border: '1px solid #ddd3c2', borderRadius: 12, padding: 18 }}>
              <div style={{ textAlign: 'center' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30,
                  borderRadius: 999, border: `1.5px solid ${GOLD}`, background: '#f0eade', color: NAVY, fontWeight: 700, fontSize: 13,
                }}>任</span>
              </div>
              <strong style={{ display: 'block', textAlign: 'center', color: NAVY, margin: '10px 0 8px' }}>任意：予約前日の来店確認</strong>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.85, color: '#57503f' }}>
                有効にすると、前日リマインドに「行きます」「予定が変わりそう」ボタンが付き、その場で回答できます。
                管理画面「LINE連携」の専用URLをコピーし、LINE Official Account Manager
                「設定 ＞ Messaging API」のWebhook URLに貼り付けて保存し、「応答設定」でWebhookをオンにします。
              </p>
            </div>
          </div>
          <p style={{ margin: 0, lineHeight: 1.85 }}>
            <strong style={{ color: '#b24036' }}>注意：</strong>
            「集客 ＞ 紹介QR」は来店記録帳（New Me Log）登録用の別QRです。LINE連携には上のQRコードを使ってください。
          </p>
        </section>

        {/* 完了チェックとFAQ */}
        <section className="lcg-card stack" style={{ gap: 14 }}>
          <h2 className="lcg-h" style={{ margin: 0, fontSize: 24 }}>完了チェックと、よくある質問</h2>
          <div className="lcg-grid2">
            <div className="stack" style={{ gap: 10 }}>
              {[
                '管理画面で「連携済み」と出ている',
                'LIFF IDを入れて「保存して確認する」が通った',
                'テスト送信がご自身のLINEに届いた',
                'お客様用QRコードが表示されている',
              ].map((c) => (
                <div key={c} style={{
                  display: 'flex', gap: 10, alignItems: 'center', background: '#e8f8ee',
                  border: '1px solid #ddd3c2', borderRadius: 10, padding: '10px 14px',
                }}>
                  <span style={{ width: 22, height: 22, borderRadius: 999, background: DGREEN, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, flex: '0 0 auto' }}>✓</span>
                  <strong style={{ color: NAVY, fontSize: 14 }}>{c}</strong>
                </div>
              ))}
              <div style={{ background: NAVY, borderRadius: 10, padding: '14px 16px' }}>
                <strong style={{ display: 'block', color: '#e8c98a', marginBottom: 4 }}>全部そろえば完了です</strong>
                <span style={{ color: CREAM, fontSize: 13.5, lineHeight: 1.7 }}>
                  次はQRコードを店頭に置いて、お客様に連携してもらいましょう。
                </span>
              </div>
            </div>
            <dl className="lcg-faq" style={{ margin: 0 }}>
              <dt>Q. 「保存して確認する」でエラーになります</dt>
              <dd>トークンのコピーミス（前後に余分な空白）が多い原因です。もう一度コピーし直してください。</dd>
              <dt>Q. LIFFのページに「LINEログインチャネルを使用してください」と出ます</dt>
              <dd>正常です。手順4の通り、同じプロバイダー内に新しく「LINEログイン」チャネルを作成し、そちらでLIFFを作成してください。</dd>
              <dt>Q. 無料のLINE公式アカウントでも使えますか？</dt>
              <dd>使えます。Messaging APIの有効化だけ行っていただければ設定可能です。</dd>
              <dt>Q. 設定が難しくて自分ではできません／連携をやめたい</dt>
              <dd>Finemeサポートが代行・変更を受け付けます。メール（<a href="mailto:contact@fineme.me">contact@fineme.me</a>）よりご連絡ください。</dd>
            </dl>
          </div>
          <div style={{ background: NAVY, borderRadius: 10, padding: '14px 18px', color: CREAM, lineHeight: 1.8 }}>
            <strong style={{ color: '#e8c98a', marginRight: 14 }}>締めの一言</strong>
            事務はこの1か所に。浮いた時間を、お客様と向き合う時間へ。
          </div>
          <p style={{ margin: 0, lineHeight: 1.8 }}>
            お問い合わせ・設定代行：<a href="mailto:contact@fineme.me">contact@fineme.me</a>
          </p>
        </section>
      </div>
    </main>
  );
}
