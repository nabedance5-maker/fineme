import MirrorClient from './MirrorClient';

export const metadata = {
  title: { absolute: 'Fineme Mirror（写真AI外見診断）｜写真1枚で清潔感・垢抜けを分析' },
  description: '写真を1枚アップロードするだけ。AIが眉・肌・ヘア・表情・姿勢・体型・服装を分析し、清潔感と垢抜けの改善点を具体的にフィードバックします。',
  alternates: { canonical: 'https://www.fineme.me/mirror' },
};

export default function Page() {
  return <MirrorClient />;
}
