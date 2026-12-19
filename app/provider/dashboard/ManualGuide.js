'use client';
import { useMemo, useState } from 'react';

// 取扱説明書（2026-12-17 渡邉承認）：説明用資料（Fineme管理画面_説明資料_2026-12-17.pdf）の
// 1枚＝1カテゴリを、そのまま1セクションに転用したもの。本文の正本は実画面スクショで
// 検証・修正済みの説明資料（.src/make_pdf.py）と共通で、
// 資料を直したらここも直す（1セット運用）。既存チュートリアル＝最初にやること、
// この取扱説明書＝使い始めてから困ったときに引くもの、と役割を分ける。
// プラン外の機能もバッジ付きで見せる（アップセルの入口）。操作ボタンへのリンクは付けない。

const SECTIONS = [
  {
    id: 'manual-setup', kicker: '初期設定', title: '初期設定は、全10項目を上から順に', plan: null,
    keywords: '初期設定 写真 キャッチコピー 住所 メニュー 営業時間 定休日 予約の受け方 公開ページ お客様の情報 回数券 カード決済 LINE連携 あとで',
    steps: [
      ['お店の基本を入れる', '写真とキャッチコピー、住所、メニューと所要時間、営業時間と定休日を入れます。'],
      ['予約の受け方を決める', '予約の受け方を決め、公開ページを確かめて公開します。ここまでが公開に必要な6項目です。'],
      ['お客様の情報を移す', '今のお客様の情報を移すと、その日から予約・顧客管理を使い始められます。'],
      ['公開後の4つ', '回数券・コースの種類、カード決済の受け取り、お店のLINE連携などは公開後で大丈夫です。'],
    ],
    notes: ['保存すると自動で「済」になります。やらない手順は「あとで」で飛ばせるので、上から順に進めてください。'],
  },
  {
    id: 'manual-home', kicker: 'ホーム', title: '朝、まず開くのは「今日の業務」です', plan: 'A〜 全プラン',
    keywords: 'ホーム 今日の業務 今日の予約 未対応リクエスト 今日のチェックイン QRチェックイン 本日の確定売上 売上管理',
    steps: [
      ['今日の予約', '本日の来店予定を一覧で確認します。'],
      ['未対応リクエスト', '返信が必要な予約リクエストが分かります。'],
      ['今日のチェックイン', '今日のQRチェックインの状況が分かります。'],
      ['今日の売上', '下の方に「本日の確定売上」が出ます。売上管理もここから開けます。'],
    ],
    notes: ['予約・未対応・チェックイン・売上が縦に並ぶので、朝はこの画面を上から見るだけで済みます。'],
  },
  {
    id: 'manual-reservations', kicker: '予約', title: '予約は、受けてから来店まで自動でつながります', plan: 'A〜 全プラン',
    keywords: '予約 カレンダー 週表示 予約一覧 スタッフ 部屋 定休日 自動お知らせ 前日 当日 来店済み 出欠確認',
    steps: [
      ['受付', 'カレンダーは週表示（前週・次週で移動）。空いているマスをクリックすると、その日時で予約を追加できます。'],
      ['確認・調整', '「予約一覧」から一覧を開き、スタッフ×部屋／スタッフ別／部屋別でも見られます。定休日も表示されます。'],
      ['自動お知らせ', '予約確定後、前日・当日にLINE・メールで自動でお知らせが届きます。'],
      ['来店済みにする', '来店したら「来店済み」に。履歴がカルテに積み上がります。出欠確認はB〜。'],
    ],
    notes: ['前日・当日の自動お知らせが、無断キャンセルを減らす一番の仕掛けです。手作業の連絡は不要です。'],
  },
  {
    id: 'manual-customers', kicker: '顧客管理', title: '「来ていないお客様」が、一覧で見えます', plan: 'A〜 全プラン',
    keywords: '顧客管理 メンバー一覧 絞り込み 状態 来店回数 最終来店 次回予約 チケット 会員プラン 誕生月 固定メモ 並び替え 条件保存 カルテ',
    steps: [
      ['絞り込む', '状態・来店回数・最終来店・次回予約・チケット・会員プラン（月額）・誕生月・固定メモで相手を絞ります。条件は保存もできます。'],
      ['並び替える', '「並び替え」欄で順番を変え、優先順位を付けます。'],
      ['カルテを開く', '一覧の行を押すと、そのお客様のカルテが開きます。'],
    ],
    notes: ['名簿を眺めるのではなく、「誰に声をかけるか」が一覧で出てくるのがFinemeの中心です。'],
  },
  {
    id: 'manual-karte', kicker: 'カルテ', title: 'カルテを開くと、お客様の現在地が見えます', plan: 'A〜 全プラン',
    keywords: 'カルテ 基本情報 メンバータイプ タグ カード登録 お知らせの受け取り 会員番号 チケット 回数券 予約 LINE連携 月額プラン 入会',
    steps: [
      ['カルテに残るもの', '基本情報・メンバータイプ／タグ・カード登録・お知らせの受け取りが残ります。会員番号とFineme登録の有無も、カルテの頭で分かります。'],
      ['カルテの下の方で分かること', 'チケット・回数券の件数、予約（今後・過去）の件数、LINE連携のステップ3「Fineme会員と紐付ける」が分かります。'],
      ['月額プランへの入会', '月額プランへの入会も、カルテのこの場で進められます。'],
    ],
    notes: [],
  },
  {
    id: 'manual-messages', kicker: '声かけ・配信', title: '声かけは、個別にも一斉にも', plan: 'A〜 全プラン',
    keywords: '配信 一斉配信 声かけ LINE メール 送る相手 名前 電話番号 日時指定 履歴 開封 クリック 配信停止',
    steps: [
      ['宛先を選ぶ', '「送る相手」の欄で宛先を選び、名前・電話番号でさらに絞り込むこともできます。'],
      ['送り方を選ぶ', 'LINE／メール、即時か日時指定か。LINE優先（届かなければメール）も選べます。'],
      ['送る', '一斉配信、またはメンバー一覧・カルテからの個別声かけで送ります。'],
    ],
    notes: [
      '配信のあと、届いた人数・メールを開いた人数・リンクを押した人数が履歴に出ます。',
      'メールには配信停止のリンクが自動で付き、停止した方には送りません。',
      'LINE・メールの宛先が無いお客様には送れないため、その人数も画面に出ます。',
      '送る前に「送る相手」の人数と、LINE／メールどちらで届くかが画面に出るので、確認してから送れます。',
    ],
  },
  {
    id: 'manual-tickets', kicker: '回数券・会員', title: '回数券・月額プランは「作る→売る→付ける」', plan: 'B〜 スタンダード',
    keywords: '回数券 月額プラン 作る 売る 付ける レジ 支払いリンク お店のページ 購入を記録 カルテ 入会手続き 会員プラン 入会金 オプション',
    steps: [
      ['1. 作る', '「回数券を作る」「月額プランを作る」で、何回分をいくらで売るか・毎月いくらかを決めます。'],
      ['2. 売る', 'レジで売る、支払いリンクを送る、お店のページで売る設定、から選べます。'],
      ['3. 付ける', '購入を記録する、お客様のカルテから付ける、入会手続き（月額）でお客様に付けます。'],
      ['会員プランの一覧', 'プランごとに料金・入会金・オプション・毎月付けるチケットを決め、一覧で編集できます。'],
    ],
    notes: ['画面の上部に「作る→売る→付ける」の順番が常に出るので、迷ったらそこに戻ってください。'],
  },
  {
    id: 'manual-sales', kicker: '売上・会計', title: '売上は、切り口を変えて見られます', plan: 'A〜 全プラン',
    keywords: '売上管理 メニュー別 スタッフ別 支払い方法別 CSV 今月 先月 来店確認 手動追加 合計 CSVエクスポート',
    steps: [
      ['売上管理の切り口', 'メニュー別・スタッフ別・支払い方法別で見られ、CSV出力もできます。'],
      ['今月・先月で見る', '「今月」「先月」で、来店確認・手動追加・合計の売上が出ます。'],
      ['手動で売上を追加', 'Fineme経由でない売上も、日付・金額などで直接記録できます。'],
      ['CSVエクスポート', '売上データをCSVで書き出せます。'],
    ],
    notes: ['売上を「なんとなく」ではなく、メニュー・スタッフ・支払い方法で分けて見られるのが運営の土台です。'],
  },
  {
    id: 'manual-acquisition', kicker: '集客・クチコミ', title: '来てくれた方から、次のお客様へ', plan: 'B〜 スタンダード',
    keywords: '体験 入会 会員プラン 回数券 クチコミ クチコミ依頼 GoogleクチコミURL 来店済み 自動送信 まだ入会していない 声かけ',
    steps: [
      ['体験→入会を追う', '体験に来たお客様が、その後に会員プランへ入会したか・回数券を買ったかを追います。'],
      ['クチコミ依頼の自動化', 'GoogleクチコミURLを設定すると、予約が「来店済み」になった1〜2日後に依頼メッセージを自動送信します。'],
      ['まだ入会していない方へ', '「まだ入会していない」お客様は、顧客情報から声かけできます。未設定の場合はクチコミ依頼は動作しません。'],
    ],
    notes: ['クチコミ依頼はURLを設定するだけです。お願いするタイミングは仕組みに任せられます。'],
  },
  {
    id: 'manual-attendance', kicker: '勤怠・運営', title: 'スタッフまわりも、同じ画面で', plan: 'B〜 スタンダード',
    keywords: 'シフト シフトカレンダー 表 カレンダー 勤務時間 希望 確定シフト 出勤予定 シフト自動作成 出勤希望 休み希望 有給',
    steps: [
      ['シフトカレンダー（B〜）', 'スタッフごとの勤務時間を「表」と「カレンダー」で一覧確認できます。マスをタップすると希望と確定シフトを確認・編集できます。'],
      ['出勤予定と確定', '日ごとの出勤予定の人数と、確定しているかどうかが分かります。'],
      ['シフト自動作成', '「12月のシフトを、ボタン1つで作ります」の自動作成が使えます。'],
      ['希望と有給の見分け', '下段はスタッフの希望（出勤希望・休み希望）、有給は承認済みの有給として表示されます。'],
    ],
    notes: [],
  },
  {
    id: 'manual-consultant', kicker: 'AIコンサル', title: 'AI専属コンサルが、次の一手を出します', plan: 'A〜 全プラン',
    keywords: 'AI専属コンサル お店のゴール 公式サイト SNS URL 強み 雰囲気 ゴール書き直す 考え直してもらう 今日やること リピート',
    steps: [
      ['お店のゴールを書く', 'お店がどうなりたいかを、自分の言葉で書きます。'],
      ['お店のことをAIに教える', '公式サイトやSNSなどのURLを入れると、AIが読んで強みや雰囲気を学びます。'],
      ['考え直してもらう', '「ゴール書き直す」「今の状況で考え直してもらう」が使えます。'],
      ['今日やること', '右下の「AIコンサル 今日やること」から、その日のやることが分かります。'],
    ],
    notes: [
      'リピートしてくれるお客様を増やすことと、毎日の動きまで一緒に考えることがAIコンサルの役割です。',
      'InstagramやXは、雰囲気くらいしか読めないことがあります。',
      '最初にゴールを自分の言葉で書くのが肝心です。数字の目標でなくて大丈夫です。',
    ],
  },
  {
    id: 'manual-daily', kicker: '1日の流れ', title: '使い方は、この繰り返しです', plan: null,
    keywords: '1日の流れ 朝 今日の業務 今日の予約 未対応 チェックイン 接客前 カルテ 基本情報 帰り際 次回予約 週1回 声かけ 今日やること',
    steps: [
      ['朝：今日の業務', '今日の予約・未対応の予約リクエスト・今日のチェックインを確認します。'],
      ['接客前：カルテ', 'カルテで基本情報や予約の件数を確認します。'],
      ['帰り際：次回予約', '濃い会話の流れで、そのまま次回の予約を取ります。'],
      ['週1回：声かけと今日やること', '来ていない方へ声をかけ、「AIコンサル 今日やること」を見ます。'],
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
