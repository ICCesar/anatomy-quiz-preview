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
    var ch = pending ? '<section class="card challenge-card"><p><b>' + esc(pending.name) + '</b> challenged you and scored <b>' + fmt(AQ.total(pending.results)) + '</b>.</p>' +
      (pending.sameVersion ? '' : '<p class="small muted">This code was made with a different version of the question bank, so the questions may not match exactly.</p>') +
      '<button class="btn primary" id="accept">Accept challenge</button></section>' : '';
    root.innerHTML =
      '<header class="hero"><div><p class="tag">Upper limb · Preview</p><h1>Anatomy Quiz</h1><p class="muted">Name the highlighted structure. Faster answers score more.</p></div>' +
      '<div class="specimen">' + frameHtml(heroQ) + '</div></header>' + ch +
      '<div class="field"><label for="name">Your name</label><input id="name" maxlength="24" autocomplete="nickname" placeholder="Shown on the scoreboard" value="' + esc(me.name) + '"></div>' +
      '<button class="btn primary" id="quick">Quick match</button>' +
      '<div class="row"><button class="btn stack" id="practice">Practice<span class="sub">Untimed, by bone</span></button>' +
      '<button class="btn stack" id="entercode">Enter a code<span class="sub">Play a friend\'s match</span></button></div>' +
      (C.lists.length > 1 ? '<div class="field"><label for="list">Course list</label><select id="list">' + lists + '</select></div>' : '') +
      '<p class="note" id="note">' + esc(note || '') + '</p>' +
      '<p class="small muted preview-note">This free preview covers the upper limb. The full app, with the whole skeleton and more, is in the works.' +
      (SUPPORT_URL ? ' <a href="' + esc(SUPPORT_URL) + '" target="_blank" rel="noopener">Support development</a>' : '') + '</p>' +
      '<p class="small muted">Preview ' + esc(C.version) + ' · ' + Object.keys(AQ.buildPool(me.listId, 'all')).length + ' structures in this list' + (reviewHere ? ' · <a href="review.html">Pin review</a>' : '') + '</p>';
    fitFrames();
    $('#name').addEventListener('change', function (e) { me.name = e.target.value.trim(); store.set('name', me.name); });
    if ($('#list')) $('#list').addEventListener('change', function (e) { me.listId = e.target.value; store.set('list', me.listId); home(); });
    on('#quick', function () {
      var seed = AQ.newSeed();
      startMatch({ seed: seed, listId: me.listId, scope: 'all', rival: { name: 'Computer rival', results: AQ.botResults(seed, AQ.QUESTIONS_PER_MATCH) } });
    });
    on('#practice', practiceMenu);
    on('#entercode', codeEntry);
    on('#accept', function () { var p = pending; pending = null; startMatch({ seed: p.seed, listId: p.listId, scope: p.scope, rival: { name: p.name, results: p.results } }); });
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
      '<button class="btn stack tapentry" id="tap">Tap to find<span class="sub">Touch the named bone or structure on the picture</span></button>' +
      '<p class="field-label">Or pick the answer from four</p>' +
      '<div class="seg" role="group" aria-label="Practice mode"><button data-m="set" aria-pressed="' + (mode === 'set') + '">Finish the set</button><button data-m="endless" aria-pressed="' + (mode !== 'set') + '">Endless</button></div>' +
      '<p class="muted small" id="modehint"></p><div class="chips">' +
      AQ.scopes(me.listId).map(function (s, i) {
        return '<button class="chip' + (i === 0 ? ' wide' : '') + '" data-s="' + esc(s.id) + '">' + esc(s.name) + '<span>' + s.count + ' structures</span></button>';
      }).join('') + '</div><button class="btn quiet" id="back">Back</button>';
    on('#back', function () { home(); });
    on('#tap', tapMenu);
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
  var TAP_SLACK = 14;   // a tap this many screen pixels outside the outline still counts (fingers are wide, small notches are small)
  function tapMenu() {
    clearTimers();
    var sides = store.get('tapsides', 'both');
    root.innerHTML = '<h2>Tap to find</h2><p class="muted">The app names a bone or structure. Tap it on the picture. Untimed.</p>' +
      '<div class="seg three" role="group" aria-label="Side"><button data-v="left">Left</button><button data-v="right">Right</button><button data-v="both">Both sides</button></div>' +
      '<p class="muted small" id="sidehint"></p><div class="levels">' +
      AQ.TAP_LEVELS.map(function (l, i) {
        var n = AQ.tapCount(l.id, me.listId);
        return n ? '<button class="chip wide" data-i="' + i + '"><b class="num">' + (i + 1) + '</b> ' + esc(l.name) + '<span>' + esc(l.note || n + ' to find per side') + '</span></button>' : '';
      }).join('') + '</div><button class="btn quiet" id="back">Back</button>';
    function paint() {
      Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (x) { x.setAttribute('aria-pressed', String(x.dataset.v === sides)); });
      $('#sidehint').textContent = sides === 'both' ? 'Each picture on the left side first, then the same pictures flipped to the right side.' : 'Only the ' + sides + ' side.';
    }
    Array.prototype.forEach.call(root.querySelectorAll('.seg button'), function (b) {
      b.addEventListener('click', function () { sides = b.dataset.v; store.set('tapsides', sides); paint(); });
    });
    paint();
    on('#back', practiceMenu);
    Array.prototype.forEach.call(root.querySelectorAll('.levels .chip'), function (b) {
      b.addEventListener('click', function () { tapLevel(+b.dataset.i, sides); });
    });
  }

  function tapLevel(li, sides) {
    clearTimers();
    var level = AQ.TAP_LEVELS[li], steps = AQ.tapSteps(level.id, sides, me.listId), rand = AQ.rng(AQ.newSeed());
    var si = 0, queue = [], target = null, total = 0, done = 0, taps = 0, missed = {}, missedLabel = {}, locked = false;
    steps.forEach(function (st) { total += st.targets.length; });
    function startStep() {
      var st = steps[si]; queue = AQ.shuffle(st.targets, rand);
      root.innerHTML = '<section class="play"><div class="scorebar"><div class="who"><span class="name">' + esc(level.name) + '</span><span class="pts" id="done">' + done + ' / ' + total + '</span></div>' +
        '<div class="round">' + esc(cap(st.side) + ' · ' + st.view) + '</div><div class="who rival"><button class="btn quiet" id="finish">Finish</button></div></div>' +
        '<p class="prompt" id="ask"></p><div class="board tapboard"><div class="stage">' +
        '<div class="frame tapframe" data-w="' + C.images[st.img].size[0] + '" data-h="' + C.images[st.img].size[1] + '"><img src="images/' + st.img + '.webp" alt="Rendered bone">' +
        '<svg class="hl" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"></svg><span class="tapdot" hidden></span></div></div></div>' +
        '<div class="under"><span class="gain" id="fb"></span><button class="btn quiet" id="show">Show me</button></div></section>';
      fitFrames();
      on('#finish', function () { summary(false); });
      on('#show', function () { if (!locked) miss(null); });
      $('.tapframe').addEventListener('click', function (e) {
        if (locked) return;
        var r = this.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        taps++;
        if (AQ.tapHit(target, x, y, r.width, r.height, TAP_SLACK)) return hit();
        var dot = $('.tapdot'); dot.hidden = false; dot.style.left = x * 100 + '%'; dot.style.top = y * 100 + '%';
        var other = steps[si].targets.filter(function (t) { return t !== target && AQ.tapHit(t, x, y, r.width, r.height, 0); })[0];
        miss(other || null);
      });
      ask();
    }
    function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
    function ask() {
      locked = false; target = queue.shift();
      $('.hl').innerHTML = ''; $('.tapdot').hidden = true; $('#fb').textContent = ''; $('#fb').className = 'gain';
      $('#ask').innerHTML = '<span class="askverb">' + (target.many ? 'Tap any' : 'Tap the') + '</span>' + esc(target.label);
      var b = $('.under .btn:not(#show)'); if (b) b.remove();
      $('#show').hidden = false;
    }
    function draw(t, cls) {
      $('.hl').innerHTML += t.parts.map(function (region) {
        var d = pathD(region); return '<path class="fill ' + cls + '" fill-rule="evenodd" d="' + d + '"></path><path class="edge ' + cls + '" d="' + d + '"></path>';
      }).join('');
    }
    function hit() {
      locked = true; done++; $('#done').textContent = done + ' / ' + total;
      draw(target, 'ok'); $('#fb').textContent = 'Correct'; $('#fb').className = 'gain good'; $('#show').hidden = true;
      later(advance, 750);
    }
    function miss(other) {
      locked = true; missed[target.id] = (missed[target.id] || 0) + 1; missedLabel[target.id] = target.label;
      draw(target, 'want');
      $('#fb').textContent = other ? 'That is the ' + other.label.toLowerCase() : (taps ? 'Not quite. Here it is' : 'Here it is');
      $('#fb').className = 'gain bad'; $('#show').hidden = true;
      queue.splice(Math.min(2, queue.length), 0, target);   // it comes back a couple of taps later
      var nx = document.createElement('button'); nx.className = 'btn'; nx.textContent = 'Next'; nx.addEventListener('click', advance);
      $('.under').appendChild(nx); nx.focus();
    }
    function advance() {
      if (queue.length) return ask();
      si++;
      if (si < steps.length) startStep(); else summary(true);
    }
    function summary(complete) {
      clearTimers();
      var ids = Object.keys(missed).sort(function (a, b) { return missed[b] - missed[a]; }), nextLevel = null;
      for (var k = li + 1; k < AQ.TAP_LEVELS.length; k++) if (AQ.tapCount(AQ.TAP_LEVELS[k].id, me.listId)) { nextLevel = k; break; }
      root.innerHTML = '<h2>' + (complete ? esc(level.name) + ': done' : 'Tap to find summary') + '</h2>' +
        '<p class="muted">' + done + ' of ' + total + ' found' + (ids.length ? ', ' + ids.length + ' needed a second try.' : ', all on the first try.') + '</p>' +
        (ids.length ? '<section class="card"><p class="muted small">Review these</p><ul class="recap">' + ids.map(function (id) {
          return '<li><span class="dot"></span><span>' + esc(missedLabel[id]) + '</span><span class="pts">missed ' + missed[id] + '</span></li>';
        }).join('') + '</ul></section>' : '') +
        (complete && nextLevel !== null ? '<button class="btn primary" id="nextlevel">Next: ' + esc(AQ.TAP_LEVELS[nextLevel].name) + '</button>' : '') +
        '<div class="row"><button class="btn" id="again">' + (complete ? 'Repeat this level' : 'Try again') + '</button><button class="btn" id="levels">All levels</button></div>';
      on('#again', function () { tapLevel(li, sides); }); on('#levels', tapMenu);
      on('#nextlevel', function () { tapLevel(nextLevel, sides); });
    }
    if (!steps.length) return tapMenu();
    startStep();
  }

  /* ---------- start: a challenge link opens straight onto the challenge ---------- */
  var m = location.hash.match(/^#c=(.+)$/);
  if (m) { pending = AQ.decodeChallenge(m[1]); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine */ } }
  home(m && !pending ? 'That challenge link could not be read.' : '');
})();
