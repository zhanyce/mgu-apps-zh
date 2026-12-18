'use strict';
/**
 * Thin offline anchors: a few regions + short facts.
 * Rich nearby content comes from the network when available.
 */
const REGIONS = [
  {
    id: 'msk',
    title: "莫斯科",
    lat: 55.7558,
    lon: 37.6173,
    rKm: 40,
    facts: [
      { title: "克里姆林宫", text: "莫斯科克里姆林宫位于博罗维茨基山，城墙和塔楼多建于十五世纪。" },
      { title: "地铁", text: "莫斯科首条地铁线路于 1935 年开通，从索科利尼基站通往文化公园站。" },
      { title: "花园环路", text: "花园环路因曾环绕莫斯科市中心的花园而得名。" },
    ],
    quiz: [
      {
        q: "莫斯科地铁于哪一年开通？",
        answers: ['1935', '1945', '1917', '1955'],
        ok: 0,
        why: "首段线路于 1935 年 5 月 15 日开通。",
      },
    ],
  },
  {
    id: 'spb',
    title: "圣彼得堡",
    lat: 59.9311,
    lon: 30.3609,
    rKm: 35,
    facts: [
      { title: "涅瓦河", text: "圣彼得堡位于涅瓦河三角洲，通航季节夜间会开启桥梁。" },
      { title: "冬宫博物馆", text: "冬宫博物馆源于叶卡捷琳娜二世的私人收藏，如今是世界上最大的博物馆之一。" },
      { title: "白夜", text: "白夜期间太阳几乎不落，通常从五月底持续到七月中旬。" },
    ],
    quiz: [
      {
        q: "圣彼得堡的主要河流叫什么名字？",
        answers: ["涅瓦河", "伏尔加河", "莫斯科河", "奥卡河"],
        ok: 0,
        why: "这座城市位于涅瓦河三角洲。",
      },
    ],
  },
  {
    id: 'kzn',
    title: "喀山",
    lat: 55.7961,
    lon: 49.1064,
    rKm: 25,
    facts: [
      { title: "克里姆林宫", text: "喀山克里姆林宫是世界遗产，内有库尔谢里夫清真寺和天使报喜主教座堂。" },
    ],
    quiz: [],
  },
  {
    id: 'ekb',
    title: "叶卡捷琳堡",
    lat: 56.8389,
    lon: 60.6057,
    rKm: 25,
    facts: [
      { title: "乌拉尔", text: "叶卡捷琳堡是一座位于欧亚交界处的大城市。" },
    ],
    quiz: [],
  },
  {
    id: 'nsk',
    title: "新西伯利亚",
    lat: 55.0084,
    lon: 82.9357,
    rKm: 25,
    facts: [
      { title: "大桥", text: "这座城市因西伯利亚大铁路上跨越鄂毕河的铁路桥而兴起。" },
    ],
    quiz: [],
  },
];

function haversineKm(aLat, aLon, bLat, bLon) {
  const R = 6371;
  const toR = (d) => d * Math.PI / 180;
  const dLat = toR(bLat - aLat);
  const dLon = toR(bLon - aLon);
  const x = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(toR(aLat)) * Math.cos(toR(bLat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

function nearestRegion(lat, lon) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < REGIONS.length; i++) {
    const r = REGIONS[i];
    const d = haversineKm(lat, lon, r.lat, r.lon);
    if (d < bestD) { bestD = d; best = r; }
  }
  if (!best) return null;
  if (bestD > (best.rKm || 40) * 1.5) return { region: best, distKm: bestD, far: true };
  return { region: best, distKm: bestD, far: false };
}

function localCards(lat, lon, mode) {
  const hit = nearestRegion(lat, lon);
  if (!hit || !hit.region) return [];
  const r = hit.region;
  const out = [];
  const wantFacts = mode !== 'quiz';
  const wantQuiz = mode !== 'facts';
  if (wantFacts) {
    for (let i = 0; i < (r.facts || []).length; i++) {
      const f = r.facts[i];
      out.push({
        kind: 'fact',
        source: 'local',
        region: r.title,
        title: f.title,
        text: f.text,
        distKm: hit.distKm,
      });
    }
  }
  if (wantQuiz) {
    for (let i = 0; i < (r.quiz || []).length; i++) {
      const q = r.quiz[i];
      out.push({
        kind: 'quiz',
        source: 'local',
        region: r.title,
        title: r.title,
        text: q.q,
        answers: q.answers.slice(),
        ok: q.ok,
        why: q.why || '',
        distKm: hit.distKm,
      });
    }
  }
  return out;
}

module.exports = { REGIONS, haversineKm, nearestRegion, localCards };
