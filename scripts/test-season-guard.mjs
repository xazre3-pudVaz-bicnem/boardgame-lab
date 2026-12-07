// node --test scripts/test-season-guard.mjs（kit/season-guard.test.ts の写し＋このサイトの試験）
import { test } from "node:test";
import assert from "node:assert/strict";
import { seasonOf, inSeason, windowMonths, fitsUseWindow, seasonPromptLine } from "./lib/season-guard.mjs";

test("季節の題名を拾う（12/7 に実際に作られた題名を含む）", () => {
  const cases = [
    ["梅雨どきの体の重さ：湿気が続く日のだるさとのつき合い方", [6, 7]],
    ["夏の日差しと首・肩のこわばり", [5, 6, 7, 8]],
    ["春先に黄砂や花粉が墓石に積もったときの掃除", [2, 3, 4, 5]],
    ["秋の川下りで見える紅葉と季節の景色。富良野のリラックスダウンリバーの秋の魅力", [9, 10, 11]],
    ["台風のあとの車は", [8, 9, 10]],
    ["春に車へ張りつく花びらの、落とし方と注意", [3, 4, 5]],
    ["冬の厚着で肩まわりが重く感じるとき：服と体の関係を考える", [1, 2, 12]],
    ["冬場の給湯器の凍結を防ぐ", [1, 2, 12]],
    ["真夏の車内の温度", [7, 8]],
    ["冬休みの過ごし方", [1, 2, 12]],
    ["年末の大掃除で見落としやすい場所", [12]],
    ["新年度の準備", [3, 4]],
    ["夏祭りの日の駐車", [6, 7, 8]],
    ["雪の日の運転", [1, 2, 3, 12]],
    ["肌寒い秋の夜", [3, 4, 5, 9, 10, 11]],
    ["冷房・暖房の効いた室内で過ごすと体が疲れる理由", [1, 2, 3, 6, 7, 8, 9, 11, 12]],
  ];
  for (const [t, m] of cases) assert.deepEqual(seasonOf(t).months, m, t);
});

test("季節でないものは拾わない（地名・言い回し・通年の言葉）", () => {
  for (const t of [
    "秋葉原のメイド美容室で髪を整える",
    "秋田出身のスタッフ",
    "春日部から来店する方へ",
    "常夏の沖縄で犬の皮膚を守る",
    "寒暖差で疲れやすい日のほぐし",
    "乾燥が気になる肌と湿気",
    "雨の日の墓参り",
    "小春日和の散歩",
    "桜木町駅から歩く",
    "春夏秋冬いつでも楽しめる",
    "一年中読める題材",
    "雪国の暮らし",
    "秋刀魚の塩焼き",
    "立冬",
    "聖蹟桜ヶ丘駅から",
    "雪が谷大塚",
    "君津で屋外作業が続く方へ：草むしりや畑仕事のあとの体の疲れ",
  ]) assert.deepEqual(seasonOf(t).months, [], t);
});

test("長い言葉を先に（新年度は新年と数えない）・拾った言葉を返す", () => {
  assert.deepEqual(seasonOf("新年度の準備").words, ["新年度"]);
  assert.deepEqual(seasonOf("夏休みの宿題").words, ["夏休み"]);
  assert.deepEqual(seasonOf("夏休みの宿題").months, [7, 8]);
});

test("サイトの言葉（extra・extraNeutral）", () => {
  assert.deepEqual(seasonOf("スノーシューで歩く森", { extra: [["スノーシュー", [12, 1, 2, 3]]] }).months, [1, 2, 3, 12]);
  assert.deepEqual(seasonOf("桜丘店のご案内", { extraNeutral: ["桜丘"] }).months, []);
  assert.deepEqual(seasonOf("夏井さんのコラム", { extraNeutral: ["夏井"] }).months, []);
});

test("選ぶ日（inSeason：季節の 14 日前から）", () => {
  assert.equal(inSeason([6, 7], "2026-12-08"), false);
  assert.equal(inSeason([6, 7], "2027-05-17"), lt14("2027-05-17", 6));
  assert.equal(inSeason([6, 7], "2027-05-20"), true);
  assert.equal(inSeason([6, 7], "2027-07-31"), true);
  assert.equal(inSeason([6, 7], "2027-08-01"), false);
  assert.equal(inSeason([1, 2, 12], "2026-12-08"), true);
  assert.equal(inSeason([], "2026-12-08"), true);
  assert.equal(inSeason([2, 3, 4], "2027-01-10"), false);
  assert.equal(inSeason([2, 3, 4], "2027-01-20"), true);
  assert.equal(inSeason([12], "2027-01-05"), false);
  assert.equal(inSeason([12], "2026-11-20"), true);
});

