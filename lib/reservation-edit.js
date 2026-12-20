// 予約変更（日時・終了・メニュー・メモ）の純粋ロジック（2026-12-20 店舗フィードバック）。
// 年末のリスケで内容が変わり所要時間が長く/短くなるケースに対応するため、
// 既存予約のまま開始・終了・メニュー・メモを編集できるようにする。
// note には【メニュー】等の構造化行が混ざるため、メモ編集で壊さない。

const MENU_LINE = /【メニュー】[^\n]*/;
const MENU_LINE_G = /【メニュー】[^\n]*/g;
const CHOICE_LINE_G = /【第[23]希望】\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/g;
const NAVI_BLOCK = /【New Me Navi より】[\s\S]*?(?=\n\n|$)/;

// 画面のメモ欄に出す自由記述部分（構造化行を除いたもの）
export function freeNoteOf(note) {
  return String(note || '')
    .replace(CHOICE_LINE_G, '')
    .replace(MENU_LINE_G, '')
    .replace(NAVI_BLOCK, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// 編集後の note を組み立てる。
// - 第2/第3希望・New Me Navi の構造化部分は元のまま残す
// - 【メニュー】行は、メニューが変わった時だけ新しいメニューで作り直す
//   （変わっていない時は元の行をそのまま残し、単発料金表記などを失わない）
// - 自由記述にユーザーが【メニュー】と書いても二重にならないよう取り除く
export function buildEditedNote({ oldNote, freeNote, serviceChanged, service, hasPackage }) {
  const old = String(oldNote || '');
  const kept = [];
  const choices = old.match(CHOICE_LINE_G) || [];
  kept.push(...choices);
  const navi = old.match(NAVI_BLOCK);
  if (navi) kept.push(navi[0].trim());
  if (serviceChanged) {
    if (service) {
      const suffix = hasPackage ? '（チケットを使用）'
        : Number(service.price) > 0 ? `（単発 ¥${Number(service.price).toLocaleString()}）` : '';
      kept.unshift(`【メニュー】${service.name}${suffix}`);
    }
  } else {
    const menu = old.match(MENU_LINE);
    if (menu) kept.unshift(menu[0].trim());
  }
  const free = String(freeNote ?? '')
    .replace(MENU_LINE_G, '')
    .replace(CHOICE_LINE_G, '')
    .trim();
  return [...kept, free].filter(Boolean).join('\n');
}

// チケット/回数券付き予約のメニュー変更可否。
// 使えるチケットで枚数も同じ場合だけそのまま変更可。それ以外は理由付きで止める
// （黙って消化枚数や適用可否を壊さない）。単発予約同士は自由（チケット専用への変更だけ止める）。
export function ticketMenuChangeError({ hasPackage, oldServiceId, newServiceId, newService, packageTicketId, currentTicketCost }) {
  if ((oldServiceId || null) === (newServiceId || null)) return null;
  if (hasPackage) {
    if (!newService) return 'この予約はチケット・回数券を使っているため、メニューを外せません。メニューを変える場合は、使っているチケットで受けられるメニューを選んでください';
    if (!(newService.ticket_ids || []).includes(packageTicketId)) {
      return `この予約で使っているチケットでは「${newService.name}」を受けられないため、メニューを変更できません。キャンセルして取り直すか、別のメニューを選んでください`;
    }
    if ((newService.ticket_cost || 1) !== (currentTicketCost || 1)) {
      return `「${newService.name}」はチケット${newService.ticket_cost || 1}枚で、今の予約（${currentTicketCost || 1}枚）と枚数が変わるため、ここでは変更できません。キャンセルして取り直してください`;
    }
    return null;
  }
  if (newService && (newService.ticket_ids || []).length > 0 && newService.ticket_only) {
    return `「${newService.name}」はチケット専用メニューのため、チケットを使っていないこの予約では変更できません。キャンセルして、チケットを選んで取り直してください`;
  }
  return null;
}
