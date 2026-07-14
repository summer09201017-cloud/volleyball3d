// 播報詞庫(固定唸稿)+voiceKey——烤製與 runtime 共用(人聲鐵律)。
export function voiceKey(text) {
  let h = 0x811c9dc5;
  const s = String(text).replace(/\s+/g, "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// 雲哲(男聲)播報(結尾避開已知斷流句式)
export const PHRASES = [
  "歡迎來到沙灘排球場,比賽開始!",
  "漂亮的發球!",
  "接得好,穩穩墊起!",
  "舉球到位,準備扣殺!",
  "好一記重扣,得分!",
  "對方失誤,這一分是我們的!",
  "被對方拿下,穩住節奏!",
  "賽末點,全力以赴!",
  "比賽結束,精彩的表現!",
  "看準綠圈亮起再按,加油!",
];

// 運動關無經文
export const SCRIPTURES = [];
