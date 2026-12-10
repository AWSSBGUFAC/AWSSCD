/* AWS Student Community Day Rio Branco 2026 — interações e animações
   Regra de desempenho: nada anima fora da tela. Cada efeito liga e desliga
   conforme o elemento aparece (IntersectionObserver). */
(() => {
  'use strict';

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const desktopQuery = window.matchMedia('(min-width: 961px)');

  const GLYPHS = ['dot', 'trio', 'flower', 'spark', 'moons', 'link', 'dice', 'half', 'arcs', 'split', 'ring', 'checker', 'plus', 'leaf', 'gem'];
  const COLORS = ['orange', 'green', 'blue', 'purple', 'pink'];
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const rand = (n) => Math.floor(Math.random() * n);
  const pick = (list) => list[rand(list.length)];
  const key = (r, c) => r + ',' + c;
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };

  /* ---------- Visibilidade: avisa quando um elemento entra ou sai da tela ---------- */
  const watch = (() => {
    const callbacks = new Map();
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            (callbacks.get(entry.target) || []).forEach((cb) => cb(entry.isIntersecting));
          });
        }, { rootMargin: '120px 0px' })
      : null;
    return (el, cb) => {
      if (!el) return;
      if (!io) { cb(true); return; }
      if (!callbacks.has(el)) {
        callbacks.set(el, []);
        io.observe(el);
      }
      callbacks.get(el).push(cb);
    };
  })();

  // Intervalo que só roda com o elemento visível e a aba ativa
  function visibleInterval(el, fn, ms) {
    let timer = 0;
    let onScreen = false;
    const sync = () => {
      const run = onScreen && !document.hidden && !reduced();
      if (run && !timer) timer = setInterval(fn, ms);
      if (!run && timer) { clearInterval(timer); timer = 0; }
    };
    watch(el, (vis) => { onScreen = vis; sync(); });
    document.addEventListener('visibilitychange', sync);
  }

  // Pausa as animações CSS das seções que estão fora da tela
  function initOffscreenPause() {
    document.querySelectorAll('main > section, main > .marquee, .footer').forEach((el) => {
      watch(el, (vis) => el.classList.toggle('is-offscreen', !vis));
    });
  }

  /* ---------- Tiles ---------- */
  function makeTile(color, glyph) {
    const tile = document.createElement('span');
    tile.className = 'tile tile--' + color;
    tile.dataset.color = color;
    tile.dataset.glyph = glyph;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#g-' + glyph);
    svg.appendChild(use);
    tile.appendChild(svg);
    return tile;
  }

  function glyphOf(tile) {
    if (tile.dataset.glyph) return tile.dataset.glyph;
    const use = tile.querySelector('use');
    return use ? use.getAttribute('href').replace('#g-', '') : 'dot';
  }

  function colorOf(tile) {
    if (tile.dataset.color) return tile.dataset.color;
    return COLORS.find((c) => tile.classList.contains('tile--' + c)) || 'orange';
  }

  function setGlyph(tile, glyph) {
    tile.dataset.glyph = glyph;
    const use = tile.querySelector('use');
    if (use) use.setAttribute('href', '#g-' + glyph);
  }

  function setColor(tile, color) {
    tile.classList.remove('tile--' + colorOf(tile));
    tile.classList.add('tile--' + color);
    tile.dataset.color = color;
  }

  function otherGlyph(current, avoid = []) {
    const options = GLYPHS.filter((g) => g !== current && !avoid.includes(g));
    return pick(options.length ? options : GLYPHS);
  }

  // Troca o símbolo com um giro rápido (encolhe, troca, cresce). Só transform: roda na GPU.
  function swapGlyph(tile, glyph) {
    const svg = tile.querySelector('svg');
    if (!svg || reduced() || !svg.animate) {
      setGlyph(tile, glyph);
      return;
    }
    if (tile._swapping) return;
    tile._swapping = true;
    const out = svg.animate(
      [{ transform: 'scale(1) rotate(0deg)' }, { transform: 'scale(0) rotate(90deg)' }],
      { duration: 170, easing: 'cubic-bezier(.7,0,1,1)', fill: 'forwards' }
    );
    out.onfinish = () => {
      setGlyph(tile, glyph);
      const back = svg.animate(
        [{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'scale(1) rotate(0deg)' }],
        { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
      out.cancel();
      back.onfinish = () => { tile._swapping = false; };
    };
  }

  function flash(tile) {
    if (reduced()) return;
    tile.classList.remove('is-flash');
    void tile.offsetWidth; // reinicia a animação
    tile.classList.add('is-flash');
  }

  /* ---------- Composição de tiles (estilo Builder Center) ----------
     Os tiles ocupam só as casas "ímpares" de um tabuleiro, formando a
     diagonal xadrez da capa. Eles trocam de símbolo, pulam em diagonal,
     somem e reaparecem. No computador, o mouse deixa um rastro. */
  class Composition {
    constructor(el) {
      this.el = el;
      this.density = parseFloat(el.dataset.density) || 0.5;
      this.interval = parseInt(el.dataset.interval, 10) || 1600;
      this.bias = el.dataset.bias || '';
      this.keepCenter = el.hasAttribute('data-keep-center');
      this.paint = el.hasAttribute('data-paint') && finePointer;
      this.fit = el.dataset.fit || '';
      this.tiles = new Map();
      this.timer = null;
      this.onScreen = false;
      this.lastCell = '';
      this.lastHover = null;

      this.readGrid();
      this.adopt();
      this.seed(false); // completa até a densidade desejada
      this.intro();
      this.bind();

      // A altura da coluna muda quando as fontes carregam
      if (this.fit && document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => this.relayout());
      }
    }

    // Ajusta o número de linhas para a composição ocupar a altura da coluna ao lado
    fitRows() {
      if (!this.fit) return;
      const target = document.querySelector(this.fit);
      if (!target || !desktopQuery.matches) {
        this.el.style.removeProperty('--rows');
        return;
      }
      const cols = parseInt(getComputedStyle(this.el).getPropertyValue('--cols'), 10) || 6;
      const cell = this.el.clientWidth / cols;
      if (cell > 0) this.el.style.setProperty('--rows', Math.max(4, Math.round(target.offsetHeight / cell)));
    }

    readGrid() {
      this.fitRows();
      const cs = getComputedStyle(this.el);
      this.cols = parseInt(cs.getPropertyValue('--cols'), 10) || 4;
      this.rows = parseInt(cs.getPropertyValue('--rows'), 10) || 4;
      this.slots = [];
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.isSlot(r, c)) this.slots.push([r, c]);
        }
      }
    }

    isSlot(r, c) {
      if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) return false;
      if ((r + c) % 2 !== 1) return false;
      if (this.keepCenter && r > 0 && c > 0 && r < this.rows - 1 && c < this.cols - 1) return false;
      return true;
    }

    weight(r, c) {
      if (this.bias !== 'tr') return 1;
      const x = this.cols > 1 ? c / (this.cols - 1) : 1;
      const y = this.rows > 1 ? 1 - r / (this.rows - 1) : 1;
      return 0.2 + 0.8 * (0.55 * x + 0.45 * y);
    }

    weightedPick(cells) {
      // Amostragem ponderada (Efraimidis–Spirakis)
      let best = null;
      let bestKey = -1;
      for (const cell of cells) {
        const k = Math.pow(Math.random(), 1 / this.weight(cell[0], cell[1]));
        if (k > bestKey) { bestKey = k; best = cell; }
      }
      return best;
    }

    neighbors(r, c) {
      const offsets = [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, -2], [0, 2], [-2, 0], [2, 0]];
      return offsets.map(([dr, dc]) => this.tiles.get(key(r + dr, c + dc))).filter(Boolean);
    }

    pickColor(r, c, current) {
      const near = this.neighbors(r, c).map(colorOf);
      const options = COLORS.filter((x) => x !== current && !near.includes(x));
      return pick(options.length ? options : COLORS.filter((x) => x !== current));
    }

    pickGlyph(r, c, current) {
      return otherGlyph(current, this.neighbors(r, c).map(glyphOf));
    }

    adopt() {
      this.el.querySelectorAll(':scope > .tile').forEach((tile) => {
        const r = parseInt(tile.style.getPropertyValue('--r'), 10);
        const c = parseInt(tile.style.getPropertyValue('--c'), 10);
        if (!this.isSlot(r, c) || this.tiles.has(key(r, c))) {
          tile.remove();
          return;
        }
        tile._r = r;
        tile._c = c;
        tile.dataset.color = colorOf(tile);
        tile.dataset.glyph = glyphOf(tile);
        this.tiles.set(key(r, c), tile);
      });
    }

    seed(animate = true) {
      const target = Math.max(2, Math.round(this.slots.length * this.density));
      const free = this.slots.filter(([r, c]) => !this.tiles.has(key(r, c)));
      while (this.tiles.size < target && free.length) {
        const cell = this.weightedPick(free);
        free.splice(free.indexOf(cell), 1);
        this.spawn(cell[0], cell[1], animate);
      }
    }

    spawn(r, c, animate = true, delay = 0) {
      const tile = makeTile(this.pickColor(r, c), this.pickGlyph(r, c));
      tile.style.setProperty('--r', r);
      tile.style.setProperty('--c', c);
      tile._r = r;
      tile._c = c;
      this.tiles.set(key(r, c), tile);
      this.el.appendChild(tile);
      if (animate && !reduced()) this.animateIn(tile, delay);
      return tile;
    }

    animateIn(tile, delay = 0) {
      tile.style.animationDelay = delay + 'ms';
      tile.classList.add('is-in');
      tile.addEventListener('animationend', () => {
        tile.classList.remove('is-in');
        tile.style.animationDelay = '';
      }, { once: true });
    }

    despawn(tile) {
      this.tiles.delete(key(tile._r, tile._c));
      if (reduced()) { tile.remove(); return; }
      tile.classList.add('is-out');
      tile.addEventListener('animationend', () => tile.remove(), { once: true });
    }

    move(tile) {
      for (const [dr, dc] of shuffle([[-1, -1], [-1, 1], [1, -1], [1, 1]])) {
        const r = tile._r + dr;
        const c = tile._c + dc;
        if (this.isSlot(r, c) && !this.tiles.has(key(r, c))) {
          this.tiles.delete(key(tile._r, tile._c));
          tile._r = r;
          tile._c = c;
          this.tiles.set(key(r, c), tile);
          tile.style.setProperty('--r', r);
          tile.style.setProperty('--c', c);
          return true;
        }
      }
      return false;
    }

    intro() {
      if (reduced()) return;
      const list = [...this.tiles.values()].sort((a, b) => (a._r - a._c) - (b._r - b._c));
      list.forEach((tile, i) => this.animateIn(tile, 120 + i * 70));
    }

    tick() {
      const list = [...this.tiles.values()];
      if (!list.length) { this.seed(); return; }
      const tile = pick(list);
      const roll = Math.random();

      if (roll < 0.36) {
        swapGlyph(tile, this.pickGlyph(tile._r, tile._c, glyphOf(tile)));
      } else if (roll < 0.62) {
        if (!this.move(tile)) swapGlyph(tile, this.pickGlyph(tile._r, tile._c, glyphOf(tile)));
      } else if (roll < 0.85) {
        const free = this.slots.filter(([r, c]) => !this.tiles.has(key(r, c)));
        if (free.length) {
          this.despawn(tile);
          const cell = this.weightedPick(free);
          this.spawn(cell[0], cell[1], true, 180);
        }
      } else {
        setColor(tile, this.pickColor(tile._r, tile._c, colorOf(tile)));
        flash(tile);
      }
    }

    sync() {
      const run = this.onScreen && !document.hidden && !reduced();
      if (run && !this.timer) this.timer = setInterval(() => this.tick(), this.interval);
      if (!run && this.timer) { clearInterval(this.timer); this.timer = null; }
    }

    ghost(r, c) {
      const g = document.createElement('span');
      g.className = 'ghost';
      g.style.setProperty('--td', 'var(--' + pick(COLORS) + '-d)');
      g.style.setProperty('--r', r);
      g.style.setProperty('--c', c);
      this.el.prepend(g);
      g.addEventListener('animationend', () => g.remove(), { once: true });
    }

    rotate(tile) {
      const rot = (parseFloat(tile.style.getPropertyValue('--rot')) || 0) + 90;
      tile.style.setProperty('--rot', rot + 'deg');
    }

    bind() {
      watch(this.el, (vis) => { this.onScreen = vis; this.sync(); });
      document.addEventListener('visibilitychange', () => this.sync());

      // Passar o mouse em um tile gira o símbolo
      this.el.addEventListener('pointerover', (e) => {
        const tile = e.target.closest('.tile');
        if (!tile || tile === this.lastHover) return;
        this.lastHover = tile;
        this.rotate(tile);
      });
      this.el.addEventListener('pointerout', (e) => {
        if (this.lastHover && !this.lastHover.contains(e.relatedTarget)) this.lastHover = null;
      });

      // Clique/toque troca símbolo e cor
      this.el.addEventListener('click', (e) => {
        const tile = e.target.closest('.tile');
        if (!tile) return;
        setColor(tile, this.pickColor(tile._r, tile._c, colorOf(tile)));
        swapGlyph(tile, this.pickGlyph(tile._r, tile._c, glyphOf(tile)));
      });

      // Rastro de quadradinhos nas casas vazias (no máximo uma vez por quadro)
      if (this.paint && !reduced()) {
        let pending = null;
        const paintFrame = () => {
          const e = pending;
          pending = null;
          const box = this.el.getBoundingClientRect();
          const c = Math.floor(((e.clientX - box.left) / box.width) * this.cols);
          const r = Math.floor(((e.clientY - box.top) / box.height) * this.rows);
          if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) return;
          const k = key(r, c);
          if (k === this.lastCell) return;
          this.lastCell = k;
          if (!this.tiles.has(k)) this.ghost(r, c);
        };
        this.el.addEventListener('pointermove', (e) => {
          if (!pending) requestAnimationFrame(paintFrame);
          pending = e;
        }, { passive: true });
        this.el.addEventListener('pointerleave', () => { this.lastCell = ''; });
      }

      // Ajusta a grade quando o layout muda (ex.: celular ↔ computador)
      let resizeTimer;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => this.relayout(), 200);
      });
    }

    relayout() {
      const prev = this.cols + 'x' + this.rows;
      this.readGrid();
      if (prev === this.cols + 'x' + this.rows) return;
      this.tiles.forEach((tile, k) => {
        if (!this.isSlot(tile._r, tile._c)) {
          this.tiles.delete(k);
          tile.remove();
        }
      });
      this.seed();
    }
  }

  /* ---------- Texto embaralhado (efeito "decodificando") ---------- */
  const SCRAMBLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/_';

  function prepScramble(el) {
    if (el._scr) return el._scr;
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    el.textContent = '';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = text;
    const vis = document.createElement('span');
    vis.setAttribute('aria-hidden', 'true');
    vis.textContent = text;
    el.append(sr, vis);
    el._scr = { text, vis, raf: 0, done: 0 };
    return el._scr;
  }

  function scramble(el, duration = 850) {
    const state = prepScramble(el);
    if (reduced()) return;
    const { text, vis } = state;
    const start = performance.now();
    let last = 0;
    cancelAnimationFrame(state.raf);
    // Garantia: o texto final aparece mesmo se o navegador pausar as animações
    clearTimeout(state.done);
    state.done = setTimeout(() => {
      cancelAnimationFrame(state.raf);
      vis.textContent = text;
    }, duration + 300);
    const frame = (now) => {
      if (now - last >= 45) {
        last = now;
        const p = Math.min(1, (now - start) / duration);
        const done = Math.floor(p * text.length);
        let out = '';
        for (let i = 0; i < text.length; i++) {
          const ch = text[i];
          out += i < done || ch === ' ' ? ch : SCRAMBLE_CHARS[rand(SCRAMBLE_CHARS.length)];
        }
        vis.textContent = out;
        if (p >= 1) { vis.textContent = text; return; }
      }
      state.raf = requestAnimationFrame(frame);
    };
    state.raf = requestAnimationFrame(frame);
  }

  /* ---------- Contadores ---------- */
  function countUp(el) {
    const target = parseInt(el.dataset.count, 10) || 0;
    const pad = parseInt(el.dataset.pad, 10) || 0;
    const format = (v) => String(v).padStart(pad, '0');
    if (reduced() || target === 0) { el.textContent = format(target); return; }
    const duration = 1100;
    const start = performance.now();
    const frame = (now) => {
      const p = Math.min(1, (now - start) / duration);
      el.textContent = format(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(frame);
    };
    el.textContent = format(0);
    requestAnimationFrame(frame);
  }

  /* ---------- "?" em pixels para convidados a anunciar ---------- */
  const QMAP = [
    '..####..',
    '.##..##.',
    '.....##.',
    '....##..',
    '...##...',
    '...##...',
    '........',
    '...##...'
  ];
  const CELL = 0.84; // tamanho da casa; o resto vira o espaço entre elas
  const pixelBoards = [];

  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  }

  function buildPixelQ(el) {
    if (el.classList.contains('is-built')) return;
    const color = el.dataset.color || 'blue';
    el.style.setProperty('--on', 'var(--' + color + ')');
    el.style.setProperty('--off', 'var(--' + color + '-d)');

    const svg = svgEl('svg', { viewBox: '0 0 8 8', 'aria-hidden': 'true' });
    let grid = '';
    const off = [];
    QMAP.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        grid += `M${c} ${r}h${CELL}v${CELL}h-${CELL}z`;
        if (ch !== '#') off.push([r, c]);
      });
    });
    svg.appendChild(svgEl('path', { class: 'pq-off', d: grid }));
    QMAP.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        if (ch !== '#') return;
        const cell = svgEl('rect', { class: 'pq-on', x: c, y: r, width: CELL, height: CELL });
        cell.style.setProperty('--dl', (r * 8 + c) * 16 + 'ms');
        svg.appendChild(cell);
      });
    });
    const flicks = [0, 1, 2].map(() => svg.appendChild(svgEl('rect', { class: 'pq-flick', width: CELL, height: CELL })));
    el.appendChild(svg);
    el.classList.add('is-built');
    pixelBoards.push({ off, flicks });
  }

  function flickerPixels() {
    if (!pixelBoards.length) return;
    const board = pick(pixelBoards);
    const flick = board.flicks.find((f) => !f.classList.contains('is-on'));
    if (!flick) return;
    const [r, c] = pick(board.off);
    flick.setAttribute('x', c);
    flick.setAttribute('y', r);
    flick.classList.add('is-on');
    setTimeout(() => flick.classList.remove('is-on'), 380 + rand(400));
  }

  /* ---------- QR decorativo (O que levar) ---------- */
  function buildQR(el) {
    const N = 9;
    const inFinder = (r, c) => (r < 3 && c < 3) || (r < 3 && c >= N - 3) || (r >= N - 3 && c < 3);
    const frag = document.createDocumentFragment();
    const free = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const cell = document.createElement('i');
        if (inFinder(r, c)) {
          const center = (r % 6 === 1 || r === 7) && (c % 6 === 1 || c === 7);
          cell.className = center ? pick(['c1', 'c2', 'c3']) : 'on';
        } else {
          if (Math.random() < 0.48) cell.className = 'on';
          free.push(cell);
        }
        frag.appendChild(cell);
      }
    }
    el.appendChild(frag);
    visibleInterval(el, () => {
      for (let n = 0; n < 4; n++) pick(free).classList.toggle('on');
    }, 650);
  }

  /* ---------- Programação: barra do dia e destaque "agora" ---------- */
  let agendaItems = [];
  const TYPE_COLOR = {
    credenciamento: 'green', encerramento: 'green',
    abertura: 'orange', painel: 'orange',
    palestra: 'blue', workshop: 'purple', sorteio: 'pink'
  };

  function initAgenda() {
    const list = document.querySelector('[data-agenda]');
    if (!list) return;
    const date = list.dataset.date;
    const toMs = (hhmm) => Date.parse(date + 'T' + hhmm + ':00-05:00');
    agendaItems = [...list.querySelectorAll('.agenda__item')];
    agendaItems.forEach((li) => {
      li._s = toMs(li.dataset.start);
      li._e = toMs(li.dataset.end);
    });
    if (!agendaItems.length) return;

    const bar = document.querySelector('[data-daybar]');
    let nowMarker = null;
    const t0 = agendaItems[0]._s;
    const t1 = agendaItems[agendaItems.length - 1]._e;
    const pct = (t) => ((t - t0) / (t1 - t0)) * 100;

    if (bar) {
      const inner = document.createElement('div');
      inner.className = 'daybar__inner';
      const track = document.createElement('div');
      track.className = 'daybar__track';

      agendaItems.forEach((li, i) => {
        const seg = document.createElement('span');
        seg.className = 'daybar__seg';
        seg.style.flex = (li._e - li._s) / 60000 + ' 1 0';
        seg.style.setProperty('--i', i);
        const color = TYPE_COLOR[li.dataset.type];
        if (color) seg.style.setProperty('--seg', 'var(--' + color + ')');
        else seg.classList.add('is-break');
        const title = li.querySelector('.agenda__title');
        seg.title = li.dataset.start + '–' + li.dataset.end + ' · ' + (title ? title.textContent : '');

        seg.addEventListener('mouseenter', () => li.classList.add('is-hover'));
        seg.addEventListener('mouseleave', () => li.classList.remove('is-hover'));
        seg.addEventListener('click', () => li.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }));
        li.addEventListener('mouseenter', () => seg.classList.add('is-hover'));
        li.addEventListener('mouseleave', () => seg.classList.remove('is-hover'));
        track.appendChild(seg);
      });

      const ticks = document.createElement('div');
      ticks.className = 'daybar__ticks';
      ['07:30', '09:00', '11:00', '13:00', '15:00', '17:00'].forEach((hhmm) => {
        const t = toMs(hhmm);
        if (t < t0 || t > t1) return;
        const label = document.createElement('span');
        label.textContent = hhmm;
        label.style.left = pct(t) + '%';
        ticks.appendChild(label);
      });

      nowMarker = document.createElement('span');
      nowMarker.className = 'daybar__now';
      nowMarker.hidden = true;

      inner.append(track, nowMarker);
      bar.append(inner, ticks);
    }

    const update = () => {
      const now = Date.now();
      agendaItems.forEach((li) => {
        li.classList.toggle('is-past', now >= li._e);
        li.classList.toggle('is-live', now >= li._s && now < li._e);
      });
      if (nowMarker) {
        const live = now >= t0 && now < t1;
        nowMarker.hidden = !live;
        if (live) nowMarker.style.left = pct(now) + '%';
      }
    };
    update();
    setInterval(update, 30000);
  }

  function currentSession(now) {
    return agendaItems.find((li) => now >= li._s && now < li._e);
  }

  /* ---------- Contagem regressiva (só atualiza a tela quando visível) ---------- */
  function initCountdown() {
    const root = document.querySelector('[data-countdown]');
    if (!root) return;
    const start = Date.parse(root.dataset.start);
    const end = Date.parse(root.dataset.end);
    const label = root.querySelector('[data-countdown-label]');
    const clock = root.querySelector('.countdown__clock');
    const live = root.querySelector('[data-countdown-live]');
    const nums = {};
    root.querySelectorAll('[data-unit]').forEach((n) => { nums[n.dataset.unit] = n; });

    const set = (node, value) => {
      const text = String(value).padStart(2, '0');
      if (node.textContent === text) return;
      node.textContent = text;
      if (!reduced() && node.animate) {
        node.animate(
          [{ transform: 'translateY(-40%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 280, easing: 'steps(3, end)' }
        );
      }
    };

    let lastMessage = '';
    const showMessage = (title, detail) => {
      const id = title + '|' + detail;
      if (id === lastMessage) return;
      lastMessage = id;
      clock.hidden = true;
      live.hidden = false;
      live.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = title;
      live.appendChild(strong);
      if (detail) live.append(detail);
    };

    let timer = 0;
    let onScreen = true;
    const render = () => {
      const now = Date.now();
      if (now < start) {
        root.dataset.state = 'before';
        if (!onScreen) return;
        let s = Math.floor((start - now) / 1000);
        const d = Math.floor(s / 86400); s -= d * 86400;
        const h = Math.floor(s / 3600); s -= h * 3600;
        const m = Math.floor(s / 60); s -= m * 60;
        set(nums.d, d); set(nums.h, h); set(nums.m, m); set(nums.s, s);
      } else if (now < end) {
        root.dataset.state = 'live';
        label.textContent = 'Acontecendo agora';
        const session = currentSession(now);
        if (session) {
          const title = session.querySelector('.agenda__title');
          showMessage(title ? title.textContent : 'Student Community Day', session.dataset.start + ' – ' + session.dataset.end);
        } else {
          showMessage('Student Community Day', 'Sala Manuel Alves · Centro de Convenções');
        }
      } else {
        root.dataset.state = 'after';
        label.textContent = 'Evento encerrado';
        showMessage('Obrigado a todo mundo que participou!', 'Nos vemos no próximo encontro.');
        clearInterval(timer);
      }
    };
    render();
    timer = setInterval(render, 1000);
    watch(root, (vis) => { onScreen = vis; if (vis) render(); });
  }

  /* ---------- Mapa: carrega o Google Maps só quando a pessoa pede ---------- */
  function initMap() {
    const box = document.querySelector('[data-map]');
    const btn = box && box.querySelector('[data-map-load]');
    if (!box || !btn) return;
    btn.addEventListener('click', () => {
      const iframe = document.createElement('iframe');
      iframe.title = box.dataset.title || 'Mapa';
      iframe.src = box.dataset.src;
      iframe.referrerPolicy = 'no-referrer-when-downgrade';
      iframe.allowFullscreen = true;
      box.prepend(iframe);
      box.classList.add('is-loaded');
      iframe.focus();
    }, { once: true });
  }

  /* ---------- Menu mobile ---------- */
  function initMenu() {
    const header = document.querySelector('[data-header]');
    const btn = document.querySelector('[data-menu-btn]');
    if (!header || !btn) return;
    const label = btn.querySelector('.menu-btn__label');

    const setOpen = (open) => {
      header.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      if (label) label.textContent = open ? 'Fechar' : 'Menu';
      document.body.classList.toggle('no-scroll', open);
    };

    btn.addEventListener('click', () => setOpen(!header.classList.contains('is-open')));
    header.querySelectorAll('.nav a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && header.classList.contains('is-open')) {
        setOpen(false);
        btn.focus();
      }
    });
    window.matchMedia('(min-width: 1101px)').addEventListener('change', (e) => { if (e.matches) setOpen(false); });
  }

  /* ---------- Link ativo no menu ---------- */
  function initScrollSpy() {
    if (!('IntersectionObserver' in window)) return;
    const links = [...document.querySelectorAll('.nav__list a[href^="#"]')];
    const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a) => a.classList.remove('is-active'));
        const link = byId.get(entry.target.id);
        if (link) link.classList.add('is-active');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    ['topo', 'inscricao', ...byId.keys()].forEach((id) => {
      const section = document.getElementById(id);
      if (section) spy.observe(section);
    });
  }

  /* ---------- Entradas ao rolar ---------- */
  function onReveal(el) {
    el.classList.add('is-visible');
    if (el.matches('[data-scramble]')) scramble(el);
    el.querySelectorAll('[data-scramble]').forEach((s) => scramble(s));
    el.querySelectorAll('[data-count]').forEach(countUp);
    el.querySelectorAll('[data-pixel-q]').forEach(buildPixelQ);
  }

  function initReveal() {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach(onReveal);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        io.unobserve(entry.target);
        onReveal(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach((el) => io.observe(el));
  }

  /* ---------- Tiles que trocam de símbolo no hover (cards e trilhas) ---------- */
  function initHoverSwap() {
    document.querySelectorAll('[data-hover-swap]').forEach((tile) => {
      const host = tile.closest('.card, .track') || tile;
      const original = glyphOf(tile);
      tile.dataset.glyph = original;
      host.addEventListener('pointerenter', () => swapGlyph(tile, otherGlyph(original)));
      host.addEventListener('pointerleave', () => {
        setTimeout(() => swapGlyph(tile, original), 220);
      });
    });
  }

  /* ---------- Convidados: "?" piscando e nomes que se embaralham ---------- */
  function initSpeakers() {
    const list = document.querySelector('.speakers');
    if (!list) return;
    visibleInterval(list, flickerPixels, 320);
    const loops = [...list.querySelectorAll('[data-scramble-loop]')];
    if (loops.length) visibleInterval(list, () => scramble(pick(loops), 700), 2600);
  }

  /* ---------- Início ---------- */
  function init() {
    initOffscreenPause();
    initMenu();
    initScrollSpy();
    initAgenda();
    initCountdown();
    initHoverSwap();
    initMap();

    document.querySelectorAll('[data-compo]').forEach((el) => new Composition(el));
    document.querySelectorAll('[data-qr]').forEach(buildQR);

    // Prepara os textos embaralháveis (o texto real continua disponível para leitores de tela)
    document.querySelectorAll('[data-scramble], [data-scramble-loop]').forEach(prepScramble);

    // Título principal decodifica ao carregar
    document.querySelectorAll('.hero__title [data-scramble]').forEach((line, i) => {
      setTimeout(() => scramble(line, 900), 150 + i * 180);
    });

    initReveal();
    initSpeakers();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
