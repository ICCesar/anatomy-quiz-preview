/*
  race.js: the phone's side of a live race. Talks to the race server (race-server/ in this repo) over a
  WebSocket, keeps the latest room state, sends this phone's answers, and reconnects by itself if the
  connection drops (answers not yet seen by the server are sent again).
  The screens live in app.js; they read race.state and listen with race.onState.
*/
(function () {
  'use strict';
  var AQ = window.AQ;

  function pid() {
    // one id per browser tab, so the server can put a reconnecting phone back in its seat
    var k = 'aq.racePid', v = null;
    try { v = sessionStorage.getItem(k); } catch (e) { /* private mode */ }
    if (!v) {
      var b = new Uint8Array(12); crypto.getRandomValues(b);
      v = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      try { sessionStorage.setItem(k, v); } catch (e) { /* fine */ }
    }
    return v;
  }

  AQ.Race = function (server, code, name) {
    var self = this;
    this.code = code; this.pid = pid(); this.name = name;
    this.state = null; this.error = null; this.online = false; this.closed = false;
    this.onState = null;            // function(state), set by the screen that is showing
    this.mine = [];                 // this phone's answers for the current round, [ok, ms]
    this.round = -1;
    var ws = null, retry = 0, timer = 0;

    function emit() { if (self.onState) self.onState(self.state); }
    function connect() {
      if (self.closed) return;
      ws = new WebSocket(server.replace(/^http/, 'ws') + '/room/' + code);
      ws.onopen = function () {
        retry = 0; self.online = true;
        ws.send(JSON.stringify({ t: 'join', pid: self.pid, name: self.name }));
      };
      ws.onmessage = function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.t === 'error') { self.error = m.why; self.closed = true; emit(); return; }
        if (m.t !== 'state') return;
        m.receivedAt = performance.now();
        if (m.round !== self.round) { self.round = m.round; if (m.phase === 'racing') self.mine = []; }
        self.state = m;
        // answers the server hasn't got yet (sent while the connection was down) go again, in order
        var me = self.me();
        if (m.phase === 'racing' && me) for (var i = me.answers.length; i < self.mine.length; i++) self.push(i);
        emit();
      };
      ws.onclose = function (e) {
        self.online = false;
        if (self.closed || e.code === 4001 || e.code === 4004 || e.code === 4009) { if (e.code === 4004) self.error = self.error || 'bad-code'; self.closed = true; emit(); return; }
        emit();
        retry = Math.min(retry + 1, 6);
        timer = setTimeout(connect, 400 * retry);           // try again soon, then a little slower
      };
    }
    this.send = function (o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
    this.push = function (i) { var a = self.mine[i]; self.send({ t: 'ans', i: i, ok: a[0], ms: a[1] }); };
    this.answer = function (i, ok, ms) {
      if (i !== self.mine.length) return;
      self.mine.push([ok, Math.max(0, Math.min(AQ.TIME_LIMIT_MS, Math.round(ms)))]); self.push(i);
    };
    this.leave = function () { self.send({ t: 'leave' }); self.closed = true; clearTimeout(timer); try { ws.close(); } catch (e) { /* gone */ } };
    this.me = function () { return self.state ? self.state.players.filter(function (p) { return p.pid === self.pid; })[0] || null : null; };
    this.rival = function () { return self.state ? self.state.players.filter(function (p) { return p.pid !== self.pid; })[0] || null : null; };
    this.isHost = function () { return !!self.state && self.state.host === self.pid; };
    this.rivalPts = function () { var r = self.rival(); return r ? AQ.total(r.answers) : 0; };
    this.rivalCount = function () { var r = self.rival(); return r ? r.answers.length : 0; };
    this.rivalDone = function () { var r = self.rival(); return !r || !r.on || r.answers.length >= self.state.questions; };
    connect();
  };

  // ask the server for a fresh room code
  AQ.Race.create = function (server) {
    return fetch(server + '/new', { method: 'POST' }).then(function (r) {
      if (!r.ok) throw new Error('server ' + r.status);
      return r.json();
    }).then(function (o) { return o.code; });
  };
  AQ.Race.CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/;
})();
