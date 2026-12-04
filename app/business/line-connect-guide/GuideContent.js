'use client';

// 店舗の公式LINE連携ガイド（掲載者向け）。
// ブラウザでそのまま読めて、「PDFを保存」ボタンで印刷ダイアログ（PDF保存）にもできる。
// app/provider/log-toolkit/page.js と同じ window.print() パターンを使う。

export default function LineConnectGuideContent() {
  return (
    <main className="section">
      <style>{`
        @media print {
          .navbar, .footer, .no-print { display: none !important; }
          main.section { padding: 0 !important; }
        }
        .lcg-step {
          border: 1px solid var(--color-border, #e5e7eb);
          border-radius: 12px;
          padding: 20px;
          margin-bottom: 16px;
        }
        .lcg-step-num {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px; height: 28px;
          border-radius: 999px;
          background: #111;
          color: #fff;
          font-weight: 700;
          font-size: 14px;
          margin-right: 8px;
        }
        .lcg-faq dt { font-weight: 700; margin-top: 12px; }
        .lcg-faq dd { margin: 4px 0 0; color: var(--color-muted); }
        .lcg-code { background: #f3f4f6; color: #111827; padding: 2px 6px; border-radius: 4px; }
      `}</style>

      <div className="container stack" style={{ maxWidth: 780, margin: '0 auto' }}>
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <h1 className="section-title" style={{ margin: 0 }}>店舗の公式LINE連携ガイド</h1>
          <button className="btn" onClick={() => window.print()}>PDFを保存 / 印刷する</button>
        </div>
        <p className="muted">対象：Fineme契約者様（プレミアムプランでご利用いただけます）</p>

        <section className="card stack" style={{ padding: 20, gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>この機能でできること</h2>
          <p>
            「New Me Log」は、お客様がご自身の来店サイクル（前回来店日・次回の目安）を無料で記録できるツールです。次回のタイミングが近づくと、Finemeが自動でLINE通知をお届けします。
          </p>
          <p>
            この連携設定を行うと、その通知が<strong>Fineme公式LINEではなく、貴店の公式LINEアカウントから</strong>届くようになります。すでに貴店の公式LINEを友だち追加しているお客様には、より気づいてもらいやすくなります。
          </p>
          <p className="muted" style={{ fontSize: 13 }}>
            未設定のままでも New Me Log 自体はご利用いただけます（その場合はFineme公式LINEから通知が届きます）。この連携は「開封率をさらに上げたい」場合の追加設定です。
          </p>
        </section>

        <section className="card stack" style={{ padding: 20, gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>LINE連携の全体像（3ステップ）</h2>
          <ol className="stack" style={{ gap: 8, marginLeft: 18 }}>
            <li><strong>ステップ1（お店）：お店の公式LINEとFinemeを連携する</strong><br />このガイドの手順1〜5です。管理画面の初期設定「お店のLINEをつなぐ」も、このステップ1にあたります。</li>
            <li><strong>ステップ2（お客様）：QRコードで、お客様のLINEとFinemeアカウントを連携してもらう</strong><br />このガイドの手順6です。</li>
            <li><strong>ステップ3（お店）：お客様情報を紐付ける</strong><br />このガイドの手順7です。Fineme未登録のまま登録していたお客様情報を、お客様のアカウントと1件にまとめます。</li>
          </ol>
          <p className="muted" style={{ fontSize: 13 }}>いまどこまで済んでいるかは、管理画面の「顧客」＞「LINE連携」の一番上に表示されます。</p>
        </section>

        <section className="card stack" style={{ padding: 20, gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>設定前に準備するもの</h2>
          <ul className="stack" style={{ gap: 6 }}>
            <li>貴店のLINE公式アカウント（無料プランでも設定可能です）</li>
            <li>LINE公式アカウントの管理者としてログインできること</li>
            <li>LINE Developersアカウント（お客様の連携ページを作るため。LINE公式アカウントと同じログインで使えます）。この部分は難しく感じる場合、Finemeサポートが代行設定いたします</li>
          </ul>
        </section>

        <section className="stack" style={{ gap: 4 }}>
          <h2 style={{ fontSize: 18, margin: '8px 0' }}>ステップ1：お店の公式LINEとFinemeを連携する</h2>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">1</span><strong>LINE公式アカウントでMessaging APIを有効にする</strong></p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li><a href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer">LINE Official Account Manager</a> に貴店のLINE公式アカウントでログインします。</li>
              <li>右上の「設定」を開き、左メニューの「Messaging API」を選びます。</li>
              <li>「Messaging APIを利用する」を押して有効化します。</li>
            </ol>
          </div>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">2</span><strong>チャネルアクセストークンを発行する</strong></p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li><a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developersコンソール</a> に同じアカウントでログインし、対象のチャネル（貴店のアカウント）を選びます。</li>
              <li>「Messaging API設定」タブを開き、下にスクロールして「チャネルアクセストークン（長期）」の「発行」を押します。</li>
              <li>表示された文字列をコピーします。<strong>この文字列は貴店のLINEアカウントを操作できる重要な情報です。Fineme以外には渡さないでください。</strong></li>
            </ol>
          </div>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">3</span><strong>Finemeの管理画面に登録する</strong></p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li><a href="/provider/dashboard?tab=line-channel">管理画面</a> にログインし、「顧客」＞「LINE連携」を開きます。</li>
              <li>コピーしたチャネルアクセストークンを貼り付け、「保存して確認する」を押します。</li>
              <li>「連携済み」と表示されれば、お店のLINEの登録は完了です。続けて手順4で、お客様の連携ページを作ります。</li>
            </ol>
          </div>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">4</span><strong>お客様の連携ページ（LIFF）を作る</strong></p>
            <p style={{ marginLeft: 18 }}>
              LINEのアカウント識別ID（userId）は、公式LINEアカウントごとに別の値になる仕組みです。そのため「お客様が貴店の公式LINEでも通知を受け取れる」ようにするには、お客様お一人おひとりに、貴店の公式LINE上でのIDをFinemeに一度だけ登録していただく専用ページ（LIFF＝LINE公式アカウント内で開けるWebページ）が必要です。
            </p>
            <p style={{ marginLeft: 18, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 14px', fontSize: 13.5, color: '#111827', textShadow: 'none' }}>
              ⚠️ 2019年のLINE仕様変更により、<strong>Messaging APIチャネル（ステップ2で開いたチャネル）には直接LIFFアプリを追加できません</strong>。同じ「プロバイダー」の中に、もう1つ「LINEログインチャネル」を新規作成し、そちらにLIFFアプリを追加します（下記手順）。
            </p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li><a href="https://developers.line.biz/console/" target="_blank" rel="noopener noreferrer">LINE Developersコンソール</a> を開き、ステップ2で使ったチャネルが属する「プロバイダー」（会社名・店舗名の見出し）をクリックします（個別のチャネルではなく、その上の一覧画面です）。</li>
              <li>「新規チャネル作成」を押し、チャネルの種類で「<strong>LINEログイン</strong>」を選びます。チャネル名・メールアドレス等、必須項目を入力して作成します。</li>
              <li>作成した「LINEログイン」チャネルを開き、「LIFF」タブを選びます。</li>
              <li>「追加」（LIFFアプリを追加）を押し、以下の通り入力します。
                <ul style={{ marginTop: 4 }}>
                  <li><strong>LIFFアプリ名：</strong>任意（例：Fineme連携）</li>
                  <li><strong>サイズ：</strong>Full</li>
                  <li>
                    <strong>エンドポイントURL：</strong>
                    <code className="lcg-code">https://www.fineme.me/l/【貴店のスラッグ】</code>
                    <br />
                    <span className="muted" style={{ fontSize: 13 }}>
                      上の<code className="lcg-code" style={{ fontSize: 12 }}>https://www.fineme.me/l/</code>に続けて、貴店のスラッグを入力してください（末尾に貴店の公開ページのURLをそのまま貼らないでください）。スラッグの調べ方：管理画面を開くと、店舗の公開ページのアドレスが「fineme.me/provider/◯◯◯」の形で表示されています。この◯◯◯の部分だけをコピーして使ってください。
                    </span>
                  </li>
                  <li><strong>Scope：</strong>「profile」にチェック（chat_message.write・openidも合わせてチェックして問題ありません）</li>
                  <li><strong>友だち追加オプション：</strong>「On（Normal）」を選択</li>
                </ul>
              </li>
              <li>「追加」を押すと、「liff-」で始まるLIFF IDが発行されます。これをコピーします。</li>
              <li>
                （推奨）作成した「LINEログイン」チャネルの設定画面で「リンクされたLINE公式アカウント」に、ステップ2のMessaging APIチャネル（貴店の公式アカウント）を指定します。これを設定しておくと、お客様がこのページを開いた時に「友だち追加」も一緒に案内されるため、通知が届きやすくなります。
              </li>
              <li>Finemeダッシュボードの「LINE連携」の画面に戻り、「LIFF ID」欄に貼り付けて「保存して確認する」を押します。</li>
            </ol>
            <p className="muted" style={{ fontSize: 13, marginLeft: 18 }}>
              同じ「プロバイダー」内であれば、LINEログインチャネルとMessaging APIチャネルのユーザーIDは自動的に同じものになるため、この連携ページ経由の通知はそのままステップ2〜3で設定した貴店の公式LINEから届きます。ここまでの設定でつまずいた場合は、無理をせずメール（<a href="mailto:contact@fineme.me">contact@fineme.me</a>）にご連絡ください。Finemeサポートが代わりに設定いたします。
            </p>
          </div>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">5</span><strong>ちゃんと届くかテストする</strong></p>
            <p style={{ marginLeft: 18 }}>
              ステップ3の「保存して確認する」は、チャネルアクセストークンが有効かどうかを確認しているだけで、実際にお客様のスマホに通知が届くかまでは確認できていません。ご自身のスマホを使って、お客様と同じ手順を先に試すことができます。
            </p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li>ご自身のスマホで、貴店の公式LINEを友だち追加します。</li>
              <li>管理画面にログインした状態のブラウザで「顧客」＞「LINE連携」を開くと、「ちゃんと届くかテストする」という欄にリンク（<code className="lcg-code">fineme.me/l/【貴店のスラッグ】</code>）が表示されます。これを開きます。</li>
              <li>画面の案内に従い、Finemeへログインした上で連携を完了させます。「貴店名の公式LINEと連携しました」と表示されれば成功です。</li>
              <li>管理画面の「LINE連携」の画面に戻り、「テスト送信する」ボタンを押します。数秒以内に、ステップ①で友だち追加したご自身のLINEにテストメッセージが届けば、お客様への通知も問題なく届きます。</li>
            </ol>
            <p className="muted" style={{ fontSize: 13, marginLeft: 18 }}>
              テスト送信が失敗する場合は、画面に表示されるメッセージが原因を示しています（例：「まだ友だち追加していない」「まだ連携が完了していない」等）。案内に従ってやり直してください。
            </p>
          </div>

          <h2 style={{ fontSize: 18, margin: '8px 0' }}>ステップ2：お客様に連携してもらう</h2>
          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">6</span><strong>お客様用のQRコードを案内する</strong></p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li>管理画面の「顧客」＞「LINE連携」に、お客様用のQRコードとURLが表示されます。<a href="/provider/log-toolkit?kind=line">店頭用に印刷</a>もできます。</li>
              <li>お客様がスマホで読み取り、Finemeにログイン（はじめての方は登録）すると、お客様のLINEとFinemeアカウントが連携されます。</li>
              <li>連携したお客様は「顧客」＞「メンバー」の一覧に出て、「お店のLINE 済」と表示されます。</li>
            </ol>
            <p className="muted" style={{ fontSize: 13, marginLeft: 18 }}>「集客」＞「紹介QR」は、New Me Log（来店の記録帳）に登録してもらうための別のQRコードです。LINEの連携には、上のQRコードを使ってください。</p>
          </div>

          <h2 style={{ fontSize: 18, margin: '8px 0' }}>ステップ3：お客様情報を紐付ける</h2>
          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">7</span><strong>登録済みのお客様情報を、お客様のアカウントとまとめる</strong></p>
            <ol className="stack" style={{ gap: 6, marginLeft: 18 }}>
              <li>「顧客」＞「メンバー」で、「Fineme 未」のお客様を開きます（「同じ方かもしれません」と出ている行は、そこから進めます）。</li>
              <li>「Fineme会員と紐付ける」で会員を選びます。</li>
              <li>引き継がれる内容（カルテ・契約書・予約など）の件数を確かめ、「紐付ける」を押します。</li>
            </ol>
            <p className="muted" style={{ fontSize: 13, marginLeft: 18 }}>カルテ・姿勢分析・契約書・メモ・タグ・基本情報・お会計はそのまま引き継がれます。予約は、そのお客様のものを選んで引き継げます。会員側の回数券・月額プラン・入力済みの情報は上書きされません。紐付けは取り消せないため、ご本人かどうかを確かめてから行ってください。Finemeを使わないお客様は、紐付けなくてもカルテ・予約をそのまま使えます。</p>
          </div>

          <h2 style={{ fontSize: 18, margin: '8px 0' }}>任意の設定</h2>

          <div className="lcg-step">
            <p style={{ marginTop: 0 }}><span className="lcg-step-num">8</span><strong>（任意）予約前日の来店確認（ノーショー対策）を有効にする</strong></p>
            <p style={{ marginLeft: 18 }}>
              有効にすると、予約前日リマインドに「行きます」「予定が変わりそう」のボタンが付き、お客様がその場で回答できるようになります。設定はステップ3完了後、管理画面の「LINE連携」の画面に表示される専用のURLをコピーし、LINE Official Account Managerの「応答設定」の中にあるWebhook欄に貼り付けて有効化するだけです。
            </p>
          </div>
        </section>

        <section className="card stack" style={{ padding: 20, gap: 4 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>よくある質問</h2>
          <dl className="lcg-faq">
            <dt>「保存して確認する」を押すとエラーになります</dt>
            <dd>チャネルアクセストークンのコピーミス（前後に余分な空白が入っている等）が多い原因です。もう一度コピーし直してお試しください。改善しない場合はお問い合わせください。</dd>

            <dt>LIFFのページに「LINEログインチャネルを使用してください」と出てLIFFを作成できません</dt>
            <dd>正常です。2019年の仕様変更でMessaging APIチャネルには直接LIFFを追加できなくなりました。ステップ4の手順通り、同じプロバイダー内に新しく「LINEログイン」チャネルを作成し、そちらでLIFFアプリを作成してください。</dd>

            <dt>テスト送信を押すと「自分のLINEがまだ連携されていません」と出ます</dt>
            <dd>ステップ5の②③（連携ページ<code className="lcg-code">fineme.me/l/【スラッグ】</code>を開いて連携を完了させる）がまだ済んでいません。先にそちらを完了させてから、もう一度テスト送信をお試しください。</dd>

            <dt>テスト送信で「送信に失敗しました」と出ます</dt>
            <dd>多くは、ご自身のスマホで貴店の公式LINEをまだ友だち追加していないことが原因です（LINEの仕様上、友だち追加していない相手にはメッセージを送れません）。友だち追加してから再度お試しください。</dd>

            <dt>無料のLINE公式アカウントでも使えますか？</dt>
            <dd>使えます。プランに関わらずMessaging APIの有効化だけ行っていただければ設定可能です。</dd>

            <dt>設定が難しくて自分ではできません</dt>
            <dd>Finemeサポートが代わりに設定いたします。チャネルアクセストークンの発行までお手伝いできますので、お気軽にご連絡ください。</dd>

            <dt>連携をやめたい・別のLINEアカウントに変更したいです</dt>
            <dd>メール（<a href="mailto:contact@fineme.me">contact@fineme.me</a>）よりご連絡ください。</dd>
          </dl>
        </section>

        <section className="stack" style={{ gap: 4 }}>
          <h2 style={{ fontSize: 18, margin: '8px 0' }}>お問い合わせ</h2>
          <p>設定代行も承っております。お気軽にご連絡ください。</p>
          <p>
            メール：<a href="mailto:contact@fineme.me">contact@fineme.me</a>
          </p>
        </section>
      </div>
    </main>
  );
}
