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

  AQ.QUESTIONS_PER_MATCH = 10;                   // was 7 until 2026-12-16 (César: ten, like his class quizzes)
  // a replayed friend code keeps its own length, so codes made with 7 questions still work
  AQ.matchLength = function (rival) {
    if (rival && rival.live && rival.live.state && rival.live.state.questions) return rival.live.state.questions;   // a live race: the server's count
    return (rival && rival.results && rival.results.length) || AQ.QUESTIONS_PER_MATCH;
  };
  AQ.TIME_LIMIT_MS = 10000;
  var BONES = ['clavicle', 'scapula', 'humerus', 'ulna', 'radius', 'femur', 'patella', 'tibia', 'fibula',
               'atlas', 'axis', 'cervical_vertebra', 'thoracic_vertebra', 'lumbar_vertebra', 'hip_bone', 'sacrum'];      // single-bone pictures ask "Which bone is this?"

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
      if (im.tap) return;                                   // Tap to find pictures are not used for four-choice questions
      if (BONES.indexOf(im.group) >= 0) add(im.group, { img: name, pin: null });   // whole-bone question
      im.pins.forEach(function (p) { if (!p.extra) add(p.id, { img: name, pin: p }); });    // extra: a sliver kept only for Tap to find
    });
    return pool;
  };

  // topics offered on the practice screen, with how many structures each holds
  AQ.scopes = function (listId) {
    var out = [{ id: 'all', name: C.edition === 'full' ? 'Everything' : 'Whole upper limb', count: Object.keys(AQ.buildPool(listId, 'all')).length }];
    C.groups.forEach(function (g) {
      var n = Object.keys(AQ.buildPool(listId, g.id)).length;
      if (n >= 2) out.push({ id: g.id, name: g.name, count: n });
    });
    return out;
  };

  /* ---------- one question ---------- */
  // How a structure is shown: 'region' (highlighted area) or 'pin' (bullseye). Parts of a bone and hand bones follow their own setting
  // (wrist bones are highlighted, metacarpals and finger bones get the bullseye at mid-bone). Whole bones in a group picture always get the bullseye.
  function markFor(id) { var s = byId[id]; return s.kind === 'landmark' || s.kind === 'hand' || s.kind === 'foot' || s.kind === 'skull' || s.kind === 'thorax' ? (s.mark || 'region') : 'pin'; }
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
    var others = C.structures.filter(function (o) { return o.group === group && o.id !== id && ok[o.id] && (s.not_with || []).indexOf(o.id) < 0 && (o.not_with || []).indexOf(id) < 0; })
      .map(function (o) { return o.id; });
    // wrong answers come from the closest neighbours on the same bone (3 of the nearest 5), so they are tempting
    var order = (C.near || {})[id];
    if (order) {
      others.sort(function (a, b) { var x = order.indexOf(a), y = order.indexOf(b); return (x < 0 ? 999 : x) - (y < 0 ? 999 : y); });
      others = others.slice(0, 5);
    }
    var wrong = shuffle(others, rand).slice(0, 3);
    if (wrong.length < 3) {                               // a small group (fibula: 2 landmarks) tops up from parts of the neighbouring bone (structures.json 'borrow')
      var g = C.groups.filter(function (x) { return x.id === group; })[0];
      if (g && g.borrow) wrong = wrong.concat(shuffle(g.borrow.filter(function (o) { return ok[o]; }), rand).slice(0, 3 - wrong.length));
    }
    var options = shuffle(wrong.concat([id]), rand).map(function (oid) {
      return { id: oid, label: AQ.label(oid, listId) };
    });
    var word = mark === 'region' ? 'highlighted' : 'marked', prompt;
    if (!item.pin) prompt = 'Which bone is this?';
    else if (s.kind === 'bone') prompt = 'Which bone is ' + word + '?';
    else if (s.kind === 'hand') prompt = 'Which bone of the hand is ' + word + '?';
    else if (s.kind === 'foot') prompt = 'Which bone of the foot is ' + word + '?';
    else if (s.kind === 'thorax') prompt = 'Which part of the rib cage is ' + word + '?';
    else if (s.kind === 'skull') prompt = 'Which bone of the skull is ' + word + '?';
    else prompt = 'Which part of the ' + group.replace(/_/g, ' ') + ' is ' + word + '?';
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
  // correct is 1 (right) or 0 (wrong) for the picking and tapping modes.
  // Spell it passes a share instead: (right letters - wrong letters) / letters in the name, from -1 to 1.
  // A positive share earns that share of the 100 and of the speed bonus; a negative share loses that share of 100.
  AQ.score = function (correct, ms) {
    if (!correct) return 0;
    if (correct < 0) return Math.round(Math.max(-1, correct) * 100);
    var left = Math.max(0, 1 - ms / AQ.TIME_LIMIT_MS);
    return Math.round(Math.min(1, correct) * (100 + Math.round(100 * left)));
  };
  AQ.letterCredit = function (right, wrong, letters) {
    return Math.max(-1, Math.round(1000 * (right - wrong) / Math.max(1, letters)) / 1000);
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
    var o = { v: C.version, s: ch.seed, l: ch.listId, c: ch.scope, n: ch.name, r: ch.results };
    if (ch.tap != null) o.t = ch.tap;                      // a Tap to find run: the level it started from
    return 'AQ1.' + b64encode(JSON.stringify(o));
  };
  AQ.decodeChallenge = function (text) {
    try {
      var m = String(text).trim().match(/AQ1\.([A-Za-z0-9_-]+)/);
      if (!m) return null;
      var o = JSON.parse(b64decode(m[1]));
      if (!o.s || !Array.isArray(o.r)) return null;
      return { version: o.v, seed: o.s, listId: o.l, scope: o.c || 'all', name: String(o.n || 'A friend').slice(0, 24),
               results: o.r.map(function (r) { var c = +r[0] || 0; return [Math.max(-1, Math.min(1, c)), Math.max(0, +r[1] || 0)]; }),
               sameVersion: o.v === C.version, tap: typeof o.t === 'number' ? o.t : null };
    } catch (e) { return null; }
  };

  /* ---------- tap to find: the student taps the named structure on the picture ---------- */
  // A level is a run of pictures. Each picture asks for every structure outlined on it, one by one.
  // Some targets are groups (all carpals count as "Carpals"), so one target can own several outlines.
  var CARPALS = ['scaphoid', 'lunate', 'triquetrum', 'pisiform', 'trapezium', 'trapezoid', 'capitate', 'hamate'];
  var HAND_GROUPS = { carpals: CARPALS, metacarpals: ['metacarpal'], phalanges: ['proximal_phalanx', 'middle_phalanx', 'distal_phalanx'] };
  var GROUP_NAMES = { carpals: 'Carpals', metacarpals: 'Metacarpals', phalanges: 'Phalanges' };
  var TARSALS = ['calcaneus', 'talus', 'navicular', 'cuboid', 'medial_cuneiform', 'intermediate_cuneiform', 'lateral_cuneiform'];
  AQ.TAP_LEVELS = [
    { id: 'limb', name: 'Upper limb bones', note: 'Scapula, clavicle, humerus, ulna, radius, carpals, metacarpals, phalanges',
      shots: [['upper_limb_anatomical', 'anterior']], groupHand: true },
    { id: 'clavicle', name: 'Clavicle', shots: [['clavicle', 'superior'], ['clavicle', 'inferior']] },
    { id: 'scapula', name: 'Scapula', shots: [['scapula', 'anterior'], ['scapula', 'posterior']] },
    { id: 'humerus', name: 'Humerus', shots: [['humerus', 'anterior'], ['humerus', 'posterior']] },
    { id: 'ulna', name: 'Ulna', shots: [['ulna', 'anterior'], ['ulna', 'posterior']] },
    { id: 'radius', name: 'Radius', shots: [['radius', 'anterior'], ['radius', 'posterior']] },
    { id: 'hand', name: 'Hand bones', shots: [['hand', 'anterior'], ['hand', 'posterior']] },
    // full app only: the preview has none of these pictures, so these levels never show there
    { id: 'leg', name: 'Lower limb bones', shots: [['lower_limb_as_modeled', 'anterior'], ['lower_limb_as_modeled', 'posterior']], once: true },
    { id: 'femur', name: 'Femur', shots: [['femur', 'anterior'], ['femur', 'posterior']] },
    { id: 'tibia', name: 'Tibia', shots: [['tibia', 'anterior'], ['tibia', 'medial']] },
    { id: 'foot', name: 'Foot bones', shots: [['foot', 'superior'], ['foot', 'inferior']] },
    { id: 'spine', name: 'Spine and ribs', shots: ['vertebral_column_left_lateral', 'trunk_skeleton_anterior'], once: true },
    { id: 'thorax', name: 'Rib cage', shots: ['bp_thoracic_cage_anterior', 'bp_sternum_anterior'] },
    { id: 'pelvis', name: 'Pelvis', shots: ['bp_pelvis_anterior', 'bp_pelvis_posterior'], once: true },
    { id: 'skull', name: 'Skull bones', shots: ['skull_anterior', 'skull_right_lateral', 'skull_inferior'] }      // whole picture names: the skull has no side
  ];
  function tapTargets(name, level, listId) {
    var im = C.images[name], ok = allowedIds(listId), byTarget = {}, order = [];
    if (!im) return [];
    im.pins.forEach(function (p) {
      if (!p.region || !p.region.length || !ok[p.id]) return;
      var key = p.id, label = AQ.label(p.id, listId), many = false;
      if (level.groupHand && byId[p.id].kind === 'hand') {
        key = Object.keys(HAND_GROUPS).filter(function (g) { return HAND_GROUPS[g].indexOf(p.id) >= 0; })[0];
        if (!key) return;
        label = GROUP_NAMES[key];
      } else if (byId[p.id].kind === 'hand' && !level.groupHand && CARPALS.indexOf(p.id) < 0) many = true;   // five metacarpals: any of them counts
      else if (byId[p.id].kind === 'foot' && TARSALS.indexOf(p.id) < 0) many = true;                         // same for metatarsals and toe bones
      if (!byTarget[key]) { byTarget[key] = { id: key, label: label, many: many, parts: [] }; order.push(key); }
      byTarget[key].parts.push(p.region);           // one part per outlined piece
      if (byId[p.id].kind === 'skull' && byTarget[key].parts.length > 1) byTarget[key].many = true;      // both parietals show: either counts
    });
    // includes: a tap on these also counts (the atlas and axis are cervical vertebrae too)
    order.forEach(function (k) {
      var s = byId[k]; if (!s || !s.includes) return;
      im.pins.forEach(function (p) { if (s.includes.indexOf(p.id) >= 0 && p.region && p.region.length) byTarget[k].parts.push(p.region); });
    });
    order.forEach(function (k) { if (byId[k] && byId[k].region === 'trunk' && byTarget[k].parts.length > 1) byTarget[k].many = true; });
    return order.map(function (k) { return byTarget[k]; });
  }
  // the right side only: one picture per shot, each target asked once
  AQ.TAP_SIDE = 'right';
  AQ.tapSteps = function (levelId, listId) {
    var level = AQ.TAP_LEVELS.filter(function (l) { return l.id === levelId; })[0], out = [];
    var asked = {};
    level.shots.forEach(function (shot) {
      var name = typeof shot === 'string' ? shot : AQ.TAP_SIDE + '_' + shot[0] + '_' + shot[1], targets = tapTargets(name, level, listId);
      // level 1 shows two pictures of the same bones: ask each bone once (the radius and ulna only on the first)
      if (level.groupHand || level.once) targets = targets.filter(function (t) { var dup = asked[t.id]; asked[t.id] = true; return !dup; });
      if (targets.length >= 2) out.push({ img: name, view: C.images[name].view.replace(/_/g, ' '), targets: targets });
    });
    return out;
  };
  AQ.tapCount = function (levelId, listId) {
    return AQ.tapSteps(levelId, listId).reduce(function (n, st) { return n + st.targets.length; }, 0);
  };
  // is the point (x, y, 0..1 of the picture) inside the target, or within `slack` pixels of its edge?
  function inside(poly, x, y) {
    var c = false;
    for (var i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
      var xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function edgeDist(poly, x, y, w, h) {
    var best = Infinity;
    for (var i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
      var ax = poly[j] * w, ay = poly[j + 1] * h, bx = poly[i] * w, by = poly[i + 1] * h, px = x * w, py = y * h;
      var dx = bx - ax, dy = by - ay, t = dx || dy ? ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy) : 0;
      t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
    }
    return best;
  }
  AQ.tapHit = function (target, x, y, w, h, slack) {
    // a piece's outline can hold holes (even-odd filling), so count how many of its outlines contain the point
    var hit = target.parts.some(function (region) {
      return region.filter(function (poly) { return inside(poly, x, y); }).length % 2 === 1;
    });
    if (hit || !slack) return hit;
    return target.parts.some(function (region) { return region.some(function (poly) { return edgeDist(poly, x, y, w, h) <= slack; }); });
  };

  /* ---------- spell it: type the name of the marked structure ---------- */
  // only the letters count: capitals, spaces and hyphens are ignored when checking
  AQ.letters = function (name) { return String(name).toLowerCase().replace(/[^a-z]/g, ''); };
  // longer names get more time: 8 seconds plus 0.75 seconds a letter
  AQ.spellLimit = function (name) { return 8000 + 750 * AQ.letters(name).length; };
})();
