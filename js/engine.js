/*
  engine.js: the quiz rules. No screens here, only logic, so it can be tested on its own.

  Main ideas:
  - A "pool" is every question that could be asked for the chosen course list and topic.
  - Wrong answers are picked fresh each time from the same group as the right answer
    (other landmarks of the same bone, other bones, other hand bones).
  - A match is built from a seed number. The same seed always gives the same questions
    in the same order, which is how two players get an identical match.
*/
(function () {
  'use strict';
  var C = window.AQ_CONTENT;
  var AQ = (window.AQ = { content: C });

  AQ.QUESTIONS_PER_MATCH = 7;
  AQ.TIME_LIMIT_MS = 10000;
  var BONES = ['clavicle', 'scapula', 'humerus', 'ulna', 'radius'];

  var byId = {};
  C.structures.forEach(function (s) { byId[s.id] = s; });
  AQ.structure = function (id) { return byId[id]; };

  /* ---------- seeded random numbers (same seed, same sequence) ---------- */
  AQ.rng = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  function pick(arr, rand) { return arr[Math.floor(rand() * arr.length)]; }
  function shuffle(arr, rand) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  AQ.shuffle = shuffle;
  AQ.newSeed = function () { return Math.floor(Math.random() * 2147483647) + 1; };

  /* ---------- course lists ---------- */
  AQ.list = function (listId) {
    return C.lists.filter(function (l) { return l.id === listId; })[0] || C.lists[0];
  };
  AQ.label = function (id, listId) {
    var l = AQ.list(listId);
    return (l.labels && l.labels[id]) || byId[id].name;
  };
  function allowedIds(listId) {
    var l = AQ.list(listId), out = {};
    C.structures.forEach(function (s) {
      if (s.hold) return;                                   // not checked yet, keep out of the game
      if (l.structures === 'all' || l.structures.indexOf(s.id) >= 0) out[s.id] = true;
    });
    return out;
  }

  /* ---------- the pool: structure id -> list of {img, pin} it can be asked with ---------- */
  // scope: 'all' or a group id ('bones', 'humerus', 'hand', ...)
  AQ.buildPool = function (listId, scope) {
    var ok = allowedIds(listId), pool = {};
    function add(id, item) {
      if (!ok[id]) return;
      if (scope !== 'all' && byId[id].group !== scope) return;
      (pool[id] = pool[id] || []).push(item);
    }
    Object.keys(C.images).sort().forEach(function (name) {
      var im = C.images[name];
      if (BONES.indexOf(im.group) >= 0) add(im.group, { img: name, pin: null });   // whole-bone question
      im.pins.forEach(function (p) { add(p.id, { img: name, pin: p }); });
    });
    return pool;
  };

  // topics offered on the practice screen, with how many structures each holds
  AQ.scopes = function (listId) {
    var out = [{ id: 'all', name: 'Whole upper limb', count: Object.keys(AQ.buildPool(listId, 'all')).length }];
    C.groups.forEach(function (g) {
      var n = Object.keys(AQ.buildPool(listId, g.id)).length;
      if (n >= 2) out.push({ id: g.id, name: g.name, count: n });
    });
    return out;
  };

  /* ---------- one question ---------- */
  // How a structure is shown: 'region' (highlighted area) or 'pin' (bullseye). Parts of a bone and hand bones follow their own setting
  // (wrist bones are highlighted, metacarpals and finger bones get the bullseye at mid-bone). Whole bones in a group picture always get the bullseye.
  function markFor(id) { var s = byId[id]; return s.kind === 'landmark' || s.kind === 'hand' ? (s.mark || 'region') : 'pin'; }
  function makeQuestion(id, pool, listId, rand) {
    var items = pool[id], mark = markFor(id), usable;
    var bare = items.filter(function (it) { return !it.pin; });                       // whole-bone picture, nothing marked
    var withRegion = items.filter(function (it) { return it.pin && it.pin.region; });
    var withPin = items.filter(function (it) { return it.pin && !it.pin.nopin; });
    if (mark === 'region' && withRegion.length) usable = withRegion;
    else {                                                                             // bullseye: prefer pins that face the camera
      mark = 'pin';
      var good = withPin.filter(function (it) { return it.pin.facing >= 0.3; });
      usable = good.length ? good : withPin.length ? withPin : withRegion;
      if (usable === withRegion) mark = 'region';
    }
    usable = usable.concat(bare);
    var item = pick(usable, rand);
    var s = byId[id], group = s.group, ok = allowedIds(listId);
    var others = C.structures.filter(function (o) { return o.group === group && o.id !== id && ok[o.id]; })
      .map(function (o) { return o.id; });
    // wrong answers come from the closest neighbours on the same bone (3 of the nearest 5), so they are tempting
    var order = (C.near || {})[id];
    if (order) {
      others.sort(function (a, b) { var x = order.indexOf(a), y = order.indexOf(b); return (x < 0 ? 999 : x) - (y < 0 ? 999 : y); });
      others = others.slice(0, 5);
    }
    var wrong = shuffle(others, rand).slice(0, 3);
    var options = shuffle(wrong.concat([id]), rand).map(function (oid) {
      return { id: oid, label: AQ.label(oid, listId) };
    });
    var word = mark === 'region' ? 'highlighted' : 'marked', prompt;
    if (!item.pin) prompt = 'Which bone is this?';
    else if (s.kind === 'bone') prompt = 'Which bone is ' + word + '?';
    else if (s.kind === 'hand') prompt = 'Which bone of the hand is ' + word + '?';
    else prompt = 'Which part of the ' + group + ' is ' + word + '?';
    return { answer: id, img: item.img, pin: item.pin, mark: item.pin ? mark : null, options: options, prompt: prompt };
  }
  AQ.makeQuestion = makeQuestion;

  // n different structures, chosen by seed
  AQ.makeMatch = function (seed, listId, scope, n) {
    var rand = AQ.rng(seed), pool = AQ.buildPool(listId, scope);
    var ids = shuffle(Object.keys(pool).sort(), rand).slice(0, n || AQ.QUESTIONS_PER_MATCH);
    return ids.map(function (id) { return makeQuestion(id, pool, listId, rand); });
  };

  /* ---------- scoring: 100 for a right answer plus up to 100 for speed ---------- */
  AQ.score = function (correct, ms) {
    if (!correct) return 0;
    var left = Math.max(0, 1 - ms / AQ.TIME_LIMIT_MS);
    return 100 + Math.round(100 * left);
  };
  AQ.total = function (results) {
    return results.reduce(function (sum, r) { return sum + AQ.score(r[0], r[1]); }, 0);
  };

  /* ---------- computer rival for solo matches ---------- */
  AQ.botResults = function (seed, n) {
    var rand = AQ.rng(seed ^ 0x5bd1e995), out = [];
    for (var i = 0; i < n; i++) out.push([rand() < 0.72 ? 1 : 0, Math.round(2200 + rand() * 5200)]);
    return out;
  };

  /* ---------- challenge codes: a finished match packed into text ---------- */
  function b64encode(str) {
    return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64decode(code) {
    code = code.replace(/-/g, '+').replace(/_/g, '/');
    while (code.length % 4) code += '=';
    return decodeURIComponent(escape(atob(code)));
  }
  AQ.encodeChallenge = function (ch) {
    return 'AQ1.' + b64encode(JSON.stringify({ v: C.version, s: ch.seed, l: ch.listId, c: ch.scope, n: ch.name, r: ch.results }));
  };
  AQ.decodeChallenge = function (text) {
    try {
      var m = String(text).trim().match(/AQ1\.([A-Za-z0-9_-]+)/);
      if (!m) return null;
      var o = JSON.parse(b64decode(m[1]));
      if (!o.s || !Array.isArray(o.r)) return null;
      return { version: o.v, seed: o.s, listId: o.l, scope: o.c || 'all', name: String(o.n || 'A friend').slice(0, 24),
               results: o.r.map(function (r) { return [r[0] ? 1 : 0, Math.max(0, +r[1] || 0)]; }),
               sameVersion: o.v === C.version };
    } catch (e) { return null; }
  };
})();
