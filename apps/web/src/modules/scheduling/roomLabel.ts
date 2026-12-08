/** 教室選項文字。名稱常已含代碼（「管305」「管305教室」），這時只顯示名稱，避免「管305 管305教室」 */
export function roomLabel(room: { code: string; name: string }): string {
  return room.name.startsWith(room.code) ? room.name : `${room.code} ${room.name}`;
}
