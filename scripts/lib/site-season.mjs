/**
 * このサイトの季節の言葉の足し分（season-guard.mjs の seasonOf の opts）。
 * extra（季節の言葉）は足さない：ボードゲームの店は通年で、読みものの題材（仕組み・選び方）は季節に頼らないため。
 * extraNeutral … 季節の字を含むが季節ではない言葉（地名・店名・ゲームの用語）。足すのは、誤判定を確かめたものだけ。
 */
export const SITE_SEASON = { extra: [], extraNeutral: [] };
