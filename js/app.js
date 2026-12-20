/* ==========================================================================
   낱말상자 — app.js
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

  var GRADE_ORDER = ["8급", "7급Ⅱ", "7급", "6급Ⅱ", "6급", "5급Ⅱ", "5급", "4급Ⅱ", "4급", "3급Ⅱ", "3급"];

  /* ---------- DOM ---------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var el = {
    header: $("#appHead"),
    form: $("#searchForm"),
    input: $("#searchInput"),
    clear: $("#searchClear"),
    tabs: $("#tabs"),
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
    todayDate: $("#todayDate"),
    dailyGrid: $("#dailyGrid"),
    dailyDate: $("#dailyDate"),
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
    seq: 0,
    view: "home",
    dailyOpen: ""
  };

  var liveCache = Object.create(null);
  var stdictCache = Object.create(null);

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

    // 한글 → 영어 (역방향)
    if (isHangulQuery(q)) {
      var key = squash(q);
      var rev = [];
      Object.keys(enByKo).forEach(function (k) {
        if (squash(k) === key) rev = rev.concat(enByKo[k]);
      });
      if (!rev.length && key.length >= 2) {
        Object.keys(enByKo).forEach(function (k) {
          if (squash(k).indexOf(key) === 0) rev = rev.concat(enByKo[k]);
        });
      }
      rev.forEach(function (e) { if (out.indexOf(e) === -1) out.push(e); });
    }
    return out.slice(0, 8);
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
    // 2) 훈/훈음으로 찾기 (클, 클대, 클 대 / 큰, 큰대)
    if (out.length < 1) {
      HANJA.forEach(function (h) {
        if (squash(h.h) === key || squash(h.h + h.e) === key) push(h);
        else if (h.alt && h.alt.some(function (a) { return squash(a[0]) === key || squash(a[0] + a[1]) === key; })) push(h);
      });
    }
    // 3) 훈이 검색어로 시작 (클 → 큰, 클)
    if (out.length < 2) {
      HANJA.forEach(function (h) { if (squash(h.h).indexOf(key) === 0) push(h); });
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
      var byHun = list.some(function (h) { return squash(h.h) === squash(q) || squash(h.h + h.e) === squash(q); });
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

  /* ---------- 렌더: 한자 카드 ---------- */
  function renderHanjaEntry(h) {
    var words = (h.w || []).slice(0, 5);
    var sub = h.h + " " + h.e + " · 부수 " + h.r + " · " + h.s + "획" + (h.g ? " · " + h.g : "");
    var alt = (h.alt || []).filter(function (a) { return a[1] !== h.e || a[0] !== h.h; });

    var html = '<article class="entry hanja-entry">';
    html += '<div class="hanja-tile"><span class="hanja-char">' + escapeHtml(h.c) + "</span></div>";
    html += '<div class="hanja-side">';
    html += '<div class="entry-top"><div class="entry-title-wrap">';
    html += '<div class="hun-eum"><span class="hun">' + escapeHtml(h.h) + "</span> <span class=\"eum\">" + escapeHtml(h.e) + "</span>";
    alt.forEach(function (a) {
      html += '<span class="alt">' + escapeHtml(a[0] + " " + a[1]) + "</span>";
    });
    html += "</div>";
    html += "</div>";
    html += '<button class="icon-btn speak-btn speak-sm ko-speak" type="button" data-speak="' + escapeHtml(h.h + " " + h.e) + '" data-lang="ko" data-audio="" aria-label="' + escapeHtml(h.h + " " + h.e) + ' 읽어 주기">' + icon("wave") + "</button>";
    html += starButton("hanja", h.c, h.c, sub, h.c);
    html += "</div>";

    html += '<div class="hanja-meta">';
    html += '<span class="meta-chip">부수 <span class="hanja-mini">' + escapeHtml(h.r) + "</span> <b>" + escapeHtml(h.rn || "") + "</b></span>";
    html += '<span class="meta-chip">총 <b>' + escapeHtml(h.s) + "</b>획</span>";
    if (h.g) html += '<span class="meta-chip grade">' + escapeHtml(h.g) + "</span>";
    html += "</div>";

    if (words.length) {
      html += '<div class="field" style="margin-top:16px"><div class="field-label">이 글자가 들어간 낱말</div><div class="word-list">';
      words.forEach(function (w) {
        html += '<button class="word-pill" type="button" data-search="' + escapeHtml(w) + '">' + escapeHtml(w) + "</button>";
      });
      html += "</div></div>";
    }

    html += "</div></article>";
    return html;
  }

  /* ---------- 렌더: 결과 ---------- */
  function runSearch(q, opts) {
    opts = opts || {};
    q = String(q || "").trim();
    if (!q) return;

    state.query = q;
    state.liveKo = null;
    state.liveEn = null;
    state.liveStdict = null;
    state.liveKoState = "idle";
    state.liveEnState = "idle";
    state.liveStdictState = "idle";
    state.wantStdict = false;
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
    var hanjaResults = tab === "all" || tab === "hanja" ? searchHanja(q) : [];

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
  }

  function renderResults(data) {
    var q = data.q;
    var ko = data.ko, en = data.en, hanja = data.hanja;
    var liveEn = state.liveEn;
    var liveKo = state.liveKo;
    var total = ko.length + en.length + hanja.length + (liveEn && !en.some(function (e) { return e.w.toLowerCase() === liveEn.word.toLowerCase(); }) ? 1 : 0);

    var koHasStdict = !!(state.liveStdict && state.liveStdict.items && state.liveStdict.items.length);
    var summary = [];
    var koLiveExtra = ((liveKo || koHasStdict) && (state.liveKoState === "done" || state.liveKoState === "failed" || state.liveStdictState === "done")) ? 1 : 0;
    if (ko.length || koLiveExtra || ((state.liveKoState === "loading" || state.liveStdictState === "loading") && (state.tab === "all" || state.tab === "ko"))) summary.push("국어 " + (ko.length || koLiveExtra || "…"));
    var enLiveExtra = (liveEn && !en.some(function (e) { return e.w.toLowerCase() === liveEn.word.toLowerCase(); })) ? 1 : 0;
    if (en.length || enLiveExtra || (state.liveEnState === "loading" && (state.tab === "all" || state.tab === "en"))) summary.push("영어 " + (en.length + enLiveExtra || "…"));
    if (hanja.length) summary.push("한자 " + hanja.length);
    el.resultSummary.innerHTML = summary.length ? summary.map(escapeHtml).join(" · ") : "찾은 낱말이 없어요";

    var html = "";

    var showKo = state.tab === "ko" ||
      (state.tab === "all" && (ko.length > 0 || (state.wantKo && (state.liveKoState !== "failed" || koHasStdict))));
    var showEn = state.tab === "en" ||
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
    var showHanja = state.tab === "hanja" || (state.tab === "all" && hanja.length > 0);
    if (showHanja) {
      var hInner = "";
      if (hanja.length) {
        hanja.forEach(function (h) { hInner += renderHanjaEntry(h); });
      } else {
        hInner = '<div class="empty">한자 사전에서 <b>' + escapeHtml(q) + "</b>을(를) 찾지 못했어요.<br>한자(大) · 음(대) · 훈(클)으로 다시 찾아보세요.</div>";
      }
      html += sectionWrap("hanja", "한자", hanja.length, hanjaMatchNote(q, hanja), hInner);
    }

    if (!total && !ko.length && !en.length && !hanja.length && !liveEn && state.liveEnState !== "loading" && state.liveKoState !== "loading" && state.liveStdictState !== "loading" && !koHasStdict) {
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

  var WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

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
    return '<button class="daily-card ' + entry.kind + '" type="button" data-daily="' + escapeHtml(entry.w) + '" aria-expanded="false">' +
      '<span class="daily-kind ' + entry.kind + '">' + (KIND_LABEL[entry.kind] || "") + "</span>" +
      '<span class="daily-word">' + escapeHtml(entry.w) + "</span>" +
      (isIdiom && entry.h ? '<span class="daily-hanja hanja-mini">' + escapeHtml(entry.h) + "</span>" : "") +
      '<span class="daily-def">' + escapeHtml(firstSentence(entry.def, 70)) + "</span>" +
      '<span class="daily-when">' + escapeHtml(shortUsage(entry.usage)) + "</span>" +
      '<span class="daily-more">유래 · 예문 보기 →</span></button>';
  }

  function renderDaily() {
    if (!el.dailyGrid) return;
    var idiom = pickDaily(IDIOMS, 1);
    var proverb = pickDaily(PROVERBS, 2);
    var cards = dailyCardMarkup(idiom) + dailyCardMarkup(proverb);
    el.dailyGrid.innerHTML = cards || '<div class="empty">오늘의 사자성어를 준비하고 있어요.</div>';
    if (el.dailyDate) el.dailyDate.textContent = el.todayDate ? el.todayDate.textContent : "";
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
    var d = new Date();
    el.todayDate.textContent = (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + WEEKDAYS[d.getDay()] + "요일";

    var ko = pick(KO_WORDS.filter(function (e) { return e.kind !== "idiom" && e.kind !== "proverb"; }), 1) || pick(KO_WORDS, 1);
    var en = pick(EN_WORDS, 2);
    var hanja = pick(HANJA, 3);

    var cards = [];
    if (ko) {
      cards.push('<button class="today-card ko" type="button" data-search="' + escapeHtml(ko.w) + '" data-tab="ko">' +
        '<span class="today-type ko">국어</span>' +
        '<span class="today-word">' + escapeHtml(ko.w) + "</span>" +
        '<span class="today-meaning">' + escapeHtml(firstSentence(ko.def, 62)) + "</span>" +
        '<span class="today-arrow">뜻 보기 →</span></button>');
    }
    if (en) {
      cards.push('<button class="today-card en" type="button" data-search="' + escapeHtml(en.w) + '" data-tab="en">' +
        '<span class="today-type en">영어</span>' +
        '<span class="today-word">' + escapeHtml(en.w) + "</span>" +
        '<span class="today-meaning">' + escapeHtml((en.ko || []).slice(0, 3).join(", ")) + "</span>" +
        '<span class="today-arrow">뜻 보기 →</span></button>');
    }
    if (hanja) {
      cards.push('<button class="today-card hanja" type="button" data-search="' + escapeHtml(hanja.c) + '" data-tab="hanja">' +
        '<span class="today-type hanja">한자</span>' +
        '<span class="today-word hanja-big">' + escapeHtml(hanja.c) + "</span>" +
        '<span class="today-meaning">' + escapeHtml(hanja.h + " " + hanja.e) + " · " + escapeHtml(hanja.g || "") + "</span>" +
        '<span class="today-arrow">낱말 보기 →</span></button>');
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
    $$(".tab", el.tabs).forEach(function (b) {
      var on = b.getAttribute("data-tab") === tab;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-current", on ? "true" : "false");
    });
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
    if (!el.settingsModal || el.settingsModal.hidden) document.body.style.overflow = "";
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
    if (el.modal.hidden) document.body.style.overflow = "";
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

  el.tabs.addEventListener("click", function (e) {
    var btn = e.target.closest(".tab");
    if (!btn) return;
    var tab = btn.getAttribute("data-tab");
    if (tab === "book") {
      setTab("book");
      showBook();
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

  document.addEventListener("keydown", function (e) {
    var settingsOpen = el.settingsModal && !el.settingsModal.hidden;
    if (e.key === "Escape" && settingsOpen) { closeSettings(); return; }
    if (e.key === "Escape" && !el.modal.hidden) closeReview();
    if (!el.modal.hidden && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      moveReview(e.key === "ArrowRight" ? 1 : -1);
    }
    if (e.key === "/" && document.activeElement !== el.input && el.modal.hidden && !settingsOpen) {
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
