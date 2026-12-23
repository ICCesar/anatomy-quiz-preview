/*
  app.js: the screens. Each screen is a function that writes HTML into <main id="app">
  and wires up its buttons. All quiz rules live in engine.js.
*/
(function () {
  'use strict';
  var AQ = window.AQ, C = AQ.content;
  var root = document.getElementById('app');

  /* ---------- small helpers ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel) { return root.querySelector(sel); }
  function on(sel, fn) { var el = $(sel); if (el) el.addEventListener('click', fn); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('aq.' + k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('aq.' + k, v); } catch (e) { /* private mode: carry on without saving */ } }
  };
  var me = { name: store.get('name', ''), listId: store.get('list', C.lists[0].id) };
  if (!AQ.list(me.listId)) me.listId = C.lists[0].id;
  var pending = null;          // a friend's challenge waiting to be played
  var timers = [];
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  // Way out of a match (no pause in matches): a quiet button under the question; the first tap arms it, a second
  // tap within 3 s ends the match and goes home. A live race is left, so the rival sees "left".
  function addLeave(live) {
    var sec = root.querySelector('section.play'); if (!sec) return;
    var b = document.createElement('button'), armed = 0;
    b.type = 'button'; b.className = 'btn quiet leave'; b.textContent = 'Leave match';
    b.addEventListener('click', function () {
      if (!armed) {
        b.textContent = 'Tap again to leave. This match won\u2019t count.'; b.classList.add('armed');
        armed = setTimeout(function () { armed = 0; b.textContent = 'Leave match'; b.classList.remove('armed'); }, 3000);
        return;
      }
      clearTimeout(armed); clearTimers();
      if (live) live.leave();
      home();
    });
    sec.appendChild(b);
  }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; if (raf) cancelAnimationFrame(raf); raf = 0; }
  var raf = 0;

  /* ---------- the bone image with its pin ---------- */
  function pathD(region) {          // outline polygons (0..1 of the picture) as an SVG path
    return region.map(function (poly) {
      var out = ''; for (var i = 0; i < poly.length; i += 2) out += (i ? 'L' : 'M') + poly[i] + ' ' + poly[i + 1];
      return out + 'Z';
    }).join('');
  }
  var lastQ = null;                 // the question last drawn, for the tester report button
  function frameHtml(q) {
    var im = C.images[q.img];
    if (q.answer) lastQ = q;
    var pin = '';
    if (q.pin && q.mark === 'region') {
      var d = pathD(q.pin.region);
      pin = '<svg class="hl" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path class="fill" fill-rule="evenodd" d="' + d + '"></path><path class="edge" d="' + d + '"></path></svg>';
    } else if (q.pin) {
      pin = '<span class="pin" style="left:' + (q.pin.x * 100) + '%;top:' + (q.pin.y * 100) + '%"></span>';
    }
    return '<div class="frame" data-w="' + im.size[0] + '" data-h="' + im.size[1] + '"><img src="images/' + q.img + '.webp" alt="Rendered bone">' + pin + '</div>';
  }
  // size the image to fill its box without changing its shape, so pin positions stay true
  // again whenever the space changes: a button or a line of text appearing below makes the box shorter after the first fit
  var boxes = window.ResizeObserver ? new ResizeObserver(function () { fitFrames(); }) : null;
  function fitFrames() {
    Array.prototype.forEach.call(root.querySelectorAll('.frame'), function (f) {
      var box = f.parentElement; if (boxes && !box.dataset.watched) { box.dataset.watched = 1; boxes.observe(box); }
      var cs = getComputedStyle(box);
      var bw = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var bh = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var w = +f.dataset.w, h = +f.dataset.h, k = Math.min(bw / w, bh / h);
      if (k > 0) { f.style.width = Math.floor(w * k) + 'px'; f.style.height = Math.floor(h * k) + 'px'; }
    });
  }
  window.addEventListener('resize', fitFrames);
  function isTall(q) { var s = C.images[q.img].size; return s[0] / s[1] < 0.62; }

  /* ---------- home ---------- */
  // the pin review page is a private tool: link to it from your own computer or private copy, not from the public site
  var reviewHere = location.protocol === 'file:' || window.top !== window.self;
  // "Support development" link on the home screen. Leave empty to hide it.
  var SUPPORT_URL = 'https://ko-fi.com/iccesar';
  // which copy this is: the public preview (quiz.iccesar.com) or the full private app. build_app.py sets it.
  var PREVIEW = C.edition !== 'full';
  // Live race server (race-server/ in this repo). Leave empty to hide "Race a friend".
  var RACE_URL = 'https://anatomy-quiz-race.iccesar.workers.dev';
  function home(note) {
    clearTimers();
    // the logo: a humerus with the bullseye on it (the game itself uses highlights)
    var heroImg = C.images.left_humerus_anterior ? 'left_humerus_anterior' : Object.keys(C.images)[0];
    var heroPin = C.images[heroImg].pins.filter(function (p) { return !p.nopin && p.facing >= 0.5; })[0] || null;
    var heroQ = { img: heroImg, pin: heroPin, mark: 'pin' };
    var lists = C.lists.map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === me.listId ? ' selected' : '') + '>' + esc(l.school + ' · ' + l.course + ' · ' + l.name) + '</option>';
    }).join('');
    var ch = pending ? '<section class="card challenge-card"><p><b>' + esc(pending.name) + '</b> challenged you' + (pending.scope === 'spell' ? ' to Spell it' : pending.tap != null ? ' to Tap to find' : '') + ' and scored <b>' + fmt(AQ.total(pending.results)) + '</b>.</p>' +
      (pending.sameVersion ? '' : '<p class="small muted">This code was made with a different version of the question bank, so the questions may not match exactly.</p>') +
      '<button class="btn primary" id="accept">Accept challenge</button></section>' : '';
    root.innerHTML =
      '<header class="hero"><div><p class="tag">' + (PREVIEW ? 'Upper limb · Preview' : 'Full app') + '</p><h1>Anatomy Quiz</h1><p class="muted">Name the highlighted structure. Faster answers score more.</p></div>' +
      '<div class="specimen">' + frameHtml(heroQ) + '</div></header>' +
      (PREVIEW ? '<section class="previewnote"><p class="pn-head">Free preview: upper limb</p><p>The full app, with the whole skeleton and more, is in the works.</p></section>' : '') + ch +
      '<div class="field"><label for="name">Your name</label><input id="name" maxlength="24" autocomplete="nickname" placeholder="Shown on the scoreboard" value="' + esc(me.name) + '"></div>' +
      '<button class="btn primary" id="quick">Quick match</button>' +
      '<div class="row"><button class="btn stack" id="practice">Practice<span class="sub">Pick, tap, or spell</span></button>' +
      '<button class="btn stack" id="entercode">Enter a code<span class="sub">Play a friend\'s match</span></button></div>' +
      (C.lists.length > 1 ? '<div class="field"><label for="list">Course list</label><select id="list">' + lists + '</select></div>' : '') +
      '<p class="note" id="note">' + esc(note || '') + '</p>' +
      (PREVIEW ? '<section class="support"><p class="small muted">Like it? Help build the full app.</p>' +
      (SUPPORT_URL ? '<a class="btn support-btn" href="' + esc(SUPPORT_URL) + '" target="_blank" rel="noopener">' +
        '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M4 7h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V7Zm13 1h1.5a2.5 2.5 0 0 1 0 5H17v-1.6h1.5a.9.9 0 0 0 0-1.8H17V8ZM6 20h11v1.5H6V20Z"/></svg>' +
        'Support development on Ko-fi</a>' : '') + '</section>' : '') +
      '<p class="small muted">' + (PREVIEW ? 'Preview ' : 'Version ') + esc(C.version) + ' · ' + Object.keys(AQ.buildPool(me.listId, 'all')).length + ' structures in this list' + (reviewHere ? ' · <a href="review.html">Pin review</a>' : '') + '</p>';
    fitFrames();
    $('#name').addEventListener('change', function (e) { me.name = e.target.value.trim(); store.set('name', me.name); });
    if ($('#list')) $('#list').addEventListener('change', function (e) { me.listId = e.target.value; store.set('list', me.listId); home(); });
    on('#quick', matchMenu);
    on('#practice', practiceMenu);
    on('#entercode', codeEntry);
    on('#accept', function () {
      var p = pending; pending = null;
      if (p.scope === 'spell') return spellRun('all', 'match', { seed: p.seed, listId: p.listId, rival: { name: p.name, results: p.results } });
      if (p.tap != null) return tapRun(0, 'match', { seed: p.seed, listId: p.listId, rival: { name: p.name, results: p.results } });
      startMatch({ seed: p.seed, listId: p.listId, scope: p.scope, rival: { name: p.name, results: p.results } });
    });
  }

  // Quick match: ten questions against a rival, either by picking the answer or by tapping the picture
  function matchMenu() {
    clearTimers();
    root.innerHTML = '<h2>Quick match</h2><p class="muted">' + AQ.QUESTIONS_PER_MATCH + ' questions, ' + AQ.TIME_LIMIT_MS / 1000 + ' seconds each, against a rival. Faster answers score more, and afterwards you can challenge a friend.</p>' +
      '<button class="btn stack" id="mpick">Multiple choice<span class="sub">Name the highlighted structure from four choices</span></button>' +
      '<button class="btn stack" id="mtap">Tap to find<span class="sub">Tap the named bone or structure on the picture</span></button>' +
      '<button class="btn stack" id="mspell">Spell it<span class="sub">Type the name of the highlighted structure</span></button>' +
      (RACE_URL && AQ.Race ? '<button class="btn stack race-btn" id="mrace">Race a friend<span class="sub">Live, each on your own phone, at the same time</span></button>' : '') +
      '<button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
    on('#mrace', function () { raceMenu(); });
    on('#mpick', function () {
      var seed = AQ.newSeed();
      startMatch({ seed: seed, listId: me.listId, scope: 'all', rival: { name: 'Computer rival', results: AQ.botResults(seed, AQ.QUESTIONS_PER_MATCH) } });
    });
    on('#mspell', function () {
      var seed = AQ.newSeed();
      spellRun('all', 'match', { seed: seed, rival: { name: 'Computer rival', results: AQ.botResults(seed, AQ.QUESTIONS_PER_MATCH) }, solo: true });
    });
    on('#mtap', function () {
      var seed = AQ.newSeed();
      tapRun(0, 'match', { seed: seed, rival: { name: 'Computer rival', results: AQ.botResults(seed, AQ.QUESTIONS_PER_MATCH) }, solo: true });
    });
  }

  function codeEntry() {
    root.innerHTML = '<h2>Enter a challenge code</h2><p class="muted">Paste the code a friend sent you. You will play the same questions they played.</p>' +
      '<textarea id="code" aria-label="Challenge code" placeholder="AQ1...."></textarea><p class="note" id="note"></p>' +
      '<button class="btn primary" id="go">Load challenge</button><button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
    on('#go', function () {
      var ch = AQ.decodeChallenge($('#code').value);
      if (!ch) { $('#note').textContent = 'That code could not be read. Copy the whole code, starting with AQ1.'; return; }
      pending = ch; home();
    });
  }

  /* ---------- timed match ---------- */
  function startMatch(cfg) {
    clearTimers();
    var qs = AQ.makeMatch(cfg.seed, cfg.listId, cfg.scope, AQ.matchLength(cfg.rival));
    var rivalRes = cfg.rival.results.slice(0, qs.length), live = cfg.rival.live || null;
    var m = { cfg: cfg, qs: qs, i: 0, mine: [], picks: [], my: 0, rv: 0 };
    var myName = me.name || 'You';
    if (live) watchRival(live, function (pts, n, gone) {
      m.rv = pts; var el = $('#rv'), st = $('#rvstate');
      if (el) el.textContent = fmt(pts);
      if (st) st.textContent = gone ? 'left' : n > m.i ? 'answered' : '';
    });

    function show() {
      clearTimers();
      var q = qs[m.i], rr = rivalRes[m.i] || [0, AQ.TIME_LIMIT_MS];
      root.innerHTML = '<section class="play">' +
        '<div class="scorebar"><div class="who"><span class="name">' + esc(myName) + '</span><span class="pts" id="my">' + fmt(m.my) + '</span><span class="state" id="mystate"></span></div>' +
        '<div class="round">' + (m.i + 1) + ' / ' + qs.length + '</div>' +
        '<div class="who rival"><span class="name">' + esc(cfg.rival.name) + '</span><span class="pts" id="rv">' + fmt(m.rv) + '</span><span class="state" id="rvstate"></span></div></div>' +
        '<div class="timer"><i id="bar"></i></div><p class="prompt">' + esc(q.prompt) + '</p>' +
        '<div class="board' + (isTall(q) ? ' tall' : '') + '"><div class="stage">' + frameHtml(q) + '</div><div class="options">' +
        q.options.map(function (o, k) { return '<button class="opt" data-k="' + k + '">' + esc(o.label) + '</button>'; }).join('') + '</div></div></section>';
      fitFrames(); addLeave(live);
      var t0 = performance.now(), done = false, bar = $('#bar');
      (function tick() {
        var el = performance.now() - t0, left = Math.max(0, 1 - el / AQ.TIME_LIMIT_MS);
        bar.style.transform = 'scaleX(' + left + ')';
        if (el >= AQ.TIME_LIMIT_MS) { answer(null); return; }
        raf = requestAnimationFrame(tick);
      })();
      if (live) { if (live.rivalCount() > m.i) $('#rvstate').textContent = 'answered'; }
      else later(function () { if (!done) $('#rvstate').textContent = 'answered'; }, rr[1]);
      Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () { answer(q.options[+b.dataset.k].id, b); });
      });

      function answer(id, btn) {
        if (done) return; done = true; clearTimers();
        var ms = Math.min(AQ.TIME_LIMIT_MS, Math.round(performance.now() - t0));
        var ok = id === q.answer ? 1 : 0, gain = AQ.score(ok, ms), rgain = live ? 0 : AQ.score(rr[0], rr[1]);
        m.mine.push([ok, ms]); m.picks.push(id); m.my += gain; m.rv += rgain;
        if (live) live.answer(m.i, ok, ms);
        Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (b) {
          b.disabled = true;
          if (q.options[+b.dataset.k].id === q.answer) b.classList.add('right');
        });
        if (btn && !ok) btn.classList.add('wrong');
        $('#my').textContent = fmt(m.my); $('#rv').textContent = fmt(m.rv);
        $('#mystate').textContent = id === null ? 'out of time' : ok ? '+' + gain : 'missed';
        if (!live) $('#rvstate').textContent = rr[0] ? '+' + rgain : 'missed';
        later(function () { m.i++; if (m.i < qs.length) show(); else results(m); }, ok ? 1300 : 2200);
      }
    }
    show();
  }

  function results(m) {
    clearTimers();
    var cfg = m.cfg, win = m.my > m.rv, tie = m.my === m.rv;
    var recap = m.qs.map(function (q, i) {
      var r = m.mine[i], lab = AQ.label(q.answer, cfg.listId);
      var said = r[0] ? '' : m.picks[i] ? '<span class="muted small said">you chose ' + esc(AQ.label(m.picks[i], cfg.listId)) + '</span>' : '<span class="muted small said">no answer</span>';
      return '<li><span class="dot' + (r[0] ? ' ok' : '') + '"></span><span>' + esc(lab) + said + '</span><span class="pts">' + AQ.score(r[0], r[1]) + '</span></li>';
    }).join('');
    if (cfg.rival.live) return raceResults(cfg.rival.live, m.my, '<section class="card"><ul class="recap">' + recap + '</ul></section>');
    root.innerHTML = '<h2>' + (tie ? 'Dead even' : win ? 'You win' : esc(cfg.rival.name) + ' wins') + '</h2>' +
      '<div class="final"><div class="side' + (win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(m.my) + '</p></div>' +
      '<div class="side rival' + (!win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(cfg.rival.name) + '</p><p class="pts">' + fmt(m.rv) + '</p></div></div>' +
      '<button class="btn primary" id="share">Challenge a friend</button><div id="sharebox"></div>' +
      '<div class="row"><button class="btn" id="again">New match</button><button class="btn" id="home">Home</button></div>' +
      '<section class="card"><ul class="recap">' + recap + '</ul></section>';
    on('#home', function () { home(); });
    on('#again', function () {
      var seed = AQ.newSeed();
      startMatch({ seed: seed, listId: cfg.listId, scope: cfg.scope, rival: { name: 'Computer rival', results: AQ.botResults(seed, AQ.QUESTIONS_PER_MATCH) } });
    });
    on('#share', function () {
      var code = AQ.encodeChallenge({ seed: cfg.seed, listId: cfg.listId, scope: cfg.scope, name: me.name || 'A friend', results: m.mine });
      var hosted = /^https?:$/.test(location.protocol) && window.top === window.self;
      var text = hosted ? location.origin + location.pathname + '#c=' + code : code;
      $('#sharebox').innerHTML = '<section class="card"><p>' + (hosted ? 'Send this link. ' : 'Send this code. Your friend taps <b>Enter a code</b> on the home screen. ') +
        'They get the same ' + m.qs.length + ' questions and race your ' + fmt(m.my) + ' points.</p><textarea id="codeout" readonly aria-label="Challenge to send">' + esc(text) + '</textarea>' +
        '<button class="btn" id="copy">Copy</button><p class="note" id="copied"></p></section>';
      on('#copy', function () {
        var ta = $('#codeout'); ta.select();
        var okMsg = function () { $('#copied').textContent = 'Copied. Paste it into a text or email.'; };
        try { navigator.clipboard.writeText(text).then(okMsg, function () { $('#copied').textContent = 'Select the text above and copy it.'; }); }
        catch (e) { try { document.execCommand('copy'); okMsg(); } catch (e2) { $('#copied').textContent = 'Select the text above and copy it.'; } }
      });
    });
  }

  /* ---------- practice ---------- */
  // Practice is a settings screen: what kind of question, finish the set or keep going, clock on or off; then a topic.
  function practiceMenu() {
    clearTimers();
    var set = { type: store.get('ptype', 'choice'), goal: store.get('practice', 'set'), timer: store.get('ptimer', 'off') };
    function seg(name, label, opts) {
      return '<p class="field-label">' + label + '</p><div class="seg' + (opts.length === 3 ? ' three' : '') + '" role="group" aria-label="' + label + '" data-k="' + name + '">' +
        opts.map(function (o) { return '<button data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>';
    }
    root.innerHTML = '<h2>Practice</h2>' +
      seg('type', 'Question type', [['choice', 'Multiple choice'], ['tap', 'Tap to find'], ['spell', 'Spell it']]) +
      seg('goal', 'How long', [['set', 'Finish the set'], ['endless', 'Endless']]) +
      '<div id="timerrow">' + seg('timer', 'Clock', [['off', 'No timer'], ['on', 'Timed']]) + '</div>' +
      '<p class="muted small" id="modehint"></p><p class="field-label" id="topiclabel"></p><div id="topics"></div><button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
    function paint() {
      Array.prototype.forEach.call(root.querySelectorAll('.seg'), function (g) {
        Array.prototype.forEach.call(g.querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', String(x.dataset.v === set[g.dataset.k])); });
      });
      $('#timerrow').hidden = set.type === 'choice';
      var what = { choice: 'Pick the name of the highlighted structure from four.', tap: 'Tap the named bone or structure on the picture.', spell: 'Type the name of the highlighted structure, letter by letter. A wrong letter is refused until you get it right.' }[set.type];
      var goal = set.goal === 'set' ? ' Done when every structure is right; miss one and it comes back until you get it right twice.' : ' Keeps going until you press Finish; misses come back a little later.';
      var clock = set.type !== 'choice' && set.timer === 'on' ? ' ' + (set.type === 'spell' ? 'Longer names get more time.' : AQ.TIME_LIMIT_MS / 1000 + ' seconds each.') : '';
      $('#modehint').textContent = what + goal + clock;
      var t = $('#topics');
      if (set.type === 'tap') {
        $('#topiclabel').textContent = 'Start at level (the levels after it follow)';
        t.innerHTML = '<div class="levels">' + AQ.TAP_LEVELS.map(function (l, i) {
          var n = AQ.tapCount(l.id, me.listId);
          return n ? '<button class="chip wide" data-i="' + i + '"><b class="num">' + (i + 1) + '</b> ' + esc(l.name) + '<span>' + esc(l.note || n + ' to find') + '</span></button>' : '';
        }).join('') + '</div>';
      } else {
        $('#topiclabel').textContent = 'Topic';
        t.innerHTML = '<div class="chips">' + AQ.scopes(me.listId).map(function (sc, i) {
          return '<button class="chip' + (i === 0 ? ' wide' : '') + '" data-s="' + esc(sc.id) + '">' + esc(sc.name) + '<span>' + sc.count + ' structures</span></button>';
        }).join('') + '</div>';
      }
      Array.prototype.forEach.call(t.querySelectorAll('.chip'), function (b) {
        b.addEventListener('click', function () {
          var opts = { endless: set.goal === 'endless', timer: set.timer === 'on' };
          if (set.type === 'tap') tapRun(+b.dataset.i, 'practice', opts);
          else if (set.type === 'spell') spellRun(b.dataset.s, 'practice', opts);
          else practice(b.dataset.s, set.goal);
        });
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () {
        var k = b.parentNode.dataset.k; set[k] = b.dataset.v;
        store.set({ type: 'ptype', goal: 'practice', timer: 'ptimer' }[k], b.dataset.v); paint();
      });
    });
    paint();
  }

  // mode 'set': every structure must be answered correctly once, or twice if it was missed. mode 'endless': no end.
  function practice(scope, mode) {
    var rand = AQ.rng(AQ.newSeed()), pool = AQ.buildPool(me.listId, scope);
    var queue = AQ.shuffle(Object.keys(pool), rand), seen = 0, right = 0, missed = {};
    var isSet = mode === 'set', total = queue.length, need = {}, done = 0;
    queue.forEach(function (id) { need[id] = 1; });
    function next() {
      if (!queue.length) { if (isSet) return summary(true); queue = AQ.shuffle(Object.keys(pool), rand); }
      var id = queue.shift(), q = AQ.makeQuestion(id, pool, me.listId, rand);
      root.innerHTML = '<section class="play"><div class="scorebar"><div class="who"><span class="name">Practice</span><span class="pts">' + right + ' / ' + seen + '</span></div>' +
        '<div class="round">' + (isSet ? done + ' of ' + total + ' done' : '') + '</div><div class="who rival"><button class="btn quiet" id="finish">Finish</button></div></div>' +
        '<p class="prompt">' + esc(q.prompt) + '</p><div class="board' + (isTall(q) ? ' tall' : '') + '"><div class="stage">' + frameHtml(q) + '</div><div class="options">' +
        q.options.map(function (o, k) { return '<button class="opt" data-k="' + k + '">' + esc(o.label) + '</button>'; }).join('') + '</div></div>' +
        '<div class="under"><span class="gain" id="fb"></span><span></span></div></section>';
      fitFrames();
      on('#finish', function () { summary(false); });
      Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () {
          var ok = q.options[+b.dataset.k].id === id; seen++; if (ok) right++;
          Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (x) {
            x.disabled = true; if (q.options[+x.dataset.k].id === id) x.classList.add('right');
          });
          if (!ok) { b.classList.add('wrong'); missed[id] = (missed[id] || 0) + 1; if (isSet) need[id] = 2; queue.splice(Math.min(3, queue.length), 0, id); }
          else if (isSet) {
            need[id]--;
            if (need[id] > 0) queue.splice(Math.min(5, queue.length), 0, id);       // missed earlier: one more correct answer needed
            else { done++; $('.round').textContent = done + ' of ' + total + ' done'; }
          }
          var fb = $('#fb'); fb.textContent = ok ? 'Correct' : AQ.label(id, me.listId); fb.className = 'gain ' + (ok ? 'good' : 'bad');
          var nx = document.createElement('button'); nx.className = 'btn'; nx.textContent = isSet && !queue.length ? 'See summary' : 'Next'; nx.addEventListener('click', next);
          $('.under').replaceChild(nx, $('.under').lastChild); nx.focus();
        });
      });
    }
    function summary(complete) {
      var ids = Object.keys(missed).sort(function (a, b) { return missed[b] - missed[a]; });
      root.innerHTML = '<h2>' + (complete ? 'Set complete' : 'Practice summary') + '</h2>' +
        (isSet ? '<p class="muted">' + (complete ? 'You named all ' + total + ' structures correctly.' : done + ' of ' + total + ' structures done.') + '</p>' : '') + '<div class="final"><div class="side"><p class="small muted">Correct</p><p class="pts">' + right + '</p></div>' +
        '<div class="side"><p class="small muted">Answered</p><p class="pts">' + seen + '</p></div></div>' +
        (ids.length ? '<section class="card"><p class="muted small">Review these</p><ul class="recap">' + ids.map(function (id) {
          return '<li><span class="dot"></span><span>' + esc(AQ.label(id, me.listId)) + ' <span class="muted small">' + esc(AQ.structure(id).group) + '</span></span><span class="pts">missed ' + missed[id] + '</span></li>';
        }).join('') + '</ul></section>' : '<p class="muted">Nothing missed.</p>') +
        '<div class="row"><button class="btn" id="more">Practice again</button><button class="btn" id="home">Home</button></div>';
      on('#home', function () { home(); }); on('#more', practiceMenu);
    }
    next();
  }

  /* ---------- tap to find ---------- */
  // Two ways to play, both going level by level from the chosen one to the end:
  // practice: untimed, a miss comes back a few turns later and must then be found twice;
  // timed: each structure asked once, 10 seconds each, points for speed, and a challenge code for a friend.
  var TAP_SLACK = 14;   // a tap this many screen pixels outside the outline still counts (fingers are wide, small notches are small)
  // mode 'match' (Quick match: ten, timed, rival, no pause) or 'practice'. cfg: { timer, endless } for practice;
  // { seed, listId, rival: { name, results }, solo } for a match
  function tapRun(startLevel, mode, cfg) {
    clearTimers();
    cfg = cfg || {};
    var match = mode === 'match', timed = match || !!cfg.timer, endless = !match && !!cfg.endless, listId = cfg.listId || me.listId, seed = cfg.seed || AQ.newSeed(), rand = AQ.rng(seed), levels = [];
    if (match) {
      // a quick match: ten structures (a friend code's own count) drawn from every level, each on its own picture, same order for the same seed
      var all = [];
      AQ.TAP_LEVELS.forEach(function (l) { AQ.tapSteps(l.id, listId).forEach(function (st) { st.targets.forEach(function (t) { all.push({ st: st, t: t }); }); }); });
      var picked = AQ.shuffle(all, rand).slice(0, AQ.matchLength(cfg.rival));
      levels.push({ level: { name: 'Quick match' }, num: '', right: 0, asked: 0,
        steps: picked.map(function (it) { return { img: it.st.img, view: it.st.view, targets: it.st.targets, ask: [it.t] }; }) });
    } else {
      for (var k = startLevel; k < AQ.TAP_LEVELS.length; k++) {
        var steps = AQ.tapSteps(AQ.TAP_LEVELS[k].id, listId);
        if (steps.length) levels.push({ level: AQ.TAP_LEVELS[k], num: k + 1, steps: steps, right: 0, asked: 0 });
      }
    }
    var total = 0; levels.forEach(function (L) { L.steps.forEach(function (st) { total += (st.ask || st.targets).length; }); });
    var rival = cfg.rival || null, rivalPts = 0;
    var live = rival && rival.live || null;
    if (live) watchRival(live, function (pts) { rivalPts = pts; var el = $('#rv'); if (el) el.textContent = fmt(pts); });
    var li = 0, si = 0, queue = [], need = {}, target = null, done = 0, points = 0, missed = {}, missedInfo = {}, results = [];
    var locked = true, t0 = 0, pausedAt = 0, pauseElapsed = 0;
    function startStep() {
      clearTimers();
      var L = levels[li], st = L.steps[si]; queue = st.ask ? st.ask.slice() : AQ.shuffle(st.targets, rand); need = {};
      st.targets.forEach(function (t) { need[t.id] = 1; });
      root.innerHTML = '<section class="play"><div class="scorebar"><div class="who"><span class="name">' + esc((L.num ? L.num + '. ' : '') + L.level.name) + '</span><span class="pts" id="pts">' +
        (match ? fmt(points) : endless ? done : done + ' / ' + total) + '</span></div>' +
        '<div class="round" id="count"></div><div class="who rival">' +
        (rival ? '<span class="name">' + esc(rival.name) + '</span><span class="pts" id="rv">' + fmt(rivalPts) + '</span>' : '') +
        '<span class="tapctl">' + (match ? '' : '<button class="btn quiet" id="pause">Pause</button>') + (match ? '' : '<button class="btn quiet" id="finish">Finish</button>') + '</span></div></div>' +
        (timed ? '<div class="timer"><i id="bar"></i></div>' : '') + '<p class="prompt" id="ask"></p><div class="board tapboard"><div class="stage">' +
        '<div class="frame tapframe" data-w="' + C.images[st.img].size[0] + '" data-h="' + C.images[st.img].size[1] + '"><img src="images/' + st.img + '.webp" alt="Rendered bone">' +
        '<svg class="hl" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"></svg><span class="tapdot" hidden></span></div>' +
        '<div class="pausecover" hidden><p>Paused</p><button class="btn primary" id="resume">Resume</button></div></div></div>' +
        '<div class="under"><span class="gain" id="fb"></span>' + (match ? '<span class="muted small">' + esc(st.view.charAt(0).toUpperCase() + st.view.slice(1)) + ' view</span>' : '<button class="btn quiet" id="show">Show me</button>') + '</div></section>';
      fitFrames(); if (match) addLeave(live);
      on('#finish', function () { summary(false); });
      on('#pause', pause); on('#resume', resume);
      on('#show', function () { if (!locked) result(false, 'Here it is'); });
      $('.tapframe').addEventListener('click', function (e) {
        if (locked) return;
        var r = this.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        if (AQ.tapHit(target, x, y, r.width, r.height, TAP_SLACK)) return result(true);
        var dot = $('.tapdot'); dot.hidden = false; dot.style.left = x * 100 + '%'; dot.style.top = y * 100 + '%';
        var other = st.targets.filter(function (t) { return t !== target && AQ.tapHit(t, x, y, r.width, r.height, 0); })[0];
        result(false, other ? 'That is the ' + other.label.toLowerCase() : 'Missed');
      });
      ask();
    }
    function ask() {
      clearTimers();
      target = queue.shift();
      $('.hl').innerHTML = ''; $('.tapdot').hidden = true; $('#fb').textContent = ''; $('#fb').className = 'gain';
      $('#count').textContent = match ? (results.length + 1) + ' / ' + total : '';
      $('#ask').innerHTML = '<span class="askverb">' + (target.many ? 'Tap any' : 'Tap the') + '</span>' + esc(target.label);
      if ($('#show')) $('#show').hidden = false;
      locked = false; t0 = performance.now();
      if (timed) tick();
    }
    function tick() {
      var el = performance.now() - t0;
      $('#bar').style.transform = 'scaleX(' + Math.max(0, 1 - el / AQ.TIME_LIMIT_MS) + ')';
      if (el >= AQ.TIME_LIMIT_MS) { result(false, 'Out of time'); return; }
      raf = requestAnimationFrame(tick);
    }
    // pausing hides the picture and the question, so nobody can study it with the clock stopped
    function pause() {
      if (locked || pausedAt) return;
      clearTimers(); pausedAt = performance.now(); pauseElapsed = pausedAt - t0; locked = true;
      $('.tapframe').hidden = true; $('#ask').style.visibility = 'hidden'; $('.pausecover').hidden = false; $('#pause').disabled = true;
    }
    function resume() {
      if (!pausedAt) return;
      pausedAt = 0;
      $('.tapframe').hidden = false; $('#ask').style.visibility = ''; $('.pausecover').hidden = true; $('#pause').disabled = false;
      fitFrames();
      // no peeking: outside a match the paused item goes back in the line and a different one comes up, with a fresh clock
      if (!match && queue.length) { queue.splice(Math.min(3, queue.length), 0, target); return ask(); }
      t0 = performance.now() - pauseElapsed; locked = false; if (timed) tick();
    }
    function draw(t, cls) {
      $('.hl').innerHTML += t.parts.map(function (region) {
        var d = pathD(region); return '<path class="fill ' + cls + '" fill-rule="evenodd" d="' + d + '"></path><path class="edge ' + cls + '" d="' + d + '"></path>';
      }).join('');
    }
    function result(ok, why) {
      if (locked) return; locked = true; clearTimers();
      var L = levels[li], key = target.id + '|' + L.steps[si].img, gain = 0;      // per picture: the same landmark can be asked in two views
      if (match) {
        var ms = Math.min(AQ.TIME_LIMIT_MS, Math.round(performance.now() - t0)); gain = AQ.score(ok, ms);
        results.push([ok ? 1 : 0, ms]); points += gain; $('#pts').textContent = fmt(points); L.asked++;
        if (ok) { L.right++; done++; } else { missed[key] = 1; missedInfo[key] = { label: target.label, level: L.level.name }; }
        if (live) live.answer(results.length - 1, ok ? 1 : 0, ms);
        else if (rival) { var rr = rival.results[results.length - 1]; if (rr) rivalPts += AQ.score(rr[0], rr[1]); $('#rv').textContent = fmt(rivalPts); }
      } else {
        if (!missed[key] && need[target.id] === 1) L.asked++;
        if (ok) {
          need[target.id]--;
          if (need[target.id] > 0) queue.splice(Math.min(4, queue.length), 0, target);      // missed before: once more to clear it
          else { done++; if (!missed[key]) L.right++; }
        } else {
          missed[key] = (missed[key] || 0) + 1; missedInfo[key] = { label: target.label, level: L.level.name };
          need[target.id] = 2; queue.splice(Math.min(2, queue.length), 0, target);           // back in a couple of turns
        }
        $('#pts').textContent = endless ? done : done + ' / ' + total;
      }
      if (ok) { draw(target, 'ok'); $('#fb').textContent = match ? '+' + gain : 'Correct'; $('#fb').className = 'gain good'; }
      else { draw(target, 'want'); $('#fb').textContent = why; $('#fb').className = 'gain bad'; }
      if ($('#show')) $('#show').hidden = true;
      later(advance, ok ? 700 : 1800);
    }
    function advance() {
      if (queue.length) return ask();
      si++;
      if (si < levels[li].steps.length) return startStep();
      li++; si = 0;
      if (li >= levels.length) {
        if (!endless) return summary(true);
        li = 0;                                     // endless: round again from the first chosen level
      }
      between();
    }
    function between() {          // short pause between levels; carries on by itself
      clearTimers();
      var prev = levels[(li - 1 + levels.length) % levels.length], L = levels[li];
      root.innerHTML = '<section class="card between"><p class="muted small">' + esc(prev.level.name) + ': ' + prev.right + ' of ' + prev.asked + (match ? ' found' : ' found first time') + '</p>' +
        '<p class="small muted">Next</p><h2>' + esc(L.num + '. ' + L.level.name) + '</h2>' +
        '<button class="btn primary" id="go">Go</button><button class="btn quiet" id="finish">Finish here</button></section>';
      on('#go', startStep); on('#finish', function () { summary(false); });
      later(startStep, 3500);
    }
    function summary(complete) {
      clearTimers();
      var played = levels.filter(function (L) { return L.asked; });
      var right = played.reduce(function (n, L) { return n + L.right; }, 0), asked = played.reduce(function (n, L) { return n + L.asked; }, 0);
      var keys = Object.keys(missed), head, boxes;
      if (live) return raceResults(live, points, keys.length ? '<section class="card"><p class="muted small">Review these</p><ul class="recap">' + keys.map(function (k) {
        return '<li><span class="dot"></span><span>' + esc(missedInfo[k].label) + '</span><span></span></li>'; }).join('') + '</ul></section>' : '');
      if (rival) {
        var win = points > rivalPts, tie = points === rivalPts;
        head = tie ? 'Dead even' : win ? 'You win' : esc(rival.name) + ' wins';
        boxes = '<div class="final"><div class="side' + (win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(points) + '</p></div>' +
          '<div class="side rival' + (!win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(rival.name) + '</p><p class="pts">' + fmt(rivalPts) + '</p></div></div>';
      } else {
        head = complete ? 'All levels done' : 'Tap to find summary';
        boxes = '<div class="final"><div class="side"><p class="small muted">Done</p><p class="pts">' + done + (endless ? '' : '<span class="small muted"> / ' + total + '</span>') + '</p></div>' +
          '<div class="side"><p class="small muted">First try</p><p class="pts">' + right + '<span class="small muted"> / ' + asked + '</span></p></div></div>';
      }
      root.innerHTML = '<h2>' + head + '</h2>' + boxes +
        (match && cfg.solo && complete ? '<button class="btn primary" id="share">Challenge a friend</button><div id="sharebox"></div>' : '') +
        '<section class="card"><ul class="recap">' + played.map(function (L) {
          return '<li><span class="dot' + (L.right === L.asked ? ' ok' : '') + '"></span><span>' + esc(L.level.name) + '</span><span class="pts">' + L.right + ' / ' + L.asked + '</span></li>';
        }).join('') + '</ul></section>' +
        (keys.length ? '<section class="card"><p class="muted small">Review these</p><ul class="recap">' + keys.map(function (k) {
          return '<li><span class="dot"></span><span>' + esc(missedInfo[k].label) + ' <span class="muted small">' + esc(missedInfo[k].level) + '</span></span><span class="pts">' + (timed ? '' : 'missed ' + missed[k]) + '</span></li>';
        }).join('') + '</ul></section>' : '') +
        '<div class="row"><button class="btn" id="again">' + (match ? 'New match' : 'Play again') + '</button><button class="btn" id="levels">' + (match ? 'Match types' : 'Practice') + '</button></div><button class="btn quiet" id="home">Home</button>';
      on('#again', function () {
        if (!match) return tapRun(startLevel, mode, cfg);
        var sd = AQ.newSeed(); tapRun(0, 'match', { seed: sd, rival: { name: 'Computer rival', results: AQ.botResults(sd, AQ.QUESTIONS_PER_MATCH) }, solo: true });
      });
      on('#levels', match ? matchMenu : practiceMenu); on('#home', function () { home(); });
      on('#share', function () {
        var code = AQ.encodeChallenge({ seed: seed, listId: listId, scope: 'tap', tap: 0, name: me.name || 'A friend', results: results });
        var hosted = /^https?:$/.test(location.protocol) && window.top === window.self;
        var text = hosted ? location.origin + location.pathname + '#c=' + code : code;
        $('#sharebox').innerHTML = '<section class="card"><p>' + (hosted ? 'Send this link. ' : 'Send this code. Your friend taps <b>Enter a code</b> on the home screen. ') +
          'They get the same ' + AQ.QUESTIONS_PER_MATCH + ' structures on the same pictures and race your ' + fmt(points) + ' points.</p><textarea id="codeout" readonly aria-label="Challenge to send">' + esc(text) + '</textarea>' +
          '<button class="btn" id="copy">Copy</button><p class="note" id="copied"></p></section>';
        on('#copy', function () {
          var ta = $('#codeout'); ta.select();
          var okMsg = function () { $('#copied').textContent = 'Copied. Paste it into a text or email.'; };
          try { navigator.clipboard.writeText(text).then(okMsg, function () { $('#copied').textContent = 'Select the text above and copy it.'; }); }
          catch (e) { try { document.execCommand('copy'); okMsg(); } catch (e2) { $('#copied').textContent = 'Select the text above and copy it.'; } }
        });
      });
    }
    if (!levels.length) return tapMenu();
    startStep();
  }

  /* ---------- spell it ---------- */
  // The marked structure is shown with one box per letter. Each letter is checked as it is typed: a right letter fills
  // its box, a wrong one is refused (the box flashes red) and the student stays on that letter until they get it.
  // A name spelled with no wrong letter counts as right. In a match every name is scored by letters (César's choice,
  // 2026-12-15): each right letter earns its share of the points, each wrong letter takes a share away, so a name with
  // more wrong letters than letters goes below zero (floor -100). Speed bonus only for a finished name. Running out of
  // time or pressing Show me keeps the letters typed so far. In practice a name with any wrong letter comes back.
  // mode 'match' (Quick match: ten, timed, rival, no pause) or 'practice' with cfg { timer, endless }.
  // Time per name grows with its length (AQ.spellLimit). Match results are stored on the usual 10-second scale
  // (time used x 10 s / time allowed), so scores, the computer rival and challenge codes work as in other matches.
  function spellRun(scope, mode, cfg) {
    clearTimers();
    cfg = cfg || {};
    var match = mode === 'match', timed = match || !!cfg.timer, endless = !match && !!cfg.endless, listId = cfg.listId || me.listId;
    var seed = cfg.seed || AQ.newSeed(), rand = AQ.rng(seed), pool = AQ.buildPool(listId, scope);
    var fixed = match ? AQ.makeMatch(seed, listId, 'all', AQ.matchLength(cfg.rival)) : null;      // same seed, same questions
    var queue = match ? fixed.map(function (q) { return q.answer; }) : AQ.shuffle(Object.keys(pool).sort(), rand);
    var total = queue.length, need = {}, missed = {}, done = 0, asked = 0, firstTry = 0, points = 0, results = [];
    var rival = cfg.rival || null, rivalPts = 0, qi = 0;
    var live = rival && rival.live || null;
    if (live) watchRival(live, function (pts) { rivalPts = pts; var el = $('#rv'); if (el) el.textContent = fmt(pts); });
    var q = null, word = '', want = '', pos = 0, errors = 0, limit = 0, t0 = 0, locked = true, pausedAt = 0, pauseElapsed = 0;
    queue.forEach(function (id) { need[id] = 1; });
    function next() {
      clearTimers();
      if (!queue.length) {
        if (!endless) return summary(true);
        queue = AQ.shuffle(Object.keys(pool).sort(), rand);              // endless: another round
        queue.forEach(function (id) { if (!need[id]) need[id] = 1; });
      }
      var id = queue.shift();
      q = match ? fixed[qi++] : AQ.makeQuestion(id, pool, listId, rand);
      word = AQ.label(q.answer, listId); want = AQ.letters(word); pos = 0; errors = 0; limit = AQ.spellLimit(word);
      if (need[q.answer] === 1 && !missed[q.answer]) asked++;
      var st = AQ.structure(q.answer), seen = q.mark === 'pin' ? 'marked' : 'highlighted';
      var ask = !q.pin ? 'Spell the name of this bone' : st.kind === 'landmark' ? 'Spell the ' + seen + ' part of the ' + st.group : 'Spell the ' + seen + ' bone';
      root.innerHTML = '<section class="play spell"><div class="scorebar"><div class="who"><span class="name">' + (match ? 'You' : 'Spell it') + '</span><span class="pts" id="pts">' +
        (match ? fmt(points) : endless ? done : done + ' / ' + total) + '</span></div>' +
        '<div class="round">' + (match ? (results.length + 1) + ' / ' + total : '') + '</div><div class="who rival">' +
        (rival ? '<span class="name">' + esc(rival.name) + '</span><span class="pts" id="rv">' + fmt(rivalPts) + '</span>' : '') +
        '<span class="tapctl">' + (match ? '' : '<button class="btn quiet" id="pause">Pause</button>') + (match ? '' : '<button class="btn quiet" id="finish">Finish</button>') + '</span></div></div>' +
        (timed ? '<div class="timer"><i id="bar"></i></div>' : '') + '<p class="prompt" id="ask">' + esc(ask) + '</p>' +
        '<div class="board"><div class="stage">' + frameHtml(q) + '<div class="pausecover" hidden><p>Paused</p><button class="btn primary" id="resume">Resume</button></div></div></div>' +
        '<div class="letters" id="boxes"></div>' +
        '<input id="typed" class="typed" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" aria-label="Type the name, one letter at a time" placeholder="Type the letters here">' +
        '<div class="under"><span class="gain" id="fb"></span>' + (match ? '' : '<button class="btn quiet" id="show" type="button">Show me</button>') + '</div></section>';
      fitFrames(); paintBoxes(); if (match) addLeave(live);
      var inp = $('#typed');
      inp.addEventListener('input', function () { take(inp.value); inp.value = ''; });
      $('#boxes').addEventListener('click', function () { inp.focus(); });
      on('#finish', function () { summary(false); });
      on('#pause', pause); on('#resume', resume);
      on('#show', function () { if (!locked) finish(false, 'shown'); });
      locked = false; t0 = performance.now(); inp.focus();
      if (timed) tick();
    }
    // one box per letter, gaps where the name has a space; wrongLetter flashes red in the current box
    function paintBoxes(wrongLetter, reveal) {
      var k = 0, html = '<span class="word">';
      for (var i = 0; i < word.length; i++) {
        var ch = word.charAt(i);
        if (!/[a-z]/i.test(ch)) { html += '</span><span class="word">'; continue; }      // words stay whole on a line
        var cls = '', show = '';
        if (k < pos) { cls = ' ok'; show = ch; }
        else if (k === pos && wrongLetter) { cls = ' bad'; show = wrongLetter; }
        else if (reveal) { cls = ' shown'; show = ch; }
        else if (k === pos) cls = ' cur';
        html += '<span class="box' + cls + '">' + esc(show) + '</span>'; k++;
      }
      $('#boxes').innerHTML = html + '</span>';
    }
    // check typed characters one at a time; stop at the first wrong letter
    function take(text) {
      if (locked) return;
      var chars = String(text).toLowerCase().replace(/[^a-z]/g, '');
      for (var i = 0; i < chars.length; i++) {
        if (chars.charAt(i) === want.charAt(pos)) { pos++; paintBoxes(); if (pos === want.length) return finish(true); }
        else {
          errors++; paintBoxes(chars.charAt(i));
          $('#fb').textContent = errors === 1 ? '1 wrong letter' : errors + ' wrong letters'; $('#fb').className = 'gain bad';
          later(function () { if (!locked) paintBoxes(); }, 650);
          return;
        }
      }
    }
    function tick() {
      var el = performance.now() - t0;
      $('#bar').style.transform = 'scaleX(' + Math.max(0, 1 - el / limit) + ')';
      if (el >= limit) { finish(false, 'time'); return; }
      raf = requestAnimationFrame(tick);
    }
    function pause() {
      if (locked || pausedAt) return;
      clearTimers(); pausedAt = performance.now(); pauseElapsed = pausedAt - t0; locked = true;
      $('.stage .frame').hidden = true; $('#ask').style.visibility = 'hidden'; $('#boxes').style.visibility = 'hidden';
      $('#typed').disabled = true; $('.pausecover').hidden = false; $('#pause').disabled = true;
    }
    function resume() {
      if (!pausedAt) return;
      pausedAt = 0;
      // no peeking: the paused name goes back in the line and a different one comes up
      if (queue.length) { queue.splice(Math.min(3, queue.length), 0, q.answer); if (need[q.answer] === 1 && !missed[q.answer]) asked--; return next(); }
      $('.stage .frame').hidden = false; $('#ask').style.visibility = ''; $('#boxes').style.visibility = '';
      $('#typed').disabled = false; $('.pausecover').hidden = true; $('#pause').disabled = false; fitFrames();
      t0 = performance.now() - pauseElapsed; locked = false; $('#typed').focus(); if (timed) tick();
    }
    // complete: spelled to the end; why: 'time' or 'shown' when not
    function finish(complete, why) {
      if (locked) return; locked = true; clearTimers();
      var clean = complete && errors === 0, gain = 0;
      $('#typed').disabled = true;
      if (match) {
        var ms = Math.min(limit, Math.round(performance.now() - t0)), scaled = Math.round(ms * AQ.TIME_LIMIT_MS / limit);
        if (!complete) scaled = AQ.TIME_LIMIT_MS;                        // no speed bonus without finishing the name
        // each right letter earns its share of the points, each wrong letter takes one share away (can go below zero)
        var credit = AQ.letterCredit(pos, errors, want.length);
        gain = AQ.score(credit, scaled);
        results.push([credit, scaled]); points += gain; $('#pts').textContent = fmt(points);
        if (clean) { done++; firstTry++; } else missed[q.answer] = (missed[q.answer] || 0) + 1;
        if (live) live.answer(results.length - 1, credit, scaled);
        else if (rival) { var rr = rival.results[results.length - 1]; if (rr) rivalPts += AQ.score(rr[0], rr[1]); $('#rv').textContent = fmt(rivalPts); }
      } else if (clean) {
        need[q.answer]--;
        if (need[q.answer] > 0) queue.splice(Math.min(4, queue.length), 0, q.answer);       // missed before: once more to clear it
        else { done++; if (!missed[q.answer]) firstTry++; }
        $('#pts').textContent = endless ? done : done + ' / ' + total;
      } else {
        missed[q.answer] = (missed[q.answer] || 0) + 1; need[q.answer] = 2;
        queue.splice(Math.min(2, queue.length), 0, q.answer);                               // back in a couple of turns
      }
      paintBoxes(null, true);
      var fb = $('#fb');
      if (clean) { fb.textContent = match ? '+' + gain : 'Correct'; fb.className = 'gain good'; }
      else if (complete) { fb.textContent = errors + (errors === 1 ? ' wrong letter' : ' wrong letters') + (match ? ': ' + (gain < 0 ? '' : '+') + gain : ', it comes back'); fb.className = 'gain bad'; }
      else { fb.textContent = (why === 'time' ? 'Out of time: ' : '') + word + (match ? ' (' + (gain < 0 ? '' : '+') + gain + ')' : ''); fb.className = 'gain bad'; }
      if ($('#show')) $('#show').hidden = true;
      if (match || clean) later(next, clean ? 900 : 2600);
      else {
        var nx = document.createElement('button'); nx.className = 'btn'; nx.type = 'button'; nx.textContent = 'Next'; nx.addEventListener('click', next);
        $('.under').appendChild(nx); nx.focus();
      }
    }
    function summary(complete) {
      clearTimers();
      var ids = Object.keys(missed).sort(function (a, b) { return missed[b] - missed[a]; }), head, boxes;
      if (live) return raceResults(live, points, ids.length ? '<section class="card"><p class="muted small">Practise spelling these</p><ul class="recap">' + ids.map(function (id) {
        return '<li><span class="dot"></span><span>' + esc(AQ.label(id, listId)) + '</span><span></span></li>'; }).join('') + '</ul></section>' : '');
      if (rival) {
        var win = points > rivalPts, tie = points === rivalPts;
        head = tie ? 'Dead even' : win ? 'You win' : esc(rival.name) + ' wins';
        boxes = '<div class="final"><div class="side' + (win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(points) + '</p></div>' +
          '<div class="side rival' + (!win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(rival.name) + '</p><p class="pts">' + fmt(rivalPts) + '</p></div></div>';
      } else {
        head = complete ? 'Set complete' : 'Spell it summary';
        boxes = '<div class="final"><div class="side"><p class="small muted">Done</p><p class="pts">' + done + (endless ? '' : '<span class="small muted"> / ' + total + '</span>') + '</p></div>' +
          '<div class="side"><p class="small muted">No wrong letters</p><p class="pts">' + firstTry + '<span class="small muted"> / ' + asked + '</span></p></div></div>';
      }
      root.innerHTML = '<h2>' + head + '</h2>' + boxes +
        (match && cfg.solo && complete ? '<button class="btn primary" id="share">Challenge a friend</button><div id="sharebox"></div>' : '') +
        (ids.length ? '<section class="card"><p class="muted small">Practise spelling these</p><ul class="recap">' + ids.map(function (id) {
          return '<li><span class="dot"></span><span>' + esc(AQ.label(id, listId)) + '</span><span class="pts">' + (match ? '' : 'missed ' + missed[id]) + '</span></li>';
        }).join('') + '</ul></section>' : '') +
        '<div class="row"><button class="btn" id="again">' + (match ? 'New match' : 'Again') + '</button><button class="btn" id="menu">' + (match ? 'Match types' : 'Practice') + '</button></div><button class="btn quiet" id="home">Home</button>';
      on('#again', function () {
        if (!match) return spellRun(scope, mode, cfg);
        var sd = AQ.newSeed(); spellRun('all', 'match', { seed: sd, rival: { name: 'Computer rival', results: AQ.botResults(sd, AQ.QUESTIONS_PER_MATCH) }, solo: true });
      });
      on('#menu', match ? matchMenu : practiceMenu); on('#home', function () { home(); });
      on('#share', function () {
        var code = AQ.encodeChallenge({ seed: seed, listId: listId, scope: 'spell', name: me.name || 'A friend', results: results });
        var hosted = /^https?:$/.test(location.protocol) && window.top === window.self;
        var text = hosted ? location.origin + location.pathname + '#c=' + code : code;
        $('#sharebox').innerHTML = '<section class="card"><p>' + (hosted ? 'Send this link. ' : 'Send this code. Your friend taps <b>Enter a code</b> on the home screen. ') +
          'They spell the same ' + AQ.QUESTIONS_PER_MATCH + ' structures and race your score.</p><textarea id="codeout" readonly aria-label="Challenge to send">' + esc(text) + '</textarea>' +
          '<button class="btn" id="copy">Copy</button><p class="note" id="copied"></p></section>';
        on('#copy', function () {
          var ta = $('#codeout'); ta.select();
          var okMsg = function () { $('#copied').textContent = 'Copied. Paste it into a text or email.'; };
          try { navigator.clipboard.writeText(text).then(okMsg, function () { $('#copied').textContent = 'Select the text above and copy it.'; }); }
          catch (e) { try { document.execCommand('copy'); okMsg(); } catch (e2) { $('#copied').textContent = 'Select the text above and copy it.'; } }
        });
      });
    }
    next();
  }

  /* ---------- tester reports (full app only) ---------- */
  // A small "Report" button floats over every question screen. It sends the picture, the structure asked, the prompt,
  // and the tester's note to the private server (deploy/functions/api/feedback.js), which knows who the tester is from
  // the guest-list sign-in. Hidden in the public preview and when the app is opened from a file.
  var REPORT_URL = 'api/feedback';
  if (!PREVIEW && REPORT_URL && /^https?:$/.test(location.protocol)) (function () {
    var fab = document.createElement('button');
    fab.type = 'button'; fab.className = 'reportfab'; fab.hidden = true; fab.textContent = 'Report';
    fab.setAttribute('aria-label', 'Report a problem with this question');
    document.body.appendChild(fab);
    new MutationObserver(function () { fab.hidden = !root.querySelector('.play'); }).observe(root, { childList: true });
    var KINDS = [['highlight', 'Highlight or marker is off'], ['name', 'Wrong or odd name'], ['picture', 'Problem with the picture'], ['game', 'Game or scoring problem'], ['other', 'Something else']];
    fab.addEventListener('click', function () {
      var img = root.querySelector('.stage img'), file = img ? (img.getAttribute('src') || '').replace(/^images\//, '').replace(/\.webp$/, '') : '';
      var promptEl = root.querySelector('.prompt'), nameEl = root.querySelector('.scorebar .name');
      var ctx = { img: file, answer: lastQ && lastQ.img === file ? lastQ.answer : '', mark: lastQ && lastQ.img === file ? (lastQ.mark || '') : '',
                  prompt: promptEl ? promptEl.textContent : '', mode: nameEl ? nameEl.textContent : '', version: C.version };
      var box = document.createElement('div'); box.className = 'reportbox';
      box.innerHTML = '<form class="card" role="dialog" aria-label="Report a problem"><h2>Report a problem</h2>' +
        '<p class="small muted">' + esc(ctx.answer ? AQ.label(ctx.answer, me.listId) + ' · ' : '') + esc(ctx.img.replace(/_/g, ' ')) + '</p>' +
        '<div class="kinds">' + KINDS.map(function (k, i) { return '<label><input type="radio" name="kind" value="' + k[0] + '"' + (i ? '' : ' checked') + '> ' + k[1] + '</label>'; }).join('') + '</div>' +
        '<label class="small muted" for="rnote">What did you notice? (optional)</label><textarea id="rnote" maxlength="1000" rows="4"></textarea>' +
        '<p class="small" id="rmsg"></p><div class="row"><button class="btn" type="button" id="rcancel">Cancel</button><button class="btn primary" type="submit" id="rsend">Send</button></div></form>';
      document.body.appendChild(box);
      var form = box.querySelector('form'), close = function () { box.remove(); };
      box.querySelector('#rcancel').addEventListener('click', close);
      box.addEventListener('click', function (e) { if (e.target === box) close(); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        ctx.kind = form.querySelector('input[name=kind]:checked').value; ctx.note = form.querySelector('#rnote').value.trim();
        var send = box.querySelector('#rsend'), msg = box.querySelector('#rmsg'); send.disabled = true; msg.textContent = 'Sending...';
        fetch(REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ctx), credentials: 'same-origin' })
          .then(function (r) { if (!r.ok) throw new Error(r.status); msg.textContent = 'Thanks, it’s sent.'; setTimeout(close, 900); })
          .catch(function () { send.disabled = false; msg.textContent = 'It didn’t send. Check your connection and try again.'; });
      });
    });
  })();
  /* ---------- live race: two phones, same questions, at the same time ---------- */
  // One phone makes a room and gets a four-letter code; the friend joins with the code or a link.
  // The host picks the question type and starts; both phones count down together and play the usual
  // Quick match screens, with the friend's points coming in live. The server is race-server/ (Cloudflare).
  var KIND_NAMES = { pick: 'Multiple choice', tap: 'Tap to find', spell: 'Spell it' };
  function raceLink(code) { return location.origin + location.pathname + '#r=' + code; }
  function raceMenu(code, note) {
    clearTimers();
    root.innerHTML = '<h2>Race a friend</h2><p class="muted">Live, each on your own phone: the same questions at the same time. Faster right answers score more.</p>' +
      '<div class="field"><label for="rname">Your name</label><input id="rname" maxlength="24" autocomplete="nickname" placeholder="Shown to your friend" value="' + esc(me.name) + '"></div>' +
      '<button class="btn primary" id="make">Make a room</button>' +
      '<div class="field"><label for="rcode">Or join with a code</label><input id="rcode" class="codein" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" value="' + esc(code || '') + '"></div>' +
      '<button class="btn" id="join">Join</button><p class="note" id="note">' + esc(note || '') + '</p>' +
      '<button class="btn quiet" id="back">Back</button>';
    on('#back', matchMenu);
    function named() {
      var n = $('#rname').value.trim();
      if (!n) { $('#note').textContent = 'Type a name first, so your friend knows who they are racing.'; $('#rname').focus(); return null; }
      me.name = n; store.set('name', n); return n;
    }
    on('#make', function () {
      var n = named(); if (!n) return;
      $('#make').disabled = true; $('#note').textContent = 'Making a room...';
      AQ.Race.create(RACE_URL).then(function (c) { raceLobby(new AQ.Race(RACE_URL, c, n)); },
        function () { $('#make').disabled = false; $('#note').textContent = 'The race server could not be reached. Check your connection and try again.'; });
    });
    on('#join', function () {
      var n = named(); if (!n) return;
      var c = $('#rcode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!AQ.Race.CODE.test(c)) { $('#note').textContent = 'A room code is four letters and numbers, like K7QM.'; return; }
      raceLobby(new AQ.Race(RACE_URL, c, n));
    });
    if (code && me.name) $('#join').focus();
  }

  function raceLobby(race) {
    clearTimers();
    var launched = -1, setupSent = false;
    function leave() { race.leave(); race.onState = null; matchMenu(); }
    function paint() {
      var s = race.state;
      if (race.error) {
        var why = { 'bad-code': 'There is no room with the code ' + race.code + '. Check the code with your friend.', full: 'That room already has two players.', started: 'That race has already started.' }[race.error] || 'Could not join that room.';
        race.onState = null; return raceMenu(race.code, why);
      }
      if (!s) { root.innerHTML = '<h2>Race a friend</h2><p class="muted">Connecting to room ' + esc(race.code) + '...</p><button class="btn quiet" id="leave">Cancel</button>'; on('#leave', leave); return; }
      if (s.phase === 'racing' && s.round !== launched) { launched = s.round; return countdown(race); }
      if (s.phase !== 'lobby') return;
      var host = race.isHost(), rival = race.rival(), full = s.players.length >= s.max;
      if (host && !setupSent && (s.listId !== me.listId || s.questions !== AQ.QUESTIONS_PER_MATCH)) { setupSent = true; race.send({ t: 'setup', kind: s.kind, listId: me.listId, n: AQ.QUESTIONS_PER_MATCH }); }
      root.innerHTML = '<h2>Race a friend</h2>' +
        '<section class="card roomcard"><p class="small muted">Room code</p><p class="roomcode">' + esc(s.code) + '</p>' +
        (full ? '' : '<p class="small">Your friend opens the quiz, taps <b>Quick match</b>, <b>Race a friend</b>, and types this code. Or send them the link:</p>' +
          '<button class="btn" id="sharelink">' + (navigator.share ? 'Send the link' : 'Copy the link') + '</button><p class="note" id="copied"></p>') + '</section>' +
        '<section class="card"><ul class="recap">' + s.players.map(function (p) {
          return '<li><span class="dot ok"></span><span>' + esc(p.name) + (p.pid === race.pid ? ' <span class="muted small">(you)</span>' : '') + '</span><span class="small muted">' + (p.pid === s.host ? 'host' : '') + '</span></li>';
        }).join('') + (full ? '' : '<li><span class="dot"></span><span class="muted">Waiting for your friend...</span><span></span></li>') + '</ul></section>' +
        (host ? '<p class="small muted">Question type</p><div class="seg three" id="kind">' + ['pick', 'tap', 'spell'].map(function (k) {
          return '<button data-v="' + k + '" aria-pressed="' + (s.kind === k) + '">' + KIND_NAMES[k] + '</button>'; }).join('') + '</div>' +
          '<button class="btn primary" id="start"' + (rival && rival.on ? '' : ' disabled') + '>Start the race</button>'
          : '<p class="muted">' + KIND_NAMES[s.kind] + '. Waiting for ' + esc((s.players.filter(function (p) { return p.pid === s.host; })[0] || {}).name || 'the host') + ' to start.</p>') +
        (race.online ? '' : '<p class="note">Connection lost. Reconnecting...</p>') +
        '<button class="btn quiet" id="leave">Leave the room</button>';
      on('#leave', leave);
      on('#start', function () { race.send({ t: 'start' }); });
      Array.prototype.forEach.call(root.querySelectorAll('#kind button'), function (b) {
        b.addEventListener('click', function () { race.send({ t: 'setup', kind: b.dataset.v, listId: me.listId, n: AQ.QUESTIONS_PER_MATCH }); });
      });
      on('#sharelink', function () {
        var link = raceLink(s.code);
        if (navigator.share) { navigator.share({ title: 'Anatomy Quiz race', text: 'Race me on the bones of the upper limb. Room ' + s.code + ':', url: link }).catch(function () { /* closed */ }); return; }
        var done = function () { $('#copied').textContent = 'Link copied. Paste it into a text.'; };
        try { navigator.clipboard.writeText(link).then(done, function () { $('#copied').textContent = link; }); } catch (e) { $('#copied').textContent = link; }
      });
    }
    race.onState = paint; paint();
  }

  // both phones count down from the server's start time, then play the same seed
  function countdown(race) {
    clearTimers();
    var s = race.state, me2 = race.me();
    var listId = AQ.list(s.listId) ? s.listId : me.listId;
    var rival = { name: (race.rival() || {}).name || 'Friend', results: [], live: race };
    if (me2 && me2.answers.length) {
      // this phone reloaded mid-race: it can't pick up the questions where it was, so the rest count as missed
      race.mine = me2.answers.slice();
      for (var i = race.mine.length; i < s.questions; i++) race.answer(i, 0, AQ.TIME_LIMIT_MS);
      return raceResults(race, AQ.total(race.mine), '');
    }
    var end = s.receivedAt + s.startIn;
    race.onState = function (st) { if (st.phase !== 'racing') raceLobby(race); };
    (function step() {
      var left = end - performance.now();
      if (left <= 0) {
        if (s.kind === 'tap') return tapRun(0, 'match', { seed: s.seed, listId: listId, rival: rival });
        if (s.kind === 'spell') return spellRun('all', 'match', { seed: s.seed, listId: listId, rival: rival });
        return startMatch({ seed: s.seed, listId: listId, scope: 'all', rival: rival });
      }
      root.innerHTML = '<section class="card between"><p class="muted small">' + esc(KIND_NAMES[s.kind]) + ' against ' + esc(rival.name) + '</p><p class="bigcount">' + Math.ceil(left / 1000) + '</p></section>';
      later(step, Math.min(250, left));
    })();
  }

  // live points for the friend while a race screen is up: update(pts, answered, gone)
  function watchRival(race, update) {
    race.onState = function () {
      var r = race.rival();
      update(race.rivalPts(), race.rivalCount(), !r || !r.on);
    };
  }

  // after the last question: wait for the friend, then show who won. Recap html goes underneath.
  function raceResults(race, myPts, recap) {
    clearTimers();
    var round = race.state ? race.state.round : -1;
    function paint() {
      var s = race.state;
      if (s && s.phase === 'lobby') return raceLobby(race);
      if (s && s.phase === 'racing' && s.round !== round) return raceLobby(race);
      var r = race.rival(), rn = r ? r.name : 'Your friend', rp = race.rivalPts(), waiting = !race.rivalDone();
      var gone = !r || !r.on, win = myPts > rp, tie = myPts === rp, head;
      if (waiting) head = 'Waiting for ' + esc(rn);
      else head = tie ? 'Dead even' : win ? 'You win' : esc(rn) + ' wins';
      root.innerHTML = '<h2>' + head + '</h2>' +
        (waiting ? '<p class="muted">' + esc(rn) + ' has answered ' + race.rivalCount() + ' of ' + s.questions + '.</p>' : gone && r && r.answers.length < s.questions ? '<p class="muted">' + esc(rn) + ' left the race.</p>' : '') +
        '<div class="final"><div class="side' + (!waiting && win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(myPts) + '</p></div>' +
        '<div class="side rival' + (!waiting && !win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(rn) + '</p><p class="pts">' + fmt(rp) + '</p></div></div>' +
        (race.isHost() ? '<button class="btn primary" id="again"' + (waiting ? ' disabled' : '') + '>Race again</button>'
          : '<p class="small muted">' + (gone ? '' : waiting ? '' : 'The host can start a rematch.') + '</p>') +
        '<button class="btn" id="leave">Leave the room</button>' + recap;
      on('#again', function () { race.send({ t: 'again' }); });
      on('#leave', function () { race.leave(); race.onState = null; matchMenu(); });
    }
    race.onState = paint; paint();
  }

  /* ---------- start: a challenge link opens straight onto the challenge ---------- */
  var m = location.hash.match(/^#c=(.+)$/);
  var rm = location.hash.match(/^#r=([A-Za-z0-9]{4})$/);
  if (m) { pending = AQ.decodeChallenge(m[1]); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine */ } }
  if (rm && RACE_URL && AQ.Race) {
    // a race link: straight to the join screen with the code filled in
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine */ }
    raceMenu(rm[1].toUpperCase());
  } else home(m && !pending ? 'That challenge link could not be read.' : '');
})();
