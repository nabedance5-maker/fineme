'use client';
import { useMemo, useState } from 'react';

// 取扱説明書（2026-12-17 渡邉承認）：説明用資料（Fineme管理画面_説明資料_2026-12-17.pdf）の
// 1枚＝1カテゴリを、そのまま1セクションに転用したもの。本文の正本は説明資料と共通で、
// 資料を直したらここも直す（1セット運用）。既存チュートリアル＝最初にやること、
// この取扱説明書＝使い始めてから困ったときに引くもの、と役割を分ける。
// プラン外の機能もバッジ付きで見せる（アップセルの入口）。操作ボタンへのリンクは付けない。

const SECTIONS = [
  {
    id: 'manual-setup', kicker: '初期設定', title: '最初に決めるのは、この4つです', plan: null,
    keywords: '初期設定 予約の受け方 来店周期 休眠判定 機能設定 公開ページ 予約ウィジェット クチコミURL 公式LINE連携',
    steps: [
      ['予約の受け方を選ぶ', '①予約カレンダー（空き枠から即時予約）②予約リクエスト（希望日時を受けて店舗が返信）③LINE予約（お客様のLINEから受付）'],
      ['来店周期を決める', '休眠判定の周期を設定します（既定90日）。推奨来店周期を超えたお客様が分かるようになります。'],
      ['機能をONにする', '機能設定で、休眠顧客掘り起こし・カルテAI分析・AI健診アドバイスなどをONにします。'],
      ['公開の入口を用意', '店舗の公開ページと、自社サイト等へ埋め込む予約ウィジェットを用意します。'],
    ],
    notes: ['プランで追加される初期設定：GoogleクチコミURLの設定（B〜）／店舗自身の公式LINE連携（C）。公式LINEを連携しない場合は、Fineme公式LINEから送信されます。'],
  },
  {
    id: 'manual-home', kicker: 'ホーム', title: '朝、まず開くのは「今日の業務」です', plan: 'A〜 全プラン',
    keywords: 'ホーム 今日の業務 今日の予約 未対応リクエスト 今日の売上 概況 ページ閲覧数 問い合わせ 転換率',
    steps: [
      ['今日の予約', '本日の来店予定を一覧で確認します。'],
      ['未対応リクエスト', '返信が必要な予約リクエストを確認します。'],
      ['今日の売上', 'その日の売上をその場で把握します。'],
    ],
    notes: ['概況（ページ閲覧数・問い合わせ・予約確定・転換率・来店完了）も同じ画面で見えます。'],
  },
  {
    id: 'manual-reservations', kicker: '予約', title: '予約は、受けてから来店まで自動でつながります', plan: 'A〜 全プラン',
    keywords: '予約 カレンダー リクエスト LINE予約 自動お知らせ 前日 当日 来店済み 変更 キャンセル 担当割当 出欠確認',
    steps: [
      ['受付', 'カレンダー／リクエスト／LINEの3つの受け方から、お店に合うものを選びます。'],
      ['確認・調整', '予約一覧・詳細で、変更・キャンセル・担当割当・メモ・来店履歴を確認します。'],
      ['自動お知らせ', '予約確定後、前日・当日にLINE・メールで自動でお知らせが届きます。'],
      ['来店済みにする', '来店したら「来店済み」に。履歴がカルテに積み上がります。'],
    ],
    notes: [
      '予約カレンダーは月表示で、10分／30分単位で枠を作れます。',
      '出欠確認（B〜）：イベントを作り、お客様のLINEに出欠確認を送って回答を集められます。',
    ],
  },
  {
    id: 'manual-customers', kicker: '顧客管理', title: '「来ていないお客様」が、一覧で見えます', plan: 'A〜 全プラン',
    keywords: '顧客管理 メンバー一覧 休眠 来店サイクル超過 声かけ 絞り込み 並び替え 最終来店日 誕生月',
    steps: [
      ['絞り込む', '休眠・来店サイクル超過・1ヶ月以内の来店なし・有効回数券あり・今月誕生月・会員プラン入会中などで、声をかける相手を一覧にします。'],
      ['並び替える', '最終来店日・来店回数で並び替え、優先順位を付けます。'],
      ['声をかける', '一覧・カルテから個別に「声かけメッセージ」を送ります。'],
    ],
    notes: [],
  },
  {
    id: 'manual-karte', kicker: 'カルテ', title: 'カルテを開くと、次の一言まで見えます', plan: 'A〜 全プラン',
    keywords: 'カルテ 来店履歴 施術記録 固定メモ 接客の引き出し AIに傾向を聞く 次回予約率 2回目来店率',
    steps: [
      ['カルテに残るもの', '来店履歴・施術記録・固定メモ・担当割当が残ります。'],
      ['接客の引き出し', '前回の記録・今日聞くこと・会計時の次回予約の一言が表示されます。'],
      ['AIに傾向を聞く', 'カルテAI分析で、これまでの流れをAIがまとめて確認できます。'],
    ],
    notes: ['次回予約率・2回目来店率の集計も見られます。'],
  },
  {
    id: 'manual-messages', kicker: '声かけ・配信', title: '声かけは、個別にも一斉にも', plan: 'A〜 全プラン',
    keywords: '配信 一斉配信 声かけ LINE メール セグメント 日時指定 お知らせ掲示 アンケート 公式LINE連携',
    steps: [
      ['宛先を選ぶ', '全員／LINE連携中／会員プラン入会中／有効回数券あり／30日以内来店／来店目安を過ぎている／休眠／今月誕生月など。'],
      ['送り方を選ぶ', 'LINE／メール、即時か日時指定か。LINE優先（届かなければメール）も選べます。'],
      ['送る', '一斉配信、またはメンバー一覧・カルテからの個別声かけで送ります。'],
    ],
    notes: [
      'お知らせ掲示：マイページに表示し、既読数が分かります。',
      'アンケート：回答リンクを配信・LINE・店頭QRで配布できます。',
      '店舗自身の公式LINE連携はプレミアムC。未連携時はFineme公式LINEから送信されます。',
    ],
  },
  {
    id: 'manual-tickets', kicker: '回数券・会員', title: '回数券と月額プランは、発行から消化まで', plan: 'B〜 スタンダード',
    keywords: '回数券 チケット 月額プラン 入会手続き オンライン入会 自動課金 ロッカー 月会費',
    steps: [
      ['チケット・回数券（B〜）', 'チケットと回数券を作り、発行と消化を管理します。'],
      ['月額プラン・入会手続き（B〜）', '月額プランを作り、入会と退会を管理。オンライン入会を承認すると、毎月自動でカード課金されます。'],
      ['ロッカー管理（C）', '配置図・空き／契約中を管理。月額はカード自動請求です。'],
    ],
    notes: ['月会費の支払い状況も管理画面で確認できます（B〜）。'],
  },
  {
    id: 'manual-sales', kicker: '売上・会計', title: '売上は、切り口を変えて見られます', plan: 'A〜／C',
    keywords: '売上管理 メニュー別 スタッフ別 支払い方法別 CSV 請求 Stripe レポート POS 在庫 レジ締め',
    steps: [
      ['売上管理（A〜）', 'メニュー別・スタッフ別・支払い方法別で見られ、CSV出力もできます。'],
      ['請求・レポート（A〜）', 'Stripe入金。会員にはLINEでも請求が届きます。入会・退会・会員数・予約・来店・キャンセル・売上・回数券販売の推移も見られます。'],
      ['POS・在庫（C）', 'レジ会計・会計履歴・商品／在庫・レジ締めに対応します。'],
    ],
    notes: [],
  },
  {
    id: 'manual-acquisition', kicker: '集客・クチコミ', title: '来てくれた方から、次のお客様へ', plan: 'B〜 スタンダード',
    keywords: '友達紹介 紹介リンク 紹介QR クチコミ Googleクチコミ エリア需要 LTV CAC 体験 入会',
    steps: [
      ['友達紹介', '紹介リンクを発行し、紹介経由の予約・来店を自動で記録。双方へLINE通知が届きます。紹介QRも使えます。'],
      ['クチコミ依頼', 'GoogleクチコミURLを設定すると、来店1〜2日後に自動で依頼メッセージが送られます。'],
      ['計測', 'エリア需要、LTV/CAC、体験→入会の計測で、集客の効き目が見えます。'],
    ],
    notes: ['クチコミ依頼の自動化は、機能設定でONにできます。'],
  },
  {
    id: 'manual-attendance', kicker: '勤怠・運営', title: 'スタッフまわりも、同じ画面で', plan: 'B〜／C',
    keywords: 'シフト管理 打刻 勤怠記録 有給 部屋 設備 チェックイン 操作ログ',
    steps: [
      ['シフト管理（B〜）', 'スタッフがスマホから希望を提出し、店舗側で確認・自動作成します。'],
      ['打刻・勤怠記録（B〜）', '月別記録、CSV出力、有給管理ができます。'],
      ['部屋・設備／チェックイン（B〜）', '部屋・設備の管理と、来店時のチェックインに対応します。'],
      ['操作ログ（C）', '管理画面の操作履歴を確認できます。'],
    ],
    notes: [],
  },
  {
    id: 'manual-consultant', kicker: 'AIコンサル', title: 'AI専属コンサルが、次の一手を出します', plan: 'A〜 全プラン',
    keywords: 'AI専属コンサル 目標 指標 週次評価 タスク AIに相談する 休眠顧客掘り起こし AI健診アドバイス',
    steps: [
      ['目標と指標を決める', '例：同日次回予約取得率。お店の目標と、追う指標を決めます。'],
      ['週次評価を受ける', '指標の動きを週次で評価し、良し悪しが見えます。'],
      ['タスクをこなす', '今日・今週・今月のタスクが出てきます。やることが迷子になりません。'],
      ['相談する', '「AIに相談する」チャットで、その場で相談できます。'],
    ],
    notes: ['休眠顧客掘り起こし・カルテAI分析・AI健診アドバイス・クチコミ依頼自動化は、機能設定でONにできます。'],
  },
  {
    id: 'manual-daily', kicker: '1日の流れ', title: '使い方は、この繰り返しです', plan: null,
    keywords: '1日の流れ 朝 今日の業務 接客前 カルテ 帰り際 次回予約 週1回 声かけ 評価',
    steps: [
      ['朝：今日の業務', '今日の予約・未対応リクエスト・今日の売上を確認します。'],
      ['接客前：カルテ', '接客の引き出しで、前回の記録と今日聞くことを確認します。'],
      ['帰り際：次回予約', '濃い会話の流れで、そのまま次回の予約を取ります。'],
      ['週1回：声かけと評価', '来ていない方へ声をかけ、AIコンサルの週次評価とタスクを見ます。'],
    ],
    notes: ['事務はこの1か所に集まります。浮いた時間を、お客様と向き合う時間へ。'],
  },
];

