/* Neon Loop — PewPlay original. One-button ring dodger written from scratch:
   graphics and sounds are generated in code, no external assets or network.
   Rifacimento profondo (lotto 10): tunnel a tutto schermo zero barre,
   modalità+scudo alto sinistra, punteggio grande alto centro, fullscreen
   rosso alto destra anche in menu, tre card modalità crema su prugna,
   tap ovunque per invertire (niente pulsanti touch). Fisica invariata. */
(function () {
  'use strict';

  var W = 960, H = 600, CX = W / 2, CY = H / 2 + 6, RING = 228;
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var top = W <= 640 ? 250 : H <= 520 ? 96 : 122;
    var bottom = H <= 520 ? 40 : 56;
    var availH = Math.max(160, H - top - bottom);
    RING = Math.max(70, Math.min(W * 0.44, availH / 2 - 30));
    CX = W / 2;
    CY = top + availH / 2;
  }
  var STEP = 1 / 120;
  var MODES = {
    gentle:    { label: 'Gentle',        speed0: 52, accel: 2.2, rockTime: 2.6,  spawn: 1.25, mult: 1,   shield: true },
    classic:   { label: 'Classic',       speed0: 68, accel: 3.6, rockTime: 2.05, spawn: 0.95,  mult: 1,   shield: false },
    overdrive: { label: 'Overdrive ×1.5', speed0: 84, accel: 4.6, rockTime: 1.8,  spawn: 0.82,  mult: 1.5, shield: false }
  };
  var ROCK_TYPES = {
    crystal: { half: 8.5, timeMul: 1,    color: '#ff6b5e', sides: 4 },
    shard:   { half: 6.5, timeMul: 0.78, color: '#ffb454', sides: 3 },
    boulder: { half: 13,  timeMul: 1.08, color: '#4da3ff', sides: 6 }
  };

  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var els = {
    hudMode: $('hud-mode'), scoreboard: $('scoreboard'), hint: $('hint'),
    start: $('start'), overlay: $('overlay'), banner: $('banner'),
    score: $('stat-score'), time: $('stat-time'), speed: $('stat-speed'), shield: $('stat-shield'),
    flips: $('stat-flips'), modeName: $('hud-mode-name'), modeSub: $('hud-mode-sub'),
    log: $('log'), record: $('record'),
    ovTitle: $('ov-title'), ovName: $('ov-name'), ovText: $('ov-text'), ovStats: $('ov-stats'),
    ovMain: $('ov-main'), ovMenu: $('ov-menu'), btnPause: $('btn-pause'), btnSound: $('btn-sound'),
    btnFs: $('btn-fullscreen')
  };
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function store(k, v) { try { if (v === undefined) return localStorage.getItem('neon-loop:' + k); localStorage.setItem('neon-loop:' + k, v); } catch (e) { return null; } }
  var mode = MODES[store('mode')] ? store('mode') : 'classic';
  var muted = store('muted') === '1';

  /* ---------- sound (WebAudio, from code) ---------- */
  var AC = null;
  function beep(f0, f1, dur, type, vol) {
    if (muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no audio */ }
  }
  function crashSound() {
    if (muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      var len = AC.sampleRate * 0.35, buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter();
      s.buffer = buf; f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = 0.25;
      s.connect(f); f.connect(g); g.connect(AC.destination); s.start();
    } catch (e) { /* no audio */ }
    beep(220, 40, 0.4, 'sawtooth', 0.1);
  }

  /* ---------- state ---------- */
  var S = null;
  function freshState() {
    var m = MODES[mode];
    return {
      running: false, paused: false, over: false,
      angle: -90, dir: 1, speed: m.speed0, flips: 0, flipCd: 0,
      time: 0, score: 0, rocks: [], pickups: [],
      spawnIn: 0.9, starIn: 3.2, shieldIn: 17,
      shield: m.shield, invuln: 0, near: 0, stars: 0, phase: 0, shake: 0, flash: 0
    };
  }
  S = freshState();

  function angDiff(a, b) {
    var d = Math.abs(((a - b) % 360 + 540) % 360 - 180);
    return d;
  }
  function best(m) { return parseInt(store('best-' + m) || '0', 10) || 0; }
  function log(msg) { els.log.textContent = msg; }
  var bannerTimer = null;
  function banner(msg) {
    els.banner.textContent = msg;
    els.banner.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { els.banner.classList.add('hidden'); }, 1300);
  }

  function spawnRock(angle, type, t) {
    var m = MODES[mode];
    if (!type) {
      var r = Math.random();
      type = 'crystal';
      if (S.time > 25 && r < 0.22) type = 'boulder';
      else if (S.time > 11 && r < 0.48) type = 'shard';
    }
    var travel = Math.max(1.3, m.rockTime - S.time * 0.004) * ROCK_TYPES[type].timeMul;
    S.rocks.push({
      angle: angle === undefined ? Math.random() * 360 : angle,
      type: type, t: t || 0, travel: travel,
      spin: Math.random() * 360, spinV: (Math.random() * 140 + 60) * (Math.random() < 0.5 ? -1 : 1),
      judged: false
    });
  }
  function spawnPickup(kind, angle) {
    S.pickups.push({ kind: kind, angle: angle === undefined ? Math.random() * 360 : angle, age: 0, ttl: kind === 'star' ? 9 : 12 });
  }

  function addScore(n, why) {
    var v = Math.round(n * MODES[mode].mult);
    S.score += v;
    if (why) banner(why + ' +' + v);
    return v;
  }

  function flip() {
    if (!S.running || S.paused || S.over || S.flipCd > 0) return false;
    S.dir = -S.dir;
    S.flips++;
    S.speed += MODES[mode].accel;
    S.flipCd = 0.12;
    beep(S.dir > 0 ? 520 : 760, S.dir > 0 ? 880 : 420, 0.12, 'triangle', 0.1);
    log('Reversed! Speed now ' + Math.round(S.speed * 1.6) + ' km/h after ' + S.flips + (S.flips === 1 ? ' flip.' : ' flips.'));
    return true;
  }

  function hitRock(rock) {
    if (S.invuln > 0) return;
    if (S.shield) {
      S.shield = false;
      S.invuln = 1.4;
      S.rocks = S.rocks.filter(function (r) { return r.t < 0.5; });
      S.flash = 0.35; S.shake = reduced ? 0 : 7;
      banner('◎ Shield saved you!');
      log('Your shield shattered on a ' + rock.type + ' — you are still looping, briefly untouchable.');
      beep(980, 240, 0.3, 'square', 0.08);
      return true; // rocks array filtered: caller must stop iterating it
    }
    gameOver(rock);
  }

  function gameOver(rock) {
    S.over = true; S.running = false; S.shake = reduced ? 0 : 12; S.flash = 0.5;
    crashSound();
    var finalScore = Math.floor(S.score);
    var prevBest = best(mode), isBest = finalScore > prevBest;
    if (isBest) store('best-' + mode, String(finalScore));
    els.ovTitle.textContent = MODES[mode].label + (isBest ? ' · new best!' : '');
    els.ovName.textContent = 'The loop breaks';
    els.ovText.textContent = 'A ' + rock.type + ' crossed the ring right where your car was, after ' +
      S.time.toFixed(1) + ' seconds and ' + S.flips + (S.flips === 1 ? ' flip' : ' flips') +
      '. Flip later next time — every reversal only makes you faster.';
    els.ovStats.innerHTML =
      '<dt>Score</dt><dd>' + finalScore + '</dd>' +
      '<dt>Best (' + MODES[mode].label + ')</dt><dd>' + Math.max(prevBest, finalScore) + '</dd>' +
      '<dt>Survived</dt><dd>' + S.time.toFixed(1) + 's</dd>' +
      '<dt>Near misses</dt><dd>' + S.near + '</dd>' +
      '<dt>Stars ★</dt><dd>' + S.stars + '</dd>' +
      '<dt>Top speed</dt><dd>' + Math.round(S.speed * 1.6) + ' km/h</dd>';
    els.ovMain.textContent = 'Loop again';
    els.overlay.classList.remove('hidden');
    els.ovMain.focus();
    log('Crash! Final score ' + finalScore + (isBest ? ', a new best.' : '.'));
    draw();
  }

  function step(dt) {
    var m = MODES[mode];
    S.time += dt;
    S.score += 10 * m.mult * dt;
    S.angle = (S.angle + S.dir * S.speed * dt) % 360;
    if (S.flipCd > 0) S.flipCd -= dt;
    if (S.invuln > 0) S.invuln -= dt;
    if (S.flash > 0) S.flash -= dt;
    if (!reduced) S.phase = (S.phase + dt * (0.25 + S.speed / 220)) % 1;

    S.spawnIn -= dt;
    if (S.spawnIn <= 0) {
      spawnRock();
      var base = Math.max(0.42, m.spawn - S.time * 0.008);
      S.spawnIn = base * (0.8 + Math.random() * 0.45);
    }
    S.starIn -= dt;
    if (S.starIn <= 0) { spawnPickup('star'); S.starIn = 4 + Math.random() * 3.5; }
    if (!S.shield) {
      S.shieldIn -= dt;
      if (S.shieldIn <= 0) { spawnPickup('shield'); S.shieldIn = 26 + Math.random() * 8; }
    }

    for (var i = S.rocks.length - 1; i >= 0; i--) {
      var r = S.rocks[i];
      var prevT = r.t;
      r.t += dt / r.travel;
      r.spin += r.spinV * dt;
      if (!r.judged && prevT < 1 && r.t >= 1) {
        r.judged = true;
        var d = angDiff(r.angle, S.angle), half = ROCK_TYPES[r.type].half + 7;
        if (d < half) { if (hitRock(r) || S.over) return; }
        else if (d < half + 13 && S.invuln <= 0) {
          S.near++;
          var gained = addScore(15, 'Near miss!');
          log('Near miss! That ' + r.type + ' shaved past ' + Math.round(d - half) + '° clear. +' + gained + '.');
          beep(1200, 1800, 0.1, 'sine', 0.07);
        }
      }
      if (r.t > 1.45) S.rocks.splice(i, 1);
    }

    for (var j = S.pickups.length - 1; j >= 0; j--) {
      var p = S.pickups[j];
      p.age += dt;
      if (angDiff(p.angle, S.angle) < 7.5) {
        if (p.kind === 'star') {
          S.stars++;
          addScore(25, '★ Star');
          log('Star collected! +' + Math.round(25 * m.mult) + ' points (' + S.stars + ' so far).');
          beep(1320, 1980, 0.14, 'sine', 0.09);
        } else {
          S.shield = true;
          banner('◎ Shield fitted');
          log('Shield fitted — it will absorb one rock hit.');
          beep(660, 990, 0.2, 'triangle', 0.1);
        }
        S.pickups.splice(j, 1);
      } else if (p.age > p.ttl) S.pickups.splice(j, 1);
    }
    updateHud();
  }

  function updateHud() {
    els.score.textContent = String(Math.floor(S.score));
    els.time.textContent = S.time.toFixed(1) + 's';
    els.speed.textContent = Math.round(S.speed * 1.6) + ' km/h';
    els.shield.textContent = S.shield ? '◎ on' : '— none';
    els.shield.classList.toggle('on', !!S.shield);
    els.flips.textContent = S.flips;
  }

  /* ---------- drawing ---------- */
  function polar(angleDeg, radius) {
    var a = angleDeg * Math.PI / 180;
    return [CX + Math.cos(a) * radius, CY + Math.sin(a) * radius];
  }
  function poly(x, y, radius, sides, rot) {
    ctx.beginPath();
    for (var i = 0; i < sides; i++) {
      var a = rot + i * Math.PI * 2 / sides;
      var px = x + Math.cos(a) * radius, py = y + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  function star(x, y, radius, rot) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = rot + i * Math.PI / 5, rr = i % 2 ? radius * 0.45 : radius;
      var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function draw() {
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    var U = RING / 228; // unità di scena: tutto scala con l'anello
    ctx.save();
    if (S.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
      S.shake *= 0.88;
    }
    var g = ctx.createRadialGradient(CX, CY, 30 * U, CX, CY, Math.max(W, H) * 0.72);
    g.addColorStop(0, light ? '#3a1d6e' : '#2a1250');
    g.addColorStop(0.55, light ? '#241447' : '#160b2e');
    g.addColorStop(1, light ? '#180b33' : '#0b0518');
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    /* tunnel rings rushing outward + spokes */
    var i, rr;
    for (i = 0; i < 9; i++) {
      var f = ((i / 9) + S.phase) % 1;
      rr = 14 * U + Math.pow(f, 1.7) * RING * 1.5;
      ctx.beginPath();
      ctx.arc(CX, CY, rr, 0, Math.PI * 2);
      ctx.strokeStyle = i % 2 ? 'rgba(255,94,168,' + (0.05 + f * 0.22) + ')' : 'rgba(46,230,200,' + (0.04 + f * 0.16) + ')';
      ctx.lineWidth = (1 + f * 3) * Math.max(0.6, U);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,94,168,0.13)';
    ctx.lineWidth = 2;
    for (i = 0; i < 12; i++) {
      var a = (i * 30 + (reduced ? 0 : S.phase * 14)) * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(CX + Math.cos(a) * 26 * U, CY + Math.sin(a) * 26 * U);
      ctx.lineTo(CX + Math.cos(a) * RING * 1.55, CY + Math.sin(a) * RING * 1.55);
      ctx.stroke();
    }
    /* core */
    var cg = ctx.createRadialGradient(CX, CY, 2, CX, CY, 32 * U);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.4, '#ffe45e'); cg.addColorStop(1, 'rgba(255,94,168,0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(CX, CY, 32 * U, 0, Math.PI * 2); ctx.fill();

    /* the ring track */
    ctx.beginPath(); ctx.arc(CX, CY, RING + 17 * U, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(46,230,200,0.4)'; ctx.lineWidth = 3 * Math.max(0.6, U); ctx.stroke();
    ctx.beginPath(); ctx.arc(CX, CY, RING - 17 * U, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(46,230,200,0.5)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(CX, CY, RING, 0, Math.PI * 2);
    ctx.strokeStyle = '#ff5ea8'; ctx.lineWidth = 5 * Math.max(0.7, U);
    ctx.shadowColor = '#ff5ea8'; ctx.shadowBlur = reduced ? 0 : 16 * U;
    ctx.stroke(); ctx.shadowBlur = 0;
    /* dashes showing travel direction */
    ctx.save();
    ctx.setLineDash([4 * U, 26 * U]);
    ctx.lineDashOffset = reduced ? 0 : -S.time * S.speed * 0.9 * S.dir;
    ctx.beginPath(); ctx.arc(CX, CY, RING, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2 * Math.max(0.6, U); ctx.stroke();
    ctx.restore();

    /* crossing chevrons for incoming rocks */
    S.rocks.forEach(function (r) {
      if (r.t >= 1) return;
      var p = polar(r.angle, RING + 31 * U);
      var urgency = r.t;
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate((r.angle + 90) * Math.PI / 180);
      var s = (7 + urgency * 9) * Math.max(0.65, U);
      ctx.beginPath();
      ctx.moveTo(-s, -s * 0.7); ctx.lineTo(0, s * 0.8); ctx.lineTo(s, -s * 0.7);
      ctx.strokeStyle = urgency > 0.72 ? '#ffe45e' : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3.5 * Math.max(0.65, U); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
      /* faint guide line from core */
      var q = polar(r.angle, RING);
      ctx.beginPath(); ctx.moveTo(CX, CY); ctx.lineTo(q[0], q[1]);
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.04 + urgency * 0.1) + ')';
      ctx.lineWidth = 1.5; ctx.stroke();
    });

    /* pickups on the ring */
    S.pickups.forEach(function (p) {
      var pos = polar(p.angle, RING);
      var blink = p.ttl - p.age < 2 && Math.floor(p.age * 6) % 2 === 0;
      ctx.save();
      ctx.globalAlpha = blink ? 0.35 : 1;
      if (p.kind === 'star') {
        star(pos[0], pos[1], 15 * Math.max(0.7, U), -Math.PI / 2 + (reduced ? 0 : S.time * 1.6));
        ctx.fillStyle = '#ffe45e'; ctx.fill();
        ctx.strokeStyle = '#8a6d00'; ctx.lineWidth = 2; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(pos[0], pos[1], 14 * Math.max(0.7, U), 0, Math.PI * 2);
        ctx.strokeStyle = '#2ee6c8'; ctx.lineWidth = 4; ctx.stroke();
        ctx.beginPath(); ctx.arc(pos[0], pos[1], 5 * Math.max(0.7, U), 0, Math.PI * 2);
        ctx.fillStyle = '#2ee6c8'; ctx.fill();
      }
      ctx.restore();
    });

    /* rocks */
    S.rocks.forEach(function (r) {
      var radius = Math.pow(Math.min(r.t, 1.45), 1.55) * RING;
      var pos = polar(r.angle, radius);
      var size = (5 + Math.pow(Math.min(r.t, 1.3), 1.4) * (r.type === 'boulder' ? 34 : r.type === 'shard' ? 22 : 27)) * Math.max(0.65, U);
      var alpha = r.t > 1 ? Math.max(0, 1 - (r.t - 1) / 0.45) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      poly(pos[0], pos[1], size, ROCK_TYPES[r.type].sides, r.spin * Math.PI / 180);
      ctx.fillStyle = ROCK_TYPES[r.type].color; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5 * Math.max(0.6, U); ctx.stroke();
      poly(pos[0], pos[1], size * 0.45, ROCK_TYPES[r.type].sides, -r.spin * Math.PI / 180);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
      ctx.restore();
    });

    /* car trail */
    if (!reduced) {
      ctx.beginPath();
      ctx.arc(CX, CY, RING, (S.angle - S.dir * 34) * Math.PI / 180, S.angle * Math.PI / 180, S.dir < 0);
      ctx.strokeStyle = 'rgba(255,228,94,0.5)'; ctx.lineWidth = 7 * Math.max(0.65, U); ctx.lineCap = 'round'; ctx.stroke();
    }
    /* car, nose pointing along travel */
    var car = polar(S.angle, RING);
    ctx.save();
    ctx.translate(car[0], car[1]);
    ctx.rotate((S.angle + (S.dir > 0 ? 90 : -90)) * Math.PI / 180);
    ctx.scale(Math.max(0.68, U), Math.max(0.68, U));
    if (S.invuln > 0 && Math.floor(S.time * 12) % 2 === 0) ctx.globalAlpha = 0.45;
    if (S.shield) {
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(46,230,200,0.9)'; ctx.lineWidth = 3;
      ctx.setLineDash([7, 6]); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = '#ffe45e';
    ctx.beginPath();
    ctx.moveTo(24, 0); ctx.lineTo(10, -11); ctx.lineTo(-16, -12); ctx.lineTo(-21, 0); ctx.lineTo(-16, 12); ctx.lineTo(10, 11);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#7a5200'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#2a1250';
    ctx.beginPath(); ctx.ellipse(2, 0, 10, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff5ea8';
    ctx.fillRect(-22, -13, 6, 26);
    ctx.fillStyle = '#1b1b26';
    [[13, -12], [13, 12], [-13, -12], [-13, 12]].forEach(function (w) {
      ctx.beginPath(); ctx.arc(w[0], w[1], 4.6, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();

    if (S.flash > 0) {
      ctx.fillStyle = 'rgba(255,80,80,' + Math.min(0.4, S.flash) + ')';
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.restore();
  }

  /* ---------- loop ---------- */
  var lastTs = null, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (lastTs === null) lastTs = ts;
    var dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    if (S.running && !S.paused && !S.over) {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; if (S.over) break; }
    }
    if (!els.hudMode.classList.contains('hidden')) draw();
  }
  requestAnimationFrame(frame);

  /* ---------- flow ---------- */
  function setMode(m) {
    mode = m; store('mode', m);
    document.querySelectorAll('.pp-mode[data-card]').forEach(function (c) {
      c.classList.toggle('selected', c.dataset.card === m);
    });
    updateRecord();
  }
  function updateRecord() {
    var parts = Object.keys(MODES).map(function (k) {
      return MODES[k].label + ' best ' + best(k);
    });
    els.record.textContent = parts.join(' · ');
    document.querySelectorAll('[data-start-mode]').forEach(function (b) {
      var m = b.dataset.startMode, bb = best(m);
      b.textContent = 'Start ' + MODES[m].label.replace(' ×1.5', '') + (bb ? ' · best ' + bb : '');
    });
  }
  function startRun() {
    S = freshState();
    S.running = true;
    els.start.classList.add('hidden');
    els.overlay.classList.add('hidden');
    els.hudMode.classList.remove('hidden');
    els.scoreboard.classList.remove('hidden');
    els.hint.classList.remove('hidden');
    els.btnPause.classList.remove('hidden');
    els.modeName.textContent = MODES[mode].label;
    els.modeSub.textContent = mode === 'gentle' ? 'slower rocks · shield fitted'
      : mode === 'overdrive' ? 'faster everything · score ×1.5' : 'flip late, flip rarely';
    resize();
    updateHud();
    log(MODES[mode].label + ' loop started' + (S.shield ? ' with shield fitted' : '') +
      '. Tap, click or press Space to reverse — every flip adds speed.');
    banner('Loop!');
    beep(660, 990, 0.15, 'triangle', 0.09);
    draw();
  }
  function pauseToggle(force) {
    if (!S.running || S.over) return;
    S.paused = force !== undefined ? force : !S.paused;
    if (S.paused) {
      els.ovTitle.textContent = MODES[mode].label;
      els.ovName.textContent = 'Paused';
      els.ovText.textContent = 'The tunnel holds its breath at ' + Math.floor(S.score) +
        ' points and ' + Math.round(S.speed * 1.6) + ' km/h.';
      els.ovStats.innerHTML = '<dt>Score</dt><dd>' + Math.floor(S.score) + '</dd>' +
        '<dt>Survived</dt><dd>' + S.time.toFixed(1) + 's</dd>' +
        '<dt>Flips</dt><dd>' + S.flips + '</dd>';
      els.ovMain.textContent = 'Resume';
      els.overlay.classList.remove('hidden');
      els.ovMain.focus();
    } else {
      els.overlay.classList.add('hidden');
      log('Back in the loop!');
    }
  }
  function toMenu() {
    S = freshState();
    els.overlay.classList.add('hidden');
    els.hudMode.classList.add('hidden');
    els.scoreboard.classList.add('hidden');
    els.hint.classList.add('hidden');
    els.banner.classList.add('hidden');
    els.btnPause.classList.add('hidden');
    els.start.classList.remove('hidden');
    updateRecord();
  }
  function setMuted(v) {
    muted = v; store('muted', v ? '1' : '0');
    els.btnSound.setAttribute('aria-pressed', v ? 'false' : 'true');
    els.btnSound.setAttribute('aria-label', v ? 'Sound off' : 'Sound on');
    els.btnSound.style.opacity = v ? '0.45' : '1';
  }

  document.querySelectorAll('[data-start-mode]').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.dataset.startMode); b.blur(); startRun(); });
  });
  els.ovMain.addEventListener('click', function () {
    if (S.paused) pauseToggle(false); else startRun();
    els.ovMain.blur();
  });
  els.ovMenu.addEventListener('click', function () { toMenu(); els.ovMenu.blur(); });
  els.btnPause.addEventListener('click', function (e) { e.stopPropagation(); pauseToggle(); els.btnPause.blur(); });
  els.btnSound.addEventListener('click', function (e) { e.stopPropagation(); setMuted(!muted); els.btnSound.blur(); });
  [els.btnFs, els.btnPause, els.btnSound].forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  });

  /* fullscreen: red button inside the game, menu included.
     Safari iPhone has no element fullscreen: button hidden.
     If the request is refused (iframe) it hides itself. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { els.btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) els.btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  els.btnFs.addEventListener('click', function () {
    els.btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { els.btnFs.classList.add('hidden'); });
    } catch (err) { els.btnFs.classList.add('hidden'); }
  });
  canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); flip(); });
  document.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    var k = e.key;
    if (k === ' ' || k === 'Enter') {
      if (S.running && !S.paused && els.overlay.classList.contains('hidden')) { e.preventDefault(); flip(); }
    } else if (k === 'Escape' || k === 'p' || k === 'P') {
      if (k === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (S.running) { e.preventDefault(); pauseToggle(); }
    } else if (k === 'm' || k === 'M') setMuted(!muted);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S.running && !S.paused && !S.over) pauseToggle(true);
  });
  window.addEventListener('pewplay-theme', draw);
  window.addEventListener('resize', function () { resize(); draw(); });

  resize();
  setMode(mode);
  setMuted(muted);
  updateHud();

  /* hooks for screenshots and headless tests */
  window.NeonLoop = {
    arrange: function (kind) {
      if (kind === 'gentle') setMode('gentle');
      else if (kind === 'overdrive') setMode('overdrive');
      else setMode('classic');
      startRun();
      S.angle = -90; S.dir = 1; S.time = 14; S.score = 320; S.flips = 4;
      S.speed = MODES[mode].speed0 + 4 * MODES[mode].accel;
      S.rocks = [];
      spawnRock(-38, 'crystal', 0.62);
      spawnRock(52, 'shard', 0.4);
      spawnRock(168, 'boulder', 0.78);
      spawnRock(238, 'crystal', 0.22);
      S.pickups = [];
      spawnPickup('star', -128);
      spawnPickup('shield', 96);
      if (kind === 'gentle') S.shield = true;
      S.spawnIn = 99; S.starIn = 99; S.shieldIn = 99;
      updateHud(); draw();
      if (kind === 'over') { S.score = 1240; gameOver(S.rocks[0]); }
      return this.state();
    },
    state: function () {
      return {
        mode: mode, running: S.running, paused: S.paused, over: S.over,
        score: Math.floor(S.score), time: +S.time.toFixed(2), speed: +S.speed.toFixed(1),
        dir: S.dir, angle: +S.angle.toFixed(1), flips: S.flips,
        rocks: S.rocks.length, pickups: S.pickups.length,
        shield: S.shield, near: S.near, stars: S.stars, best: best(mode)
      };
    },
    flip: flip,
    start: startRun,
    pause: function () { pauseToggle(); },
    spawnRock: function (angle, type, t) { spawnRock(angle, type, t); },
    spawnPickup: function (kind, angle) { spawnPickup(kind, angle); },
    setCar: function (angle, dir) { S.angle = angle; if (dir) S.dir = dir; },
    setShield: function (v) { S.shield = !!v; }
  };
})();
