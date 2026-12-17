/* 京站威秀 第10廳 座位視角模擬
 * 座標系（公尺）：x 左右（0 = 中區中線，往右為正），y 高度（0 = A 排地板），
 * z 深度（0 = 銀幕平面，往觀眾席為正）。相機朝 -z 看向銀幕。
 */
(function () {
  'use strict';

  const DEFAULTS = window.HALL_DEFAULTS;
  const LAYOUT = window.HALL_LAYOUT;
  const STORAGE_KEY = 'vieshow-hall10-params';
  const DEG = 180 / Math.PI;

  // ---------- 參數 ----------
  const PARAM_DEFS = [
    { key: 'screenWidth', label: '銀幕寬', hint: '推估 11–14 m', min: 8, max: 18, step: 0.1, unit: 'm' },
    { key: 'aspect', label: '銀幕比例', hint: '未確認', type: 'select', options: [[2.39, '2.39:1（寬銀幕）'], [1.85, '1.85:1（遮幕）'], [1.9, '1.90:1（數位）']] },
    { key: 'screenBottom', label: '銀幕下緣離地', hint: '推估 0.9–1.5 m', min: 0.3, max: 3, step: 0.05, unit: 'm' },
    { key: 'firstRowDist', label: '第一排到銀幕', hint: '推估 6–8 m', min: 3, max: 14, step: 0.1, unit: 'm' },
    { key: 'rowPitch', label: '排距', hint: 'PTT：120 cm', min: 0.85, max: 1.6, step: 0.01, unit: 'm' },
    { key: 'rake', label: '每排升高', hint: '推估 25–45 cm', min: 0, max: 0.6, step: 0.01, unit: 'm' },
    { key: 'seatWidth', label: '座位寬（中心距）', hint: '推估 52–58 cm', min: 0.45, max: 0.8, step: 0.01, unit: 'm' },
    { key: 'aisleWidth', label: '區塊間走道', hint: '推估，法規 ≥ 0.8 m', min: 0.6, max: 2, step: 0.05, unit: 'm' },
    { key: 'wallAisle', label: '靠牆走道', hint: '推估，法規 ≥ 0.6 m', min: 0.4, max: 2, step: 0.05, unit: 'm' },
    { key: 'eyeHeight', label: '坐姿眼高', hint: '一般 1.10–1.20 m', min: 0.9, max: 1.4, step: 0.01, unit: 'm' },
    { key: 'cameraFov', label: '模擬畫面視野', hint: '垂直視野角度', min: 30, max: 100, step: 1, unit: '°' },
  ];

  function loadParams() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved) return Object.assign({}, DEFAULTS, saved);
    } catch (e) { /* ignore */ }
    return Object.assign({}, DEFAULTS);
  }
  function saveParams() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(P)); } catch (e) { /* ignore */ }
  }

  let P = loadParams();

  // ---------- 幾何計算 ----------
  function seatExists(block, row) {
    if (block.skipRows.includes(row)) return () => false;
    const list = block.rows[row];
    return (col) => !list || list.includes(col);
  }

  function computeGeometry(p) {
    const sw = p.seatWidth;
    const centerCols = LAYOUT.blocks[1].cols;
    const centerLeft = -centerCols / 2 * sw;
    const blockLeftEdges = [
      centerLeft - p.aisleWidth - LAYOUT.blocks[0].cols * sw,
      centerLeft,
      -centerLeft + p.aisleWidth,
    ];
    const wallL = blockLeftEdges[0] - p.wallAisle;
    const wallR = blockLeftEdges[2] + LAYOUT.blocks[2].cols * sw + p.wallAisle;

    const seats = [];
    LAYOUT.rows.forEach((row, ri) => {
      const zBack = p.firstRowDist + ri * p.rowPitch;
      const floorY = ri * p.rake;
      LAYOUT.blocks.forEach((block, bi) => {
        const exists = seatExists(block, row);
        for (let c = 1; c <= block.cols; c++) {
          if (!exists(c)) continue;
          seats.push({
            id: `${row}-${bi}-${c}`,
            row, ri, bi, col: c,
            label: `${row} 排 ${block.name} 第 ${c} 席`,
            x: blockLeftEdges[bi] + (c - 0.5) * sw,
            zBack, floorY,
          });
        }
      });
    });

    const screenH = p.screenWidth / p.aspect;
    const nRows = LAYOUT.rows.length;
    const lastFloor = (nRows - 1) * p.rake;
    const zLast = p.firstRowDist + (nRows - 1) * p.rowPitch;
    return {
      seats, wallL, wallR, screenH,
      screenTop: p.screenBottom + screenH,
      screenCenterY: p.screenBottom + screenH / 2,
      zRear: zLast + 1.4,
      lastFloor,
      ceiling: Math.max(p.screenBottom + screenH + 1.2, lastFloor + 3.4),
    };
  }

  function eyeOf(seat, p) {
    return {
      x: seat.x,
      y: seat.floorY + p.eyeHeight,
      z: seat.zBack - (p.eyeForward || 0.35),
    };
  }

  function seatStats(seat, p, g) {
    const e = eyeOf(seat, p);
    const W = p.screenWidth;
    const hAngle = (Math.atan((W / 2 - e.x) / e.z) + Math.atan((W / 2 + e.x) / e.z)) * DEG;
    const vAngle = (Math.atan((g.screenTop - e.y) / e.z) - Math.atan((p.screenBottom - e.y) / e.z)) * DEG;
    const lookUp = Math.atan((g.screenCenterY - e.y) / e.z) * DEG;
    const offAxis = Math.atan(Math.abs(e.x) / e.z) * DEG;
    const dist = Math.hypot(e.x, e.y - g.screenCenterY, e.z);
    let cValue = null;
    if (seat.ri > 0) {
      const fy = (seat.ri - 1) * p.rake + p.eyeHeight;
      const fz = seat.zBack - p.rowPitch - (p.eyeForward || 0.35);
      const lineY = p.screenBottom + (e.y - p.screenBottom) * (fz / e.z);
      cValue = lineY - fy;
    }
    return { e, hAngle, vAngle, lookUp, offAxis, dist, cValue, ratio: e.z / W };
  }

  function rateAngle(a) {
    if (a < 30) return { text: '偏小', color: '#8aa0b8' };
    if (a < 36) return { text: '適中', color: '#6cc08b' };
    if (a < 45) return { text: 'THX 推薦', color: '#2e9e5b' };
    if (a < 60) return { text: '沉浸', color: '#e3a33b' };
    return { text: '過近', color: '#d9534f' };
  }
  function rateC(c) {
    if (c === null) return { text: '前方無人', color: '#6cc08b' };
    if (c >= 0.12) return { text: '不被擋', color: '#6cc08b' };
    if (c >= 0.06) return { text: '略有遮擋', color: '#e3a33b' };
    return { text: '會被前排擋', color: '#d9534f' };
  }

  // ---------- Three.js 場景 ----------
  const wrap = document.getElementById('canvas-wrap');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  wrap.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050608);
  const camera = new THREE.PerspectiveCamera(P.cameraFov, 1, 0.03, 200);

  let hallGroup = null;
  let audienceGroup = null;
  let seatMeshes = new Map();
  let screenMaterial = null;
  let customImage = null;
  let G = null;

  const MAT = {
    floor: new THREE.MeshLambertMaterial({ color: 0x2a1d22 }),
    riser: new THREE.MeshLambertMaterial({ color: 0x1c1418 }),
    wall: new THREE.MeshLambertMaterial({ color: 0x1b1e26 }),
    wallPanel: new THREE.MeshLambertMaterial({ color: 0x23262f }),
    ceiling: new THREE.MeshLambertMaterial({ color: 0x0c0d10 }),
    masking: new THREE.MeshBasicMaterial({ color: 0x020202 }),
    seat: new THREE.MeshLambertMaterial({ color: 0x8c1e26 }),
    seatSel: new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x553f00 }),
    arm: new THREE.MeshLambertMaterial({ color: 0x1a1a1d }),
    head: new THREE.MeshLambertMaterial({ color: 0x15120f }),
    body: new THREE.MeshLambertMaterial({ color: 0x1e2028 }),
    stepLight: new THREE.MeshBasicMaterial({ color: 0x4a6f9a }),
    exit: new THREE.MeshBasicMaterial({ color: 0x2bd46b }),
  };

  function box(w, h, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }

  function makeDefaultScreenTexture(p, g) {
    const cw = 2048;
    const ch = Math.round(cw / p.aspect);
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    // 天空
    const sky = ctx.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#2b3f63');
    sky.addColorStop(0.55, '#d88a4a');
    sky.addColorStop(1, '#f2c27b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, cw, ch);
    // 太陽
    ctx.fillStyle = 'rgba(255,236,190,0.9)';
    ctx.beginPath(); ctx.arc(cw * 0.68, ch * 0.42, ch * 0.08, 0, Math.PI * 2); ctx.fill();
    // 沙丘
    const dunes = [['#b8693a', 0.62, 0.05], ['#9a5230', 0.72, 0.07], ['#7a3d24', 0.84, 0.06]];
    dunes.forEach(([col, base, amp], i) => {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, ch);
      for (let x = 0; x <= cw; x += 16) {
        const y = ch * (base + amp * Math.sin(x / cw * Math.PI * (2 + i) + i * 1.7));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(cw, ch); ctx.closePath(); ctx.fill();
    });
    // 1 公尺格線
    const pxPerM = cw / p.screenWidth;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
    for (let m = 0; m <= p.screenWidth; m += 1) {
      const x = cw / 2 + (m - Math.floor(p.screenWidth / 2)) * pxPerM;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke();
    }
    for (let m = 0; m * pxPerM <= ch; m += 1) {
      const y = ch - m * pxPerM;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke();
    }
    // 中心十字
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cw / 2 - 60, ch / 2); ctx.lineTo(cw / 2 + 60, ch / 2);
    ctx.moveTo(cw / 2, ch / 2 - 60); ctx.lineTo(cw / 2, ch / 2 + 60);
    ctx.stroke();
    // 字幕區示意
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(ch * 0.055)}px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8;
    ctx.fillText('字幕大約會出現在這個位置', cw / 2, ch * 0.92);
    ctx.font = `${Math.round(ch * 0.04)}px sans-serif`;
    ctx.fillText(`第10廳銀幕（推估）${p.screenWidth.toFixed(1)} × ${g.screenH.toFixed(2)} m · 格線間距 1 m`, cw / 2, ch * 0.1);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  function makeImageTexture(img, p) {
    // 以「填滿」方式把圖片裁切成銀幕比例
    const cw = 2048, ch = Math.round(cw / p.aspect);
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    const s = Math.max(cw / img.width, ch / img.height);
    const w = img.width * s, h = img.height * s;
    ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  function disposeGroup(group) {
    if (!group) return;
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    scene.remove(group);
  }

  function buildScene() {
    disposeGroup(hallGroup);
    disposeGroup(audienceGroup);
    if (screenMaterial) { if (screenMaterial.map) screenMaterial.map.dispose(); screenMaterial.dispose(); }
    seatMeshes = new Map();
    G = computeGeometry(P);
    const p = P, g = G;
    hallGroup = new THREE.Group();
    audienceGroup = new THREE.Group();

    const hallW = g.wallR - g.wallL;
    const hallCx = (g.wallL + g.wallR) / 2;
    const zFront = -0.4;
    const depth = g.zRear - zFront;
    const nRows = LAYOUT.rows.length;

    // 地板：銀幕前到 A 排
    const zA = p.firstRowDist;
    const frontFloorDepth = zA - p.rowPitch - zFront;
    hallGroup.add(box(hallW, 0.02, frontFloorDepth, MAT.floor, hallCx, -0.01, zFront + frontFloorDepth / 2));
    // 每排階梯平台
    for (let ri = 0; ri < nRows; ri++) {
      const top = ri * p.rake;
      const zEnd = zA + ri * p.rowPitch;
      const d = ri === nRows - 1 ? p.rowPitch + (g.zRear - zEnd) : p.rowPitch;
      const h = top + 0.02;
      hallGroup.add(box(hallW, h, d, MAT.floor, hallCx, top - h / 2, zEnd - p.rowPitch + d / 2));
      if (ri > 0 && p.rake > 0) {
        // 立面
        hallGroup.add(box(hallW, p.rake, 0.01, MAT.riser, hallCx, top - p.rake / 2, zEnd - p.rowPitch));
        // 走道階梯燈
        const aisleXs = [
          g.wallL + p.wallAisle / 2,
          -LAYOUT.blocks[1].cols / 2 * p.seatWidth - p.aisleWidth / 2,
          LAYOUT.blocks[1].cols / 2 * p.seatWidth + p.aisleWidth / 2,
          g.wallR - p.wallAisle / 2,
        ];
        aisleXs.forEach((ax) => {
          hallGroup.add(box(0.3, 0.02, 0.02, MAT.stepLight, ax, top - 0.03, zEnd - p.rowPitch + 0.012));
        });
      }
    }

    // 牆面與天花板
    const ceil = g.ceiling;
    // 俯瞰模式時隱藏的部分（天花板、側牆、後牆），方便看到內部
    const cut = (m) => { m.userData.cutaway = true; return m; };
    hallGroup.add(cut(box(0.2, ceil + 1, depth, MAT.wall, g.wallL - 0.1, ceil / 2 - 0.5, zFront + depth / 2)));
    hallGroup.add(cut(box(0.2, ceil + 1, depth, MAT.wall, g.wallR + 0.1, ceil / 2 - 0.5, zFront + depth / 2)));
    hallGroup.add(cut(box(hallW + 0.4, 0.2, depth, MAT.ceiling, hallCx, ceil + 0.1, zFront + depth / 2)));
    hallGroup.add(box(hallW + 0.4, ceil + 1, 0.2, MAT.wall, hallCx, ceil / 2 - 0.5, zFront - 0.1));
    hallGroup.add(cut(box(hallW + 0.4, ceil + 1, 0.2, MAT.wall, hallCx, ceil / 2 - 0.5, g.zRear + 0.1)));
    // 側牆吸音板
    for (let z = 1; z < g.zRear - 1; z += 2.4) {
      const ph = ceil - 1.6;
      hallGroup.add(cut(box(0.05, ph, 2.2, MAT.wallPanel, g.wallL + 0.03, 1.0 + ph / 2 + (z / g.zRear) * g.lastFloor * 0.6, z + 1.1)));
      hallGroup.add(cut(box(0.05, ph, 2.2, MAT.wallPanel, g.wallR - 0.03, 1.0 + ph / 2 + (z / g.zRear) * g.lastFloor * 0.6, z + 1.1)));
    }
    // 出口燈
    hallGroup.add(box(0.5, 0.18, 0.03, MAT.exit, g.wallL + 0.6, 2.4, zFront + 0.02));
    // 放映窗
    hallGroup.add(cut(box(0.5, 0.35, 0.05, new THREE.MeshBasicMaterial({ color: 0x9fb6ff }), 0, Math.min(ceil - 0.6, g.lastFloor + 2.6), g.zRear - 0.02)));

    // 銀幕與黑邊
    const sw = p.screenWidth, sh = g.screenH;
    const border = 0.3 + 0.05 * sw;
    hallGroup.add(box(sw + border * 2, sh + 0.8, 0.02, MAT.masking, 0, g.screenCenterY, -0.02));
    const tex = customImage ? makeImageTexture(customImage, p) : makeDefaultScreenTexture(p, g);
    screenMaterial = new THREE.MeshBasicMaterial({ map: tex });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), screenMaterial);
    screen.position.set(0, g.screenCenterY, 0);
    hallGroup.add(screen);

    // 座椅
    const cushionGeo = new THREE.BoxGeometry(p.seatWidth * 0.86, 0.14, 0.5);
    const backGeo = new THREE.BoxGeometry(p.seatWidth * 0.86, 0.68, 0.1);
    const armGeo = new THREE.BoxGeometry(0.06, 0.08, 0.5);
    const headGeo = new THREE.SphereGeometry(0.1, 16, 12);
    const bodyGeo = new THREE.BoxGeometry(0.42, 0.5, 0.24);
    const eyeF = p.eyeForward || 0.35;
    g.seats.forEach((s) => {
      const grp = new THREE.Group();
      grp.position.set(s.x, s.floorY, s.zBack);
      const cushion = new THREE.Mesh(cushionGeo, MAT.seat);
      cushion.position.set(0, 0.44, -0.33);
      const back = new THREE.Mesh(backGeo, MAT.seat);
      back.position.set(0, 0.72, -0.06);
      back.rotation.x = -0.12;
      const armL = new THREE.Mesh(armGeo, MAT.arm);
      armL.position.set(-p.seatWidth / 2, 0.64, -0.3);
      grp.add(cushion, back, armL);
      hallGroup.add(grp);
      seatMeshes.set(s.id, { cushion, back });

      const head = new THREE.Mesh(headGeo, MAT.head);
      head.position.set(s.x, s.floorY + p.eyeHeight + 0.04, s.zBack - eyeF + 0.09);
      const body = new THREE.Mesh(bodyGeo, MAT.body);
      body.position.set(s.x, s.floorY + p.eyeHeight - 0.4, s.zBack - eyeF + 0.12);
      head.userData.seatId = s.id; body.userData.seatId = s.id;
      audienceGroup.add(head, body);
    });

    // 燈光
    const amb = new THREE.AmbientLight(0xffffff, 0.14);
    const hemi = new THREE.HemisphereLight(0x8899bb, 0x221111, 0.15);
    const screenLight = new THREE.PointLight(0xffd7a8, 1.3, depth * 1.6, 1.2);
    screenLight.position.set(0, g.screenCenterY, 1.5);
    hallGroup.add(amb, hemi, screenLight);

    scene.add(hallGroup);
    scene.add(audienceGroup);
    applySelectionToScene();
  }

  // ---------- 座位圖 ----------
  const seatmapEl = document.getElementById('seatmap');
  const seatButtons = new Map();
  let selectedId = 'H-1-7';

  function buildSeatMap() {
    seatmapEl.innerHTML = '';
    seatButtons.clear();
    LAYOUT.rows.forEach((row) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'seat-row';
      LAYOUT.blocks.forEach((block, bi) => {
        const blockEl = document.createElement('div');
        blockEl.className = 'seat-block';
        const exists = seatExists(block, row);
        for (let c = 1; c <= block.cols; c++) {
          const btn = document.createElement('button');
          btn.className = 'seat';
          if (exists(c)) {
            const id = `${row}-${bi}-${c}`;
            btn.textContent = row;
            btn.title = `${row} 排 ${block.name} 第 ${c} 席`;
            btn.addEventListener('click', () => selectSeat(id));
            seatButtons.set(id, btn);
          } else {
            btn.classList.add('empty');
            btn.tabIndex = -1;
          }
          blockEl.appendChild(btn);
        }
        rowEl.appendChild(blockEl);
      });
      seatmapEl.appendChild(rowEl);
    });
  }

  const chkHeat = document.getElementById('chk-heat');
  function refreshSeatMapColors() {
    const heat = chkHeat.checked;
    document.getElementById('heat-legend').classList.toggle('hidden', !heat);
    G.seats.forEach((s) => {
      const btn = seatButtons.get(s.id);
      if (!btn) return;
      btn.classList.toggle('selected', s.id === selectedId);
      if (heat) {
        const st = seatStats(s, P, G);
        btn.style.background = rateAngle(st.hAngle).color;
        btn.title = `${s.label}｜水平視角 ${st.hAngle.toFixed(1)}°`;
      } else {
        btn.style.background = '';
        btn.title = s.label;
      }
    });
  }

  // ---------- 選位與統計 ----------
  function currentSeat() {
    return G.seats.find((s) => s.id === selectedId) || G.seats[0];
  }

  function applySelectionToScene() {
    seatMeshes.forEach((m, id) => {
      const mat = id === selectedId ? MAT.seatSel : MAT.seat;
      m.cushion.material = mat; m.back.material = mat;
    });
    const showAud = document.getElementById('chk-audience').checked;
    audienceGroup.visible = showAud;
    audienceGroup.children.forEach((o) => { o.visible = o.userData.seatId !== selectedId; });
    hallGroup.children.forEach((o) => { if (o.userData.cutaway) o.visible = !overview; });
  }

  function renderStats() {
    const s = currentSeat();
    const st = seatStats(s, P, G);
    const ra = rateAngle(st.hAngle);
    const rc = rateC(st.cValue);
    const tag = (r) => `<span class="tag" style="background:${r.color}">${r.text}</span>`;
    const rows = [
      ['座位', s.label],
      ['到銀幕水平距離', `${st.e.z.toFixed(2)} m`],
      ['到銀幕中心直線距離', `${st.dist.toFixed(2)} m`],
      ['距離 ÷ 銀幕寬', `${st.ratio.toFixed(2)} 倍`],
      ['銀幕水平視角', `${st.hAngle.toFixed(1)}° ${tag(ra)}`],
      ['銀幕垂直視角', `${st.vAngle.toFixed(1)}°`],
      ['看銀幕中心的仰角', `${st.lookUp >= 0 ? '仰' : '俯'} ${Math.abs(st.lookUp).toFixed(1)}°`],
      ['偏離中線', `${st.offAxis.toFixed(1)}°（x = ${st.e.x >= 0 ? '+' : ''}${st.e.x.toFixed(2)} m）`],
      ['眼睛高度（離 A 排地板）', `${st.e.y.toFixed(2)} m`],
      ['前排遮擋餘裕 C 值', st.cValue === null ? `— ${tag(rc)}` : `${(st.cValue * 100).toFixed(0)} cm ${tag(rc)}`],
    ];
    document.getElementById('stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    document.getElementById('hud-seat').textContent = s.label;
    document.getElementById('hud-sub').textContent =
      `水平視角 ${st.hAngle.toFixed(1)}°（${ra.text}）· 距銀幕 ${st.e.z.toFixed(1)} m · 仰角 ${st.lookUp.toFixed(1)}°`;
  }

  function selectSeat(id) {
    selectedId = id;
    viewYaw = 0; viewPitch = 0;
    if (overview) setOverview(false);
    applySelectionToScene();
    refreshSeatMapColors();
    renderStats();
  }

  // ---------- 相機控制 ----------
  let viewYaw = 0, viewPitch = 0;            // 座位模式的轉頭偏移（弧度）
  let overview = false;
  let orbit = { theta: 0.45, phi: 0.95, r: 30 };

  function updateCamera() {
    camera.fov = P.cameraFov;
    camera.updateProjectionMatrix();
    if (overview) {
      const cx = (G.wallL + G.wallR) / 2, cz = G.zRear / 2, cy = 2;
      camera.position.set(
        cx + orbit.r * Math.sin(orbit.phi) * Math.sin(orbit.theta),
        cy + orbit.r * Math.cos(orbit.phi),
        cz + orbit.r * Math.sin(orbit.phi) * Math.cos(orbit.theta)
      );
      camera.lookAt(cx, cy, cz);
      return;
    }
    const e = eyeOf(currentSeat(), P);
    camera.position.set(e.x, e.y, e.z);
    const dx = 0 - e.x, dy = G.screenCenterY - e.y, dz = 0 - e.z;
    const baseYaw = Math.atan2(-dx, -dz);
    const basePitch = Math.atan2(dy, Math.hypot(dx, dz));
    camera.rotation.set(basePitch + viewPitch, baseYaw + viewYaw, 0, 'YXZ');
  }

  function setOverview(on) {
    overview = on;
    document.getElementById('btn-overview').classList.toggle('active', on);
    document.getElementById('btn-overview').textContent = on ? '回到座位' : '俯瞰影廳';
    if (audienceGroup) applySelectionToScene();
  }

  let drag = null;
  wrap.addEventListener('pointerdown', (ev) => {
    drag = { x: ev.clientX, y: ev.clientY };
    wrap.classList.add('dragging');
    wrap.setPointerCapture(ev.pointerId);
  });
  wrap.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag = { x: ev.clientX, y: ev.clientY };
    if (overview) {
      orbit.theta -= dx * 0.006;
      orbit.phi = Math.min(Math.PI / 2 - 0.05, Math.max(0.15, orbit.phi - dy * 0.006));
    } else {
      const k = (P.cameraFov / DEG) / wrap.clientHeight;
      viewYaw += dx * k;
      viewPitch = Math.max(-1.2, Math.min(1.2, viewPitch + dy * k));
    }
  });
  const endDrag = () => { drag = null; wrap.classList.remove('dragging'); };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);
  wrap.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    if (overview) {
      orbit.r = Math.max(6, Math.min(60, orbit.r * (1 + Math.sign(ev.deltaY) * 0.08)));
    } else {
      P.cameraFov = Math.max(30, Math.min(100, P.cameraFov + Math.sign(ev.deltaY) * 2));
      syncParamInputs();
      saveParams();
    }
  }, { passive: false });

  document.getElementById('btn-reset-view').addEventListener('click', () => {
    viewYaw = 0; viewPitch = 0; setOverview(false);
  });
  document.getElementById('btn-overview').addEventListener('click', () => setOverview(!overview));
  document.getElementById('chk-audience').addEventListener('change', applySelectionToScene);
  chkHeat.addEventListener('change', refreshSeatMapColors);
  document.getElementById('file-screen').addEventListener('change', (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { customImage = img; buildScene(); URL.revokeObjectURL(url); };
    img.src = url;
  });

  // 方向鍵換座位
  window.addEventListener('keydown', (ev) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    const s = currentSeat();
    let target = null;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      const rowSeats = G.seats.filter((o) => o.ri === s.ri).sort((a, b) => a.x - b.x);
      const i = rowSeats.findIndex((o) => o.id === s.id) + (ev.key === 'ArrowLeft' ? -1 : 1);
      target = rowSeats[i];
    } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      const ri = s.ri + (ev.key === 'ArrowUp' ? -1 : 1);
      const cands = G.seats.filter((o) => o.ri === ri);
      if (cands.length) target = cands.reduce((a, b) => (Math.abs(a.x - s.x) <= Math.abs(b.x - s.x) ? a : b));
    } else {
      return;
    }
    ev.preventDefault();
    if (target) selectSeat(target.id);
  });

  // ---------- 參數面板 ----------
  const paramsEl = document.getElementById('params');
  const paramInputs = {};

  function buildParamPanel() {
    paramsEl.innerHTML = '';
    PARAM_DEFS.forEach((d) => {
      const label = document.createElement('label');
      label.innerHTML = `${d.label}${d.unit ? `（${d.unit}）` : ''}<small>${d.hint}</small>`;
      paramsEl.appendChild(label);
      if (d.type === 'select') {
        const sel = document.createElement('select');
        d.options.forEach(([v, t]) => {
          const o = document.createElement('option');
          o.value = v; o.textContent = t; sel.appendChild(o);
        });
        sel.addEventListener('change', () => setParam(d.key, parseFloat(sel.value)));
        paramsEl.appendChild(sel);
        const spacer = document.createElement('div');
        spacer.style.gridColumn = '1 / 3'; spacer.style.height = '6px';
        paramsEl.appendChild(spacer);
        paramInputs[d.key] = { sel };
      } else {
        const num = document.createElement('input');
        num.type = 'number'; num.min = d.min; num.max = d.max; num.step = d.step;
        const rng = document.createElement('input');
        rng.type = 'range'; rng.min = d.min; rng.max = d.max; rng.step = d.step;
        num.addEventListener('change', () => setParam(d.key, parseFloat(num.value)));
        rng.addEventListener('input', () => setParam(d.key, parseFloat(rng.value)));
        paramsEl.appendChild(num);
        paramsEl.appendChild(rng);
        paramInputs[d.key] = { num, rng };
      }
    });
    syncParamInputs();
  }

  function syncParamInputs() {
    PARAM_DEFS.forEach((d) => {
      const i = paramInputs[d.key];
      if (!i) return;
      if (i.sel) {
        const best = d.options.reduce((a, b) => (Math.abs(b[0] - P[d.key]) < Math.abs(a[0] - P[d.key]) ? b : a));
        i.sel.value = best[0];
      } else {
        i.num.value = P[d.key];
        i.rng.value = P[d.key];
      }
    });
  }

  let rebuildTimer = null;
  function setParam(key, value) {
    if (!isFinite(value)) return;
    P[key] = value;
    saveParams();
    syncParamInputs();
    if (key === 'cameraFov') return;
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => {
      buildScene();
      refreshSeatMapColors();
      renderStats();
    }, 60);
  }

  document.getElementById('btn-defaults').addEventListener('click', () => {
    P = Object.assign({}, DEFAULTS);
    saveParams();
    syncParamInputs();
    buildScene();
    refreshSeatMapColors();
    renderStats();
  });

  // ---------- 啟動 ----------
  function resize() {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(wrap);

  buildSeatMap();
  buildParamPanel();
  buildScene();
  refreshSeatMapColors();
  renderStats();
  resize();

  function loop() {
    updateCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  loop();

  // 方便除錯
  window.hall10 = { get params() { return P; }, get geometry() { return G; }, selectSeat, setOverview };
})();
