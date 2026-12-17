import BelleHomeClient from './BelleHomeClient';

export const metadata = {
  title: { absolute: 'Fineme Belle｜女性向け外見磨きタイプ診断・垢抜けロードマップ' },
  description: 'Me Scan（外見磨きタイプ診断）で眉・ヘア・服・肌など8軸から、あなただけの最初の一手が分かります。Fineme Mirror（写真AI外見診断）も使えます。',
  alternates: { canonical: 'https://www.fineme.me/belle' },
};

export default function Page() {
  return <BelleHomeClient />;
}
