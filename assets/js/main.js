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
      this.introStarted = false;
      this.lastCell = '';
      this.lastHover = null;

      this.readGrid();
      this.adopt();
      this.seed(false); // completa até a densidade desejada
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
      if (this.introStarted) return;
      this.introStarted = true;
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
      watch(this.el, (vis) => {
        this.onScreen = vis;
        if (vis) this.intro();
        this.sync();
      });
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
      if (now - last >= 70) {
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

  /* ---------- Convidados: silhueta em blocos 3D ----------
     Antes do anúncio, cada convidado aparece como uma silhueta feita de blocos 3D.
     Quando o card ganha uma foto (.speaker__photo), os blocos montam a silhueta,
     assumem as cores da foto e se desfazem, revelando o convidado.
     Desempenho: um único requestAnimationFrame para todos os cards, que só roda
     enquanto algum bloco se mexe e o card está na tela. Cada bloco é uma imagem
     pronta (sprite), então desenhar um quadro é só copiar imagens. */
  const VOXEL_COLORS = {
    orange: [255, 98, 0], green: [110, 231, 80], blue: [5, 120, 255],
    purple: [176, 82, 255], pink: [255, 77, 139]
  };
  const VOXEL_SHADES = [-0.12, 0, 0.07, 0.15]; // variação de tom entre blocos (textura)
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const easeOutBack = (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
  const mixRgb = (a, b, k) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k));
  const tint = (rgb, k) => (k < 0 ? mixRgb(rgb, [255, 255, 255], -k) : mixRgb(rgb, [0, 0, 0], k));
  const hashInt = (n) => {
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return (n ^ (n >>> 16)) >>> 0;
  };

  // Silhuetas prontas (coordenadas de 0 a 1, com os ombros encostando embaixo)
  const inEllipse = (u, v, cx, cy, rx, ry) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1;
  const inBox = (u, v, x0, y0, x1, y1) => u >= x0 && u <= x1 && v >= y0 && v <= y1;

  // Retorna -1 fora da silhueta; dentro, a profundidade do bloco (o rosto fica um pouco à frente)
  function bust(u, v, hair) {
    const face = inEllipse(u, v, 0.5, 0.375, 0.185, 0.21);
    if (face) return inEllipse(u, v, 0.5, 0.41, 0.145, 0.17) ? 0.45 : 0;
    if (inBox(u, v, 0.43, 0.5, 0.57, 0.68)) return 0; // pescoço
    // ombros: superelipse, com cantos arredondados
    if (Math.abs((u - 0.5) / 0.45) ** 4 + Math.abs((v - 1.02) / 0.38) ** 4 <= 1) return 0;
    let inHair;
    switch (hair) {
      case 'longo':
        inHair = inEllipse(u, v, 0.5, 0.31, 0.21, 0.18) || inBox(u, v, 0.29, 0.31, 0.71, 0.62) || inEllipse(u, v, 0.5, 0.62, 0.21, 0.07);
        break;
      case 'cacheado':
        inHair = inEllipse(u, v, 0.5, 0.31, 0.27, 0.245);
        break;
      case 'coque':
        inHair = inEllipse(u, v, 0.5, 0.3, 0.2, 0.17) || inEllipse(u, v, 0.5, 0.105, 0.09, 0.075);
        break;
      case 'lateral':
        inHair = inEllipse(u, v, 0.46, 0.3, 0.22, 0.17);
        break;
      default: // curto
        inHair = inEllipse(u, v, 0.5, 0.3, 0.205, 0.175);
    }
    return inHair ? 0 : -1;
  }

  // Painel: três pessoas, a do meio mais à frente
  const VOXEL_GROUP = [
    { u: 0.21, k: 0.62, hair: 'longo', z: 0 },
    { u: 0.79, k: 0.62, hair: 'cacheado', z: 0 },
    { u: 0.5, k: 0.78, hair: 'curto', z: 0.9 }
  ];
  function groupDepth(u, v) {
    let z = -1;
    for (const m of VOXEL_GROUP) {
      const local = bust((u - m.u) / m.k + 0.5, (v - 1) / m.k + 1, m.hair);
      if (local >= 0) z = Math.max(z, m.z + local);
    }
    return z;
  }

  // Cada bloco é um cubo em perspectiva cavaleira: frente, topo (claro) e lateral (escura).
  // Todos os cubos de um card ficam lado a lado numa única imagem (atlas): desenhar é só copiar um pedaço dela.
  function voxelAtlas(colors, s, d, g) {
    const f = s - g; // a folga g deixa aparecer as faces de trás: linhas entre os blocos
    const size = f + d;
    const cols = Math.min(colors.length, 16);
    const atlas = document.createElement('canvas');
    atlas.width = cols * size;
    atlas.height = Math.ceil(colors.length / cols) * size;
    const x = atlas.getContext('2d');
    colors.forEach((rgb, i) => {
      const ax = (i % cols) * size;
      const ay = Math.floor(i / cols) * size;
      x.fillStyle = `rgb(${tint(rgb, -0.3)})`;
      x.beginPath(); x.moveTo(ax, ay + d); x.lineTo(ax + d, ay); x.lineTo(ax + f + d, ay); x.lineTo(ax + f, ay + d); x.closePath(); x.fill();
      x.fillStyle = `rgb(${tint(rgb, 0.45)})`;
      x.beginPath(); x.moveTo(ax + f, ay + d); x.lineTo(ax + f + d, ay); x.lineTo(ax + f + d, ay + f); x.lineTo(ax + f, ay + f + d); x.closePath(); x.fill();
      x.fillStyle = `rgb(${rgb})`;
      x.fillRect(ax, ay + d, f, f);
    });
    return { canvas: atlas, cols, size };
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function imageReady(img) {
    if (img.complete && img.naturalWidth) return Promise.resolve(img);
    return new Promise((resolve, reject) => {
      img.addEventListener('load', () => resolve(img), { once: true });
      img.addEventListener('error', reject, { once: true });
    });
  }

  // Lê a imagem em uma grade n×n, enquadrada como object-fit: cover (igual à foto exibida).
  // Retorna a transparência e a cor média de cada casa. Pode falhar em file:// (SecurityError).
  function sampleImage(img, n) {
    const sub = 4;
    const w = n * sub;
    const cv = document.createElement('canvas');
    cv.width = cv.height = w;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const k = Math.max(w / iw, w / ih);
    cx.drawImage(img, (w - iw * k) / 2, (w - ih * k) / 2, iw * k, ih * k);
    const data = cx.getImageData(0, 0, w, w).data;
    const cells = [];
    let transparent = false;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        let a = 0;
        let R = 0;
        let G = 0;
        let B = 0;
        for (let y = 0; y < sub; y++) {
          for (let x = 0; x < sub; x++) {
            const i = ((r * sub + y) * w + c * sub + x) * 4;
            const al = data[i + 3];
            a += al;
            R += data[i] * al;
            G += data[i + 1] * al;
            B += data[i + 2] * al;
          }
        }
        const alpha = a / (255 * sub * sub);
        if (alpha < 0.97) transparent = true;
        const rgb = a ? [R / a, G / a, B / a].map((v) => Math.min(248, Math.round(v / 8) * 8)) : null;
        cells.push({ r, c, alpha, rgb });
      }
    }
    return { cells, transparent };
  }

  const voxelLoop = { set: new Set(), raf: 0 };
  function voxelWake(v) {
    voxelLoop.set.add(v);
    if (!voxelLoop.raf) voxelLoop.raf = requestAnimationFrame(voxelTick);
  }
  function voxelTick(now) {
    voxelLoop.raf = 0;
    voxelLoop.set.forEach((v) => { if (!v.step(now)) voxelLoop.set.delete(v); });
    if (voxelLoop.set.size) voxelLoop.raf = requestAnimationFrame(voxelTick);
  }
  const voxelResize = 'ResizeObserver' in window
    ? new ResizeObserver((entries) => entries.forEach((e) => e.target._voxel && e.target._voxel.resize()))
    : null;
  const unionRect = (a, b) => {
    if (!a) return b;
    if (!b) return a;
    return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
  };
  const VOXEL_MAX_POP = 2.7; // maior salto possível no repouso (mouse 1,5 + onda 1,15)

  class Voxel {
    constructor(el) {
      this.el = el;
      el._voxel = this;
      this.base = VOXEL_COLORS[el.dataset.color] || VOXEL_COLORS.blue;
      this.shape = el.dataset.silhueta || 'curto';
      this.group = this.shape === 'grupo';
      this.n = parseInt(el.dataset.grade, 10) || (this.group ? 20 : 14);
      this.media = el.closest('.speaker__media') || el.parentElement;
      this.photo = this.media.querySelector('.speaker__photo');
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d');
      el.appendChild(this.canvas);
      this.blocks = [];
      this.phase = 'wait'; // wait → intro → idle | com foto: intro → recolor → explode → done
      this.onScreen = false;
      this.pointer = null; // última posição do mouse (tratada uma vez por quadro)
      this.hover = null;
      this.ripple = null;
      this.colors = null;
      this.prevRect = null;
      this.tilt = { x: 0, y: 0 };
      this.ready = this.prepare();

      watch(this.media, (vis) => {
        this.onScreen = vis;
        if (!vis && this.phase !== 'wait') this.fastForward();
      });
      const begin = () => this.ready.then(() => this.start());
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) return;
          io.disconnect();
          begin();
        }, { threshold: 0.35 });
        io.observe(this.media);
      } else {
        begin();
      }
      if (voxelResize) voxelResize.observe(el);
      this.bindPointer();
    }

    async prepare() {
      let cells = null;
      if (/[/.]/.test(this.shape)) {
        // silhueta real: PNG com fundo transparente (só o formato é usado)
        try {
          const sample = sampleImage(await loadImage(this.shape), this.n);
          cells = sample.cells.filter((x) => x.alpha >= 0.45);
        } catch (e) { cells = null; }
      }
      if (this.photo) {
        try {
          const sample = sampleImage(await imageReady(this.photo), this.n);
          this.colors = sample.cells;
          if (!cells) cells = sample.transparent ? sample.cells.filter((x) => x.alpha >= 0.45) : sample.cells;
        } catch (e) { this.colors = null; } // sem cores (ex.: aberto via file://): revela sem a etapa de cor
      }
      if (!cells || !cells.length) cells = this.presetCells();
      this.build(cells);
    }

    presetCells() {
      const out = [];
      for (let r = 0; r < this.n; r++) {
        for (let c = 0; c < this.n; c++) {
          const u = (c + 0.5) / this.n;
          const v = (r + 0.5) / this.n;
          const z = this.group ? groupDepth(u, v) : bust(u, v, this.shape);
          if (z >= 0) out.push({ r, c, z0: z });
        }
      }
      return out;
    }

    build(cells) {
      // Ordem de desenho que dispensa ordenar por profundidade: de baixo para cima, da esquerda para a direita
      const list = cells.map((m) => ({ r: m.r, c: m.c, z0: m.z0 || 0 }));
      list.sort((a, b) => b.r - a.r || a.c - b.c);
      this.maxZ0 = list.reduce((mx, m) => Math.max(mx, m.z0), 0);
      // Paleta do card: os tons da cor de destaque e, se houver foto, as cores dela
      this.palette = VOXEL_SHADES.map((k) => tint(this.base, k));
      const photoIndex = new Map();
      this.blocks = list.map((m, i) => {
        const h = hashInt(m.r * 977 + m.c * 131 + 7);
        const cell = this.colors && this.colors[m.r * this.n + m.c];
        let pi = -1;
        if (cell && cell.rgb) {
          const key = cell.rgb.join(',');
          if (!photoIndex.has(key)) {
            photoIndex.set(key, this.palette.length);
            this.palette.push(cell.rgb);
          }
          pi = photoIndex.get(key);
        }
        return {
          r: m.r, c: m.c, z0: m.z0, zr: 0, zh: 0, zx: 0, y: 0, alpha: 0, k: 0,
          si: h % VOXEL_SHADES.length, pi,
          delay: (this.n - 1 - m.r) * (900 / this.n) + (h % 160),
          edelay: hashInt(i + 99) % 400
        };
      });
      this.built = true;
      this.el.classList.add('is-built');
      this.resize();
    }

    resize() {
      if (!this.built || this.phase === 'done') return;
      const w = this.el.clientWidth;
      const h = this.el.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const W = Math.round(w * dpr);
      const H = Math.round(h * dpr);
      if (this.canvas.width !== W || this.canvas.height !== H) {
        this.canvas.width = W;
        this.canvas.height = H;
      }
      const s = Math.max(3, Math.floor(Math.min(W, H) / this.n));
      if (s !== this.s || !this.atlas) {
        this.s = s;
        this.d = Math.max(2, Math.round(s * 0.5));
        this.g = Math.max(1, Math.round(s * 0.08));
        this.atlas = voxelAtlas(this.palette, s, this.d, this.g);
      }
      this.ox = Math.floor((W - this.s * this.n) / 2);
      this.oy = H - this.s * this.n; // grade encostada embaixo
      for (const b of this.blocks) b.fall = -(this.oy + b.r * this.s + this.s * 3);
      if (this.phase !== 'wait') this.draw(true);
    }

    start() {
      if (this.phase !== 'wait' || !this.built) return;
      if (reduced()) {
        if (this.photo) { this.finish(); return; }
        for (const b of this.blocks) { b.alpha = 1; b.y = 0; }
        this.phase = 'idle';
        this.draw(true);
        return;
      }
      this.phase = 'intro';
      this.t0 = performance.now();
      voxelWake(this);
    }

    next(now) {
      this.t0 = now;
      if (this.phase === 'intro') this.phase = this.photo ? (this.colors ? 'recolor' : 'explode') : 'idle';
      else if (this.phase === 'recolor') this.phase = 'explode';
      if (this.phase === 'explode') this.photo.classList.add('is-shown');
    }

    // Saiu da tela no meio de uma animação: pula para o estado final, sem gastar quadros
    fastForward() {
      if (this.phase === 'done' || !this.built) return;
      if (this.photo) { this.finish(); return; }
      this.phase = 'idle';
      this.ripple = null;
      this.hover = null;
      this.pointer = null;
      this.setTilt(0, 0);
      for (const b of this.blocks) { b.alpha = 1; b.y = 0; b.zr = 0; b.zh = 0; }
      this.draw(true);
    }

    finish() {
      this.phase = 'done';
      if (this.photo) this.photo.classList.add('is-shown');
      this.el.classList.add('is-done');
      this.blocks = [];
      this.atlas = null;
      this.canvas.width = this.canvas.height = 0; // libera a memória do canvas
      if (voxelResize) voxelResize.unobserve(this.el);
    }

    canRipple() {
      return this.phase === 'idle' && this.onScreen && !this.ripple && !this.pointer;
    }

    startRipple(x, y) {
      if (this.phase !== 'idle' || reduced() || !this.blocks.length) return;
      let max = 0;
      for (const b of this.blocks) max = Math.max(max, Math.hypot(b.c - x, b.r - y));
      this.ripple = { x, y, max, t0: performance.now() };
      voxelWake(this);
    }

    randomRipple() {
      const b = pick(this.blocks);
      if (b) this.startRipple(b.c, b.r);
    }

    // Converte uma posição da tela para a grade de blocos (usa a caixa do card, que não inclina)
    gridPoint(clientX, clientY) {
      const rect = this.media.getBoundingClientRect();
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      return {
        x: (nx * this.canvas.width - this.ox) / this.s - 0.5,
        y: (ny * this.canvas.height - this.oy) / this.s - 0.5,
        nx, ny
      };
    }

    setTilt(x, y) {
      if (Math.abs(x - this.tilt.x) < 0.1 && Math.abs(y - this.tilt.y) < 0.1) return;
      this.tilt = { x, y };
      if (x || y) {
        this.el.style.setProperty('--tx', x.toFixed(1) + 'deg');
        this.el.style.setProperty('--ty', y.toFixed(1) + 'deg');
      } else {
        this.el.style.removeProperty('--tx');
        this.el.style.removeProperty('--ty');
      }
    }

    bindPointer() {
      if (finePointer) {
        this.media.addEventListener('pointermove', (e) => {
          if (this.phase !== 'idle' || reduced()) return;
          this.pointer = { x: e.clientX, y: e.clientY };
          voxelWake(this);
        }, { passive: true });
        this.media.addEventListener('pointerleave', () => {
          this.pointer = null;
          this.hover = null;
          this.setTilt(0, 0);
          voxelWake(this);
        });
      }
      this.media.addEventListener('pointerdown', (e) => {
        if (this.phase !== 'idle') return;
        const p = this.gridPoint(e.clientX, e.clientY);
        this.startRipple(p.x, p.y);
      });
    }

    step(now) {
      if (!this.built || this.phase === 'done' || this.phase === 'wait') return false;
      if (!this.onScreen) { this.fastForward(); return false; }
      let busy = false;
      const t = now - this.t0;

      if (this.phase === 'intro') {
        // os blocos caem e montam a silhueta, de baixo para cima
        let done = true;
        for (const b of this.blocks) {
          const p = clamp01((t - b.delay) / 520);
          if (p < 1) done = false;
          b.y = (1 - easeOutBack(p)) * b.fall;
          b.alpha = clamp01(p * 2.5);
        }
        if (done) this.next(now);
        this.draw(true);
        return true;
      }
      if (this.phase === 'recolor') {
        // os blocos ganham as cores da foto, de cima para baixo
        let done = true;
        for (const b of this.blocks) {
          b.k = b.pi >= 0 ? clamp01((t - b.r * (520 / this.n)) / 260) : 1;
          if (b.k < 1) done = false;
        }
        if (done && t > 1100) this.next(now); // segura um instante o "retrato em blocos"
        this.draw(true);
        return true;
      }
      if (this.phase === 'explode') {
        // os blocos saltam para frente e somem enquanto a foto aparece
        let done = true;
        for (const b of this.blocks) {
          const p = clamp01((t - b.edelay) / 650);
          if (p < 1) done = false;
          b.zx = p * p * p * 3.2;
          b.alpha = 1 - p;
        }
        if (done) { this.finish(); return false; }
        this.draw(true);
        return true;
      }

      // Repouso: só a onda e o mouse mexem nos blocos
      if (this.pointer) {
        const p = this.gridPoint(this.pointer.x, this.pointer.y);
        this.hover = p;
        this.setTilt((0.5 - p.ny) * 10, (p.nx - 0.5) * 14); // inclinação 3D: só transform, a placa de vídeo resolve
      }

      if (this.ripple) {
        // onda: os blocos saltam quando ela passa
        const R = this.ripple;
        const front = ((now - R.t0) / 1000) * 15;
        const fade = 1 - clamp01((front - R.max) / 6);
        for (const b of this.blocks) {
          const x = Math.hypot(b.c - R.x, b.r - R.y) - front;
          b.zr = x > -6 && x < 6 ? 1.15 * Math.exp(-(x * x) / 3.2) * fade : 0;
        }
        if (fade <= 0) {
          this.ripple = null;
          for (const b of this.blocks) b.zr = 0;
        } else {
          busy = true;
        }
      }

      // mouse por cima: os blocos perto do cursor saltam para frente
      const H = this.hover;
      for (const b of this.blocks) {
        let target = 0;
        if (H) {
          const dx = b.c - H.x;
          const dy = b.r - H.y;
          if (dx > -3.4 && dx < 3.4 && dy > -3.4 && dy < 3.4) {
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 3.4) target = 1.5 * (1 - dist / 3.4) ** 2;
          }
        }
        const diff = target - b.zh;
        if (diff > 0.004 || diff < -0.004) { b.zh += diff * 0.22; busy = true; } else { b.zh = target; }
      }

      this.draw(false);
      return busy;
    }

    blit(b, z) {
      const { ctx, s, d, atlas } = this;
      const sz = atlas.size;
      const x = Math.round(this.ox + b.c * s - z * d); // para frente = desce e vai para a esquerda
      const y = Math.round(this.oy + b.r * s + z * d + b.y) - d;
      if (b.k < 1) {
        ctx.globalAlpha = b.alpha;
        ctx.drawImage(atlas.canvas, (b.si % atlas.cols) * sz, Math.floor(b.si / atlas.cols) * sz, sz, sz, x, y, sz, sz);
      }
      if (b.k > 0 && b.pi >= 0) {
        ctx.globalAlpha = b.alpha * b.k;
        ctx.drawImage(atlas.canvas, (b.pi % atlas.cols) * sz, Math.floor(b.pi / atlas.cols) * sz, sz, sz, x, y, sz, sz);
      }
    }

    // full: redesenha tudo. Senão, só a região onde há blocos fora do lugar (mais a do quadro anterior).
    draw(full) {
      const { ctx, s, d } = this;
      if (!s || !this.atlas) return;
      let clip = null;
      if (!full) {
        let r0 = Infinity;
        let r1 = -Infinity;
        let c0 = Infinity;
        let c1 = -Infinity;
        for (const b of this.blocks) {
          if (b.zr + b.zh > 0.002) {
            if (b.r < r0) r0 = b.r;
            if (b.r > r1) r1 = b.r;
            if (b.c < c0) c0 = b.c;
            if (b.c > c1) c1 = b.c;
          }
        }
        const zMax = this.maxZ0 + VOXEL_MAX_POP + 0.3; // maior deslocamento possível de um bloco
        const rect = r0 === Infinity ? null : {
          x0: this.ox + c0 * s - zMax * d - 2,
          y0: this.oy + r0 * s - d - 2,
          x1: this.ox + (c1 + 1) * s + d + 2,
          y1: this.oy + (r1 + 1) * s + zMax * d + 2
        };
        clip = unionRect(rect, this.prevRect);
        this.prevRect = rect;
        if (!clip) return;
      } else {
        this.prevRect = null;
      }
      const sz = this.atlas.size;
      ctx.save();
      if (clip) {
        ctx.beginPath();
        ctx.rect(clip.x0, clip.y0, clip.x1 - clip.x0, clip.y1 - clip.y0);
        ctx.clip();
        ctx.clearRect(clip.x0, clip.y0, clip.x1 - clip.x0, clip.y1 - clip.y0);
      } else {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      for (const b of this.blocks) {
        if (b.alpha <= 0.01) continue;
        const z = b.z0 + b.zr + b.zh + b.zx;
        if (clip) {
          const x = this.ox + b.c * s - z * d;
          const y = this.oy + b.r * s + z * d - d;
          if (x > clip.x1 || x + sz < clip.x0 || y > clip.y1 || y + sz < clip.y0) continue; // fora da região
        }
        this.blit(b, z);
      }
      ctx.restore();
    }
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

  /* ---------- Convidados: silhuetas em blocos e nomes que se embaralham ---------- */
  function initSpeakers() {
    const list = document.querySelector('.speakers');
    if (!list) return;
    const voxels = [...list.querySelectorAll('[data-voxel]')].map((el) => new Voxel(el));
    // De tempos em tempos, uma onda passa pelos blocos de um card visível
    visibleInterval(list, () => {
      const free = voxels.filter((v) => v.canRipple());
      if (free.length) pick(free).randomRipple();
    }, 4500);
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
