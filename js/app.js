/* ==========================================================================
   사전 — app.js
   국어 · 영어 · 한자 통합 검색 / 단어장 / 복습
   모든 기록은 localStorage(이 기기)에만 저장합니다.
   ========================================================================== */
(function () {
  "use strict";

  /* ---------- 데이터 ---------- */
  var HANJA = window.HANJA || [];
  // 데이터 파일은 [값, 값, ...] 형태의 짧은 배열로 두어 읽기 쉽게 했습니다.
  var EN_WORDS = (window.EN_WORDS || []).map(function (a) {
    var ex = a[4] || [];
    if (ex.length && typeof ex[0] === "string") ex = [ex];  // [예문, 해석] 한 쌍도 받아들임
    // 한국어 뜻은 품사별 묶음 [['명사', ['재미', ...]], ...]. 예전 데이터(['뜻', ...])도 받아들입니다.
    var senses = [];
    var rawKo = a[2] || [];
    if (rawKo.length && typeof rawKo[0] !== "string") {
      rawKo.forEach(function (g) {
        if (!g || !g[0] || !g[1] || !g[1].length) return;
        senses.push({ pos: String(g[0]), means: g[1].map(String) });
      });
    } else {
      senses.push({ pos: a[1] || "", means: rawKo.map(String) });
    }
    var flat = [];
    senses.forEach(function (s) {
      s.means.forEach(function (m) { if (flat.indexOf(m) === -1) flat.push(m); });
    });
    return { w: a[0], p: a[1], senses: senses, ko: flat, defs: a[3] || [], ex: ex, ph: a[5] || "" };
  });
  var KO_WORDS = (window.KO_WORDS || []).map(function (a) {
    return {
      w: a[0], p: a[1], def: a[2], ex: a[3], syn: a[4] || [], ant: a[5] || [],
      h: a[6] || "", kind: a[7] || "word", origin: a[8] || "", usage: a[9] || ""
    };
  });

  var TYPE_LABEL = { ko: "국어", en: "영어", hanja: "한자" };

  var IDIOMS = KO_WORDS.filter(function (e) { return e.kind === "idiom"; });
  var PROVERBS = KO_WORDS.filter(function (e) { return e.kind === "proverb"; });
  var KIND_LABEL = { idiom: "사자성어", proverb: "속담" };

  // 사자성어에 쓰인 글자 중 한자 사전(1,817자)에 없는 글자의 훈·음
  var HUN_FALLBACK = {
    "晚": ["늦을", "만"], "楚": ["초나라", "초"], "兎": ["토끼", "토"], "杖": ["몽둥이", "장"],
    "藍": ["쪽", "람"], "顚": ["넘어질", "전"], "睛": ["눈동자", "정"], "眈": ["노려볼", "탐"],
    "匙": ["숟가락", "시"], "薪": ["섶나무", "신"], "膽": ["쓸개", "담"], "兢": ["삼갈", "긍"],
    "棒": ["막대기", "봉"], "焦": ["탈", "초"], "刮": ["긁을", "괄"], "烹": ["삶을", "팽"],
    "狐": ["여우", "호"], "捲": ["말", "권"], "蜚": ["날", "비"]
  };

  /* ---------- 저장소 ---------- */
  var KEY_RECENT = "luka-dict-recent-v1";
  var KEY_BOOK = "luka-dict-book-v1";
  /* 🔄 새로고침해도 보던 화면 그대로 — 마지막에 보던 탭·화면(홈·검색 결과·단어장)과 검색어를 남긴다 */
  var KEY_VIEW = "luka-dict-view-v1";
  /* 🇰🇷 2단계 — 표준국어대사전 연결 주소(내 Apps Script 웹앱 /exec URL).
     인증키는 Apps Script 안에만 있고, 여기에는 주소만 저장한다. */
  var KEY_STDICT = "luka-dict-stdict-url-v1";

  function readStore(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) {
      return fallback;
    }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  /* 2026-12-18 — 보던 화면(KEY_VIEW)만 sessionStorage 에 둔다. 같은 창에서 새로고침하면 그대로지만,
     앱을 끝까지 닫았다 새로 열면 비어 있어 늘 첫 화면(전체 낱말)부터 열린다.
     최근 찾은 낱말·단어장은 그대로 localStorage 다. */
  function readSession(key, fallback) {
    try {
      var raw = sessionStorage.getItem(key);
      if (!raw) return fallback;
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) {
      return fallback;
    }
  }
  function writeSession(key, value) {
    try { sessionStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  var recent = readStore(KEY_RECENT, []);
  var book = readStore(KEY_BOOK, []);
  if (!Array.isArray(recent)) recent = [];
  if (!Array.isArray(book)) book = [];
  /* 시작할 때 읽어 둔다 — init 에서 탭을 그리며 덮어쓰기 전의 값이어야 되살릴 수 있다 */
  var startView = readSession(KEY_VIEW, null);

  var stdictUrl = readStore(KEY_STDICT, "");
  if (typeof stdictUrl !== "string") stdictUrl = "";

  /* ---------- 인덱스 ---------- */
  var enByWord = Object.create(null);
  var enByKo = Object.create(null);
  EN_WORDS.forEach(function (entry) {
    enByWord[entry.w.toLowerCase()] = entry;
    (entry.ko || []).forEach(function (m) {
      var key = String(m).trim();
      if (!key) return;
      if (!enByKo[key]) enByKo[key] = [];
      if (enByKo[key].indexOf(entry) === -1) enByKo[key].push(entry);
    });
  });

  var koByWord = Object.create(null);
  KO_WORDS.forEach(function (entry) {
    var key = String(entry.w).replace(/\s+/g, "");
    if (!koByWord[key]) koByWord[key] = [];
    koByWord[key].push(entry);
  });

  var hanjaByChar = Object.create(null);
  var hanjaByWord = Object.create(null);
  HANJA.forEach(function (h) {
    hanjaByChar[h.c] = h;
    (h.w || []).forEach(function (word) {
      var key = String(word).replace(/\s+/g, "");
      if (!hanjaByWord[key]) hanjaByWord[key] = [];
      if (hanjaByWord[key].indexOf(h) === -1) hanjaByWord[key].push(h);
    });
  });

  /* 한자의 훈·음 읽기 목록 — 기본 훈음 + 다른 훈음(alt) + 부수 이름에서 얻은 다른 훈
     (예: 山은 ‘메 산’이자 부수 이름 ‘뫼산’이라 ‘뫼산’, ‘뫼’로도 찾을 수 있다) */
  function buildHanjaReadings(h) {
    var list = [[h.h, h.e]];
    (h.alt || []).forEach(function (a) {
      if (a && a[0] && a[1]) list.push([a[0], a[1]]);
    });
    if (h.rn && h.c === h.r && h.e && h.rn.length > h.e.length && h.rn.slice(-h.e.length) === h.e) {
      var hun = h.rn.slice(0, h.rn.length - h.e.length);
      if (hun && !list.some(function (p) { return p[0] === hun && p[1] === h.e; })) list.push([hun, h.e]);
    }
    return list;
  }
  var hanjaReadings = HANJA.map(buildHanjaReadings);
  var hanjaReadingsByChar = Object.create(null);
  HANJA.forEach(function (h, i) { hanjaReadingsByChar[h.c] = hanjaReadings[i]; });

  var GRADE_ORDER = ["8급", "7급Ⅱ", "7급", "6급Ⅱ", "6급", "5급Ⅱ", "5급", "4급Ⅱ", "4급", "3급Ⅱ", "3급"];

  /* ---------- DOM ---------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var el = {
    header: $("#appHead"),
    form: $("#searchForm"),
    input: $("#searchInput"),
    clear: $("#searchClear"),
    menu: $("#menu"),
    brandHome: $("#brandHome"),
    helpBtn: $("#helpBtn"),
    helpModal: $("#helpModal"),
    bookCount: $("#bookCount"),
    homeView: $("#homeView"),
    resultView: $("#resultView"),
    bookView: $("#bookView"),
    resultQuery: $("#resultQuery"),
    resultSummary: $("#resultSummary"),
    resultBody: $("#resultBody"),
    bookBody: $("#bookBody"),
    bookSummary: $("#bookSummary"),
    startReview: $("#startReview"),
    todayGrid: $("#todayGrid"),
    dailyGrid: $("#dailyGrid"),
    dailyDetail: $("#dailyDetail"),
    recentBlock: $("#recentBlock"),
    recentChips: $("#recentChips"),
    clearRecent: $("#clearRecent"),
    bookHome: $("#bookHome"),
    modal: $("#reviewModal"),
    flipCard: $("#flipCard"),
    flipFront: $("#flipFront"),
    flipBack: $("#flipBack"),
    flipHint: $("#flipHint"),
    reviewProgress: $("#reviewProgress"),
    reviewPrev: $("#reviewPrev"),
    reviewNext: $("#reviewNext"),
    toast: $("#toast"),
    backHome: $("#backHome"),
    backHome2: $("#backHome2"),
    settingsBtn: $("#settingsBtn"),
    settingsModal: $("#settingsModal"),
    stdictUrlInput: $("#stdictUrlInput"),
    stdictStatus: $("#stdictStatus"),
    stdictTest: $("#stdictTest"),
    stdictSave: $("#stdictSave"),
    stdictShare: $("#stdictShare"),
    stdictClear: $("#stdictClear")
  };

  /* ---------- 상태 ---------- */
  var state = {
    tab: "all",
    query: "",
    liveKo: null,
    liveEn: null,
    liveStdict: null,
    liveKoState: "idle",
    liveEnState: "idle",
    liveStdictState: "idle",
    wantStdict: false,
    /* 🇺🇸 한 → 영: 한국어 검색어를 영어로 (내장 역검색 + 실시간 번역 + 영어사전) */
    ko2en: null,
    ko2enState: "idle",
    ko2enLive: null,
    ko2enLiveState: "idle",
    ko2enOffline: false,
    wantKo2en: false,
    seq: 0,
    view: "home",
    dailyOpen: ""
  };

  var liveCache = Object.create(null);
  var stdictCache = Object.create(null);
  var ko2enCache = Object.create(null);

  /* ---------- 보던 화면 기억 ---------- */
  function saveView() {
    writeSession(KEY_VIEW, {
      tab: state.tab,
      view: state.view,
      query: state.query,
      dailyOpen: state.dailyOpen
    });
  }

  /* ---------- 유틸 ---------- */
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function renderWikiLines(text, skip) {
    var skipKey = skip ? squash(skip) : "";
    return String(text).split("\n").map(function (line) {
      return line.trim();
    }).filter(function (t) {
      if (!t) return false;
      if (skipKey && squash(t) === skipKey) return false;
      return true;
    }).slice(0, 9).map(function (t) {
      var head = t.match(/^\[(.+)\]$/);
      if (head) return '<p class="wiki-line-head">' + escapeHtml(head[1]) + "</p>";
      return '<p class="wiki-line">' + escapeHtml(t) + "</p>";
    }).join("");
  }

  function isCJK(ch) {
    var code = ch.codePointAt(0);
    return (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x20000 && code <= 0x2fa1f);
  }

  function isHangul(ch) {
    var code = ch.codePointAt(0);
    return (code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3131 && code <= 0x318e);
  }

  function isLatinQuery(q) {
    return /^[a-zA-Z][a-zA-Z\s'\-.]*$/.test(q);
  }

  function isHangulQuery(q) {
    return /^[가-힣\s]+$/.test(q);
  }

  /* 입력 문자열로 어느 사전을 찾을지 판단한다 — 영문→영어, 한자 포함→한자, 한글→국어(+한자어) */
  function detectLang(q) {
    var s = String(q || "").trim();
    if (!s) return "";
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(s)) return "hanja";
    if (/[가-힣]/.test(s) && !/[a-zA-Z]/.test(s)) return "ko";
    if (/^[a-zA-Z][a-zA-Z\s'\-.,!?]*$/.test(s)) return "en";
    return "";
  }

  function squash(str) {
    return String(str).replace(/\s+/g, "").toLowerCase();
  }

  function stripTags(str) {
    return String(str).replace(/<[^>]*>/g, "");
  }

  function firstSentence(text, max) {
    var t = String(text || "").trim();
    var cut = t.split(/(?<=[.!?。])\s/)[0] || t;
    if (cut.length > (max || 70)) cut = cut.slice(0, (max || 70) - 1) + "…";
    return cut;
  }

  var toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    requestAnimationFrame(function () { el.toast.classList.add("show"); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.remove("show");
      setTimeout(function () { el.toast.hidden = true; }, 220);
    }, 1900);
  }

  function icon(name) {
    var paths = {
      star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8L12 3.6z"/></svg>',
      starFilled: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8L12 3.6z"/></svg>',
      sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l4 3.5v-11L7 10H4z"/><path d="M15 9.2a4 4 0 010 5.6"/><path d="M17.6 6.6a7.5 7.5 0 010 10.8"/></svg>',
      wave: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h1.5"/><path d="M9 8.5v7"/><path d="M12 6v12"/><path d="M15 9v6"/><path d="M18 11v2"/></svg>',
      book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5V5.5z"/><path d="M4 20.5A2.5 2.5 0 016.5 18H20"/></svg>',
      trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg>',
      arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"></path></svg>',
      wiki: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16"/><path d="M6 6l3.5 13L12 10l2.5 9L18 6"/></svg>'
    };
    return paths[name] || "";
  }

  /* ---------- 검색: 영어 ---------- */
  function searchEnglish(q) {
    var lq = q.toLowerCase().trim();
    var out = [];
    var exact = enByWord[lq];
    if (exact) out.push(exact);

    if (lq.length >= 2) {
      EN_WORDS.forEach(function (e) {
        if (out.length >= 7) return;
        if (e === exact) return;
        if (e.w.toLowerCase().indexOf(lq) === 0) out.push(e);
      });
    }
    return out.slice(0, 8);
  }

  /* ---------- 검색: 한 → 영 (내장 영단어 역검색) ----------
     한국어 뜻에 검색어가 들어 있는 내장 영단어를 찾는다.
     정확 일치가 있으면 정확 일치만 쓰고, 없을 때만 부분 일치(앞부분 → 포함 순)를 보조로 쓴다.
     돌려주는 값: { exact: [정확 일치], items: [정확 일치 또는 부분 일치] } */
  function searchEnglishReverse(q) {
    var key = squash(q);
    if (!key) return { exact: [], items: [] };
    var exact = [], prefix = [], contains = [];
    var seenExact = Object.create(null), seenPrefix = Object.create(null), seenContain = Object.create(null);
    Object.keys(enByKo).forEach(function (k) {
      var sk = squash(k);
      var isExact = sk === key;
      var isPrefix = !isExact && key.length >= 2 && sk.indexOf(key) === 0;
      var isContain = !isExact && !isPrefix && key.length >= 2 && sk.indexOf(key) > 0;
      if (!isExact && !isPrefix && !isContain) return;
      enByKo[k].forEach(function (e) {
        var id = e.w.toLowerCase();
        if (isExact) {
          if (!seenExact[id]) { seenExact[id] = true; exact.push(e); }
        } else if (isPrefix) {
          if (!seenPrefix[id]) { seenPrefix[id] = true; prefix.push(e); }
        } else if (!seenContain[id]) {
          seenContain[id] = true; contains.push(e);
        }
      });
    });
    if (exact.length) return { exact: exact.slice(0, 4), items: exact.slice(0, 4) };
    var out = [];
    prefix.concat(contains).forEach(function (e) {
      if (out.length >= 4) return;
      if (seenExact[e.w.toLowerCase()]) return;
      if (out.indexOf(e) === -1) out.push(e);
    });
    return { exact: [], items: out };
  }

  /* ---------- 검색: 국어 ---------- */
  function searchKorean(q) {
    var key = squash(q);
    if (!key) return [];
    var exact = [];
    var near = [];
    KO_WORDS.forEach(function (e) {
      if (squash(e.w) === key || (e.h && squash(e.h) === key)) exact.push(e);
      else if (key.length >= 1 && (squash(e.w).indexOf(key) === 0 || (e.kind === "idiom" && squash(e.h || "").indexOf(key) === 0))) near.push(e);
    });
    if (near.length < 3) {
      KO_WORDS.forEach(function (e) {
        if (exact.indexOf(e) !== -1 || near.indexOf(e) !== -1) return;
        if (near.length >= 6) return;
        if (squash(e.w).indexOf(key) > 0) near.push(e);
      });
    }
    return exact.concat(near).slice(0, 7);
  }

  /* ---------- 검색: 한자 ---------- */
  function searchHanja(q) {
    var out = [];
    var seen = Object.create(null);
    function push(h) {
      if (!h || seen[h.c]) return;
      seen[h.c] = true;
      out.push(h);
    }

    var chars = [];
    for (var i = 0; i < q.length; i++) {
      var ch = q[i];
      if (isCJK(ch) && chars.indexOf(ch) === -1) chars.push(ch);
    }
    if (chars.length) {
      chars.forEach(function (ch) { push(hanjaByChar[ch]); });
      return out;
    }

    var key = squash(q);
    // 1) 음이 정확히 같은 글자
    HANJA.forEach(function (h) {
      if (h.e === q.trim() || (h.alt && h.alt.some(function (a) { return a[1] === q.trim(); }))) push(h);
    });
    // 2) 훈/훈음으로 찾기 (클, 클대, 클 대 / 큰, 큰대 / 뫼산, 쉴휴, 나무목)
    if (out.length < 1) {
      for (i = 0; i < HANJA.length; i++) {
        var rd = hanjaReadings[i];
        for (var r = 0; r < rd.length; r++) {
          if (squash(rd[r][0]) === key || squash(rd[r][0] + rd[r][1]) === key) { push(HANJA[i]); break; }
        }
      }
    }
    // 3) 훈이 검색어로 시작 (클 → 큰, 클 / 뫼 → 뫼산·메산)
    if (out.length < 2) {
      for (i = 0; i < HANJA.length; i++) {
        var rd3 = hanjaReadings[i];
        for (var r3 = 0; r3 < rd3.length; r3++) {
          var hunS = squash(rd3[r3][0]);
          if (hunS.indexOf(key) === 0 || squash(rd3[r3][0] + rd3[r3][1]).indexOf(key) === 0) { push(HANJA[i]); break; }
        }
      }
    }
    // 4) 이 글자가 들어간 낱말로 찾기 (대학교 → 大·學·校)
    if (!out.length && hanjaByWord[key]) {
      hanjaByWord[key].forEach(push);
    }
    return out.slice(0, 14);
  }

  function hanjaMatchNote(q, list) {
    if (!list.length) return "";
    if (/[一-鿿]/.test(q)) return "글자 그대로 찾았어요";
    if (/^[가-힣\s]+$/.test(q)) {
      var byEum = list.every(function (h) { return h.e === q.trim(); });
      if (byEum) return "음(소리) ‘" + q.trim() + "’인 한자";
      var qk = squash(q);
      var byHun = list.some(function (h) {
        var rd = hanjaReadingsByChar[h.c] || [[h.h, h.e]];
        return rd.some(function (p) { return squash(p[0]) === qk || squash(p[0] + p[1]) === qk; });
      });
      if (byHun) return "훈(뜻)으로 찾은 한자";
      return "‘" + q.trim() + "’이 들어간 낱말의 한자";
    }
    return "";
  }

  /* ---------- 실시간: 영어 영영 사전 ---------- */
  function fetchWithTimeout(url, ms) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 7000);
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  var EN_POS_KO = {
    noun: "명사", verb: "동사", adjective: "형용사", adverb: "부사",
    pronoun: "대명사", preposition: "전치사", conjunction: "접속사",
    interjection: "감탄사", exclamation: "감탄사", determiner: "관형사",
    article: "관사", numeral: "수사", number: "수사", particle: "조사",
    auxiliary: "조동사", "proper noun": "고유 명사"
  };

  function pushUnique(list, seen, item) {
    var v = String(item == null ? "" : item).trim();
    if (!v) return;
    var key = v.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    list.push(v);
  }

  function normalizeAudioUrl(url) {
    var u = String(url || "").trim();
    if (!u) return "";
    if (u.indexOf("//") === 0) u = "https:" + u;
    return u;
  }

  /* Free Dictionary API 응답을 카드에서 쓰기 좋게 정리한다.
     - 품사별 전체 뜻(defs: pos 포함)
     - 예문(examples)
     - 발음기호(phonetic) · 발음 오디오(audio, 미국식 우선)
     - 유의어/반의어(syn/ant: meanings 와 definitions 양쪽에서 중복 없이) */
  function parseDictionaryApi(data) {
    if (!Array.isArray(data) || !data.length) return null;
    var headWord = "";
    var phonetic = "";
    var audio = "";
    (data || []).forEach(function (d) {
      if (!headWord && d.word) headWord = d.word;
      (d.phonetics || []).forEach(function (p) {
        var a = normalizeAudioUrl(p.audio);
        if (a && (!audio || /(?:^|[-_])us(?:[-_.]|$)/i.test(a))) audio = a;
        if (!phonetic && p.text) phonetic = p.text;
      });
      if (!phonetic && d.phonetic) phonetic = d.phonetic;
    });
    var self = squash(headWord);

    var defs = [];
    var defSeen = Object.create(null);
    var examples = [];
    var exSeen = Object.create(null);
    var syn = [], synSeen = Object.create(null);
    var ant = [], antSeen = Object.create(null);
    function addRel(list, seen, w) {
      var v = String(w || "").trim();
      if (!v || v.length > 48) return;
      if (squash(v) === self) return;
      pushUnique(list, seen, v);
    }

    (data || []).forEach(function (d) {
      (d.meanings || []).forEach(function (m) {
        var pos = m.partOfSpeech || "";
        (m.synonyms || []).forEach(function (s) { addRel(syn, synSeen, s); });
        (m.antonyms || []).forEach(function (s) { addRel(ant, antSeen, s); });
        (m.definitions || []).forEach(function (df) {
          if (df.definition) {
            var key = squash(df.definition).slice(0, 60);
            if (!defSeen[key]) {
              defSeen[key] = true;
              defs.push({ pos: pos, text: df.definition });
            }
          }
          if (df.example) {
            var ek = squash(df.example).slice(0, 60);
            if (!exSeen[ek]) {
              exSeen[ek] = true;
              examples.push({ en: df.example, ko: "" });
            }
          }
          (df.synonyms || []).forEach(function (s) { addRel(syn, synSeen, s); });
          (df.antonyms || []).forEach(function (s) { addRel(ant, antSeen, s); });
        });
      });
    });

    if (!defs.length && !syn.length && !ant.length) return null;
    return {
      word: headWord, phonetic: phonetic, audio: audio,
      defs: defs, examples: examples,
      syn: syn.slice(0, 12), ant: ant.slice(0, 10)
    };
  }

  function fetchEnglishLive(word) {
    var key = "en:" + word.toLowerCase();
    if (liveCache[key]) return Promise.resolve(liveCache[key]);
    var url = "https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(word);
    return fetchWithTimeout(url, 7000).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (data) {
      var parsed = parseDictionaryApi(data);
      if (!parsed) throw new Error("empty");
      liveCache[key] = parsed;
      return parsed;
    }).catch(function () {
      // 대체: Datamuse 영영 뜻 + 유의어/반의어
      var base = "https://api.datamuse.com/words?";
      var main = fetchWithTimeout(base + "sp=" + encodeURIComponent(word) + "&md=d&max=1", 7000)
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      var synReq = fetchWithTimeout(base + "rel_syn=" + encodeURIComponent(word) + "&max=8", 7000)
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      var antReq = fetchWithTimeout(base + "rel_ant=" + encodeURIComponent(word) + "&max=8", 7000)
        .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
      return Promise.all([main, synReq, antReq]).then(function (out) {
        var list = out[0], synList = out[1], antList = out[2];
        var item = (list || []).filter(function (x) { return x.word && x.word.toLowerCase() === word.toLowerCase(); })[0];
        var posMap = { n: "noun", v: "verb", adj: "adjective", adv: "adverb", u: "" };
        var defs = [];
        if (item && item.defs) {
          item.defs.forEach(function (d) {
            var parts = d.split("\t");
            if (parts.length > 1) defs.push({ pos: posMap[parts[0]] || "", text: parts[1] });
            else defs.push({ pos: "", text: d });
          });
        }
        var syn = (synList || []).map(function (x) { return x.word; }).filter(Boolean).slice(0, 10);
        var ant = (antList || []).map(function (x) { return x.word; }).filter(Boolean).slice(0, 8);
        if (!defs.length && !syn.length && !ant.length) return null;
        var parsed = {
          word: (item && item.word) || word, phonetic: "", audio: "",
          defs: defs, examples: [], syn: syn, ant: ant, fallback: true
        };
        liveCache[key] = parsed;
        return parsed;
      }).catch(function () { return null; });
    });
  }

  /* ---------- 실시간: 한 → 영 (MyMemory 번역) ---------- */
  /* 한국어 낱말 하나를 영어로 옮긴 후보를 찾는다.
     - 내장 영단어에 있는 낱말과 Wikipedia 번역을 우선한다.
     - 너무 긴 문장·한글이 섞인 번역·검색어와 다른 문장에서 온 번역은 버린다.
     - 실패해도 조용히 빈 목록을 돌려 내장 역검색 결과만 보여 준다. */
  function cleanEnglishText(raw) {
    var t = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
    t = t.replace(/^[\s"'“”‘’(\[]+/, "").replace(/[\s"'“”‘’)\]!?.,;:]+$/, "");
    if (!t || t.length > 28) return "";
    if (/[가-힣\u3400-\u9fff]/.test(t)) return "";
    if (!/^[A-Za-z][A-Za-z'’\- ]*$/.test(t)) return "";
    return t;
  }

  /* 복수형·3인칭형(books, apples, kitties, knives)이면 내장 사전의 기본형을 찾는다 */
  function findSingularEntry(low) {
    if (!low || low.length < 4 || low.indexOf(" ") !== -1) return null;
    var tries = [];
    if (/ies$/.test(low)) tries.push(low.slice(0, -3) + "y");
    if (/ves$/.test(low)) { tries.push(low.slice(0, -3) + "f"); tries.push(low.slice(0, -3) + "fe"); }
    if (/(?:s|x|z|ch|sh)es$/.test(low)) tries.push(low.slice(0, -2));
    if (/s$/.test(low) && !/ss$/.test(low)) tries.push(low.slice(0, -1));
    for (var i = 0; i < tries.length; i++) {
      if (enByWord[tries[i]]) return enByWord[tries[i]];
    }
    return null;
  }

  function parseMyMemory(q, data) {
    if (!data || Number(data.responseStatus) !== 200) return [];
    var qk = squash(q);
    var list = [];
    var indexByKey = Object.create(null);

    function add(raw, info) {
      info = info || {};
      var t = cleanEnglishText(raw);
      if (!t) return;
      if (info.seg && squash(info.seg) !== qk) return;   // 다른 문장에서 온 번역은 버림
      var words = t.split(" ");
      if (words.length > 3) return;
      var low = t.toLowerCase();
      if (low === qk) return;
      var known = enByWord[low] || null;
      var baseEntry = (!known && words.length === 1) ? findSingularEntry(low) : null;
      var entry = known || baseEntry || null;
      var display = entry ? entry.w : low;
      var single = words.length === 1;
      var score = 0;
      if (known) score += 25;
      else if (baseEntry) score += 12;
      if (info.main) score += 30;
      if (info.by === "Wikipedia") score += 14;
      if (single) score += 10;
      else if (!entry) score -= 8;
      if (info.by && /public web|user/i.test(String(info.by))) score -= 30;
      score += Math.min(20, (Number(info.quality) || 0) / 5);
      var cand = {
        w: display, entry: entry, src: "live", score: score,
        by: info.by || "", quality: Number(info.quality) || 0, main: !!info.main
      };
      var key = display.toLowerCase();
      if (indexByKey[key] === undefined) {
        indexByKey[key] = list.length;
        list.push(cand);
      } else if (list[indexByKey[key]].score < score) {
        list[indexByKey[key]] = cand;
      }
    }

    var rd = data.responseData || {};
    add(rd.translatedText, { main: true, quality: 100, match: rd.match });
    (data.matches || []).forEach(function (m) {
      add(m.translation, { quality: m.quality, seg: m.segment, by: m["created-by"], match: m.match });
    });
    list.sort(function (a, b) { return b.score - a.score; });
    return list;
  }

  function fetchKoToEnRaw(q) {
    var key = squash(q);
    if (ko2enCache[key]) return Promise.resolve({ ok: true, list: ko2enCache[key] });
    var url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(q) + "&langpair=ko|en";
    return fetchWithTimeout(url, 8000).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || Number(data.responseStatus) !== 200) throw new Error("status");
      var list = parseMyMemory(q, data);
      ko2enCache[key] = list;
      return { ok: true, list: list };
    }).catch(function () {
      return { ok: false, list: [] };
    });
  }

  /* 내장 역검색 결과와 실시간 번역 후보를 합친다.
     - 내장에 정확히 맞는 영단어가 있으면 내장 정확 일치만 쓴다. 실시간 번역의 첫 후보가 그중 하나면 맨 앞으로 옮긴다(예: 하늘 → sky).
     - 내장 정확 일치가 없으면 내장 부분 일치와 실시간 후보를 점수순으로 섞는다.
     - 실시간 보조 후보는 Wikipedia 번역·첫 후보·내장에 있는 낱말(점수 높음)만 더한다. */
  function buildKo2EnCandidates(builtinList, hasExact, liveList) {
    var out = [];
    var seen = Object.create(null);
    function add(word, entry, src, score) {
      var key = String(word || "").toLowerCase();
      if (!key || seen[key] !== undefined) return;
      seen[key] = out.length;
      out.push({ w: word, entry: entry || null, src: src, score: score || 0 });
    }
    if (hasExact) {
      (builtinList || []).forEach(function (e, i) { add(e.w, e, "builtin", 200 - i); });
      var top = (liveList || [])[0];
      if (top) {
        var topKey = String(top.w || "").toLowerCase();
        if (seen[topKey] > 0) {
          var pick = out.splice(seen[topKey], 1)[0];
          out.unshift(pick);
        }
      }
      return out.slice(0, 4);
    }
    var merged = [];
    var index = Object.create(null);
    (builtinList || []).forEach(function (e, i) {
      var key = e.w.toLowerCase();
      if (index[key] !== undefined) return;
      index[key] = merged.length;
      merged.push({ w: e.w, entry: e, src: "builtin", score: 90 - i });
    });
    (liveList || []).forEach(function (c) {
      var key = String(c.w || "").toLowerCase();
      if (!key || index[key] !== undefined) return;
      var entry = c.entry || enByWord[key] || null;
      if (merged.length > 0) {
        var accept = c.by === "Wikipedia" || c.main || (entry && c.score >= 55);
        if (!accept) return;
      }
      index[key] = merged.length;
      merged.push({ w: c.w, entry: entry, src: "live", score: c.score });
    });
    merged.sort(function (a, b) { return b.score - a.score; });
    return merged.slice(0, 4);
  }

  /* ---------- 실시간: 국어 위키낱말사전 ---------- */
  /* extracts(평문)에서 발음·품사별 뜻·예문·유의어·반의어를 구조화해 뽑는다.
     추출문에는 번호(1., 1-2.), (비유) 같은 꼬리표, 목록 머리말(==== 관련 어휘 ====)이
     섞여 있어 낱말·어간이 문장에 들어 있는 줄을 예문으로 보고 나머지는 뜻으로 본다. */
  var KO_POS_RE = /^(명사|대명사|수사|동사|형용사|관형사|부사|감탄사|접사|접미사|접두사|어미|조사|의존 명사|조동사|보조 동사|보조 형용사)(\s*\d+)?$/;
  var WIKI_META_RE = /^(어원|활용|문형|속담|관용구|참고|동사|형용사|명사|부사|대명사|파생어|파생어 목록|합성어|합성어 목록|번역|준말|본말|복수표준어|방언|옛말|높임말|낮춤말|여린말|센말|높인말|관련 어휘|관련어|동음이의|이음동의어)\s*:/;

  function splitWikiWords(str) {
    return String(str || "").replace(/\([^)]*\)/g, "")
      .split(/[,、·;\/]/)
      .map(function (s) { return s.replace(/^[\s\-–—]+|\s+$/g, "").replace(/\s{2,}/g, " "); })
      .filter(function (s) { return s && s.length <= 24; });
  }

  function stripFinalConsonant(syllable) {
    if (!syllable) return "";
    var code = syllable.charCodeAt(0);
    if (code < 0xac00 || code > 0xd7a3) return syllable;
    var idx = code - 0xac00;
    var jong = idx % 28;
    if (!jong) return syllable;
    return String.fromCharCode(code - jong);
  }

  /* 예문에 낱말이 활용형(아름다웠다, 쉬워서 …)으로 나오는 것도 잡기 위한 꼬리표 */
  function wikiMarkers(word) {
    var w = String(word || "").trim();
    var out = [w];
    if (/다$/.test(w) && w.length >= 2) {
      var stem = w.slice(0, -1);
      out.push(stem);
      if (stem.length >= 2) {
        out.push(stem.slice(0, 2));
        // 어렵다 → 어려, 아름답다 → 아름다
        var relaxed = stem.slice(0, -1) + stripFinalConsonant(stem.slice(-1));
        out.push(relaxed);
        // 예쁘다 → 예쁜, 설레다 → 설렌 (어간 끝에 ㄴ 받침)
        var sCode = stem.charCodeAt(stem.length - 1);
        if (sCode >= 0xac00 && sCode <= 0xd7a3 && (sCode - 0xac00) % 28 === 0) {
          out.push(stem.slice(0, -1) + String.fromCharCode(sCode + 4));
        }
      } else {
        // 쉽다 → 쉬 (받침 ㅂ 이 떨어지는 활용), 크다 → 커 (ㅡ 모음이 떨어지는 활용)
        var lastIdx = stem.charCodeAt(stem.length - 1) - 0xac00;
        if (lastIdx >= 0) {
          var jong = lastIdx % 28;
          if (jong === 17) out.push(stripFinalConsonant(stem));
          else if (jong === 0 && Math.floor(lastIdx / 28) % 21 === 18) {
            var cho = Math.floor(lastIdx / 588);
            out.push(String.fromCharCode(0xac00 + (cho * 21 + 4) * 28));
          }
          if (jong === 0) out.push(String.fromCharCode(stem.charCodeAt(0) + 4));
        }
      }
    }
    return out.filter(function (m, i) { return m && m.length >= 1 && out.indexOf(m) === i; });
  }

  function parseWikiExtract(text, word) {
    var lines = String(text || "").split("\n").map(function (l) { return l.trim(); });
    var res = { title: word, pron: "", ipa: "", posList: [], syn: [], ant: [] };
    var synSeen = Object.create(null), antSeen = Object.create(null), defSeen = Object.create(null);
    var started = false, curPos = null, curSense = null, inRelated = "", skipSub = false;
    var markers = wikiMarkers(word);
    var selfKey = squash(word);

    function addRelated(kind, str) {
      var list = kind === "ant" ? res.ant : res.syn;
      var seen = kind === "ant" ? antSeen : synSeen;
      splitWikiWords(str).forEach(function (w) {
        if (squash(w) === selfKey) return;
        pushUnique(list, seen, w);
      });
    }
    function getPos(name) {
      for (var i = 0; i < res.posList.length; i++) if (res.posList[i].pos === name) return res.posList[i];
      var g = { pos: name, senses: [] };
      res.posList.push(g);
      return g;
    }
    function looksLikeExample(line) {
      if (/\(따옴◄/.test(line)) return true;
      if (/\?$/.test(line) || /？$/.test(line)) return true;
      // 어간 꼬리표는 동사·형용사에서만 (명사 ‘바다’의 ‘바’ 같은 오탐 방지)
      var list = curPos && /(동사|형용사)$/.test(curPos.pos) ? markers : [word];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && line.indexOf(list[i]) !== -1) return true;
      }
      return false;
    }

    lines.forEach(function (line) {
      if (!line) return;
      var hm = line.match(/^(={2,6})\s*([^=]+?)\s*\1$/);
      if (hm) {
        var level = hm[1].length;
        var head = hm[2].replace(/\s+/g, " ").trim();
        if (level === 2) {
          started = head === "한국어";
          curPos = null; curSense = null; inRelated = ""; skipSub = false;
          return;
        }
        if (!started) return;
        if (level === 3) {
          inRelated = ""; curSense = null;
          if (KO_POS_RE.test(head)) {
            curPos = getPos(head.replace(/\s*\d+$/, ""));
            skipSub = false;
          } else {
            curPos = null;
            skipSub = true;
          }
          return;
        }
        // ==== ... ==== 이하
        var clean = head.replace(/\s*\d+$/, "");
        if (KO_POS_RE.test(head)) {
          // 같은 품사 안의 뜻 묶음 (명사 1, 명사 2 …)
          inRelated = ""; skipSub = false; curSense = null;
          if (!curPos) curPos = getPos(clean);
          return;
        }
        if (/^(유의어|동의어|비슷한말|비슷한 말)$/.test(clean)) { inRelated = "syn"; skipSub = false; curSense = null; return; }
        if (/^(반의어|반댓말)$/.test(clean)) { inRelated = "ant"; skipSub = false; curSense = null; return; }
        if (/^(관련 어휘|관련어|참고)$/.test(clean)) { inRelated = ""; skipSub = false; curSense = null; return; }
        // 관용구·속담·합성어·파생어·번역·관련 표현 등은 뜻/예문이 아님
        inRelated = ""; skipSub = true; curSense = null;
        return;
      }
      if (!started) return;

      // 발음 · IPA (한 줄에 함께 붙어 나오기도 함: "IPA(표기): [...]발음: [...]")
      var im = line.match(/IPA\s*\(표기\)\s*:\s*\[([^\]]+)\]/);
      var pm = line.match(/발음\s*:\s*\[([^\]]+)\]/);
      if (im || pm) {
        if (im && !res.ipa) res.ipa = "[" + im[1].trim() + "]";
        if (pm && !res.pron) res.pron = "[" + pm[1].trim() + "]";
        return;
      }
      if (/^\(표준어|^표준어 규정|^IPA/.test(line)) return;

      // 관련 어휘 절 (유의어·반의어)
      if (inRelated === "syn" || inRelated === "ant") {
        var rm = line.match(/^(유의어|동의어|비슷한말|비슷한 말|반의어|반댓말)\s*:\s*(.+)$/);
        if (rm) addRelated(/^반/.test(rm[1]) ? "ant" : "syn", rm[2]);
        else addRelated(inRelated, line);
        return;
      }

      // 본문 줄에 바로 붙은 유의어·반의어
      var sm = line.match(/^(유의어|동의어|비슷한말|비슷한 말)\s*:\s*(.+)$/);
      if (sm) { addRelated("syn", sm[2]); return; }
      var am = line.match(/^(반의어|반댓말)\s*:\s*(.+)$/);
      if (am) { addRelated("ant", am[2]); return; }

      if (WIKI_META_RE.test(line)) return;
      if (/목록\s*:?$/.test(line)) return;
      if (skipSub || !curPos) return;
      // 표제어 + 로마자 표기 줄: "예쁘다 (yeppeuda) (연결형 예쁘니)"
      if (line.indexOf(word) === 0 && /^\S+\s*\([A-Za-z]/.test(line)) return;

      var isDef = false;
      var body = line;
      var nm = body.match(/^(\d+(?:-\d+)?)\.\s*(.+)$/);
      if (nm) { isDef = true; body = nm[2].trim(); }
      else if (/^\([^)]+\)/.test(body)) isDef = true;
      else if (!curSense) isDef = true;
      else if (!looksLikeExample(body)) isDef = true;

      if (isDef) {
        var dkey = squash(body).slice(0, 60);
        if (defSeen[dkey]) { curSense = null; return; }
        defSeen[dkey] = true;
        curSense = { def: body, ex: [] };
        curPos.senses.push(curSense);
      } else if (curSense) {
        var exText = body.replace(/\s*\(따옴◄[^)]*\)\s*$/, "").trim();
        if (exText && curSense.ex.indexOf(exText) === -1) curSense.ex.push(exText);
      }
    });

    res.syn = res.syn.slice(0, 10);
    res.ant = res.ant.slice(0, 8);
    res.posList.forEach(function (g) {
      g.senses.forEach(function (s) { s.ex = s.ex.slice(0, 4); });
      g.senses = g.senses.slice(0, 8);
    });
    return res;
  }

  /* 구조화에 실패했을 때 쓰는 예전 평문 정리 (발음·품사 머리글만 남김) */
  function cleanWikiExtract(text) {
    var lines = String(text || "").split("\n");
    var out = [];
    var started = false;
    var skipSection = false;
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      if (/^==\s*[^=]+\s*==$/.test(line)) {
        if (/^==\s*한국어\s*==$/.test(line)) { started = true; return; }
        if (started) skipSection = true;
        return;
      }
      if (!started) return;
      if (skipSection) return;
      if (/^===\s/.test(line)) {
        var head = line.replace(/=/g, "").trim();
        if (/^(한자|어원|발음|관용구|속담|합성어|파생어|유의어|반의어|번역)/.test(head)) return;
        out.push("[" + head + "]");
        return;
      }
      if (/IPA|발음\s*:/.test(line)) {
        var pron = line.match(/발음\s*:\s*\[([^\]]*)\]/);
        if (pron) out.push("발음 [" + pron[1] + "]");
        return;
      }
      out.push(line);
    });
    var seen = Object.create(null);
    var cleaned = [];
    out.forEach(function (l) {
      if (seen[l]) return;
      seen[l] = true;
      cleaned.push(l);
    });
    return cleaned.slice(0, 10).join("\n");
  }

  function fetchKoreanLive(word) {
    var key = "ko:" + word;
    if (liveCache[key]) return Promise.resolve(liveCache[key]);
    var url = "https://ko.wiktionary.org/w/api.php?action=query&format=json&prop=extracts&explaintext=1&redirects=1&origin=*&titles=" + encodeURIComponent(word);
    return fetchWithTimeout(url, 7000).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (data) {
      var pages = data && data.query && data.query.pages ? data.query.pages : {};
      var page = Object.keys(pages).map(function (k) { return pages[k]; })[0];
      if (!page || page.missing !== undefined || !page.extract) return null;
      var parsed = parseWikiExtract(page.extract, word);
      parsed.title = page.title || word;
      if (!parsed.posList.length && !parsed.syn.length && !parsed.ant.length && !parsed.pron) {
        var cleaned = cleanWikiExtract(page.extract);
        if (!cleaned) return null;
        parsed.text = cleaned;
      }
      liveCache[key] = parsed;
      return parsed;
    }).catch(function () { return null; });
  }

  /* ---------- 실시간: 국립국어원 표준국어대사전 (Apps Script 중계) ---------- */
  /* 주소는 사용자가 ⚙️ 설정에 붙여넣은 본인 Apps Script 웹앱 /exec URL 이다.
     인증키는 Apps Script 안에만 있고 이 앱·공개 저장소에는 들어오지 않는다.
     Apps Script ContentService 는 웹페이지 fetch(CORS)를 열어 주지 않아
     script 태그(JSONP, callback=...)로 받아온다. Apps Script 쪽도 callback 을 지원한다. */
  var STDICT_URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9._-]+\/s\/|macros\/s\/)[A-Za-z0-9_-]+\/exec$/;

  function normalizeStdictUrl(raw) {
    var u = String(raw || "").trim();
    if (!u) return "";
    if (u.indexOf("http://") === 0) u = "https://" + u.slice(7);
    return u.replace(/[?#].*$/, "").replace(/\/+$/, "");
  }
  function isValidStdictUrl(u) {
    return STDICT_URL_RE.test(String(u || ""));
  }
  function stdictUrlProblem(raw) {
    var u = normalizeStdictUrl(raw);
    if (!u) return "Apps Script 웹앱 주소를 입력해 주세요.";
    if (/\/dev$/.test(u)) return "끝이 /exec 인 주소를 넣어 주세요. (/dev 주소는 나만 볼 수 있어요.)";
    if (!isValidStdictUrl(u)) return "https://script.google.com/macros/s/…/exec 형식의 웹앱 주소를 넣어 주세요.";
    return "";
  }

  var stdictJsonpSeq = 0;
  function loadStdictJson(params, urlOverride) {
    return new Promise(function (resolve, reject) {
      var base = urlOverride || stdictUrl;
      if (!base) { reject(new Error("nourl")); return; }
      var cbName = "__nstStdict" + (++stdictJsonpSeq) + "_" + Math.floor(Math.random() * 1e6);
      var script = document.createElement("script");
      var finished = false;
      var timer = setTimeout(function () { finish(new Error("timeout")); }, 15000);
      function cleanup() {
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
      }
      function finish(err, data) {
        if (finished) return;
        finished = true;
        cleanup();
        if (err) reject(err); else resolve(data);
      }
      window[cbName] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error("network")); };
      var qs = [];
      Object.keys(params || {}).forEach(function (k) {
        qs.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])));
      });
      qs.push("callback=" + encodeURIComponent(cbName));
      script.src = base + (base.indexOf("?") === -1 ? "?" : "&") + qs.join("&");
      script.async = true;
      document.head.appendChild(script);
    });
  }

  function testStdictConnection(url) {
    return loadStdictJson({ ping: "1" }, url).then(function (data) {
      if (!data || data.ok !== true) {
        throw new Error((data && data.message) || "bad response");
      }
      return data;
    });
  }

  function normalizeStdictPayload(data, fallbackWord) {
    if (!data || data.ok !== true || !Array.isArray(data.items)) return null;
    var items = [];
    data.items.forEach(function (it) {
      if (!it) return;
      var rawSenses = Array.isArray(it.senses) ? it.senses : (it.senses ? [it.senses] : []);
      var senses = [];
      rawSenses.forEach(function (s) {
        if (!s) return;
        var def = String(s.def != null ? s.def : (s.definition != null ? s.definition : "")).trim();
        if (!def) return;
        var rawEx = Array.isArray(s.examples) ? s.examples : (s.examples ? [s.examples] : []);
        var exs = [];
        rawEx.forEach(function (ex) {
          var t = "";
          if (typeof ex === "string") t = ex;
          else if (ex && typeof ex === "object") t = String(ex.example || ex.text || "");
          t = t.trim();
          if (t && exs.indexOf(t) === -1) exs.push(t);
        });
        senses.push({
          no: String(s.no != null ? s.no : (s.sense_no || "")).trim(),
          def: def,
          type: String(s.type || "").trim(),
          pos: String(s.pos || "").trim(),
          examples: exs.slice(0, 3)
        });
      });
      if (!senses.length) return;
      items.push({
        word: String(it.word || fallbackWord || "").replace(/\^/g, " ").trim(),
        supNo: String(it.supNo != null ? it.supNo : (it.sup_no || "")).trim(),
        pos: String(it.pos || "").trim(),
        origin: String(it.origin || "").trim(),
        pronunciation: String(it.pronunciation || "").trim(),
        senses: senses
      });
    });
    if (!items.length) return null;
    return { word: String(data.word || fallbackWord || ""), items: items.slice(0, 4) };
  }

  function fetchStdictLive(word) {
    if (!stdictUrl) return Promise.resolve(null);
    var key = "st:" + word;
    if (key in stdictCache) return Promise.resolve(stdictCache[key]);
    return loadStdictJson({ q: word }).then(function (data) {
      var parsed = normalizeStdictPayload(data, word);
      if (parsed) stdictCache[key] = parsed;
      return parsed;
    }).catch(function () {
      return null;  // 연결 실패는 조용히 넘어가고 기존 내장·위키 풀이만 보여 준다
    });
  }

  /* ---------- 발음 ---------- */
  var currentAudio = null;
  var currentSpeakBtn = null;
  var wakeLockAudio = null;

  function clearSpeakBtn(btn) {
    if (!btn) return;
    btn.classList.remove("is-on");
    btn.classList.remove("is-playing");
    btn.removeAttribute("aria-busy");
  }

  /* audioUrl(Free Dictionary MP3)이 있으면 재생하고, 없거나 실패하면
     window.speechSynthesis(en-US / ko-KR)로 읽는다.
     지원하지 않는 환경에서는 조용히 아무 일도 하지 않는다(에러 방지). */
  function speakText(text, lang, audioUrl, btn) {
    if (!text) return;
    if (currentAudio) { try { currentAudio.pause(); } catch (e0) {} }
    if (currentSpeakBtn && currentSpeakBtn !== btn) clearSpeakBtn(currentSpeakBtn);
    if (btn) { clearSpeakBtn(btn); btn.classList.add("is-on"); btn.setAttribute("aria-busy", "true"); }
    currentSpeakBtn = btn || null;

    var finished = false;
    var finish = function () {
      if (finished) return;
      finished = true;
      clearSpeakBtn(btn);
      if (currentSpeakBtn === btn) currentSpeakBtn = null;
    };
    var hasSynth = ("speechSynthesis" in window) && (typeof window.SpeechSynthesisUtterance !== "undefined");
    var fellBack = false;

    function synth() {
      if (!hasSynth) { finish(); return; }
      try {
        if (btn) btn.classList.add("is-on");
        if (btn) btn.removeAttribute("aria-busy");
        window.speechSynthesis.cancel();
        var u = new window.SpeechSynthesisUtterance(String(text));
        u.lang = lang === "en" ? "en-US" : "ko-KR";
        u.rate = 0.92;
        u.onend = finish;
        u.onerror = finish;
        window.speechSynthesis.speak(u);
        // onend 가 오지 않는 기기에서도 버튼 색이 오래 남지 않게
        setTimeout(finish, 3200);
      } catch (e) { finish(); }
    }
    function fallback() {
      if (fellBack) return;
      fellBack = true;
      synth();
    }

    if (audioUrl) {
      try {
        var a = new Audio(audioUrl);
        currentAudio = a;
        a.preload = "auto";
        a.addEventListener("ended", finish, { once: true });
        a.addEventListener("error", fallback, { once: true });
        a.addEventListener("playing", function () { if (btn) btn.removeAttribute("aria-busy"); }, { once: true });
        var p = a.play();
        if (p && p.catch) p.catch(fallback);
        setTimeout(finish, 8000);
        return;
      } catch (e1) { /* 다음: 기기 음성 */ }
    }
    fallback();
  }

  /* ---------- 단어장 ---------- */
  function bookId(type, key) { return type + ":" + key; }

  function isSaved(type, key) {
    return book.some(function (b) { return b.id === bookId(type, key); });
  }

  function toggleBook(item) {
    var id = bookId(item.type, item.key);
    var idx = -1;
    for (var i = 0; i < book.length; i++) if (book[i].id === id) { idx = i; break; }
    if (idx >= 0) {
      book.splice(idx, 1);
      writeStore(KEY_BOOK, book);
      toast("단어장에서 뺐어요");
    } else {
      book.unshift({
        id: id, type: item.type, title: item.title, sub: item.sub || "",
        query: item.query || item.title, at: Date.now()
      });
      writeStore(KEY_BOOK, book);
      toast("⭐ 단어장에 담았어요");
    }
    updateBookCount();
  }

  function updateBookCount() {
    var n = book.length;
    el.bookCount.textContent = String(n);
    el.bookCount.hidden = n === 0;
    if (state.view === "book") renderBook();
    if (state.view === "home") renderBookHome();
  }

  /* ---------- 렌더: 공통 조각 ---------- */
  function starButton(type, key, title, sub, query) {
    var on = isSaved(type, key);
    return '<button class="icon-btn star-btn' + (on ? " is-on" : "") + '" type="button" ' +
      'data-star="1" data-type="' + type + '" data-key="' + escapeHtml(key) + '" ' +
      'data-title="' + escapeHtml(title) + '" data-sub="' + escapeHtml(sub || "") + '" ' +
      'data-query="' + escapeHtml(query || title) + '" ' +
      'aria-pressed="' + (on ? "true" : "false") + '" aria-label="' + (on ? "단어장에서 빼기" : "단어장에 담기") + '">' +
      icon(on ? "starFilled" : "star") + "</button>";
  }

  function sectionWrap(type, title, count, note, inner) {
    return '<section class="sec ' + type + '">' +
      '<div class="sec-head"><span class="sec-dot"></span><h3>' + title + "</h3>" +
      '<span class="sec-count">' + count + "</span>" +
      (note ? '<span class="sec-note">' + escapeHtml(note) + "</span>" : "") +
      "</div>" + inner + "</section>";
  }

  /* ---------- 렌더: 공통 조각 (발음 버튼 · 비슷한 말 칩) ---------- */
  function speakPillBtn(text, lang, audioUrl) {
    var cls = lang === "en" ? "speak-pill en-speak" : "speak-pill ko-speak";
    return '<button class="' + cls + '" type="button" data-speak="' + escapeHtml(text) +
      '" data-lang="' + lang + '" data-audio="' + escapeHtml(audioUrl || "") +
      '" aria-label="' + escapeHtml(text) + ' 발음 듣기">' + icon("sound") + "<span>발음 듣기</span></button>";
  }

  function mergeUnique(a, b) {
    var out = [], seen = Object.create(null);
    (a || []).concat(b || []).forEach(function (x) {
      var s = String(x == null ? "" : x).trim();
      if (!s) return;
      var k = squash(s);
      if (seen[k]) return;
      seen[k] = true;
      out.push(s);
    });
    return out;
  }

  /* 비슷한 말·반대말 칩 — 누르면 그 낱말로 바로 검색 */
  function chipsField(syn, ant) {
    syn = syn || []; ant = ant || [];
    if (!syn.length && !ant.length) return "";
    var html = '<div class="field"><div class="field-label">비슷한 말 · 반대말 <span class="ko-only">눌러서 바로 찾기</span></div><div class="tag-row">';
    if (syn.length) {
      html += '<span class="tag-group"><span class="tag-label">비슷한 말</span>';
      syn.forEach(function (s) {
        html += '<button class="tag syn" type="button" data-search="' + escapeHtml(s) + '">' + escapeHtml(s) + "</button>";
      });
      html += "</span>";
    }
    if (ant.length) {
      html += '<span class="tag-group"><span class="tag-label">반대말</span>';
      ant.forEach(function (s) {
        html += '<button class="tag ant" type="button" data-search="' + escapeHtml(s) + '">' + escapeHtml(s) + "</button>";
      });
      html += "</span>";
    }
    html += "</div></div>";
    return html;
  }

  /* 영영 뜻 중복 비교용: 소문자·기호 제거·관사/전치사 빼고 낱말 묶음을 정렬 */
  function defKey(text) {
    return squash(text).replace(/[^a-z0-9가-힣\s]/g, " ").split(/\s+/)
      .filter(function (t) { return t && !/^(a|an|the|to|of|or|and|in|on|for|with|that|some|something|be|is)$/.test(t); })
      .sort().join(" ");
  }

  function exampleKey(text) {
    return squash(text).replace(/[^a-z0-9가-힣\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  /* ---------- 렌더: 영어 카드 ---------- */
  function renderEnglishEntry(entry, live, liveState) {
    var word = entry ? entry.w : (live ? live.word : "");
    var koMeanings = entry ? (entry.ko || []) : [];
    var pos = entry ? entry.p : "";
    var liveDefs = live && live.defs ? live.defs : [];
    var liveEx = live && live.examples ? live.examples : [];
    var liveSyn = live && live.syn ? live.syn : [];
    var liveAnt = live && live.ant ? live.ant : [];

    // 내장 영영 뜻을 먼저, 실시간 영영 뜻은 중복을 빼고 뒤에 덧붙인다.
    var defs = [];
    var seenDef = Object.create(null);
    (entry && entry.defs ? entry.defs : []).forEach(function (d) {
      var k = defKey(d);
      if (!k || seenDef[k]) return;
      seenDef[k] = true;
      defs.push({ pos: "", text: d });
    });
    var builtinDefCount = defs.length;
    var extraCap = builtinDefCount ? 6 : 60;   // 내장 밖 낱말은 뜻을 모두 보여 준다
    var extra = 0;
    liveDefs.forEach(function (d) {
      if (extra >= extraCap) return;
      var k = defKey(d.text);
      if (!k || seenDef[k]) return;
      seenDef[k] = true;
      defs.push({ pos: d.pos || "", text: d.text });
      extra++;
    });

    var examples = [];
    var seenEx = Object.create(null);
    function addExample(en, ko) {
      var k = exampleKey(en);
      if (!k || seenEx[k]) return;
      seenEx[k] = true;
      examples.push({ en: en, ko: ko || "" });
    }
    (entry && entry.ex ? entry.ex : []).forEach(function (pair) { addExample(pair[0], pair[1] || ""); });
    liveEx.forEach(function (ex) { addExample(ex.en, ex.ko || ""); });
    examples = examples.slice(0, 6);

    var phonetic = (entry && entry.ph) || (live && live.phonetic) || "";
    var audio = (live && live.audio) || "";

    var senses = (entry && entry.senses && entry.senses.length) ? entry.senses : [{ pos: pos, means: koMeanings }];
    var subMeans = [];
    senses.forEach(function (s) {
      if (!s.means.length) return;
      subMeans.push((s.pos ? s.pos + " " : "") + s.means.slice(0, 3).join(", "));
    });
    var savedSub = subMeans.join(" / ") || firstSentence(defs.length ? defs[0].text : "", 48);

    var html = '<article class="entry">';
    html += '<div class="entry-top"><div class="entry-title-wrap">';
    html += '<div class="entry-word en-word">' + escapeHtml(word) + "</div>";
    html += '<div class="phonetic">';
    if (phonetic) html += '<span class="phonetic-text">' + escapeHtml(phonetic) + "</span>";
    html += speakPillBtn(word, "en", audio);
    html += "</div>";
    html += "</div>";
    html += starButton("en", word.toLowerCase(), word, savedSub, word);
    html += "</div>";

    if (koMeanings.length) {
      html += '<div class="field"><div class="field-label">한국어 뜻 <span class="ko-only">Korean</span></div><div class="field-body ko-meanings">';
      senses.forEach(function (s) {
        if (!s.means.length) return;
        html += '<div class="sense">' +
          (s.pos ? '<span class="sense-pos">' + escapeHtml(s.pos) + "</span>" : "") +
          '<span class="sense-means">' + s.means.map(escapeHtml).join('<span class="sense-sep">·</span>') + "</span>" +
          "</div>";
      });
      html += "</div></div>";
    } else if (!entry) {
      html += '<div class="field"><div class="field-label">한국어 뜻</div><div class="field-body" style="color:var(--ink-3)">내장 사전에 아직 없는 낱말이에요. 영영 뜻으로 확인해 보세요.</div></div>';
    }

    if (defs.length) {
      html += '<div class="field"><div class="field-label">영영 뜻 <span class="ko-only">English definition</span></div><ul class="def-list">';
      var prevPos = "";
      defs.forEach(function (d, i) {
        var badge = "";
        if (d.pos && d.pos !== prevPos) badge = '<span class="def-pos">' + escapeHtml(EN_POS_KO[d.pos] ? EN_POS_KO[d.pos] + " · " + d.pos : d.pos) + "</span>";
        if (d.pos) prevPos = d.pos;
        html += '<li><span class="num">' + (i + 1) + "</span><span>" + badge + escapeHtml(d.text) + "</span></li>";
      });
      html += "</ul></div>";
    }

    html += chipsField(liveSyn, liveAnt);

    if (examples.length) {
      html += '<div class="field"><div class="field-label">예문 <span class="ko-only">Examples</span></div><div class="examples">';
      examples.forEach(function (ex) {
        html += '<div class="example"><div class="ex-en">' + escapeHtml(ex.en) + "</div>" +
          (ex.ko ? '<div class="ex-ko">' + escapeHtml(ex.ko) + "</div>" : "") + "</div>";
      });
      html += "</div></div>";
    }

    html += "</article>";
    return html;
  }

  /* ---------- 렌더: 한 → 영 카드 (🇺🇸 영어로) ---------- */
  function renderKo2EnCard(q, cand, alts) {
    var word = cand.w;
    var entry = cand.entry || null;
    var live = (state.ko2enLive && state.ko2enLive.word &&
      state.ko2enLive.word.toLowerCase() === word.toLowerCase()) ? state.ko2enLive : null;
    var liveDefs = live && live.defs ? live.defs : [];
    var liveEx = live && live.examples ? live.examples : [];
    var liveSyn = live && live.syn ? live.syn : [];
    var liveAnt = live && live.ant ? live.ant : [];

    // 영영 뜻: 내장 → 실시간 순, 중복은 빼고 이 카드에서는 3개까지
    var defs = [];
    var seenDef = Object.create(null);
    (entry && entry.defs ? entry.defs : []).forEach(function (d) {
      var k = defKey(d);
      if (!k || seenDef[k] || defs.length >= 3) return;
      seenDef[k] = true;
      defs.push({ pos: "", text: d });
    });
    liveDefs.forEach(function (d) {
      if (defs.length >= 3) return;
      var k = defKey(d.text);
      if (!k || seenDef[k]) return;
      seenDef[k] = true;
      defs.push({ pos: d.pos || "", text: d.text });
    });

    // 한국어 뜻: 내장 뜻이 있으면 품사별로, 없으면 찾아본 한국어 낱말(q)을 그대로
    var senses = [];
    if (entry && entry.senses && entry.senses.length) {
      entry.senses.forEach(function (s) {
        if (s.means && s.means.length) senses.push(s);
      });
    }
    if (!senses.length) {
      var lpos = "";
      for (var i = 0; i < liveDefs.length; i++) {
        if (liveDefs[i].pos) { lpos = EN_POS_KO[liveDefs[i].pos] || liveDefs[i].pos; break; }
      }
      senses.push({ pos: lpos, means: [q] });
    }
    var subMeans = senses.map(function (s) {
      return (s.pos ? s.pos + " " : "") + (s.means || []).slice(0, 3).join(", ");
    }).filter(Boolean);
    var savedSub = subMeans.join(" / ") || firstSentence(defs.length ? defs[0].text : "", 48) || q;

    var phonetic = (entry && entry.ph) || (live && live.phonetic) || "";
    var audio = (live && live.audio) || "";

    var html = '<article class="entry k2e-card">';
    html += '<div class="entry-top"><div class="entry-title-wrap">';
    html += '<div class="k2e-wordline">';
    html += '<span class="k2e-ko">' + escapeHtml(q) + '</span>';
    html += '<span class="k2e-arrow" aria-hidden="true">→</span>';
    html += '<button class="entry-word en-word k2e-word" type="button" data-search="' + escapeHtml(word) +
      '" aria-label="' + escapeHtml(word) + ' 영어 사전에서 자세히 보기">' + escapeHtml(word) + '</button>';
    html += '</div>';
    if (phonetic || live || state.ko2enLiveState === "loading") {
      html += '<div class="phonetic">';
      if (phonetic) html += '<span class="phonetic-text">' + escapeHtml(phonetic) + '</span>';
      html += speakPillBtn(word, "en", audio);
      html += '</div>';
    }
    html += '</div>';
    html += starButton("en", word.toLowerCase(), word, savedSub, word);
    html += '</div>';

    html += '<div class="field"><div class="field-label">한국어 뜻</div><div class="field-body ko-meanings">';
    senses.forEach(function (s) {
      html += '<div class="sense' + (s.pos ? "" : " no-pos") + '">' +
        (s.pos ? '<span class="sense-pos">' + escapeHtml(s.pos) + '</span>' : '') +
        '<span class="sense-means">' + (s.means || []).map(escapeHtml).join('<span class="sense-sep">·</span>') + '</span>' +
        '</div>';
    });
    html += '</div></div>';

    if (defs.length) {
      html += '<div class="field"><div class="field-label">영영 뜻 <span class="ko-only">English definition</span></div><ul class="def-list">';
      var prevPos = "";
      defs.forEach(function (d, idx) {
        var badge = "";
        if (d.pos && d.pos !== prevPos) badge = '<span class="def-pos">' + escapeHtml(EN_POS_KO[d.pos] ? EN_POS_KO[d.pos] + " · " + d.pos : d.pos) + '</span>';
        if (d.pos) prevPos = d.pos;
        html += '<li><span class="num">' + (idx + 1) + '</span><span>' + badge + escapeHtml(d.text) + '</span></li>';
      });
      html += '</ul></div>';
    } else if (state.ko2enLiveState === "loading") {
      html += '<div class="field"><div class="field-label">영영 뜻 <span class="ko-only">English definition</span></div>' +
        '<div class="skel" style="height:13px;width:88%;margin-bottom:8px"></div>' +
        '<div class="skel" style="height:13px;width:64%"></div></div>';
    } else if (state.ko2enLiveState === "failed" && !entry) {
      html += '<div class="live-status" style="margin-top:10px"><span>영어사전에 연결하지 못해 영어 낱말만 보여 주고 있어요.</span></div>';
    }

    html += chipsField(liveSyn.slice(0, 6), liveAnt.slice(0, 4));

    var examples = [];
    var seenEx = Object.create(null);
    function addExample(en, ko) {
      var k = exampleKey(en);
      if (!k || seenEx[k] || examples.length >= 2) return;
      seenEx[k] = true;
      examples.push({ en: en, ko: ko || "" });
    }
    (entry && entry.ex ? entry.ex : []).forEach(function (pair) { addExample(pair[0], pair[1] || ""); });
    /* 내장 예문이 없을 때만 실시간 예문을 1개 보여 준다 (영어사전의 긴 예문까지 늘어놓지 않도록) */
    if (!examples.length) liveEx.slice(0, 1).forEach(function (ex) { addExample(ex.en, ex.ko || ""); });
    if (examples.length) {
      html += '<div class="field"><div class="field-label">예문 <span class="ko-only">Examples</span></div><div class="examples">';
      examples.forEach(function (ex) {
        html += '<div class="example"><div class="ex-en">' + escapeHtml(ex.en) + '</div>' +
          (ex.ko ? '<div class="ex-ko">' + escapeHtml(ex.ko) + '</div>' : '') + '</div>';
      });
      html += '</div></div>';
    }

    if (alts && alts.length) {
      html += '<div class="field k2e-alts"><div class="field-label">다른 영어 표현 <span class="ko-only">눌러서 바로 찾기</span></div><div class="tag-row">';
      alts.forEach(function (c) {
        html += '<button class="tag k2e-alt" type="button" data-search="' + escapeHtml(c.w) + '">' + escapeHtml(c.w) + '</button>';
      });
      html += '</div></div>';
    }

    html += '<div class="k2e-foot"><button class="k2e-more" type="button" data-search="' + escapeHtml(word) +
      '">영어 사전에서 ‘' + escapeHtml(word) + '’ 더 보기 →</button></div>';
    html += '</article>';
    return html;
  }

  function renderKo2EnSection(q) {
    var k = state.ko2en;
    var cands = (k && k.cands) || [];
    var loading = state.ko2enState === "loading";
    var inner = "";
    if (cands.length) {
      inner = renderKo2EnCard(q, cands[0], cands.slice(1));
      if (state.ko2enOffline) {
        inner += '<div class="live-status" style="padding-left:4px">실시간 한영 조회에 연결하지 못해 내장 사전에서 찾은 영어 낱말만 보여 주고 있어요.</div>';
      }
    } else if (loading) {
      inner = '<div class="section-loading"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
    } else {
      inner = '<div class="empty">‘' + escapeHtml(q) + '’을(를) 영어로 찾지 못했어요.<br>' +
        (state.ko2enOffline ? '인터넷에 연결되면 다시 찾아볼 수 있어요.' : '다른 낱말로 찾아보세요.') + '</div>';
    }
    var count = cands.length || (loading ? "…" : 0);
    return sectionWrap("ko2en", "🇺🇸 영어로", count, "‘" + q + "’의 영어 표현", inner);
  }

  /* ---------- 렌더: 사자성어 · 속담 카드 ---------- */
  function hanjaCells(h) {
    var out = "";
    for (var i = 0; i < h.length; i++) {
      var c = h[i];
      if (!isCJK(c)) continue;
      var hit = hanjaByChar[c];
      var hun = "", eum = "";
      if (hit) { hun = hit.h || ""; eum = hit.e || ""; }
      else if (HUN_FALLBACK[c]) { hun = HUN_FALLBACK[c][0]; eum = HUN_FALLBACK[c][1]; }
      var reading = hun && eum ? hun + " " + eum : (hun || eum);
      out += '<span class="hanja-cell"><b>' + escapeHtml(c) + "</b>" +
        (reading ? '<em>' + escapeHtml(reading) + "</em>" : "") + "</span>";
    }
    return out;
  }

  function renderStoryEntry(entry) {
    var isIdiom = entry.kind === "idiom";
    var kindLabel = KIND_LABEL[entry.kind] || "";
    var sub = kindLabel + " · " + firstSentence(entry.def, 52);

    var html = '<article class="entry story-entry ' + entry.kind + '">';
    html += '<div class="entry-top"><div class="entry-title-wrap">';
    html += '<div class="entry-word">' + escapeHtml(entry.w) +
      '<span class="kind-tag ' + entry.kind + '">' + kindLabel + "</span></div>";
    html += '<div class="sub-meta">';
    html += '<button class="icon-btn speak-btn speak-sm ko-speak" type="button" data-speak="' + escapeHtml(entry.w) + '" data-lang="ko" data-audio="" aria-label="' + escapeHtml(entry.w) + ' 읽어 주기">' + icon("wave") + "</button>";
    if (isIdiom && entry.h) {
      html += '<span class="hanja-origin">한자 <span class="hanja-mini">' + escapeHtml(entry.h) + "</span></span>";
    }
    html += "</div></div>";
    html += starButton("ko", entry.w, entry.w, sub, entry.w);
    html += "</div>";

    if (entry.def) {
      html += '<div class="field"><div class="field-label">뜻</div><div class="field-body">' + escapeHtml(entry.def) + "</div></div>";
    }

    if (isIdiom && entry.h) {
      html += '<div class="field"><div class="field-label">한자 풀이 <span class="ko-only">한 글자씩</span></div>' +
        '<div class="hanja-cells">' + hanjaCells(entry.h) + "</div></div>";
    }

    if (entry.origin) {
      html += '<div class="field"><div class="field-label">유래</div><div class="field-body story-body">' + escapeHtml(entry.origin) + "</div></div>";
    }

    if (entry.usage) {
      html += '<div class="field"><div class="field-label">이럴 때 써요</div><div class="field-body story-body when-body">' + escapeHtml(entry.usage) + "</div></div>";
    }

    if (entry.ex) {
      html += '<div class="field"><div class="field-label">예문</div><div class="examples"><div class="example">' +
        '<div class="ex-en" style="font-size:15.5px">' + escapeHtml(entry.ex) + "</div></div></div></div>";
    }

    if ((entry.syn && entry.syn.length) || (entry.ant && entry.ant.length)) {
      html += '<div class="field"><div class="field-label">비슷한 말 · 반대말</div><div class="tag-row">';
      if (entry.syn && entry.syn.length) {
        html += '<span class="tag-label">비슷한 말</span>';
        entry.syn.forEach(function (s) { html += '<span class="tag syn">' + escapeHtml(s) + "</span>"; });
      }
      if (entry.ant && entry.ant.length) {
        html += '<span class="tag-label" style="margin-left:6px">반대말</span>';
        entry.ant.forEach(function (s) { html += '<span class="tag ant">' + escapeHtml(s) + "</span>"; });
      }
      html += "</div></div>";
    }

    html += "</article>";
    return html;
  }

  /* ---------- 렌더: 국어 카드 ---------- */
  function isSimilarDef(a, b) {
    var sa = squash(a).replace(/[.。]/g, ""), sb = squash(b).replace(/[.。]/g, "");
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    if (sa.length >= 5 && sb.length >= 5 && (sa.indexOf(sb) !== -1 || sb.indexOf(sa) !== -1)) return true;
    return sa.length >= 10 && sa.slice(0, 10) === sb.slice(0, 10);
  }

  /* 표준국어대사전 뜻풀이가 내장 뜻과 똑같은 글일 때만 중복으로 본다(공식 풀이가 더 길면 그대로 보여 준다) */
  function sameDef(a, b) {
    var sa = squash(a).replace(/[.。·…]/g, ""), sb = squash(b).replace(/[.。·…]/g, "");
    return !!sa && sa === sb;
  }

  function renderStdictBox(stdict, entry) {
    if (!stdict || !stdict.items || !stdict.items.length) return "";
    var inner = "";
    var shown = 0;
    stdict.items.forEach(function (it) {
      var senses = (it.senses || []).filter(function (s) {
        if (entry && entry.def && sameDef(s.def, entry.def)) return false;
        return true;
      });
      if (!senses.length || shown >= 12) return;
      var originCjk = /[\u4e00-\u9fff]/.test(it.origin || "");
      inner += '<div class="stdict-item"><div class="stdict-item-head">' +
        '<span class="stdict-word">' + escapeHtml(it.word) +
        (it.supNo && it.supNo !== "0" ? "<sup>" + escapeHtml(it.supNo) + "</sup>" : "") + "</span>" +
        (it.pos ? '<span class="sense-pos">' + escapeHtml(it.pos) + "</span>" : "") +
        (it.origin ? '<span class="stdict-origin">원어 <b' + (originCjk ? "" : ' class="stdict-origin-word"') + ">" + escapeHtml(it.origin) + "</b></span>" : "") +
        (it.pronunciation ? '<span class="stdict-pron">[' + escapeHtml(it.pronunciation) + "]</span>" : "") +
        '</div><ol class="stdict-senses">';
      senses.forEach(function (s) {
        if (shown >= 12) return;
        shown++;
        inner += '<li class="stdict-sense"><div class="stdict-def-row">' +
          (s.pos && s.pos !== it.pos ? '<span class="sense-pos">' + escapeHtml(s.pos) + "</span>" : "") +
          (s.type && s.type !== "일반어" ? '<span class="stdict-type">' + escapeHtml(s.type) + "</span>" : "") +
          '<span class="stdict-def">' + escapeHtml(s.def) + "</span></div>";
        if (s.examples && s.examples.length) {
          inner += '<ul class="wiki-exs stdict-exs">' + s.examples.map(function (ex) {
            return "<li>" + escapeHtml(ex) + "</li>";
          }).join("") + "</ul>";
        }
        inner += "</li>";
      });
      inner += "</ol></div>";
    });
    if (!shown) return "";
    return '<div class="stdict-box"><div class="stdict-head">' + icon("book") +
      '<span>표준국어대사전 풀이</span><span class="stdict-source">국립국어원</span></div>' +
      '<div class="stdict-body">' + inner + "</div>" +
      '<div class="wiki-note">국립국어원 표준국어대사전 공식 풀이예요.</div></div>';
  }

  function renderWikiBox(live, entry, stdict) {
    if (!live) return "";
    var groups = live.posList || [];
    var skipDefs = [];
    if (entry && entry.def) skipDefs.push(entry.def);
    if (stdict && stdict.items) {
      stdict.items.forEach(function (it) {
        (it.senses || []).forEach(function (s) { if (s.def) skipDefs.push(s.def); });
      });
    }
    var inner = "";
    var shown = 0;
    groups.forEach(function (g) {
      var senses = (g.senses || []).filter(function (s) {
        for (var i = 0; i < skipDefs.length; i++) {
          if (isSimilarDef(s.def, skipDefs[i])) return false;
        }
        return true;
      });
      if (!senses.length) return;
      inner += '<div class="wiki-pos"><div class="wiki-pos-head"><span class="sense-pos">' + escapeHtml(g.pos) + "</span></div><div class=\"wiki-senses\">";
      senses.forEach(function (s) {
        inner += '<div class="wiki-sense"><div class="wiki-def">' + escapeHtml(s.def) + "</div>";
        if (s.ex && s.ex.length) {
          inner += '<ul class="wiki-exs">' + s.ex.map(function (ex) {
            return "<li>" + escapeHtml(ex) + "</li>";
          }).join("") + "</ul>";
        }
        inner += "</div>";
        shown++;
      });
      inner += "</div></div>";
    });
    if (shown) {
      return '<div class="wiki-box"><div class="wiki-head">' + icon("wiki") + " 위키낱말사전 풀이</div>" +
        '<div class="wiki-body wiki-structured">' + inner + "</div>" +
        '<div class="wiki-note">뜻이 더 여러 가지일 수 있어요.</div></div>';
    }
    if (live.text) {
      return '<div class="wiki-box"><div class="wiki-head">' + icon("wiki") + " 위키낱말사전 풀이</div>" +
        '<div class="wiki-body">' + renderWikiLines(live.text, entry && entry.def) + "</div>" +
        '<div class="wiki-note">뜻이 더 여러 가지일 수 있어요.</div></div>';
    }
    return "";
  }

  function renderKoreanEntry(entry, live, liveState, stdict, stdictState) {
    if (entry && (entry.kind === "idiom" || entry.kind === "proverb")) return renderStoryEntry(entry);
    var hasStdict = !!(stdict && stdict.items && stdict.items.length);
    var stFirst = hasStdict ? stdict.items[0] : null;
    var word = entry ? entry.w : (live ? live.title : (stdict ? stdict.word : ""));
    var pos = entry && entry.p ? entry.p : "";
    var def = entry ? entry.def : "";
    var livePos = live && live.posList ? live.posList : [];
    var syn = mergeUnique(entry && entry.syn, live && live.syn);
    var ant = mergeUnique(entry && entry.ant, live && live.ant);
    var pron = (live && live.pron) || (stFirst && stFirst.pronunciation ? "[" + stFirst.pronunciation + "]" : "");
    var wikiFirstDef = "";
    livePos.forEach(function (g) {
      if (!wikiFirstDef && g.senses && g.senses.length) wikiFirstDef = g.senses[0].def;
    });
    var stFirstDef = stFirst && stFirst.senses && stFirst.senses.length ? stFirst.senses[0].def : "";
    var posLabel = pos || (stFirst && stFirst.pos ? stFirst.pos : "") || (livePos.length ? livePos[0].pos : "");
    var sub = (posLabel ? posLabel + " · " : "") + firstSentence(def || stFirstDef || wikiFirstDef || (live && live.text) || "", 52);

    var hanjaOrigin = entry && entry.h ? entry.h : "";
    if (!hanjaOrigin && stFirst && /[\u4e00-\u9fff]/.test(stFirst.origin || "")) hanjaOrigin = stFirst.origin;

    var html = '<article class="entry">';
    html += '<div class="entry-top"><div class="entry-title-wrap">';
    html += '<div class="entry-word">' + escapeHtml(word) +
      (pos ? '<span class="pos">' + escapeHtml(pos) + "</span>" : "") + "</div>";
    html += '<div class="sub-meta">';
    html += '<span class="pron-wrap">';
    if (pron) html += '<span class="pron" title="' + escapeHtml((live && live.ipa) ? "IPA " + live.ipa : "") + '">' + escapeHtml(pron) + "</span>";
    html += speakPillBtn(word, "ko", "");
    html += "</span>";
    if (hanjaOrigin) {
      html += '<span class="hanja-origin">한자 <span class="hanja-mini">' + escapeHtml(hanjaOrigin) + "</span></span>";
    }
    html += "</div>";
    html += "</div>";
    html += starButton("ko", word, word, sub, word);
    html += "</div>";

    if (def) {
      html += '<div class="field"><div class="field-label">뜻</div><div class="field-body">' + escapeHtml(def) + "</div></div>";
    }

    if (entry && entry.ex) {
      html += '<div class="field"><div class="field-label">예문</div><div class="examples"><div class="example">' +
        '<div class="ex-en" style="font-size:15.5px">' + escapeHtml(entry.ex) + "</div></div></div></div>";
    }

    html += chipsField(syn, ant);

    // 표준국어대사전 공식 풀이 (설정한 Apps Script 주소가 있을 때)
    if (hasStdict) {
      html += renderStdictBox(stdict, entry);
    } else if (stdictState === "loading") {
      html += '<div class="stdict-box"><div class="stdict-head">' + icon("book") +
        '<span>표준국어대사전</span></div>' +
        '<div class="skel" style="height:13px;width:86%;margin-bottom:8px"></div>' +
        '<div class="skel" style="height:13px;width:62%"></div></div>';
    }

    // 위키낱말사전 실시간 풀이 (발음·품사별 뜻·예문·유의어·반의어를 구조화해 표시)
    if (liveState === "loading") {
      html += '<div class="wiki-box"><div class="wiki-head">' + icon("wiki") + " 위키낱말사전</div>" +
        '<div class="skel" style="height:13px;width:88%;margin-bottom:8px"></div>' +
        '<div class="skel" style="height:13px;width:70%;margin-bottom:8px"></div>' +
        '<div class="skel" style="height:13px;width:80%"></div></div>';
    } else if (live) {
      html += renderWikiBox(live, entry, stdict);
    } else if ((liveState === "done" || liveState === "failed") && entry && entry.def) {
      html += '<div class="live-status" style="margin-top:12px;font-size:12.5px">위키낱말사전에서 더 찾지 못했어요.</div>';
    } else if (liveState === "failed" && !entry && !hasStdict) {
      html += '<div class="empty">국어 사전에서 <b>' + escapeHtml(word) + "</b>을(를) 찾지 못했어요.</div>";
    }

    html += "</article>";
    return html;
  }

  /* ---------- 렌더: 한자 어원 이야기 (상형 · 회의 · 지사 · 형성) ---------- */
  var ETYM_TYPE_HANJA = { "상형자": "象形", "지사자": "指事", "회의자": "會意", "형성자": "形聲" };
  var FIG_BASE = '<rect x="2" y="2" width="228" height="164" rx="18" fill="#FFFDF7" stroke="#E6DAC2" stroke-width="3"/>';
  /* 대표 상형·회의 한자의 깔끔한 픽토그램 (232×168) */
  var ETYM_FIG = {
    "日": FIG_BASE + '<circle cx="116" cy="84" r="40" fill="#F6C453"/><circle cx="116" cy="84" r="27" fill="#FBE08F"/><g fill="none" stroke="#E8B84B" stroke-width="6" stroke-linecap="round"><path d="M116 20v14"/><path d="M116 134v14"/><path d="M52 84h14"/><path d="M166 84h14"/><path d="M71 39l10 10"/><path d="M151 119l10 10"/><path d="M161 39l-10 10"/><path d="M81 119l-10 10"/></g>',
    "月": FIG_BASE + '<path d="M138 30a58 58 0 100 108 46 46 0 010-108z" fill="#F6DFA0" stroke="#E0C169" stroke-width="5"/><circle cx="108" cy="64" r="6" fill="#EED07A"/><circle cx="92" cy="94" r="5" fill="#EED07A"/>',
    "山": FIG_BASE + '<path d="M22 142h188" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/><path d="M18 142L76 58l28 42 24-54 56 96z" fill="#B7CFA0" stroke="#7C9C63" stroke-width="5" stroke-linejoin="round"/><path d="M128 46l16 26-24 4-4-14z" fill="#FFFDF7" opacity=".85"/><path d="M76 58l12 18-20 2z" fill="#FFFDF7" opacity=".75"/>',
    "水": FIG_BASE + '<g fill="none" stroke-linecap="round"><path d="M50 56c18-16 36-16 54 0s36 16 54 0 30-14 36-8" stroke="#7FA9C6" stroke-width="10"/><path d="M38 94c18-16 36-16 54 0s36 16 54 0 36-16 48-4" stroke="#9CC0D8" stroke-width="10"/><path d="M50 132c18-16 36-16 54 0s36 16 54 0 30-14 36-8" stroke="#B7D4E5" stroke-width="10"/></g>',
    "火": FIG_BASE + '<path d="M116 24c16 28 38 40 38 68 0 24-18 42-38 42s-38-18-38-42c0-16 8-26 16-36 4 12 10 16 16 18-2-18 2-36 6-50z" fill="#E58A4E" stroke="#C2613F" stroke-width="5" stroke-linejoin="round"/><path d="M116 88c8 12 18 16 18 30 0 12-8 20-18 20s-18-8-18-20c0-10 10-16 18-30z" fill="#F8D477"/>',
    "木": FIG_BASE + '<path d="M116 138V66" stroke="#9C8250" stroke-width="12" stroke-linecap="round"/><path d="M116 98L84 74M116 112l34-24" stroke="#9C8250" stroke-width="8.5" stroke-linecap="round"/><ellipse cx="116" cy="52" rx="30" ry="20" fill="#CBB584"/><ellipse cx="82" cy="66" rx="21" ry="14" fill="#D8C79B"/><ellipse cx="150" cy="74" rx="19" ry="13" fill="#CBB584"/><path d="M34 140h164" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/>',
    "人": FIG_BASE + '<circle cx="122" cy="42" r="14" fill="#C2613F"/><path d="M122 58v46" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/><path d="M122 104l-18 38M122 104l18 38" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/><path d="M122 70l-22 16M122 70l22 16" stroke="#C2613F" stroke-width="9" stroke-linecap="round"/>',
    "大": FIG_BASE + '<circle cx="116" cy="38" r="14" fill="#C2613F"/><path d="M116 54v48" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/><path d="M116 68L66 84M116 68l50 16" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/><path d="M116 102L80 142M116 102l36 40" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/>',
    "小": FIG_BASE + '<circle cx="116" cy="90" r="18" fill="#C2613F"/><circle cx="66" cy="64" r="11" fill="#D58C6E"/><circle cx="166" cy="64" r="11" fill="#D58C6E"/>',
    "口": FIG_BASE + '<rect x="62" y="46" width="108" height="78" rx="24" fill="#F6C9B4" stroke="#C2613F" stroke-width="7"/><path d="M80 100c20 8 52 8 72 0" stroke="#C2613F" stroke-width="5" stroke-linecap="round" fill="none"/>',
    "目": FIG_BASE + '<path d="M28 84c30-42 146-42 176 0-30 42-146 42-176 0z" fill="#FFFDF7" stroke="#8C7B5A" stroke-width="6"/><circle cx="116" cy="84" r="24" fill="#7C9C63"/><circle cx="116" cy="84" r="10" fill="#3A3122"/><circle cx="107" cy="75" r="5" fill="#FFFDF7"/>',
    "耳": FIG_BASE + '<path d="M132 34c30 0 48 24 48 54 0 26-12 40-28 48-10 5-14 14-16 22-4 10-16 12-24 4-6-6-6-18 2-26" fill="#F6D9C6" stroke="#C2613F" stroke-width="7" stroke-linecap="round"/><path d="M134 64c14 2 22 14 20 28-2 10-10 16-18 18" fill="none" stroke="#D58C6E" stroke-width="6" stroke-linecap="round"/>',
    "手": FIG_BASE + '<rect x="72" y="82" width="88" height="56" rx="24" fill="#F6D9C6" stroke="#C2613F" stroke-width="7"/><path d="M84 84V52M104 84V40M124 84V38M144 84V52" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/><path d="M166 100l18-20" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/>',
    "足": FIG_BASE + '<path d="M92 36v52l-20 34c-6 10 0 22 12 22h76c12 0 20-10 14-20l-18-30V36" fill="#F6D9C6" stroke="#C2613F" stroke-width="7" stroke-linejoin="round"/><path d="M84 126h80" stroke="#D58C6E" stroke-width="5" stroke-linecap="round"/>',
    "女": FIG_BASE + '<circle cx="116" cy="44" r="14" fill="#C2613F"/><path d="M116 60c-22 8-34 30-28 52 6 20 28 28 46 18 12-6 16-18 10-28l-20-24" fill="#F6D9C6" stroke="#C2613F" stroke-width="7" stroke-linejoin="round"/><path d="M104 84l-28 44M128 84l22 44" stroke="#C2613F" stroke-width="9" stroke-linecap="round"/>',
    "子": FIG_BASE + '<circle cx="116" cy="46" r="15" fill="#C2613F"/><path d="M116 62v40" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/><path d="M84 72c14 10 50 10 64 0" stroke="#C2613F" stroke-width="9" stroke-linecap="round" fill="none"/><path d="M116 102l-16 38M116 102l16 38" stroke="#C2613F" stroke-width="9" stroke-linecap="round"/><path d="M78 140h76" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/>',
    "門": FIG_BASE + '<rect x="46" y="30" width="140" height="108" rx="8" fill="#FFFDF7" stroke="#9C8250" stroke-width="8"/><path d="M116 30v108" stroke="#9C8250" stroke-width="8"/><rect x="58" y="44" width="46" height="80" rx="4" fill="#F4E9D2" stroke="#CBB584" stroke-width="4"/><rect x="128" y="44" width="46" height="80" rx="4" fill="#F4E9D2" stroke="#CBB584" stroke-width="4"/><circle cx="100" cy="88" r="4" fill="#9C8250"/><circle cx="132" cy="88" r="4" fill="#9C8250"/><path d="M32 140h168" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/>',
    "雨": FIG_BASE + '<path d="M66 78a30 30 0 016-58 38 38 0 0172 8 26 26 0 0112 50z" fill="#DCEBF5" stroke="#7FA9C6" stroke-width="6" stroke-linejoin="round"/><g fill="none" stroke="#7FA9C6" stroke-width="7" stroke-linecap="round"><path d="M76 98v20"/><path d="M106 98v24"/><path d="M136 98v20"/><path d="M166 98v24"/></g>',
    "川": FIG_BASE + '<g fill="none" stroke="#7FA9C6" stroke-width="10" stroke-linecap="round"><path d="M74 32c10 24 10 76 0 104"/><path d="M118 28c10 26 10 82 0 112"/><path d="M160 34c8 22 8 74 0 100"/></g>',
    "土": FIG_BASE + '<path d="M40 140h152" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/><path d="M58 140c0-38 26-64 58-64s58 26 58 64z" fill="#D8C79B" stroke="#9C8250" stroke-width="6" stroke-linejoin="round"/><path d="M116 76v64" stroke="#9C8250" stroke-width="5" opacity=".45"/>',
    "田": FIG_BASE + '<rect x="56" y="40" width="120" height="92" rx="8" fill="#E3EDD3" stroke="#7C9C63" stroke-width="7"/><path d="M116 40v92M56 86h120" stroke="#7C9C63" stroke-width="6"/><circle cx="86" cy="64" r="6" fill="#B7CFA0"/><circle cx="146" cy="108" r="6" fill="#B7CFA0"/>',
    "米": FIG_BASE + '<g fill="#F3DFAE" stroke="#C9A96A" stroke-width="4"><ellipse cx="116" cy="42" rx="10" ry="18"/><ellipse cx="116" cy="126" rx="10" ry="18"/><ellipse cx="68" cy="64" rx="18" ry="10" transform="rotate(-35 68 64)"/><ellipse cx="164" cy="104" rx="18" ry="10" transform="rotate(-35 164 104)"/><ellipse cx="164" cy="64" rx="18" ry="10" transform="rotate(35 164 64)"/><ellipse cx="68" cy="104" rx="18" ry="10" transform="rotate(35 68 104)"/></g>',
    "魚": FIG_BASE + '<path d="M44 84c28-36 90-36 118 0-28 36-90 36-118 0z" fill="#9CC0D8" stroke="#35607D" stroke-width="6"/><path d="M162 84l36-26v52z" fill="#9CC0D8" stroke="#35607D" stroke-width="6" stroke-linejoin="round"/><circle cx="76" cy="78" r="6" fill="#35607D"/><path d="M96 84c8 6 20 6 28 0" stroke="#35607D" stroke-width="5" stroke-linecap="round" fill="none"/>',
    "馬": FIG_BASE + '<path d="M46 134c8-30 20-52 40-58l18-20c8-8 18-10 26-4l-6 18 22 10c18 8 28 26 30 54h-22l-6-22-48 4-12 22H46z" fill="#CBB584" stroke="#8B6B45" stroke-width="6" stroke-linejoin="round"/><circle cx="122" cy="48" r="4" fill="#3A3122"/><path d="M60 132l6-26M176 132l-6-26" stroke="#8B6B45" stroke-width="6" stroke-linecap="round"/>',
    "牛": FIG_BASE + '<path d="M64 42c10 0 22 12 26 28M168 42c-10 0-22 12-26 28" fill="none" stroke="#9C8250" stroke-width="8" stroke-linecap="round"/><path d="M74 72c0-18 18-30 42-30s42 12 42 30v44c0 18-18 30-42 30s-42-12-42-30z" fill="#D8C79B" stroke="#9C8250" stroke-width="6"/><circle cx="98" cy="84" r="6" fill="#3A3122"/><circle cx="134" cy="84" r="6" fill="#3A3122"/><ellipse cx="116" cy="112" rx="20" ry="12" fill="#F8E8CC" stroke="#9C8250" stroke-width="4"/><circle cx="106" cy="112" r="3" fill="#9C8250"/><circle cx="126" cy="112" r="3" fill="#9C8250"/>',
    "石": FIG_BASE + '<path d="M46 136l24-66 40-24 46 18 30 72z" fill="#D8D3C6" stroke="#8E8778" stroke-width="6" stroke-linejoin="round"/><path d="M96 96l22 18 26-14" stroke="#8E8778" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M34 138h164" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/>',
    "心": FIG_BASE + '<path d="M116 138C78 112 56 92 56 68c0-18 14-30 30-30 12 0 22 6 30 18 8-12 18-18 30-18 16 0 30 12 30 30 0 24-22 44-60 70z" fill="#F3B5A2" stroke="#C2613F" stroke-width="6" stroke-linejoin="round"/><path d="M84 62c10-10 26-10 36 2" stroke="#FBE0D6" stroke-width="6" stroke-linecap="round" fill="none"/>',
    "刀": FIG_BASE + '<path d="M58 44h112c0 38-18 66-48 78l-30 14-24-26c26-12 40-32 44-66H58z" fill="#DCD8CE" stroke="#7C7568" stroke-width="6" stroke-linejoin="round"/><path d="M88 110l-20 32" stroke="#9C8250" stroke-width="10" stroke-linecap="round"/>',
    "力": FIG_BASE + '<path d="M92 38l42 12c26 8 40 32 34 60l-8 34" fill="none" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/><path d="M92 38l-16 58c-6 22 8 42 32 42h60" fill="none" stroke="#C2613F" stroke-width="12" stroke-linecap="round"/>',
    "車": FIG_BASE + '<rect x="64" y="54" width="104" height="46" rx="8" fill="#D8C79B" stroke="#9C8250" stroke-width="6"/><path d="M116 34v20M32 138h168" stroke="#9C8250" stroke-width="6" stroke-linecap="round" fill="none"/><circle cx="78" cy="118" r="20" fill="#FFFDF7" stroke="#9C8250" stroke-width="7"/><circle cx="154" cy="118" r="20" fill="#FFFDF7" stroke="#9C8250" stroke-width="7"/><path d="M78 118h76" stroke="#9C8250" stroke-width="5"/>',
    "休": FIG_BASE + '<path d="M30 142H204" stroke="#D9CBAE" stroke-width="4" stroke-linecap="round"/><path d="M156 141V72" stroke="#9C8250" stroke-width="11" stroke-linecap="round"/><path d="M156 98L126 76M156 112l30-22" stroke="#9C8250" stroke-width="8" stroke-linecap="round"/><ellipse cx="156" cy="54" rx="29" ry="19" fill="#CBB584"/><ellipse cx="124" cy="65" rx="20" ry="14" fill="#D8C79B"/><ellipse cx="189" cy="75" rx="18" ry="13" fill="#CBB584"/><circle cx="78" cy="66" r="13" fill="#C2613F"/><path d="M82 83l28 27" stroke="#C2613F" stroke-width="11" stroke-linecap="round"/><path d="M110 110L86 139M110 110l22 29" stroke="#C2613F" stroke-width="9.5" stroke-linecap="round"/><path d="M95 93l35 6" stroke="#C2613F" stroke-width="8.5" stroke-linecap="round"/>',
    "明": FIG_BASE + '<circle cx="76" cy="84" r="34" fill="#F6C453"/><circle cx="76" cy="84" r="22" fill="#FBE08F"/><path d="M160 36a48 48 0 100 96 36 36 0 010-96z" fill="#F6DFA0" stroke="#E0C169" stroke-width="5"/>',
    "前": FIG_BASE + '<path d="M26 144c18-5 36 5 54 0s36 5 54 0 36 5 54 0" fill="none" stroke="#7FA9C6" stroke-width="4" stroke-linecap="round"/><path d="M32 114h114l18-10-16 32H46z" fill="#D8C79B" stroke="#9C8250" stroke-width="5.5" stroke-linejoin="round"/><path d="M74 42v36c0 9-8 14-8 23 0 8 7 12 18 12h42c11 0 18-5 18-12 0-8-9-12-22-14l-14-6V42" fill="#F6D9C6" stroke="#C2613F" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="M120 66h24m-7-7l7 7-7 7" fill="none" stroke="#C2613F" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M176 34h18v58c0 12-8 20-18 24V34z" fill="#DCD8CE" stroke="#7C7568" stroke-width="5" stroke-linejoin="round"/><path d="M185 116v22" stroke="#9C8250" stroke-width="7" stroke-linecap="round"/>',
    "林": FIG_BASE + '<path d="M30 140h172" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/><g><path d="M78 136V78" stroke="#9C8250" stroke-width="9" stroke-linecap="round"/><ellipse cx="78" cy="60" rx="24" ry="17" fill="#CBB584"/><ellipse cx="52" cy="74" rx="15" ry="11" fill="#D8C79B"/><ellipse cx="104" cy="78" rx="15" ry="11" fill="#CBB584"/></g><g><path d="M154 136V90" stroke="#9C8250" stroke-width="9" stroke-linecap="round"/><ellipse cx="154" cy="72" rx="24" ry="17" fill="#CBB584"/><ellipse cx="128" cy="86" rx="15" ry="11" fill="#D8C79B"/><ellipse cx="180" cy="88" rx="15" ry="11" fill="#CBB584"/></g>',
    "男": FIG_BASE + '<rect x="44" y="42" width="90" height="84" rx="8" fill="#E3EDD3" stroke="#7C9C63" stroke-width="6"/><path d="M89 42v84M44 84h90" stroke="#7C9C63" stroke-width="5"/><path d="M148 58c16 6 28 16 30 34l4 44" fill="none" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/><path d="M148 58l-14 46c-6 22 8 40 32 40h34" fill="none" stroke="#C2613F" stroke-width="10" stroke-linecap="round"/><path d="M40 140h152" stroke="#D9CBAE" stroke-width="5" stroke-linecap="round"/>',
    "家": FIG_BASE + '<path d="M116 28L24 86h184z" fill="#F3B5A2" stroke="#C2613F" stroke-width="6" stroke-linejoin="round"/><rect x="42" y="86" width="148" height="58" rx="6" fill="#FFFDF7" stroke="#C2613F" stroke-width="6"/><path d="M84 118c8-16 24-22 38-18 10 3 18 10 22 18 6-2 12-2 16 2-8 12-22 18-36 18h-28c-6 0-10-6-8-12z" fill="#F6D9C6" stroke="#9C8250" stroke-width="5" stroke-linejoin="round"/><circle cx="112" cy="114" r="3" fill="#3A3122"/><path d="M126 128v10M118 128v10" stroke="#9C8250" stroke-width="5" stroke-linecap="round"/>',
    "安": FIG_BASE + '<path d="M116 26L26 84h180z" fill="#FBE9BE" stroke="#C9A24A" stroke-width="6" stroke-linejoin="round"/><rect x="48" y="84" width="136" height="58" rx="6" fill="#FFFDF7" stroke="#C9A24A" stroke-width="6"/><circle cx="116" cy="94" r="10" fill="#C2613F"/><path d="M116 106c-16 6-24 20-20 36 4 14 20 20 34 12 10-6 12-16 8-24l-14-16" fill="#F6D9C6" stroke="#C2613F" stroke-width="5" stroke-linejoin="round"/>',
    "字": FIG_BASE + '<path d="M116 26L26 84h180z" fill="#E3F0F8" stroke="#7FA9C6" stroke-width="6" stroke-linejoin="round"/><rect x="48" y="84" width="136" height="58" rx="6" fill="#FFFDF7" stroke="#7FA9C6" stroke-width="6"/><circle cx="116" cy="98" r="10" fill="#35607D"/><path d="M116 110v36" stroke="#35607D" stroke-width="7" stroke-linecap="round"/><path d="M92 116c12 8 36 8 48 0" stroke="#35607D" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M116 130l-12 14M116 130l12 14" stroke="#35607D" stroke-width="6" stroke-linecap="round"/>'
  };

  function etymStoryHtml(text) {
    return escapeHtml(text).replace(/([\u3400-\u9fff\uf900-\ufaff]+)/g, '<b class="hanja">$1</b>');
  }

  function etymPartsHome(et, h) {
    var html = et.parts.map(function (p) {
      return '<span class="eq-token"><b class="hanja">' + escapeHtml(p[0]) + '</b><em>' + escapeHtml(p[1]) + '</em></span>';
    }).join('<span class="eq-op">+</span>');
    var res;
    if (et.eq) res = '<span class="eq-mean">' + escapeHtml(et.eq) + '</span>';
    else res = '<span class="eq-mean"><b class="hanja">' + escapeHtml(h.c) + '</b> ' + escapeHtml(h.h + ' ' + h.e) + '</span>';
    if (html) html += '<span class="eq-op">=</span>';
    return html + res;
  }

  function renderEtymHome(h) {
    var et = h.etymology;
    if (!et) return "";
    var fig = ETYM_FIG[h.c];
    return '<span class="origin-box' + (fig ? ' has-fig' : '') + '">' +
      (fig ? '<span class="origin-fig" aria-hidden="true"><svg viewBox="0 0 232 168">' + fig + '</svg></span>' : '') +
      '<span class="origin-body">' +
      '<span class="eq-row">' + etymPartsHome(et, h) + '</span>' +
      '<span class="origin-line"><span class="origin-tag">' + escapeHtml(et.type) + '</span>' +
      '<span class="origin-story">' + etymStoryHtml(et.story) + '</span></span>' +
      '</span></span>';
  }

  function renderEtymBig(et, h) {
    var fig = ETYM_FIG[h.c];
    var parts = et.parts.map(function (p, i) {
      return (i ? '<span class="f-op">+</span>' : '') +
        '<span class="f-tok"><b class="hanja">' + escapeHtml(p[0]) + '</b> ' + escapeHtml(p[1]) + '</span>';
    }).join("");
    var formula = '<div class="ety-formula" aria-label="어원 구성 식">' + parts +
      (parts ? '<span class="f-op">=</span>' : '') +
      '<span class="f-tok result"><b class="hanja">' + escapeHtml(h.c) + '</b> ' + escapeHtml(h.h + ' ' + h.e) + '</span></div>';
    var story = String(et.story || "");
    var cut = story.indexOf(". ");
    var lead = story, sub = "";
    if (cut > 0) { lead = story.slice(0, cut + 1); sub = story.slice(cut + 2); }
    var tag = et.type + (ETYM_TYPE_HANJA[et.type] ? ' · ' + ETYM_TYPE_HANJA[et.type] : '');
    return '<section class="ety-big' + (fig ? ' has-fig' : '') + '" aria-label="어원 이야기">' +
      (fig ? '<div class="ety-fig-big" aria-hidden="true"><svg viewBox="0 0 232 168">' + fig + '</svg></div>' : '') +
      '<div class="ety-text">' +
      '<div class="ety-top"><span class="ety-tag">' + escapeHtml(tag) + '</span><h3>어원 이야기</h3></div>' +
      '<p class="ety-lead">' + etymStoryHtml(lead) + '</p>' +
      (sub ? '<p class="ety-sub">' + etymStoryHtml(sub) + '</p>' : '') +
      formula + '</div></section>';
  }

  /* ---------- 렌더: 한자 카드 ---------- */
  function renderHanjaEntry(h) {
    var words = (h.w || []).slice(0, 5);
    var sub = h.h + " " + h.e + " · 부수 " + h.r + " · " + h.s + "획" + (h.g ? " · " + h.g : "");
    var alt = (h.alt || []).filter(function (a) { return a[1] !== h.e || a[0] !== h.h; });

    var html = '<article class="hcard">';
    html += '<div class="hcard-top">';
    html += '<div class="h-tile hanja">' + escapeHtml(h.c) + "</div>";
    html += '<div class="h-info">';
    html += '<div class="h-huneum"><span class="hun">' + escapeHtml(h.h) + '</span> <span class="eum">' + escapeHtml(h.e) + '</span><span class="eum-mark">[' + escapeHtml(h.e) + ']</span>';
    alt.forEach(function (a) {
      html += '<span class="alt">' + escapeHtml(a[0] + " " + a[1]) + "</span>";
    });
    html += '<button class="speak-chip" type="button" data-speak="' + escapeHtml(h.h + " " + h.e) + '" data-lang="ko" data-audio="" aria-label="' + escapeHtml(h.h + " " + h.e) + ' 발음 듣기">' + icon("wave") + '<span>발음 듣기</span></button>';
    html += "</div>";
    html += '<div class="h-meta">';
    html += '<span class="meta-chip">부수 <b class="hanja">' + escapeHtml(h.r) + "</b> " + escapeHtml(h.rn || "") + "</span>";
    html += '<span class="meta-chip">총 <b>' + escapeHtml(h.s) + "</b>획</span>";
    if (h.g) html += '<span class="meta-chip grade">' + escapeHtml(h.g) + "</span>";
    html += "</div>";
    html += "</div>";
    html += starButton("hanja", h.c, h.c, sub, h.c);
    html += "</div>";

    if (h.etymology) html += renderEtymBig(h.etymology, h);

    if (words.length) {
      html += '<div class="h-words"><div class="words-label">이 글자가 들어간 낱말</div><div class="word-pills">';
      words.forEach(function (w) {
        html += '<button class="pill" type="button" data-search="' + escapeHtml(w) + '">' + escapeHtml(w) + "</button>";
      });
      html += "</div></div>";
    }

    html += "</article>";
    return html;
  }

  /* ---------- 렌더: 결과 ---------- */
  function runSearch(q, opts) {
    opts = opts || {};
    q = String(q || "").trim();
    if (!q) return;

    state.query = q;
    /* 탭과 상관없이 입력 문자열에 맞는 언어 사전으로 자동 전환한다.
       예) 국어 탭에서 fun → 영어 탭, 영어 탭에서 사과·休 → 국어·한자 탭.
       홈(전체, all)은 그대로 전체 결과를 보여 준다.
       영어 탭에서 한국어 낱말을 찾을 때는 탭을 옮기지 않고 그 자리에서 ‘🇺🇸 영어로’ 결과를 보여 준다. */
    var lang = detectLang(q);
    if (lang && state.tab !== "all" && state.tab !== lang) {
      if (!(state.tab === "en" && lang === "ko")) setTab(lang);
    }
    state.liveKo = null;
    state.liveEn = null;
    state.liveStdict = null;
    state.liveKoState = "idle";
    state.liveEnState = "idle";
    state.liveStdictState = "idle";
    state.wantStdict = false;
    state.ko2en = null;
    state.ko2enState = "idle";
    state.ko2enLive = null;
    state.ko2enLiveState = "idle";
    state.ko2enOffline = false;
    state.wantKo2en = false;
    state.view = "result";

    if (opts.remember !== false) addRecent(q);

    showResult();
    el.input.value = q;
    el.clear.hidden = false;
    el.resultQuery.textContent = "‘" + q + "’";
    saveView();

    var seq = ++state.seq;
    var tab = state.tab;

    var koResults = tab === "all" || tab === "ko" ? searchKorean(q) : [];
    var enResults = tab === "all" || tab === "en" ? searchEnglish(q) : [];
    var hanjaResults = tab === "all" || tab === "hanja" || (tab === "ko" && lang === "ko") ? searchHanja(q) : [];

    /* 🇺🇸 한 → 영: 한국어 낱말을 찾으면 내장 영단어 역검색을 먼저 보여 주고, 실시간 번역 후보를 보탠다. */
    var isHangulQ = isHangulQuery(q) && q.length <= 16;
    var wantKo2en = isHangulQ && (tab === "all" || tab === "ko" || tab === "en");
    var ko2enRev = wantKo2en ? searchEnglishReverse(q) : { exact: [], items: [] };
    var ko2enBuiltin = ko2enRev.items;
    state.wantKo2en = wantKo2en;
    if (wantKo2en) {
      state.ko2en = {
        q: q,
        cands: ko2enBuiltin.map(function (e) { return { w: e.w, entry: e, src: "builtin", score: 0 }; })
      };
      state.ko2enState = "loading";
    }

    /* 사자성어·속담만 결과로 나오는 낱말이면 위키낱말사전을 찾지 않는다.
       낱말(사랑·좋다…)을 찾았는데 속담이 함께 보일 뿐인 경우에는 실시간 보강을 받는다. */
    var koStoryOnly = koResults.length > 0 && koResults.every(function (e) {
      return e.kind === "idiom" || e.kind === "proverb";
    });
    var wantKoLive = (tab === "all" || tab === "ko") && isHangulQuery(q) && q.length <= 12 && !koStoryOnly;
    var wantEnLive = (tab === "all" || tab === "en") && isLatinQuery(q);
    var wantStdict = wantKoLive && !!stdictUrl;
    state.wantKo = wantKoLive;
    state.wantEn = wantEnLive;
    state.wantStdict = wantStdict;

    if (wantKoLive) state.liveKoState = "loading";
    if (wantEnLive) state.liveEnState = "loading";
    if (wantStdict) state.liveStdictState = "loading";

    renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });

    if (wantEnLive) {
      fetchEnglishLive(q.trim()).then(function (live) {
        if (seq !== state.seq) return;
        state.liveEn = live;
        state.liveEnState = live ? "done" : "failed";
        renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });
      });
    }

    if (wantKoLive) {
      fetchKoreanLive(q.trim()).then(function (live) {
        if (seq !== state.seq) return;
        state.liveKo = live;
        state.liveKoState = live ? "done" : "failed";
        renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });
      });
    }

    if (wantStdict) {
      fetchStdictLive(q.trim()).then(function (live) {
        if (seq !== state.seq) return;
        state.liveStdict = live;
        state.liveStdictState = live ? "done" : "failed";
        renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });
      });
    }

    if (wantKo2en) {
      fetchKoToEnRaw(q).then(function (res) {
        if (seq !== state.seq) return;
        var cands = buildKo2EnCandidates(ko2enBuiltin, ko2enRev.exact.length > 0, res.list || []);
        state.ko2en = { q: q, cands: cands };
        state.ko2enOffline = !res.ok;
        state.ko2enState = cands.length ? "done" : "failed";
        if (cands.length) state.ko2enLiveState = "loading";
        renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });
        if (cands.length) {
          fetchEnglishLive(cands[0].w).then(function (live) {
            if (seq !== state.seq) return;
            state.ko2enLive = live;
            state.ko2enLiveState = live ? "done" : "failed";
            renderResults({ ko: koResults, en: enResults, hanja: hanjaResults, q: q });
          });
        }
      });
    }
  }

  function renderResults(data) {
    var q = data.q;
    var ko = data.ko, en = data.en, hanja = data.hanja;
    var liveEn = state.liveEn;
    var liveKo = state.liveKo;
    var k2eCands = (state.ko2en && state.ko2en.cands) ? state.ko2en.cands : [];
    var k2eCount = k2eCands.length;
    var k2eLoading = state.ko2enState === "loading";
    /* 🇺🇸 영어로 섹션: 홈(전체)·국어 탭은 결과가 있을 때(또는 불러오는 중)만, 영어 탭은 항상 보여 준다. */
    var showKo2En = state.wantKo2en && (state.tab === "en" || k2eCount > 0 || k2eLoading);
    var total = ko.length + en.length + hanja.length + k2eCount + (liveEn && !en.some(function (e) { return e.w.toLowerCase() === liveEn.word.toLowerCase(); }) ? 1 : 0);

    var koHasStdict = !!(state.liveStdict && state.liveStdict.items && state.liveStdict.items.length);
    var summary = [];
    var koLiveExtra = ((liveKo || koHasStdict) && (state.liveKoState === "done" || state.liveKoState === "failed" || state.liveStdictState === "done")) ? 1 : 0;
    if (ko.length || koLiveExtra || ((state.liveKoState === "loading" || state.liveStdictState === "loading") && (state.tab === "all" || state.tab === "ko"))) summary.push("국어 " + (ko.length || koLiveExtra || "…"));
    var enLiveExtra = (liveEn && !en.some(function (e) { return e.w.toLowerCase() === liveEn.word.toLowerCase(); })) ? 1 : 0;
    if (en.length || enLiveExtra || (state.liveEnState === "loading" && (state.tab === "all" || state.tab === "en"))) summary.push("영어 " + (en.length + enLiveExtra || "…"));
    if (hanja.length) summary.push("한자 " + hanja.length);
    if (showKo2En) summary.push("영어로 " + (k2eCount || (k2eLoading ? "…" : 0)));
    el.resultSummary.innerHTML = summary.length ? summary.map(escapeHtml).join(" · ") : "찾은 낱말이 없어요";

    var html = "";

    var showKo = state.tab === "ko" ||
      (state.tab === "all" && (ko.length > 0 || (state.wantKo && (state.liveKoState !== "failed" || koHasStdict))));
    var showEn = (state.tab === "en" && !state.wantKo2en) ||
      (state.tab === "all" && (en.length > 0 || state.wantEn || state.liveEn));

    /* 국어 */
    if (showKo) {
      var koInner = "";
      if (ko.length) {
        ko.forEach(function (entry, i) {
          koInner += renderKoreanEntry(entry, i === 0 ? liveKo : null, i === 0 ? state.liveKoState : "idle",
            i === 0 ? state.liveStdict : null, i === 0 ? state.liveStdictState : "idle");
        });
      } else if (liveKo && state.liveKoState === "done") {
        koInner += renderKoreanEntry(null, liveKo, "done", state.liveStdict, state.liveStdictState);
      } else if (koHasStdict && state.liveStdictState === "done") {
        koInner += renderKoreanEntry(null, null, state.liveKoState, state.liveStdict, "done");
      } else if (state.liveKoState === "loading" || state.liveStdictState === "loading") {
        koInner += renderKoreanEntry({ w: q, p: "", def: "", ex: "", syn: [], ant: [] }, null,
          state.liveKoState === "loading" ? "loading" : state.liveKoState,
          state.liveStdict, state.liveStdictState);
      } else {
        koInner = '<div class="empty">국어 사전에서 <b>' + escapeHtml(q) + "</b>을(를) 찾지 못했어요.</div>";
      }
      if (ko.length && liveKo && state.liveKoState === "done") {
        // 첫 카드에 위키 풀이가 이미 붙어 있음
      }
      html += sectionWrap("ko", "국어", ko.length || ((liveKo || koHasStdict) ? 1 : 0), ko.length > 1 ? "뜻이 여러 개예요" : "", koInner);
    }

    /* 영어 */
    if (showEn) {
      var enInner = "";
      var enList = en.slice();
      var liveIsNew = liveEn && !enList.some(function (e) { return e.w.toLowerCase() === liveEn.word.toLowerCase(); });

      if (enList.length) {
        enList.forEach(function (entry, i) {
          var live = (i === 0 && liveEn && liveEn.word.toLowerCase() === entry.w.toLowerCase()) ? liveEn : null;
          enInner += renderEnglishEntry(entry, live, i === 0 ? state.liveEnState : "idle");
        });
      }
      if (liveIsNew) {
        enInner += renderEnglishEntry(null, liveEn, "done");
      }
      if (!enInner) {
        if (state.liveEnState === "loading") {
          enInner = '<div class="section-loading"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>';
        } else {
          enInner = '<div class="empty">영어 사전에서 <b>' + escapeHtml(q) + "</b>을(를) 찾지 못했어요.<br>철자를 다시 확인해 보세요.</div>";
        }
      } else if (state.liveEnState === "failed" && enList.length && !enList[0].defs.length) {
        enInner += '<div class="live-status" style="padding-left:4px">실시간 영영 사전에 연결하지 못해 내장 사전으로 보여주고 있어요.</div>';
      }
      var enCount = enList.length + (liveIsNew ? 1 : 0);
      html += sectionWrap("en", "영어", enCount, enList.length ? "" : "", enInner);
    }

    /* 한자 */
    var showHanja = state.tab === "hanja" || (state.tab === "all" && hanja.length > 0) || (state.tab === "ko" && hanja.length > 0);
    if (showHanja) {
      var hInner = "";
      if (hanja.length) {
        hanja.forEach(function (h) { hInner += renderHanjaEntry(h); });
      } else {
        hInner = '<div class="empty">한자 사전에서 <b>' + escapeHtml(q) + "</b>을(를) 찾지 못했어요.<br>한자(大) · 음(대) · 훈(클)으로 다시 찾아보세요.</div>";
      }
      html += sectionWrap("hanja", "한자", hanja.length, hanjaMatchNote(q, hanja), hInner);
    }

    /* 🇺🇸 영어로 (한 → 영) */
    if (showKo2En) {
      html += renderKo2EnSection(q);
    }

    if (!total && !ko.length && !en.length && !hanja.length && !liveEn && !state.wantKo2en && state.liveEnState !== "loading" && state.liveKoState !== "loading" && state.liveStdictState !== "loading" && state.ko2enState !== "loading" && !koHasStdict) {
      html = '<div class="no-result"><div class="nr-emoji">🔎</div><h3>‘' + escapeHtml(q) + "’을(를) 찾지 못했어요</h3>" +
        "<p>낱말의 철자를 확인하거나, 다른 낱말로 찾아보세요.</p>" +
        '<div class="sugg">' + ["사과", "apple", "大", "학교", "사랑"].map(function (s) {
          return '<button class="chip" type="button" data-search="' + escapeHtml(s) + '">' + escapeHtml(s) + "</button>";
        }).join("") + "</div></div>";
    }

    el.resultBody.innerHTML = html;
  }

  /* ---------- 홈 ---------- */
  function hashSeed() {
    var d = new Date();
    var s = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    return s;
  }

  function pick(list, offset) {
    if (!list.length) return null;
    return list[(hashSeed() * 7 + offset * 13) % list.length];
  }

  function hashStr(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  // 날짜가 바뀌면 다음 날에는 다른 사자성어·속담이 나옵니다.
  function pickDaily(list, salt) {
    if (!list.length) return null;
    var d = new Date();
    var key = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
    return list[(hashStr(key) + salt * 97) % list.length];
  }

  function shortUsage(text) {
    var t = String(text || "");
    var cut = t.split("때처럼")[0];
    if (cut !== t && cut.length > 8) t = cut + "때";
    var first = t.split(/(?<=[.!?])\s/)[0] || t;
    return first;
  }

  function dailyCardMarkup(entry) {
    if (!entry) return "";
    var isIdiom = entry.kind === "idiom";
    return '<button class="dcard ' + entry.kind + '" type="button" data-daily="' + escapeHtml(entry.w) + '" aria-expanded="false">' +
      '<span class="dc-top"><span class="type-badge ' + entry.kind + '">' + (KIND_LABEL[entry.kind] || "") + '</span>' +
      (isIdiom && entry.h ? '<span class="dc-origin hanja">' + escapeHtml(entry.h) + '</span>' : '') + '</span>' +
      '<span class="dc-title">' + escapeHtml(entry.w) + '</span>' +
      '<span class="dc-def">' + escapeHtml(firstSentence(entry.def, 70)) + '</span>' +
      '<span class="dc-when"><span class="when-label">이럴 때 써요</span>' + escapeHtml(shortUsage(entry.usage)) + '</span>' +
      '<span class="dc-foot">유래 · 예문 보기 ' + icon("arrow") + '</span></button>';
  }

  function renderDaily() {
    if (!el.dailyGrid) return;
    var idiom = pickDaily(IDIOMS, 1);
    var proverb = pickDaily(PROVERBS, 2);
    var cards = dailyCardMarkup(idiom) + dailyCardMarkup(proverb);
    el.dailyGrid.innerHTML = cards || '<div class="empty">오늘의 사자성어를 준비하고 있어요.</div>';
    closeDaily();
  }

  function openDaily(word) {
    var entry = null;
    KO_WORDS.forEach(function (e) { if (!entry && e.w === word && (e.kind === "idiom" || e.kind === "proverb")) entry = e; });
    if (!entry || !el.dailyDetail) return;
    el.dailyDetail.innerHTML = '<div class="daily-detail-inner">' + renderStoryEntry(entry) +
      '<button class="daily-close" type="button" data-daily-close="1">접기</button></div>';
    el.dailyDetail.hidden = false;
    state.dailyOpen = word;
    saveView();
    $$("[data-daily]", el.dailyGrid).forEach(function (b) {
      b.setAttribute("aria-expanded", b.getAttribute("data-daily") === word ? "true" : "false");
      b.classList.toggle("is-open", b.getAttribute("data-daily") === word);
    });
  }

  function closeDaily() {
    state.dailyOpen = "";
    saveView();
    if (!el.dailyDetail) return;
    el.dailyDetail.hidden = true;
    el.dailyDetail.innerHTML = "";
    $$("[data-daily]", el.dailyGrid).forEach(function (b) {
      b.setAttribute("aria-expanded", "false");
      b.classList.remove("is-open");
    });
  }

  function renderHome() {
    var ko = pick(KO_WORDS.filter(function (e) { return e.kind !== "idiom" && e.kind !== "proverb"; }), 1) || pick(KO_WORDS, 1);
    var en = pick(EN_WORDS, 2);
    /* 오늘의 한자는 어원 데이터가 있는 글자에서 고른다 */
    var hanjaPool = HANJA.filter(function (h) { return !!h.etymology; });
    var hanja = pick(hanjaPool.length ? hanjaPool : HANJA, 3);

    var cards = [];
    if (ko) {
      cards.push('<button class="tcard ko" type="button" data-search="' + escapeHtml(ko.w) + '" data-tab="ko">' +
        '<span class="tc-top"><span class="type-badge ko">국어</span>' +
        (ko.h ? '<span class="tc-origin hanja">' + escapeHtml(ko.h) + '</span>' : '') + '</span>' +
        '<span class="tc-word">' + escapeHtml(ko.w) + '</span>' +
        (ko.p ? '<span class="tc-meta">' + escapeHtml(ko.p) + '</span>' : '') +
        '<span class="tc-def">' + escapeHtml(firstSentence(ko.def, 72)) + '</span>' +
        (ko.ex ? '<span class="tc-ex"><span class="ex-label">예문</span>' + escapeHtml(ko.ex) + '</span>' : '') +
        '<span class="tc-foot">뜻 보기 ' + icon("arrow") + '</span></button>');
    }
    if (en) {
      var meansHtml = (en.senses || []).slice(0, 2).map(function (s) {
        if (!s.means || !s.means.length) return "";
        return '<span class="en-mean"><span class="pos">' + escapeHtml(s.pos) + '</span> ' + escapeHtml(s.means.slice(0, 2).join(", ")) + '</span>';
      }).join("");
      var ex0 = en.ex && en.ex[0];
      cards.push('<button class="tcard en" type="button" data-search="' + escapeHtml(en.w) + '" data-tab="en">' +
        '<span class="tc-top"><span class="type-badge en">영어</span>' +
        (en.ph ? '<span class="tc-ipa">' + escapeHtml(en.ph) + '</span>' : '') + '</span>' +
        '<span class="tc-word en-word">' + escapeHtml(en.w) + '</span>' +
        meansHtml +
        (ex0 ? '<span class="tc-ex en-ex"><span class="ex-label">예문</span>' + escapeHtml(ex0[0]) + (ex0[1] ? '<em>' + escapeHtml(ex0[1]) + '</em>' : '') + '</span>' : '') +
        '<span class="tc-foot">뜻 보기 ' + icon("arrow") + '</span></button>');
    }
    if (hanja) {
      cards.push('<button class="tcard hanja" type="button" data-search="' + escapeHtml(hanja.c) + '" data-tab="hanja" aria-label="한자 ' + escapeHtml(hanja.h + ' ' + hanja.e) + ' 어원과 낱말 보기">' +
        '<span class="tc-top"><span class="type-badge hanja">한자</span>' +
        '<span class="tc-grade">' + escapeHtml((hanja.g ? hanja.g + ' · ' : '') + '총 ' + hanja.s + '획') + '</span></span>' +
        '<span class="hanja-main"><span class="hanja-tile hanja">' + escapeHtml(hanja.c) + '</span>' +
        '<span class="hanja-info"><span class="hun-eum"><span class="hun">' + escapeHtml(hanja.h) + '</span> <span class="eum">' + escapeHtml(hanja.e) + '</span></span>' +
        '<span class="hanja-sub">부수 <b class="hanja">' + escapeHtml(hanja.r) + '</b> ' + escapeHtml(hanja.rn || '') + '</span></span></span>' +
        renderEtymHome(hanja) +
        '<span class="tc-foot hanja-foot">낱말 보기 ' + icon("arrow") + '</span></button>');
    }
    el.todayGrid.innerHTML = cards.join("");

    renderDaily();
    renderRecent();
    renderBookHome();
  }

  function renderRecent() {
    if (!recent.length) {
      el.recentBlock.hidden = true;
      return;
    }
    el.recentBlock.hidden = false;
    el.recentChips.innerHTML = recent.slice(0, 10).map(function (r) {
      return '<button class="chip" type="button" data-search="' + escapeHtml(r.q) + '">' +
        '<span class="chip-type">' + escapeHtml(TYPE_LABEL[r.type] || "") + "</span>" +
        escapeHtml(r.q) + "</button>";
    }).join("");
  }

  function addRecent(q) {
    var type = /[一-鿿]/.test(q) ? "hanja" : (/^[a-zA-Z]/.test(q) ? "en" : "ko");
    recent = recent.filter(function (r) { return squash(r.q) !== squash(q); });
    recent.unshift({ q: q, type: type });
    recent = recent.slice(0, 12);
    writeStore(KEY_RECENT, recent);
    renderRecent();
  }

  function renderBookHome() {
    var n = book.length;
    if (!n) {
      el.bookHome.innerHTML = '<div class="book-home-icon">' + icon("star") + "</div>" +
        '<div class="book-home-text"><strong>아직 담은 낱말이 없어요</strong><span>카드 오른쪽 ☆를 누르면 여기에 모여요.</span></div>';
      return;
    }
    var recentThree = book.slice(0, 3).map(function (b) { return b.title; }).join(" · ");
    el.bookHome.innerHTML = '<div class="book-home-icon">' + icon("star") + "</div>" +
      '<div class="book-home-text"><strong>' + n + "개의 낱말을 담았어요</strong><span>" + escapeHtml(recentThree) + "</span></div>" +
      '<button class="primary-btn" type="button" data-goto-book="1">복습하기</button>';
  }

  /* ---------- 단어장 화면 ---------- */
  function renderBook() {
    var n = book.length;
    el.bookSummary.textContent = n ? n + "개의 낱말을 담아 두었어요." : "담아 둔 낱말을 다시 보고 복습해요.";
    el.startReview.hidden = n === 0;

    if (!n) {
      el.bookBody.innerHTML = '<div class="book-empty"><div class="be-icon">⭐</div><h3>단어장이 비어 있어요</h3>' +
        "<p>찾은 낱말 카드에서 ☆를 누르면<br>여기에 차곡차곡 모여요.</p></div>";
      return;
    }

    var groups = ["ko", "en", "hanja"];
    var html = "";
    groups.forEach(function (type) {
      var items = book.filter(function (b) { return b.type === type; });
      if (!items.length) return;
      html += '<div class="book-group"><div class="book-group-head">' +
        '<span class="dot dot-' + type + '"></span><h3>' + TYPE_LABEL[type] + "</h3>" +
        '<span class="n">' + items.length + "개</span></div>";
      items.forEach(function (b) {
        html += '<div class="book-row">' +
          '<button class="book-row-main" type="button" data-search="' + escapeHtml(b.query) + '" data-tab="' + type + '">' +
          '<span class="book-row-title">' + (type === "hanja" ? '<span class="hanja-mini">' + escapeHtml(b.title) + "</span>" : escapeHtml(b.title)) + "</span>" +
          '<span class="book-row-sub">' + escapeHtml(b.sub || "") + "</span></button>" +
          '<button class="icon-btn book-del" type="button" data-del="' + escapeHtml(b.id) + '" aria-label="단어장에서 빼기">' + icon("trash") + "</button>" +
          "</div>";
      });
      html += "</div>";
    });
    el.bookBody.innerHTML = html;
  }

  /* ---------- 화면 전환 ---------- */
  function setTab(tab) {
    state.tab = tab;
    if (el.menu) {
      $$(".menu-item", el.menu).forEach(function (b) {
        var on = b.getAttribute("data-tab") === tab;
        b.classList.toggle("is-active", on);
        if (on) b.setAttribute("aria-current", "page");
        else b.removeAttribute("aria-current");
      });
    }
    saveView();
  }

  function showHome() {
    state.view = "home";
    el.homeView.hidden = false;
    el.resultView.hidden = true;
    el.bookView.hidden = true;
    renderHome();
    saveView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showResult() {
    el.homeView.hidden = true;
    el.resultView.hidden = false;
    el.bookView.hidden = true;
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function showBook() {
    state.view = "book";
    el.homeView.hidden = true;
    el.resultView.hidden = true;
    el.bookView.hidden = false;
    renderBook();
    saveView();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------- 복습 모달 ---------- */
  var review = { items: [], idx: 0, flipped: false };

  function openReview() {
    if (!book.length) { toast("단어장에 담은 낱말이 없어요"); return; }
    review.items = book.slice();
    review.idx = 0;
    review.flipped = false;
    el.modal.hidden = false;
    document.body.style.overflow = "hidden";
    drawReview();
  }

  function closeReview() {
    el.modal.hidden = true;
    if ((!el.settingsModal || el.settingsModal.hidden) && (!el.helpModal || el.helpModal.hidden)) document.body.style.overflow = "";
  }

  /* ---------- 설정 모달 (표준국어대사전 연결) ---------- */
  var settingsTestSeq = 0;

  function setStdictStatus(kind, html) {
    if (!el.stdictStatus) return;
    if (!kind) {
      el.stdictStatus.hidden = true;
      el.stdictStatus.className = "settings-status";
      el.stdictStatus.innerHTML = "";
      return;
    }
    el.stdictStatus.hidden = false;
    el.stdictStatus.className = "settings-status " + kind;
    el.stdictStatus.innerHTML = (kind === "pending" ? '<span class="spinner"></span>' : "") + "<span>" + html + "</span>";
  }

  function updateSettingsIndicator() {
    if (!el.settingsBtn) return;
    var on = !!stdictUrl;
    el.settingsBtn.classList.toggle("is-on", on);
    var label = on ? "사전 설정 (표준국어대사전 연결됨)" : "사전 설정";
    el.settingsBtn.setAttribute("aria-label", label);
    el.settingsBtn.title = label;
  }

  function openSettings() {
    if (!el.settingsModal) return;
    el.stdictUrlInput.value = stdictUrl;
    if (stdictUrl) setStdictStatus("ok", "저장된 주소가 있어요. <b>연결 테스트</b>로 확인할 수 있어요.");
    else setStdictStatus("", "");
    el.settingsModal.hidden = false;
    document.body.style.overflow = "hidden";
    setTimeout(function () { try { el.stdictUrlInput.focus(); } catch (e) {} }, 30);
  }

  function closeSettings() {
    if (!el.settingsModal) return;
    el.settingsModal.hidden = true;
    if (el.modal.hidden && (!el.helpModal || el.helpModal.hidden)) document.body.style.overflow = "";
  }

  function runStdictTest() {
    var raw = el.stdictUrlInput.value;
    var problem = stdictUrlProblem(raw);
    if (problem) { setStdictStatus("err", escapeHtml(problem)); return; }
    var url = normalizeStdictUrl(raw);
    var seq = ++settingsTestSeq;
    el.stdictTest.disabled = true;
    el.stdictTest.style.opacity = ".6";
    setStdictStatus("pending", "웹앱에 연결해 보고 있어요…");
    testStdictConnection(url).then(function (data) {
      if (seq !== settingsTestSeq) return;
      if (data.hasKey) {
        setStdictStatus("ok", "<b>연결됐어요.</b> 표준국어대사전 인증키도 설정되어 있어요.");
      } else {
        setStdictStatus("warn", "웹앱에는 연결됐지만 <b>인증키가 아직 비어 있어요.</b> Apps Script 맨 위 STDICT_API_KEY 한 줄을 확인해 주세요.");
      }
    }).catch(function (err) {
      if (seq !== settingsTestSeq) return;
      var why = err && err.message === "timeout" ? "응답이 늦어요(15초)." : (err && err.message === "network" ? "주소를 열지 못했어요." : "");
      setStdictStatus("err", "<b>연결하지 못했어요.</b> " + why + " 주소가 /exec 로 끝나는지, 배포 액세스가 '모든 사용자'인지 확인해 주세요.");
    }).then(function () {
      if (seq !== settingsTestSeq) return;
      el.stdictTest.disabled = false;
      el.stdictTest.style.opacity = "";
    });
  }

  function saveStdictFromSettings() {
    var raw = el.stdictUrlInput.value;
    var u = normalizeStdictUrl(raw);
    if (u) {
      var problem = stdictUrlProblem(u);
      if (problem) { setStdictStatus("err", escapeHtml(problem)); return; }
    }
    var changed = u !== stdictUrl;
    stdictUrl = u;
    writeStore(KEY_STDICT, stdictUrl);
    stdictCache = Object.create(null);
    updateSettingsIndicator();
    closeSettings();
    toast(u ? "표준국어대사전 연결을 저장했어요" : "표준국어대사전 연결을 해제했어요");
    if (changed && state.view === "result" && state.query) {
      runSearch(state.query, { remember: false });
    }
  }

  /* 🔗 v20 — 다른 기기 간편 연결 링크
     https://yuuunjk.github.io/dictionary/?stdict=<인코딩한 /exec 주소> 로 한 번 열면
     주소를 localStorage 에 저장하고, 주소창에서는 stdict 파라미터를 지운다.
     잘못된 주소는 기존 저장값을 덮어쓰지 않는다. */
  var STDICT_SHARE_BASE = "https://yuuunjk.github.io/dictionary/?stdict=";

  function stripStdictParamFromAddress() {
    try {
      var u = new URL(location.href);
      if (!u.searchParams.has("stdict")) return;
      u.searchParams.delete("stdict");
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    } catch (e) {}
  }

  function applyStdictFromQuery() {
    if (!location.search) return false;
    var raw = "";
    try {
      var params = new URLSearchParams(location.search);
      if (!params.has("stdict")) return false;
      raw = params.get("stdict") || "";
    } catch (e) {
      return false;
    }
    var u = normalizeStdictUrl(raw);
    var valid = !!u && isValidStdictUrl(u);
    if (valid) {
      stdictUrl = u;
      writeStore(KEY_STDICT, stdictUrl);
      stdictCache = Object.create(null);
      updateSettingsIndicator();
      setTimeout(function () { toast("표준국어대사전이 연결됐어요!"); }, 220);
    } else if (raw.trim()) {
      setTimeout(function () { toast("연결 링크의 주소가 올바르지 않아요"); }, 220);
    }
    stripStdictParamFromAddress();
    return valid;
  }

  function buildStdictShareLink(url) {
    return STDICT_SHARE_BASE + encodeURIComponent(url);
  }

  function copyViaTextBox(text) {
    var ta = null;
    try {
      ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.left = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      return ok;
    } catch (e) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () {
          return copyViaTextBox(text);
        });
      }
    } catch (e) {}
    return Promise.resolve(copyViaTextBox(text));
  }

  function copyStdictShareLink() {
    var raw = el.stdictUrlInput ? el.stdictUrlInput.value : "";
    var u = normalizeStdictUrl(raw);
    if (u) {
      var problem = isValidStdictUrl(u) ? "" : stdictUrlProblem(raw);
      if (problem) { setStdictStatus("err", escapeHtml(problem)); return; }
    } else if (stdictUrl) {
      u = stdictUrl;
    } else {
      setStdictStatus("err", "먼저 Apps Script 웹앱 주소를 입력하거나 저장해 주세요.");
      return;
    }
    var link = buildStdictShareLink(u);
    copyText(link).then(function (ok) {
      if (ok) {
        setStdictStatus("ok", "연결 링크를 복사했어요! 아이 탭에서 이 링크를 한 번만 열면 바로 연결돼요.");
      } else {
        setStdictStatus("err", "링크를 복사하지 못했어요. 아래 입력칸의 주소를 복사해 설정에 붙여넣어 주세요.");
      }
    });
  }

  function drawReview() {
    var item = review.items[review.idx];
    if (!item) return;
    el.reviewProgress.textContent = (review.idx + 1) + " / " + review.items.length;
    var isHanja = item.type === "hanja";
    el.flipFront.className = "flip-face" + (isHanja ? " hanja-big" : "");
    el.flipFront.textContent = item.title;
    el.flipBack.textContent = item.sub || "";
    el.flipBack.hidden = !review.flipped;
    el.flipFront.hidden = review.flipped;
    el.flipHint.textContent = review.flipped ? "눌러서 낱말 보기" : "눌러서 뜻 보기";
    el.flipCard.classList.toggle("flipped", review.flipped);
    el.reviewPrev.disabled = review.idx === 0;
    el.reviewPrev.style.opacity = review.idx === 0 ? ".45" : "1";
    el.reviewNext.textContent = review.idx === review.items.length - 1 ? "처음으로" : "다음";
  }

  function moveReview(delta) {
    var n = review.items.length;
    review.idx = (review.idx + delta + n) % n;
    review.flipped = false;
    drawReview();
  }

  /* ---------- 이벤트 ---------- */
  var debounceTimer = null;
  el.input.addEventListener("input", function () {
    var v = el.input.value;
    el.clear.hidden = !v;
    clearTimeout(debounceTimer);
    if (!v.trim()) {
      state.seq++;
      showHome();
      return;
    }
    debounceTimer = setTimeout(function () { runSearch(v, { remember: false }); }, 380);
  });

  el.clear.addEventListener("click", function () {
    el.input.value = "";
    el.clear.hidden = true;
    state.seq++;
    setTab(state.tab === "book" ? "all" : state.tab);
    showHome();
    el.input.focus();
  });

  el.form.addEventListener("submit", function (e) {
    e.preventDefault();
    var v = el.input.value.trim();
    if (!v) { toast("찾고 싶은 낱말을 입력해 주세요"); el.input.focus(); return; }
    clearTimeout(debounceTimer);
    if (state.tab === "book") setTab("all");
    runSearch(v);
    el.input.blur();
  });

  el.menu.addEventListener("click", function (e) {
    var btn = e.target.closest(".menu-item");
    if (!btn) return;
    var tab = btn.getAttribute("data-tab");
    if (tab === "book") {
      setTab("book");
      showBook();
      return;
    }
    if (tab === "all") {
      setTab("all");
      showHome();
      return;
    }
    setTab(tab);
    if (state.query && state.view === "result") {
      runSearch(state.query, { remember: false });
    } else if (state.view === "book") {
      if (state.query) runSearch(state.query, { remember: false });
      else showHome();
    }
  });

  if (el.brandHome) el.brandHome.addEventListener("click", function () {
    setTab("all");
    showHome();
  });

  el.resultBody.addEventListener("click", onBodyClick);
  el.bookBody.addEventListener("click", onBodyClick);
  el.homeView.addEventListener("click", onBodyClick);

  function onBodyClick(e) {
    var starBtn = e.target.closest("[data-star]");
    if (starBtn) {
      toggleBook({
        type: starBtn.getAttribute("data-type"),
        key: starBtn.getAttribute("data-key"),
        title: starBtn.getAttribute("data-title"),
        sub: starBtn.getAttribute("data-sub"),
        query: starBtn.getAttribute("data-query")
      });
      // 상태 갱신
      var on = starBtn.getAttribute("aria-pressed") === "true";
      starBtn.classList.toggle("is-on", !on);
      starBtn.setAttribute("aria-pressed", String(!on));
      starBtn.innerHTML = icon(!on ? "starFilled" : "star");
      starBtn.setAttribute("aria-label", !on ? "단어장에서 빼기" : "단어장에 담기");
      if (state.view === "book") renderBook();
      return;
    }

    var speakBtn = e.target.closest("[data-speak]");
    if (speakBtn) {
      speakText(speakBtn.getAttribute("data-speak"), speakBtn.getAttribute("data-lang"), speakBtn.getAttribute("data-audio") || "", speakBtn);
      return;
    }

    var delBtn = e.target.closest("[data-del]");
    if (delBtn) {
      var id = delBtn.getAttribute("data-del");
      book = book.filter(function (b) { return b.id !== id; });
      writeStore(KEY_BOOK, book);
      updateBookCount();
      toast("단어장에서 뺐어요");
      return;
    }

    var gotoBook = e.target.closest("[data-goto-book]");
    if (gotoBook) {
      setTab("book");
      showBook();
      openReview();
      return;
    }

    var tabLink = e.target.closest("[data-tab-link]");
    if (tabLink) {
      var linkTab = tabLink.getAttribute("data-tab-link");
      if (linkTab === "book") { setTab("book"); showBook(); }
      return;
    }

    var searchBtn = e.target.closest("[data-search]");
    if (searchBtn) {
      var q = searchBtn.getAttribute("data-search");
      var tab = searchBtn.getAttribute("data-tab");
      if (tab) setTab(tab); else if (state.tab === "book") setTab("all");
      runSearch(q);
      return;
    }

    if (e.target.closest("[data-daily-close]")) {
      closeDaily();
      return;
    }

    var dailyBtn = e.target.closest("[data-daily]");
    if (dailyBtn) {
      var dailyWord = dailyBtn.getAttribute("data-daily");
      if (state.dailyOpen === dailyWord) closeDaily();
      else openDaily(dailyWord);
      return;
    }
  }

  el.clearRecent.addEventListener("click", function () {
    recent = [];
    writeStore(KEY_RECENT, recent);
    renderRecent();
    toast("검색 기록을 지웠어요");
  });

  el.backHome.addEventListener("click", function () { showHome(); });
  el.backHome2.addEventListener("click", function () { showHome(); });

  el.startReview.addEventListener("click", openReview);
  el.flipCard.addEventListener("click", function () {
    review.flipped = !review.flipped;
    drawReview();
  });
  el.reviewPrev.addEventListener("click", function () { moveReview(-1); });
  el.reviewNext.addEventListener("click", function () { moveReview(1); });
  $$("[data-close-modal]").forEach(function (n) { n.addEventListener("click", closeReview); });

  if (el.settingsBtn) el.settingsBtn.addEventListener("click", openSettings);

  /* ---------- 사용법 · 출처 모달 (? 버튼) ---------- */
  function openHelp() {
    if (!el.helpModal) return;
    el.helpModal.hidden = false;
    document.body.classList.add("help-open");
    document.body.style.overflow = "hidden";
  }
  function closeHelp() {
    if (!el.helpModal || el.helpModal.hidden) return;
    el.helpModal.hidden = true;
    document.body.classList.remove("help-open");
    if (el.modal.hidden && (!el.settingsModal || el.settingsModal.hidden)) document.body.style.overflow = "";
  }
  if (el.helpBtn) el.helpBtn.addEventListener("click", openHelp);
  $$("[data-help-close]").forEach(function (n) { n.addEventListener("click", closeHelp); });
  if (el.stdictTest) el.stdictTest.addEventListener("click", runStdictTest);
  if (el.stdictSave) el.stdictSave.addEventListener("click", saveStdictFromSettings);
  if (el.stdictShare) el.stdictShare.addEventListener("click", copyStdictShareLink);
  if (el.stdictClear) el.stdictClear.addEventListener("click", function () {
    el.stdictUrlInput.value = "";
    saveStdictFromSettings();
  });
  if (el.stdictUrlInput) el.stdictUrlInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); runStdictTest(); }
  });
  $$("[data-close-settings]").forEach(function (n) { n.addEventListener("click", closeSettings); });

  /* ---------- 한자 손글씨 패드 (✏️ 버튼) ---------- */
  if (window.HanjaPad) {
    window.HanjaPad.init({
      onPick: function (ch) {
        clearTimeout(debounceTimer);
        if (state.tab === "book") setTab("all");
        el.input.value = ch;
        el.clear.hidden = false;
        runSearch(ch);
        el.input.blur();
      }
    });
  }

  document.addEventListener("keydown", function (e) {
    var settingsOpen = el.settingsModal && !el.settingsModal.hidden;
    var helpOpen = el.helpModal && !el.helpModal.hidden;
    if (e.key === "Escape" && helpOpen) { closeHelp(); return; }
    if (e.key === "Escape" && settingsOpen) { closeSettings(); return; }
    if (e.key === "Escape" && !el.modal.hidden) closeReview();
    if (!el.modal.hidden && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      moveReview(e.key === "ArrowRight" ? 1 : -1);
    }
    if (e.key === "/" && document.activeElement !== el.input && el.modal.hidden && !settingsOpen && !helpOpen) {
      e.preventDefault();
      el.input.focus();
    }
  });

  /* ---------- PWA ---------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }

  /* ---------- 시작 ---------- */
  /* 마지막에 보던 화면으로 되돌린다. 값이 이상하거나 없으면 홈으로 안전하게 돌아간다. */
  function restoreView() {
    var v = startView;
    if (!v || typeof v !== "object") return;
    var tab = ["all", "ko", "en", "hanja", "book"].indexOf(v.tab) !== -1 ? v.tab : "all";
    if (v.view === "result" && tab !== "book" && v.query) {
      setTab(tab);
      runSearch(String(v.query), { remember: false });
      return;
    }
    if (v.view === "book") {
      setTab("book");
      showBook();
      return;
    }
    setTab(tab === "book" ? "all" : tab);
    var word = v.dailyOpen ? String(v.dailyOpen) : "";
    if (word) {
      var inToday = $$("[data-daily]", el.dailyGrid).some(function (b) {
        return b.getAttribute("data-daily") === word;
      });
      if (inToday) openDaily(word);
    }
  }

  function init() {
    applyStdictFromQuery();
    setTab("all");
    renderHome();
    updateBookCount();
    updateSettingsIndicator();
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
      document.body.classList.add("standalone");
    }
    restoreView();
  }

  init();
})();
