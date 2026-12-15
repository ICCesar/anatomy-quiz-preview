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
  function clearTimers() { timers.forEach(clearTimeout); timers = []; if (raf) cancelAnimationFrame(raf); raf = 0; }
  var raf = 0;

  /* ---------- the bone image with its pin ---------- */
  function pathD(region) {          // outline polygons (0..1 of the picture) as an SVG path
    return region.map(function (poly) {
      var out = ''; for (var i = 0; i < poly.length; i += 2) out += (i ? 'L' : 'M') + poly[i] + ' ' + poly[i + 1];
      return out + 'Z';
    }).join('');
  }
  function frameHtml(q) {
    var im = C.images[q.img];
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
  function fitFrames() {
    Array.prototype.forEach.call(root.querySelectorAll('.frame'), function (f) {
      var box = f.parentElement, cs = getComputedStyle(box);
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
  function home(note) {
    clearTimers();
    // the home page always shows the bullseye on a humerus, whatever the game uses for that structure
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
      '<header class="hero"><div><p class="tag">Upper limb · Preview</p><h1>Anatomy Quiz</h1><p class="muted">Name the highlighted structure. Faster answers score more.</p></div>' +
      '<div class="specimen">' + frameHtml(heroQ) + '</div></header>' + ch +
      '<div class="field"><label for="name">Your name</label><input id="name" maxlength="24" autocomplete="nickname" placeholder="Shown on the scoreboard" value="' + esc(me.name) + '"></div>' +
      '<button class="btn primary" id="quick">Quick match</button>' +
      '<div class="row"><button class="btn stack" id="practice">Practice<span class="sub">By bone, or tap to find</span></button>' +
      '<button class="btn stack" id="entercode">Enter a code<span class="sub">Play a friend\'s match</span></button></div>' +
      (C.lists.length > 1 ? '<div class="field"><label for="list">Course list</label><select id="list">' + lists + '</select></div>' : '') +
      '<p class="note" id="note">' + esc(note || '') + '</p>' +
      '<p class="small muted preview-note">This free preview covers the upper limb. The full app, with the whole skeleton and more, is in the works.' +
      (SUPPORT_URL ? ' <a href="' + esc(SUPPORT_URL) + '" target="_blank" rel="noopener">Support development</a>' : '') + '</p>' +
      '<p class="small muted">Preview ' + esc(C.version) + ' · ' + Object.keys(AQ.buildPool(me.listId, 'all')).length + ' structures in this list' + (reviewHere ? ' · <a href="review.html">Pin review</a>' : '') + '</p>';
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

  // Quick match: seven questions against a rival, either by picking the answer or by tapping the picture
  function matchMenu() {
    clearTimers();
    root.innerHTML = '<h2>Quick match</h2><p class="muted">' + AQ.QUESTIONS_PER_MATCH + ' questions, ' + AQ.TIME_LIMIT_MS / 1000 + ' seconds each, against a rival. Faster answers score more, and afterwards you can challenge a friend.</p>' +
      '<button class="btn stack" id="mpick">Pick the answer<span class="sub">Name the highlighted structure from four choices</span></button>' +
      '<button class="btn stack" id="mtap">Tap to find<span class="sub">Tap the named bone or structure on the picture</span></button>' +
      '<button class="btn stack" id="mspell">Spell it<span class="sub">Type the name of the highlighted structure</span></button>' +
      '<button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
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
    root.innerHTML = '<h2>Enter a challenge code</h2><p class="muted">Paste the code a friend sent you. You will play the same seven questions they played.</p>' +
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
    var qs = AQ.makeMatch(cfg.seed, cfg.listId, cfg.scope, AQ.QUESTIONS_PER_MATCH);
    var rivalRes = cfg.rival.results.slice(0, qs.length);
    var m = { cfg: cfg, qs: qs, i: 0, mine: [], picks: [], my: 0, rv: 0 };
    var myName = me.name || 'You';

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
      fitFrames();
      var t0 = performance.now(), done = false, bar = $('#bar');
      (function tick() {
        var el = performance.now() - t0, left = Math.max(0, 1 - el / AQ.TIME_LIMIT_MS);
        bar.style.transform = 'scaleX(' + left + ')';
        if (el >= AQ.TIME_LIMIT_MS) { answer(null); return; }
        raf = requestAnimationFrame(tick);
      })();
      later(function () { if (!done) $('#rvstate').textContent = 'answered'; }, rr[1]);
      Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () { answer(q.options[+b.dataset.k].id, b); });
      });

      function answer(id, btn) {
        if (done) return; done = true; clearTimers();
        var ms = Math.min(AQ.TIME_LIMIT_MS, Math.round(performance.now() - t0));
        var ok = id === q.answer ? 1 : 0, gain = AQ.score(ok, ms), rgain = AQ.score(rr[0], rr[1]);
        m.mine.push([ok, ms]); m.picks.push(id); m.my += gain; m.rv += rgain;
        Array.prototype.forEach.call(root.querySelectorAll('.opt'), function (b) {
          b.disabled = true;
          if (q.options[+b.dataset.k].id === q.answer) b.classList.add('right');
        });
        if (btn && !ok) btn.classList.add('wrong');
        $('#my').textContent = fmt(m.my); $('#rv').textContent = fmt(m.rv);
        $('#mystate').textContent = id === null ? 'out of time' : ok ? '+' + gain : 'missed';
        $('#rvstate').textContent = rr[0] ? '+' + rgain : 'missed';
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
        'They get the same seven questions and race your ' + fmt(m.my) + ' points.</p><textarea id="codeout" readonly aria-label="Challenge to send">' + esc(text) + '</textarea>' +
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
  function practiceMenu() {
    clearTimers();
    var l = AQ.list(me.listId);
    var mode = store.get('practice', 'set');
    root.innerHTML = '<h2>Practice</h2><p class="muted">Untimed. List: ' + esc(l.school + ' ' + l.course) + '.</p>' +
      '<div class="row"><button class="btn stack tapentry" id="tap">Tap to find<span class="sub">Touch it on the picture</span></button>' +
      '<button class="btn stack tapentry" id="spell">Spell it<span class="sub">Type the name</span></button></div>' +
      '<p class="field-label">Or pick the answer from four</p>' +
      '<div class="seg" role="group" aria-label="Practice mode"><button data-m="set" aria-pressed="' + (mode === 'set') + '">Finish the set</button><button data-m="endless" aria-pressed="' + (mode !== 'set') + '">Endless</button></div>' +
      '<p class="muted small" id="modehint"></p><div class="chips">' +
      AQ.scopes(me.listId).map(function (s, i) {
        return '<button class="chip' + (i === 0 ? ' wide' : '') + '" data-s="' + esc(s.id) + '">' + esc(s.name) + '<span>' + s.count + ' structures</span></button>';
      }).join('') + '</div><button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
    on('#tap', tapMenu); on('#spell', spellMenu);
    Array.prototype.forEach.call(root.querySelectorAll('.chip'), function (b) {
      b.addEventListener('click', function () { practice(b.dataset.s, mode); });
    });
    function hint() {
      $('#modehint').textContent = mode === 'set'
        ? 'You are done when you have named every structure correctly. Miss one and it comes back until you get it right twice.'
        : 'Keeps going until you press Finish. Missed structures come back a few questions later.';
    }
    Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () {
        mode = b.dataset.m; store.set('practice', mode);
        Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        hint();
      });
    });
    hint();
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
  function tapMenu() {
    clearTimers();
    var mode = store.get('tapmode', 'practice');
    root.innerHTML = '<h2>Tap to find</h2><p class="muted">The app names a bone or structure; tap it on the picture. Pick where to start and the levels after it follow in order.</p>' +
      '<div class="seg" role="group" aria-label="How to play"><button data-m="practice">Practice</button><button data-m="timed">Timed</button></div>' +
      '<p class="muted small" id="modehint"></p><div class="levels">' +
      AQ.TAP_LEVELS.map(function (l, i) {
        var n = AQ.tapCount(l.id, me.listId);
        return n ? '<button class="chip wide" data-i="' + i + '"><b class="num">' + (i + 1) + '</b> ' + esc(l.name) + '<span>' + esc(l.note || n + ' to find') + '</span></button>' : '';
      }).join('') + '</div><button class="btn quiet" id="back">Back</button>';
    function paint() {
      Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (x) { x.setAttribute('aria-pressed', String(x.dataset.m === mode)); });
      $('#modehint').textContent = mode === 'practice'
        ? 'Untimed. Miss one and it comes back a little later, until you find it twice.'
        : AQ.TIME_LIMIT_MS / 1000 + ' seconds each, every structure once. Faster taps score more. (To race a friend, use Quick match.)';
    }
    Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () { mode = b.dataset.m; store.set('tapmode', mode); paint(); });
    });
    paint();
    on('#back', practiceMenu);
    Array.prototype.forEach.call(root.querySelectorAll('.levels .chip'), function (b) {
      b.addEventListener('click', function () { tapRun(+b.dataset.i, mode); });
    });
  }

  // cfg (timed only, optional): { seed, listId, rival: { name, results } } to replay a friend's run
  function tapRun(startLevel, mode, cfg) {
    clearTimers();
    cfg = cfg || {};
    var match = mode === 'match', timed = mode !== 'practice', listId = cfg.listId || me.listId, seed = cfg.seed || AQ.newSeed(), rand = AQ.rng(seed), levels = [];
    if (match) {
      // a quick match: seven structures drawn from every level, each on its own picture, same order for the same seed
      var all = [];
      AQ.TAP_LEVELS.forEach(function (l) { AQ.tapSteps(l.id, listId).forEach(function (st) { st.targets.forEach(function (t) { all.push({ st: st, t: t }); }); }); });
      var picked = AQ.shuffle(all, rand).slice(0, AQ.QUESTIONS_PER_MATCH);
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
    var li = 0, si = 0, queue = [], need = {}, target = null, done = 0, points = 0, missed = {}, missedInfo = {}, results = [];
    var locked = true, t0 = 0, pausedAt = 0, pauseElapsed = 0;
    function startStep() {
      clearTimers();
      var L = levels[li], st = L.steps[si]; queue = st.ask ? st.ask.slice() : AQ.shuffle(st.targets, rand); need = {};
      st.targets.forEach(function (t) { need[t.id] = 1; });
      root.innerHTML = '<section class="play"><div class="scorebar"><div class="who"><span class="name">' + esc((L.num ? L.num + '. ' : '') + L.level.name) + '</span><span class="pts" id="pts">' +
        (timed ? fmt(points) : done + ' / ' + total) + '</span></div>' +
        '<div class="round" id="count"></div><div class="who rival">' +
        (rival ? '<span class="name">' + esc(rival.name) + '</span><span class="pts" id="rv">' + fmt(rivalPts) + '</span>' : '') +
        '<span class="tapctl"><button class="btn quiet" id="pause">Pause</button><button class="btn quiet" id="finish">Finish</button></span></div></div>' +
        (timed ? '<div class="timer"><i id="bar"></i></div>' : '') + '<p class="prompt" id="ask"></p><div class="board tapboard"><div class="stage">' +
        '<div class="frame tapframe" data-w="' + C.images[st.img].size[0] + '" data-h="' + C.images[st.img].size[1] + '"><img src="images/' + st.img + '.webp" alt="Rendered bone">' +
        '<svg class="hl" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"></svg><span class="tapdot" hidden></span></div>' +
        '<div class="pausecover" hidden><p>Paused</p><button class="btn primary" id="resume">Resume</button></div></div></div>' +
        '<div class="under"><span class="gain" id="fb"></span>' + (timed ? '<span class="muted small">' + esc(st.view.charAt(0).toUpperCase() + st.view.slice(1)) + ' view</span>' : '<button class="btn quiet" id="show">Show me</button>') + '</div></section>';
      fitFrames();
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
      $('#count').textContent = timed ? (results.length + 1) + ' / ' + total : '';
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
      if (timed) {
        var ms = Math.min(AQ.TIME_LIMIT_MS, Math.round(performance.now() - t0)); gain = AQ.score(ok, ms);
        results.push([ok ? 1 : 0, ms]); points += gain; $('#pts').textContent = fmt(points); L.asked++;
        if (ok) { L.right++; done++; } else { missed[key] = 1; missedInfo[key] = { label: target.label, level: L.level.name }; }
        if (rival) { var rr = rival.results[results.length - 1]; if (rr) rivalPts += AQ.score(rr[0], rr[1]); $('#rv').textContent = fmt(rivalPts); }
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
        $('#pts').textContent = done + ' / ' + total;
      }
      if (ok) { draw(target, 'ok'); $('#fb').textContent = timed ? '+' + gain : 'Correct'; $('#fb').className = 'gain good'; }
      else { draw(target, 'want'); $('#fb').textContent = why; $('#fb').className = 'gain bad'; }
      if ($('#show')) $('#show').hidden = true;
      later(advance, ok ? 700 : 1800);
    }
    function advance() {
      if (queue.length) return ask();
      si++;
      if (si < levels[li].steps.length) return startStep();
      li++; si = 0;
      if (li >= levels.length) return summary(true);
      between();
    }
    function between() {          // short pause between levels; carries on by itself
      clearTimers();
      var prev = levels[li - 1], L = levels[li];
      root.innerHTML = '<section class="card between"><p class="muted small">' + esc(prev.level.name) + ': ' + prev.right + ' of ' + prev.asked + (timed ? ' found' : ' found first time') + '</p>' +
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
      if (rival) {
        var win = points > rivalPts, tie = points === rivalPts;
        head = tie ? 'Dead even' : win ? 'You win' : esc(rival.name) + ' wins';
        boxes = '<div class="final"><div class="side' + (win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(points) + '</p></div>' +
          '<div class="side rival' + (!win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(rival.name) + '</p><p class="pts">' + fmt(rivalPts) + '</p></div></div>';
      } else {
        head = complete ? 'All levels done' : 'Tap to find summary';
        boxes = '<div class="final"><div class="side"><p class="small muted">' + (timed ? 'Points' : 'Done') + '</p><p class="pts">' + (timed ? fmt(points) : done + '<span class="small muted"> / ' + total + '</span>') + '</p></div>' +
          '<div class="side"><p class="small muted">' + (timed ? 'Found' : 'First try') + '</p><p class="pts">' + right + '<span class="small muted"> / ' + asked + '</span></p></div></div>';
      }
      root.innerHTML = '<h2>' + head + '</h2>' + boxes +
        (match && cfg.solo && complete ? '<button class="btn primary" id="share">Challenge a friend</button><div id="sharebox"></div>' : '') +
        '<section class="card"><ul class="recap">' + played.map(function (L) {
          return '<li><span class="dot' + (L.right === L.asked ? ' ok' : '') + '"></span><span>' + esc(L.level.name) + '</span><span class="pts">' + L.right + ' / ' + L.asked + '</span></li>';
        }).join('') + '</ul></section>' +
        (keys.length ? '<section class="card"><p class="muted small">Review these</p><ul class="recap">' + keys.map(function (k) {
          return '<li><span class="dot"></span><span>' + esc(missedInfo[k].label) + ' <span class="muted small">' + esc(missedInfo[k].level) + '</span></span><span class="pts">' + (timed ? '' : 'missed ' + missed[k]) + '</span></li>';
        }).join('') + '</ul></section>' : '') +
        '<div class="row"><button class="btn" id="again">' + (match ? 'New match' : 'Play again') + '</button><button class="btn" id="levels">' + (match ? 'Match types' : 'Levels') + '</button></div><button class="btn quiet" id="home">Home</button>';
      on('#again', function () {
        if (!match) return tapRun(startLevel, mode);
        var sd = AQ.newSeed(); tapRun(0, 'match', { seed: sd, rival: { name: 'Computer rival', results: AQ.botResults(sd, AQ.QUESTIONS_PER_MATCH) }, solo: true });
      });
      on('#levels', match ? matchMenu : tapMenu); on('#home', function () { home(); });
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
  // The marked structure is shown with one box per letter; the student types its name.
  // practice: untimed, misses come back until spelled right twice; timed: each once against the clock;
  // match (from Quick match): seven against a rival, with a challenge code for a friend.
  // Time per name grows with its length (AQ.spellLimit). Results are stored on the usual 10-second scale
  // (time used x 10 s / time allowed), so scores, the computer rival and challenge codes work as in other matches.
  function spellMenu() {
    clearTimers();
    var mode = store.get('spellmode', 'practice');
    root.innerHTML = '<h2>Spell it</h2><p class="muted">A structure is highlighted; type its name. Boxes show how many letters it has. Capitals do not matter.</p>' +
      '<div class="seg" role="group" aria-label="How to play"><button data-m="practice">Practice</button><button data-m="timed">Timed</button></div>' +
      '<p class="muted small" id="modehint"></p><div class="chips">' +
      AQ.scopes(me.listId).map(function (s, i) {
        return '<button class="chip' + (i === 0 ? ' wide' : '') + '" data-s="' + esc(s.id) + '">' + esc(s.name) + '<span>' + s.count + ' structures</span></button>';
      }).join('') + '</div><button class="btn quiet" id="back">Back</button>';
    function paint() {
      Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (x) { x.setAttribute('aria-pressed', String(x.dataset.m === mode)); });
      $('#modehint').textContent = mode === 'practice'
        ? 'Untimed. Misspell one and it comes back a little later, until you spell it right twice.'
        : 'Every structure once, against the clock: longer names get more time. Faster answers score more. (To race a friend, use Quick match.)';
    }
    Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () { mode = b.dataset.m; store.set('spellmode', mode); paint(); });
    });
    paint();
    on('#back', practiceMenu);
    Array.prototype.forEach.call(root.querySelectorAll('.chip'), function (b) {
      b.addEventListener('click', function () { spellRun(b.dataset.s, mode); });
    });
  }

  function spellRun(scope, mode, cfg) {
    clearTimers();
    cfg = cfg || {};
    var match = mode === 'match', timed = mode !== 'practice', listId = cfg.listId || me.listId;
    var seed = cfg.seed || AQ.newSeed(), rand = AQ.rng(seed), pool = AQ.buildPool(listId, scope);
    var fixed = match ? AQ.makeMatch(seed, listId, 'all', AQ.QUESTIONS_PER_MATCH) : null;      // same seed, same seven
    var queue = match ? fixed.map(function (q) { return q.answer; }) : AQ.shuffle(Object.keys(pool).sort(), rand);
    var total = queue.length, need = {}, missed = {}, done = 0, asked = 0, firstTry = 0, points = 0, results = [];
    var rival = cfg.rival || null, rivalPts = 0, qi = 0;
    var q = null, word = '', limit = 0, t0 = 0, locked = true, pausedAt = 0, pauseElapsed = 0;
    queue.forEach(function (id) { need[id] = 1; });
    function next() {
      clearTimers();
      if (!queue.length) return summary(true);
      var id = queue.shift();
      q = match ? fixed[qi++] : AQ.makeQuestion(id, pool, listId, rand);
      word = AQ.label(q.answer, listId); limit = AQ.spellLimit(word);
      if (need[q.answer] === 1 && !missed[q.answer]) asked++;
      var st = AQ.structure(q.answer), seen = q.mark === 'pin' ? 'marked' : 'highlighted';
      var ask = !q.pin ? 'Spell the name of this bone' : st.kind === 'landmark' ? 'Spell the ' + seen + ' part of the ' + st.group : 'Spell the ' + seen + ' bone';
      root.innerHTML = '<section class="play spell"><div class="scorebar"><div class="who"><span class="name">' + (match ? 'You' : 'Spell it') + '</span><span class="pts" id="pts">' +
        (timed ? fmt(points) : done + ' / ' + total) + '</span></div>' +
        '<div class="round">' + (timed ? (results.length + 1) + ' / ' + total : '') + '</div><div class="who rival">' +
        (rival ? '<span class="name">' + esc(rival.name) + '</span><span class="pts" id="rv">' + fmt(rivalPts) + '</span>' : '') +
        '<span class="tapctl"><button class="btn quiet" id="pause">Pause</button><button class="btn quiet" id="finish">Finish</button></span></div></div>' +
        (timed ? '<div class="timer"><i id="bar"></i></div>' : '') + '<p class="prompt" id="ask">' + esc(ask) + '</p>' +
        '<div class="board"><div class="stage">' + frameHtml(q) + '<div class="pausecover" hidden><p>Paused</p><button class="btn primary" id="resume">Resume</button></div></div></div>' +
        '<div class="letters" id="boxes" aria-hidden="true"></div>' +
        '<form class="spellform" id="form" autocomplete="off"><input id="typed" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" ' +
        'aria-label="Type the name" maxlength="60"><button class="btn primary" id="check" type="submit">Check</button></form>' +
        '<div class="under"><span class="gain" id="fb"></span>' + (timed ? '' : '<button class="btn quiet" id="show" type="button">Show me</button>') + '</div></section>';
      fitFrames(); paintBoxes('');
      var inp = $('#typed');
      inp.addEventListener('input', function () { paintBoxes(inp.value); });
      $('#boxes').addEventListener('click', function () { inp.focus(); });
      $('#form').addEventListener('submit', function (e) { e.preventDefault(); if (!locked) grade(inp.value); });
      on('#finish', function () { summary(false); });
      on('#pause', pause); on('#resume', resume);
      on('#show', function () { if (!locked) grade(null); });
      locked = false; t0 = performance.now(); inp.focus();
      if (timed) tick();
    }
    // one box per letter of the answer, gaps where the name has a space; typed letters fill the boxes in order
    function paintBoxes(typed, marks) {
      var got = AQ.letters(typed), k = 0, html = '';
      for (var i = 0; i < word.length; i++) {
        var ch = word.charAt(i);
        if (!/[a-z]/i.test(ch)) { html += '<span class="gap"></span>'; continue; }
        var cls = marks ? (marks[k] ? ' ok' : ' bad') : (k === got.length ? ' cur' : '');
        html += '<span class="box' + cls + '">' + esc(marks ? ch : (got.charAt(k) || '')) + '</span>'; k++;
      }
      $('#boxes').innerHTML = html;
    }
    function tick() {
      var el = performance.now() - t0;
      $('#bar').style.transform = 'scaleX(' + Math.max(0, 1 - el / limit) + ')';
      if (el >= limit) { grade($('#typed').value, true); return; }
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
      // no peeking: outside a match the paused name goes back in the line and a different one comes up
      if (!match && queue.length) { queue.splice(Math.min(3, queue.length), 0, q.answer); if (need[q.answer] === 1 && !missed[q.answer]) asked--; return next(); }
      $('.stage .frame').hidden = false; $('#ask').style.visibility = ''; $('#boxes').style.visibility = '';
      $('#typed').disabled = false; $('.pausecover').hidden = true; $('#pause').disabled = false; fitFrames();
      t0 = performance.now() - pauseElapsed; locked = false; $('#typed').focus(); if (timed) tick();
    }
    function grade(typed, timeUp) {
      if (locked) return; locked = true; clearTimers();
      var want = AQ.letters(word), got = AQ.letters(typed || ''), ok = typed !== null && got === want, gain = 0;
      var marks = []; for (var i = 0; i < want.length; i++) marks.push(got.charAt(i) === want.charAt(i));
      $('#typed').disabled = true;
      if (timed) {
        var ms = Math.min(limit, Math.round(performance.now() - t0)), scaled = Math.round(ms * AQ.TIME_LIMIT_MS / limit);
        gain = AQ.score(ok, scaled); results.push([ok ? 1 : 0, scaled]); points += gain; $('#pts').textContent = fmt(points);
        if (ok) { done++; firstTry++; } else missed[q.answer] = (missed[q.answer] || 0) + 1;
        if (rival) { var rr = rival.results[results.length - 1]; if (rr) rivalPts += AQ.score(rr[0], rr[1]); $('#rv').textContent = fmt(rivalPts); }
      } else if (ok) {
        need[q.answer]--;
        if (need[q.answer] > 0) queue.splice(Math.min(4, queue.length), 0, q.answer);
        else { done++; if (!missed[q.answer]) firstTry++; }
        $('#pts').textContent = done + ' / ' + total;
      } else {
        missed[q.answer] = (missed[q.answer] || 0) + 1; need[q.answer] = 2;
        queue.splice(Math.min(2, queue.length), 0, q.answer);
      }
      paintBoxes('', ok ? want.split('').map(function () { return true; }) : marks);
      var fb = $('#fb');
      fb.textContent = ok ? (timed ? '+' + gain : 'Correct') : (typed === null ? word : timeUp ? 'Out of time: ' + word : word);
      fb.className = 'gain ' + (ok ? 'good' : 'bad');
      if ($('#show')) $('#show').hidden = true;
      if (timed) later(next, ok ? 900 : 2600);
      else {
        var nx = document.createElement('button'); nx.className = 'btn'; nx.type = 'button'; nx.textContent = 'Next'; nx.addEventListener('click', next);
        $('.under').appendChild(nx); nx.focus();
      }
    }
    function summary(complete) {
      clearTimers();
      var ids = Object.keys(missed).sort(function (a, b) { return missed[b] - missed[a]; }), head, boxes;
      if (rival) {
        var win = points > rivalPts, tie = points === rivalPts;
        head = tie ? 'Dead even' : win ? 'You win' : esc(rival.name) + ' wins';
        boxes = '<div class="final"><div class="side' + (win ? ' win' : '') + '"><p class="small muted">' + esc(me.name || 'You') + '</p><p class="pts">' + fmt(points) + '</p></div>' +
          '<div class="side rival' + (!win && !tie ? ' win' : '') + '"><p class="small muted">' + esc(rival.name) + '</p><p class="pts">' + fmt(rivalPts) + '</p></div></div>';
      } else {
        head = complete ? 'Set complete' : 'Spell it summary';
        boxes = '<div class="final"><div class="side"><p class="small muted">' + (timed ? 'Points' : 'Done') + '</p><p class="pts">' + (timed ? fmt(points) : done + '<span class="small muted"> / ' + total + '</span>') + '</p></div>' +
          '<div class="side"><p class="small muted">Right first time</p><p class="pts">' + firstTry + '<span class="small muted"> / ' + (timed ? results.length : asked) + '</span></p></div></div>';
      }
      root.innerHTML = '<h2>' + head + '</h2>' + boxes +
        (match && cfg.solo && complete ? '<button class="btn primary" id="share">Challenge a friend</button><div id="sharebox"></div>' : '') +
        (ids.length ? '<section class="card"><p class="muted small">Practise spelling these</p><ul class="recap">' + ids.map(function (id) {
          return '<li><span class="dot"></span><span>' + esc(AQ.label(id, listId)) + '</span><span class="pts">' + (timed ? '' : 'missed ' + missed[id]) + '</span></li>';
        }).join('') + '</ul></section>' : '') +
        '<div class="row"><button class="btn" id="again">' + (match ? 'New match' : 'Again') + '</button><button class="btn" id="menu">' + (match ? 'Match types' : 'Topics') + '</button></div><button class="btn quiet" id="home">Home</button>';
      on('#again', function () {
        if (!match) return spellRun(scope, mode);
        var sd = AQ.newSeed(); spellRun('all', 'match', { seed: sd, rival: { name: 'Computer rival', results: AQ.botResults(sd, AQ.QUESTIONS_PER_MATCH) }, solo: true });
      });
      on('#menu', match ? matchMenu : spellMenu); on('#home', function () { home(); });
      on('#share', function () {
        var code = AQ.encodeChallenge({ seed: seed, listId: listId, scope: 'spell', name: me.name || 'A friend', results: results });
        var hosted = /^https?:$/.test(location.protocol) && window.top === window.self;
        var text = hosted ? location.origin + location.pathname + '#c=' + code : code;
        $('#sharebox').innerHTML = '<section class="card"><p>' + (hosted ? 'Send this link. ' : 'Send this code. Your friend taps <b>Enter a code</b> on the home screen. ') +
          'They spell the same ' + AQ.QUESTIONS_PER_MATCH + ' structures and race your ' + fmt(points) + ' points.</p><textarea id="codeout" readonly aria-label="Challenge to send">' + esc(text) + '</textarea>' +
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

  /* ---------- start: a challenge link opens straight onto the challenge ---------- */
  var m = location.hash.match(/^#c=(.+)$/);
  if (m) { pending = AQ.decodeChallenge(m[1]); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine */ } }
  home(m && !pending ? 'That challenge link could not be read.' : '');
})();