const NAVY = '#16283f';
const GOLD = '#b08a4f';
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif';

function planBadge(plan) {
  if (!plan) return null;
  const gold = plan.startsWith('B') || plan.startsWith('C');
  return (
    <span style={{
      display: 'inline-block', padding: '2px 12px', borderRadius: '99px', fontSize: '11.5px',
      fontWeight: 700, color: '#fff', background: gold ? GOLD : NAVY, whiteSpace: 'nowrap',
    }}>{plan}</span>
  );
}

export default function ManualGuide() {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const visible = useMemo(() => {
    if (!q) return SECTIONS;
    return SECTIONS.filter(s =>
      (s.kicker + ' ' + s.title + ' ' + s.keywords + ' ' +
        s.steps.map(st => st.join(' ')).join(' ') + ' ' + s.notes.join(' ')).includes(q));
  }, [q]);

  const jump = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="card" id="manual-guide" style={{ padding: '24px', marginBottom: '16px' }}>
      <h2 style={{ margin: '0 0 6px', fontSize: '18px', fontFamily: SERIF, color: NAVY }}>取扱説明書</h2>
      <p className="muted" style={{ fontSize: '13px', margin: '0 0 4px', lineHeight: '1.7' }}>
        使い始めてから困ったときに引くための説明書です。最初の設定は上の初期設定ガイドとチュートリアルをご覧ください。
      </p>
      <p className="muted" style={{ fontSize: '12.5px', margin: '0 0 14px', lineHeight: '1.7' }}>
        バッジは使えるプランです。Aライト ¥5,000／Bスタンダード ¥7,000／Cプレミアム ¥10,000（各月額）。
      </p>

      {/* キーワード検索（引くための主導線） */}
      <div style={{ marginBottom: '14px' }}>
        <input
          type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="言葉で探す（例：休眠、回数券、クチコミ）"
          aria-label="取扱説明書を言葉で探す"
          style={{
            width: '100%', boxSizing: 'border-box', padding: '10px 14px', fontSize: '14px',
            border: '1px solid rgba(22,40,63,0.25)', borderRadius: '10px', font: 'inherit',
          }}
        />
      </div>

      {/* 目次（全体像） */}
      {!q && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '8px', marginBottom: '20px' }}>
          {SECTIONS.map(s => (
            <button key={s.id} type="button" onClick={() => jump(s.id)}
              style={{
                textAlign: 'left', background: '#fbf9f5', border: '1px solid rgba(22,40,63,0.14)',
                borderRadius: '10px', padding: '10px 12px', cursor: 'pointer', font: 'inherit',
              }}>
              <span style={{ display: 'block', fontWeight: 700, fontSize: '13.5px', color: NAVY, fontFamily: SERIF }}>{s.kicker}</span>
              <span className="muted" style={{ display: 'block', fontSize: '12px', lineHeight: '1.6', marginTop: '2px' }}>{s.title}</span>
            </button>
          ))}
        </div>
      )}

      {visible.length === 0 && (
        <p className="muted" style={{ fontSize: '13px', lineHeight: '1.7' }}>
          「{q}」に合う項目が見つかりませんでした。言葉を短くするか、上の「やりたいことから探す」もお試しください。
        </p>
      )}

      {visible.map(s => (
        <section key={s.id} id={s.id} style={{ marginBottom: '22px', scrollMarginTop: '80px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: GOLD, letterSpacing: '0.08em' }}>{s.kicker}</span>
            {planBadge(s.plan)}
          </div>
          <h3 style={{ margin: '0 0 10px', fontSize: '16px', fontFamily: SERIF, color: NAVY }}>{s.title}</h3>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px' }}>
            {s.steps.map(([t, b], i) => (
              <li key={t} style={{
                display: 'flex', gap: '10px', background: '#fff',
                border: '1px solid rgba(22,40,63,0.12)', borderRadius: '10px', padding: '10px 12px',
              }}>
                <span style={{
                  flex: '0 0 auto', width: '22px', height: '22px', borderRadius: '50%', background: NAVY,
                  color: '#fff', fontSize: '12.5px', fontWeight: 700, display: 'flex',
                  alignItems: 'center', justifyContent: 'center', marginTop: '1px',
                }}>{i + 1}</span>
                <span style={{ fontSize: '13px', lineHeight: '1.7' }}>
                  <b>{t}</b>　<span className="muted">{b}</span>
                </span>
              </li>
            ))}
          </ol>
          {s.notes.map(n => (
            <p key={n} className="muted" style={{ fontSize: '12.5px', lineHeight: '1.7', margin: '8px 0 0' }}>{n}</p>
          ))}
        </section>
      ))}
    </div>
  );
}
