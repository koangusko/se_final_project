/**
 * 教室名稱常常已經含代碼（代碼「管305」、名稱「管305教室」），直接接在一起會變成「管305 管305教室」。
 * roomTitle：完整名稱，不重複代碼。roomNameRest：去掉開頭代碼後剩下的部分（可能是空字串）。
 */
export function roomNameRest(room: { code: string; name: string }): string {
  return room.name.startsWith(room.code) ? room.name.slice(room.code.length).trim() : room.name;
}

export function roomTitle(room: { code: string; name: string }): string {
  const rest = roomNameRest(room);
  return rest ? `${room.code} ${rest}` : room.code;
}
