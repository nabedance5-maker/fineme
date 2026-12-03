import '../provider/join/join.css';
import './ai.css';

// AI導入支援（提供者：渡邉英雄）の申込獲得LP。Fineme 本体とは別のサービス。
// 文面の正本は 渡邉支給の「AI導入パッケージ LP文面（2026-12-02）」。見出し・価格・条件・実績の数字を変えない／足さない。
// 見た目は店舗向けLP（/provider/join）と同じ墨色・真鍮色・羊皮紙の体系（.pj）を使う。

const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSdvG2eQAFWu_92QX1Egyv4ae0fb7UsqN-NAHoVmoE2qYphD-A/viewform';
const PAGE_URL = 'https://www.fineme.me/ai-support';
const TITLE = '店舗・中小企業のための、AI導入支援｜渡邉英雄';
const DESCRIPTION = '「手間のかかる繰り返し業務」を棚卸しして、どこにAIを入れると何時間浮くのかを数字で示し、実際に回る仕組みまで作ります。オンラインで全国対応です。';

export const metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: PAGE_URL },
  robots: { index: true, follow: true },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, locale: 'ja_JP', type: 'website' },
  twitter: { card: 'summary', title: TITLE, description: DESCRIPTION },
};

const ACHIEVEMENTS = [
  { icon: 'mail', t: '営業メール', d: '1日50通の送信・管理をAIエージェントが担当' },
  { icon: 'post', t: 'SNS運用', d: '複数アカウントの投稿制作・運用をAIエージェントと分担' },
  { icon: 'chat', t: '問い合わせ・DM対応', d: '下書き作成から記録までをAIエージェントが支援' },
];

const STEPS = [
  ['申込', 'このページのフォームからお申し込みください。2営業日以内にメールでご連絡します。'],
  ['ヒアリング', 'オンラインで、現在の業務の流れと「手間がかかっていること」を伺います。'],
  ['レポート／構築', '診断の場合はAI活用レポートを、パッケージの場合は自動化の仕組みを構築します。'],
  ['納品', '成果物と使い方の説明をお渡しします。'],
  ['伴走（任意）', 'ご希望の場合は、月額伴走で運用と改善を続けます。'],
];

const FIT = [
  '問い合わせ対応、SNS投稿、集計などの「繰り返しの手間」を減らしたい方',
  'AIに興味はあるが、自社・自店の業務にどう使えるかが見えていない方',
  '大手コンサルティング会社に頼むほどではないが、専門家に一度見てほしい方',
  '小規模専門店（美容室・ジム・サロン等）や中小企業の経営者・責任者の方',
];

const UNFIT = [
  '売上や集客の成果を保証してほしい方（成果の保証はいたしません）',
  '大規模な基幹システムの開発・刷新をお考えの方（対応範囲外です）',
  'AIを入れれば何もしなくてよくなるとお考えの方（仕組みの運用には、現場での確認作業が残ります）',
];

const FAQ = [
  ['パソコンやAIに詳しくなくても大丈夫ですか？', '大丈夫です。ヒアリングでは専門用語を使わず、現在の業務の流れをそのまま伺います。納品時には使い方を文書と口頭でご説明します。'],
  ['診断だけの申込もできますか？', 'できます。診断レポートをもとに、ご自身で進めていただいても構いません。パッケージや伴走への申込は任意です。'],
  ['どんな業務が自動化できますか？', '「決まった形の繰り返し」が多い業務ほど向いています。問い合わせ・DM対応の下書き、SNS投稿づくり、口コミ返信の下書き、売上・予約の集計、定型文書の作成などです。向いていない業務は、ヒアリングの段階で正直にお伝えします。'],
  ['費用はなぜ幅があるのですか？', '業務の数や複雑さによって作業量が変わるためです。診断の場合はヒアリング後に、パッケージの場合は対象業務を決めた段階で、着手前に確定金額をお伝えします。'],
  ['対応エリアは？', 'オンラインで全国対応です。ヒアリング・定例はすべてオンラインで行います。'],
  ['契約や支払いの流れは？', '内容と金額をご確認いただいたうえで、着手前にご案内します。診断はレポート納品までの一括、パッケージ・伴走は契約時に取り決めます。'],
];