function lt14(d, month) {
  const [y, m, day] = d.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, day + 14));
  return x.getUTCMonth() + 1 === month;
}

test("作る日（windowMonths・fitsUseWindow・seasonPromptLine）", () => {
  assert.deepEqual(windowMonths("2026-12-07"), [12, 1, 2]);
  assert.deepEqual(windowMonths("2026-12-07", { from: 30, to: 75 }), [1, 2]);
  assert.deepEqual(windowMonths("2027-02-01"), [2, 3, 4]);
  assert.deepEqual(windowMonths("2027-05-01"), [5, 6, 7]);
  assert.equal(fitsUseWindow([6, 7], "2026-12-07"), false);
  assert.equal(fitsUseWindow([1, 2, 12], "2026-12-07"), true);
  assert.equal(fitsUseWindow([12], "2026-12-07", { from: 30, to: 75 }), false);
  assert.equal(fitsUseWindow([2, 3, 4], "2026-12-07"), true);
  assert.equal(fitsUseWindow([], "2026-12-07"), true);
  const line = seasonPromptLine("2026-12-07");
  assert.match(line, /12月〜2月ごろ/);
  assert.match(line, /（冬）に合うもの/);
  assert.match(line, /（春・梅雨・夏・秋の話題は出さない）/);
  assert.match(seasonPromptLine("2027-05-01"), /（春・梅雨・夏）に合うもの.*（秋・冬の話題は出さない）/);
});

/* ------------------------------------------------------------ このサイトの試験（round4：お題の選び・数え・プロンプト・生成の確認） */
import * as gen from "./generate-blog.mjs";
import * as auto from "./lib/auto-topics.mjs";

const mk = (intent, title, createdAt) => ({ intent, title, category: "選び方", source: "auto", createdAt });
const SUMMER = mk("ボードゲーム 夏 暑い日", "夏の暑い日に遊ぶ軽いゲームの考え方", "2026-12-01T00:00:00Z");
const PLAIN = mk("ボードゲーム 交渉 入り方", "交渉のあるゲームの入り方", "2026-12-02T00:00:00Z");

test("選び：季節外のお題は飛ばして次の季節に合うお題を選ぶ。使い切りにも失敗にもしない", () => {
  const posted = gen.TOPICS.map((t) => ({ intent: t.intent, title: t.title }));
  const r = gen.pickTopic(posted, "2026-12-08", 0, { autoTopics: [SUMMER, PLAIN] });
  assert.equal(r.pick.intent, PLAIN.intent);
  assert.deepEqual(r.seasonDeferred.map((t) => t.intent), [SUMMER.intent]);
  assert.equal(r.remaining.length, 2, "未使用には数え続ける（消さない）");
  // 夏が近づけば、元の順（古い順）で選ばれる
  const s = gen.pickTopic(posted, "2027-06-10", 0, { autoTopics: [SUMMER, PLAIN] });
  assert.equal(s.pick.intent, SUMMER.intent);
  assert.equal(s.seasonDeferred.length, 0);
});

test("数え：補充の判断に使う数は、今日選べるお題だけ", () => {
  const posted = gen.TOPICS.map((t) => ({ intent: t.intent, title: t.title }));
  assert.equal(auto.unusedTopicCount(posted, [SUMMER, PLAIN], "2026-12-08"), 1);
  assert.equal(auto.unusedTopicCount(posted, [SUMMER, PLAIN], "2027-06-10"), 2);
});

test("生成：記事になりそうな月に合わない候補は理由つきで落とす", () => {
  const cand = (title, intent) => ({ intent, title, searchIntent: "季節の遊び方を知りたい人の検索", category: "選び方", factsUsed: ["shop:name"] });
  const v = auto.validateCandidates([cand("夏の暑い日に遊ぶ軽いゲームの考え方", "ボードゲーム 夏 暑い日")], { existing: [], usedIds: new Set(), today: "2026-12-08" });
  assert.ok(v.rejected.some((x) => JSON.stringify(x).includes("季節が合わない")), JSON.stringify(v.rejected));
  assert.equal(v.accepted.length, 0);
});

test("プロンプト：季節の一文がある。全部の季節の例の並びは無い", () => {
  const p = auto.buildTopicsPrompt({ today: "2026-12-08", existingTopics: [], posted: [], failed: [], owned: [], win: { from: 30, to: 75 } });
  assert.ok(p.includes(seasonPromptLine("2026-12-08", { from: 30, to: 75 })));
  assert.ok(!/季節は(冬|春|夏|秋)です/.test(p));
  assert.ok(!/梅雨.*(夏|冬)の/.test(p));
});