const FAQ_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
};

const ICONS = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  post: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  chat: <path d="M4 5h16v11H11l-5 4v-4H4z" />,
  check: <path d="m5 12 5 5 9-10" />,
  minus: <path d="M6 12h12" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
};

function Icon({ name }) {
  return (
    <svg className="ai-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function Cta() {
  return (
    <a className="pj-btn pj-btn-gold ai-cta" href={FORM_URL} target="_blank" rel="noopener noreferrer">
      AI活用診断に申し込む<Icon name="arrow" />
    </a>
  );
}

export default function AiSupportPage() {
  return (
    <main className="pj ai">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_LD) }} />

      {/* ① ファーストビュー */}
      <section className="ai-hero">
        <div className="pj-container">
          <h1 className="ai-h1">「AIを入れたい。でも、何から始めればいいか分からない」店舗・中小企業のための、AI導入支援。</h1>
          <Cta />
          <div className="ai-body">
            <p>日々の業務の中で、いちばん手間がかかっている仕事はどれですか。</p>
            <p>問い合わせへの返信、SNSの投稿づくり、口コミへの返信、売上や予約の集計——。<br />その「手間のかかる繰り返し業務」を棚卸しして、どこにAIを入れると何時間浮くのかを数字で示し、実際に回る仕組みまで作ります。</p>
            <p>語るだけのコンサルティングではなく、自分の事業でAIを回している人間が、あなたの事業にも同じ仕組みを入れます。</p>
          </div>
        </div>
      </section>

      {/* ② 提供者について・実績 */}
      <section className="ai-sec ai-paper">
        <div className="pj-container">
          <p className="ai-label">提供者について・実績</p>
          <h2 className="ai-h2">自分の事業で、AIを回しています</h2>
          <div className="ai-body">
            <p>提供者：渡邉英雄（AI導入支援／AI活用コンサルタント）</p>
            <p>私は、店舗向けSaaS「Fineme（ファインミ）」を、AIコーディング支援ツール「Claude Code」を使って自ら構築し、運用している事業者です。</p>
            <p>さらに、自社事業の運営そのものをAIエージェントに任せています。</p>
          </div>
          <ul className="ai-proof">
            {ACHIEVEMENTS.map((x) => (
              <li key={x.t}><Icon name={x.icon} /><div><b>{x.t}</b><p>{x.d}</p></div></li>
            ))}
          </ul>
          <div className="ai-body">
            <p>つまり、ご提案する内容は「理論」ではなく、私自身が毎日使っている運用の型です。<br />あなたの業務に合わせて、その型を入れていきます。</p>
            <p className="ai-note">※ Finemeは自社事業の実績として紹介するもので、このページでご案内するAI導入支援とは別のサービスです。</p>
          </div>
        </div>
      </section>

      {/* ③ メニュー */}
      <section className="ai-sec">
        <div className="pj-container">
          <h2 className="ai-h2">メニュー（3つ）</h2>

          <div className="ai-menu">
            <div className="ai-menu-head">
              <h3>1. AI活用診断（入口）</h3>
              <p className="ai-price"><span>¥30,000〜50,000</span>（税別）</p>
            </div>
            <div className="ai-menu-body">
              <ul className="ai-dots">
                <li>業務の棚卸しヒアリング（30分 × 2回、オンライン）</li>
                <li>
                  AI活用レポートをお渡しします
                  <ul>
                    <li>いま手間がかかっている業務の一覧</li>
                    <li>どこにAIを入れると、何時間くらい浮くかの試算</li>
                    <li>優先順位と、具体的な進め方</li>
                  </ul>
                </li>
                <li>納期：ヒアリング完了から1週間</li>
              </ul>
              <p>「まず何ができるかを知りたい」という方向けの、最初の一歩です。</p>
            </div>
          </div>

          <div className="ai-menu">
            <div className="ai-menu-head">
              <h3>2. 業務自動化パッケージ（主力）</h3>
              <p className="ai-price"><span>¥150,000〜300,000</span>（税別）／1業務あたり</p>
            </div>
            <div className="ai-menu-body">
              <p>診断で見えた業務の中から1つを選び、AIで回る仕組みを構築して納品します。</p>
              <p>対象業務の例：</p>
              <ul className="ai-dots">
                <li>問い合わせ・DM対応の下書き自動生成</li>
                <li>SNS投稿の半自動化（下書き＋画像案まで）</li>
                <li>口コミ・レビュー返信の下書き生成</li>
                <li>売上・予約データの自動集計レポート</li>
                <li>定型メール・見積書の自動作成</li>
              </ul>
              <p>納期：2〜4週間（業務の内容により変動します）</p>
              <p>納品時は「何が、どう回るようになったか」を文書でお渡しし、使い方もご説明します。</p>
            </div>
          </div>

          <div className="ai-menu">
            <div className="ai-menu-head">
              <h3>3. 月額伴走</h3>
              <p className="ai-price"><span>¥30,000〜50,000</span>（税別）／月・最低3か月</p>
            </div>
            <div className="ai-menu-body">
              <ul className="ai-dots">
                <li>月1回のオンライン定例（振り返りと次の改善）</li>
                <li>チャットでの相談</li>
                <li>小さな改善の実行（設定変更・文面の調整など）</li>
              </ul>
              <p>仕組みは、入れて終わりではありません。<br />現場で使いながら直していく期間を、隣で支えます。</p>
            </div>
          </div>
        </div>
      </section>

      {/* ④ 進め方 */}
      <section className="ai-sec ai-paper">
        <div className="pj-container">
          <h2 className="ai-h2">進め方</h2>
          <ol className="ai-steps">
            {STEPS.map(([t, d], i) => (
              <li key={t}><span className="ai-step-n" aria-hidden="true">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>
            ))}
          </ol>
        </div>
      </section>

      {/* ⑤ 向いている人・向いていない人 */}
      <section className="ai-sec">
        <div className="pj-container">
          <h2 className="ai-h2">向いている人・向いていない人</h2>
          <div className="ai-fit">
            <div>
              <h3>向いている人</h3>
              <ul>{FIT.map((x) => <li key={x}><Icon name="check" /><p>{x}</p></li>)}</ul>
            </div>
            <div className="ai-unfit">
              <h3>向いていない人</h3>
              <ul>{UNFIT.map((x) => <li key={x}><Icon name="minus" /><p>{x}</p></li>)}</ul>
            </div>
          </div>
        </div>
      </section>

      {/* ⑥ FAQ */}
      <section className="ai-sec ai-paper">
        <div className="pj-container">
          <h2 className="ai-h2">FAQ</h2>
          <dl className="ai-faq">
            {FAQ.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
          </dl>
        </div>
      </section>

      {/* ⑦ 申込CTA */}
      <section className="ai-sec ai-final">
        <div className="pj-container">
          <h2 className="ai-h2">まずは、あなたの業務の「手間」を見える化するところから。</h2>
          <p className="ai-final-lead">AI活用診断（¥30,000〜50,000・税別）のお申し込みはこちら。</p>
          <Cta />
          <p className="ai-note">お申し込み後、2営業日以内にメールでご連絡します。</p>
          <ul className="ai-provider">
            <li>提供者：渡邉英雄（AI導入支援／AI活用コンサルタント）</li>
            <li>本ページのAI導入支援は、店舗向けSaaS「Fineme」とは別のサービスです</li>
          </ul>
        </div>
      </section>
    </main>
  );
}
