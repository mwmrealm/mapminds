/* MapMinds 3D Campus v2 — 2D outside / auto 3D inside campus, ground-level chase camera,
   ground-hugging route ribbon that follows campus walkways (buildings hide it). */
'use strict';

let _c3d = null, _c3dActive = false;
let _want3D = false, _autoSwitched = false, _userOverview = false;
let _c3dModel = null, _c3dModelBox = null;
let _c3dMarkerGroup = null, _c3dRouteGroup = null, _c3dRaycaster = null, _c3dMouse = null;
let _c3dScene, _c3dCamera, _c3dRenderer, _c3dContainer;
let _c3dTarget, _c3dRadius, _c3dTheta, _c3dPhi;
let _c3dMaxDim = 200, _upm = 1;            // _upm = model units per metre (auto-computed)
let _c3dPins = [];
let _skyDome = null;
let _c3dReset = function () {};
let _c3dUpdateCam = function () {};

let _navMode3D = false;                    // true = ground-level chase camera
let _navMarker = null;
let _routePts = [];
let _walk = null, _walkGoal = null, _heading = null, _headingGoal = null;
let _camPosS = null, _camLookS = null, _snapCam = true, _walkInit = false;
let _yawOffset = 0, _zoomMul = 1, _heightMul = 1;
let _lastDest = null, _lastSync = 0, _offRoute = false, _animStarted = false;
const PIN_H = 70;                          // approx pin height in its own units
const CAL3D = { dx: 0, dz: 0 };            // optional manual shift of the model, in metres

/* ---------- helpers ---------- */
function isInsideCampus(lat, lon, marginM) {
  if (typeof CAMPUS === 'undefined' || !CAMPUS.bbox) return false;
  const [s, w, n, e] = CAMPUS.bbox;
  const m = marginM || 0;
  const dLat = m / 110574;
  const dLon = m / (111320 * Math.cos(((s + n) / 2) * Math.PI / 180));
  return lat >= s - dLat && lat <= n + dLat && lon >= w - dLon && lon <= e + dLon;
}

function currentNavPos() {
  if (typeof USER !== 'undefined' && USER) return USER;
  if (typeof START !== 'undefined' && START) return START;
  return null;
}

function c3dToast(msg) { if (typeof toast === 'function') toast(msg); }

function clearGroup(g) {
  while (g && g.children.length) {
    const c = g.children[g.children.length - 1];
    g.remove(c);
    if (c.geometry) c.geometry.dispose();
    if (c.material) c.material.dispose();
  }
}

/* ---------- toggle button ---------- */
function toggleCampus3D() {
  _want3D = !_want3D;
  const btn = document.getElementById('btn3d');

  if (!_want3D) {
    if (_c3dActive) closeCampus3D();
    if (btn) btn.classList.remove('on', 'armed');
    c3dToast('2D map');
    return;
  }

  const pos = currentNavPos();
  if (!pos) { _userOverview = true; openCampus3D(); return; }          // no position yet: just browse
  if (isInsideCampus(pos.lat, pos.lon)) { _userOverview = false; openCampus3D(); }
  else {
    if (btn) btn.classList.add('armed');
    c3dToast('You are outside: staying in 2D. 3D starts when you enter the university.');
  }
}

/* ---------- called every 0.8 s: auto switch 2D <-> 3D ---------- */
function checkEnterCampus3D() {
  if (!_want3D) return;
  const pos = currentNavPos();
  if (!pos) return;
  const inside = isInsideCampus(pos.lat, pos.lon, _c3dActive ? 25 : 0);   // margin avoids flicker at the edge

  if (inside && !_c3dActive) {
    _autoSwitched = true; _userOverview = false;
    openCampus3D();
    c3dToast('Welcome to campus: 3D view on');
  } else if (inside && _c3dActive) {
    const dest = (typeof SELECTED !== 'undefined' && SELECTED) ? SELECTED.id : null;
    if (dest !== _lastDest) { _lastDest = dest; campus3dSyncRoute(); }
    updateWalkerGoal();
    if (_offRoute && performance.now() - _lastSync > 3000) campus3dSyncRoute();
    updateCampus3DNavBanner();
  } else if (!inside && _c3dActive) {
    closeCampus3D();
    c3dToast('Left campus: 2D map');
  }
  const btn = document.getElementById('btn3d');
  if (btn) btn.classList.toggle('armed', _want3D && !_c3dActive);
}

/* ---------- open/close 3D embed ---------- */
function openCampus3D() {
  if (typeof THREE === 'undefined' || typeof THREE.GLTFLoader === 'undefined') {
    alert('3D engine not loaded.');
    return;
  }
  const wrap = document.querySelector('.map-wrap');
  if (!wrap) return;

  const liveMap = document.getElementById('liveMap');
  if (liveMap) liveMap.style.visibility = 'hidden';

  if (!document.getElementById('campus3dEmbed')) {
    const box = document.createElement('div');
    box.id = 'campus3dEmbed';
    box.style.cssText = 'position:absolute;inset:0;z-index:400;background:#0B1626;overflow:hidden;';
    box.innerHTML =
      '<div id="campus3dCanvas" style="width:100%;height:100%;touch-action:none;"></div>' +
      '<div style="position:absolute;top:0;left:0;right:0;height:74px;z-index:465;background:rgba(255,255,255,.94);border-bottom:1px solid rgba(31,58,95,.12);display:flex;align-items:flex-start;padding:14px 18px;color:#1F3A5F;"><div><div style="font-size:16px;font-weight:900;">3D Campus</div><div style="font-size:11px;color:#64748B;margin-top:3px;">Drag to look around · Pinch / scroll to zoom · Tap a pin</div></div><button onclick="closeCampus3DRequested()" aria-label="Close 3D campus" style="margin-left:auto;width:34px;height:34px;border:0;border-radius:50%;background:rgba(47,128,237,.08);color:#2F80ED;font-size:18px;">×</button></div>' +
      '<div id="campus3dLoading" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);color:#fff;font-size:13px;background:rgba(0,0,0,.65);padding:8px 14px;border-radius:10px;pointer-events:none;">Loading 3D campus…</div>' +
      '<div id="campus3dNavBanner" style="position:absolute;top:84px;left:50%;transform:translateX(-50%);z-index:470;min-width:min(320px,calc(100% - 24px));max-width:calc(100% - 24px);display:none;align-items:center;gap:10px;color:#1F3A5F;background:rgba(255,255,255,.94);border-radius:16px;padding:10px 14px;box-shadow:0 8px 24px rgba(0,0,0,.22);font-weight:800;font-size:14px;"></div>' +
      '<div id="campus3dCompass" style="position:absolute;top:92px;right:12px;z-index:470;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.94);box-shadow:0 6px 18px rgba(31,58,95,.24);display:flex;align-items:center;justify-content:center;color:#1F3A5F;font-weight:900;font-size:13px;pointer-events:none;"><div style="text-align:center;"><div id="campus3dCompassArrow" style="color:#E53935;font-size:18px;line-height:16px;">▲</div><div id="campus3dCompassLabel">N</div></div></div>' +
      '<div style="position:absolute;bottom:12px;left:12px;z-index:460;display:flex;gap:6px;">' +
        '<button onclick="campus3dRecenter()" style="padding:8px 12px;border-radius:999px;border:0;background:#2F80ED;color:#fff;font-weight:700;font-size:12px;cursor:pointer;"><i class="fa-solid fa-location-crosshairs"></i> Reposition</button>' +
        '<button onclick="campus3dResetView()" style="padding:8px 12px;border-radius:999px;border:0;background:rgba(255,255,255,.92);color:#1F3A5F;font-weight:700;font-size:12px;cursor:pointer;"><i class="fa-solid fa-school"></i> Campus</button>' +
      '</div>';
    wrap.appendChild(box);
    initCampus3DScene();
  }

  document.getElementById('campus3dEmbed').style.display = 'block';
  _c3dActive = true;
  const btn = document.getElementById('btn3d');
  if (btn) { btn.classList.add('on'); btn.classList.remove('armed'); }

  setTimeout(() => {
    if (_c3d) {
      _c3d.resize();
      campus3dSyncRoute();
      if (!_userOverview) campus3dFollowCurrentPos();
    }
  }, 80);
}

function closeCampus3D() {
  const embed = document.getElementById('campus3dEmbed');
  if (embed) embed.style.display = 'none';
  const liveMap = document.getElementById('liveMap');
  if (liveMap) liveMap.style.visibility = 'visible';
  _c3dActive = false;
  _navMode3D = false;
  const btn = document.getElementById('btn3d');
  if (btn) btn.classList.remove('on');
  if (typeof map !== 'undefined' && map) setTimeout(() => map.invalidateSize(), 50);
}

function closeCampus3DRequested() {
  _want3D = false;
  closeCampus3D();
  const btn = document.getElementById('btn3d');
  if (btn) btn.classList.remove('armed');
}

function campus3dResetView() {          // "Campus" button = overview
  _userOverview = true;
  _c3dReset();
}

/* ---------- coordinates / ground ---------- */
function computeModelScale() {
  if (!_c3dModelBox || typeof CAMPUS === 'undefined' || !CAMPUS.bbox) return;
  const [s, w, n, e] = CAMPUS.bbox;
  const wM = (e - w) * 111320 * Math.cos(((s + n) / 2) * Math.PI / 180);
  const hM = (n - s) * 110574;
  const size = _c3dModelBox.getSize(new THREE.Vector3());
  if (wM > 0 && hM > 0) _upm = ((size.x / wM) + (size.z / hM)) / 2 || 1;
}

function latLonTo3D(lat, lon) {
  if (!_c3dModelBox || typeof CAMPUS === 'undefined' || !CAMPUS.bbox) return null;
  const [s, w, n, e] = CAMPUS.bbox;
  const u = (lon - w) / (e - w);
  const v = (lat - s) / (n - s);
  const size = _c3dModelBox.getSize(new THREE.Vector3());
  const min = _c3dModelBox.min;
  return new THREE.Vector3(
    min.x + u * size.x + CAL3D.dx * _upm,
    0,
    min.z + (1 - v) * size.z + CAL3D.dz * _upm
  );
}

const _down = new THREE.Vector3(0, -1, 0);
function groundY(x, z) {                 // lowest surface under (x,z) = real ground, not rooftops
  const minY = _c3dModelBox ? _c3dModelBox.min.y : 0;
  // The model's lowest Y is the campus ground plane. Raycasting buildings
  // can incorrectly return a roof as the route/pin height.
  return minY + (0.6 * _upm);
}

/* ---------- labels & pins ---------- */
function createTextSprite(text, background) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = background || 'rgba(255,255,255,.96)';
  ctx.strokeStyle = 'rgba(31,58,95,.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(14, 14, 484, 100, 22); else ctx.rect(14, 14, 484, 100);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = (background && background.indexOf('47,128,237') > -1) ? '#fff' : '#1F3A5F';
  const label = String(text || '').trim();
  let fontSize = label.length > 24 ? 34 : label.length > 16 ? 40 : 48;
  ctx.font = `700 ${fontSize}px system-ui, Arial`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 64, 448);

  const texture = new THREE.CanvasTexture(canvas);
  if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(115, 29, 1);
  sprite.renderOrder = 100;
  return sprite;
}

function createCampusMapPin(color, label, selected) {
  const group = new THREE.Group();
  const mat = new THREE.MeshPhongMaterial({ color, shininess: 20 });

  const head = new THREE.Mesh(new THREE.SphereGeometry(selected ? 14 : 10, 18, 12), mat);
  head.scale.set(1, 1.28, 0.72);
  head.position.y = selected ? 54 : 44;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(selected ? 8 : 6, selected ? 12 : 8, 12, 12), mat);
  collar.position.y = selected ? 39 : 32;
  const stem = new THREE.Mesh(new THREE.ConeGeometry(selected ? 10 : 7, selected ? 35 : 28, 12), mat);
  stem.position.y = selected ? 15 : 11;
  stem.rotation.z = Math.PI;
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(selected ? 15 : 11, selected ? 15 : 11, 2, 20),
    new THREE.MeshBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: 0.72, depthWrite: false })
  );
  base.position.y = -1;
  group.add(head, collar, stem, base);

  if (label) {
    const sprite = createTextSprite(label, selected ? 'rgba(47,128,237,.96)' : 'rgba(255,255,255,.96)');
    sprite.position.set(0, selected ? 82 : 68, 0);
    if (selected) sprite.scale.set(150, 38, 1);
    group.add(sprite);
  }
  return group;
}

function applyPinScale() {
  const k = _navMode3D ? (7 * _upm) / PIN_H : (_c3dMaxDim * 0.045) / PIN_H;
  _c3dPins.forEach(pin => {
    const isSel = typeof SELECTED !== 'undefined' && SELECTED && pin.userData.place && SELECTED.id === pin.userData.place.id;
    pin.scale.setScalar(isSel ? k * 1.3 : k);
    pin.visible = !_navMode3D || isSel;
  });
  if (_navMarker) _navMarker.scale.setScalar(_navMode3D ? (5 * _upm) / PIN_H : (_c3dMaxDim * 0.04) / PIN_H);
}

function build3DPins() {
  if (!_c3dMarkerGroup || !_c3dModelBox || typeof PLACES === 'undefined') return;
  clearGroup(_c3dMarkerGroup);
  _c3dPins = [];
  const colorMap = {
    gate: 0x2F80ED, library: 0x7C3AED, food: 0xF59E0B, parking: 0x64748B,
    bus: 0x0EA5E9, sports: 0x10B981, photo: 0xEC4899, medical: 0xEF4444, building: 0x1F3A5F
  };
  PLACES.forEach(p => {
    const pos = latLonTo3D(p.lat, p.lon);
    if (!pos) return;
    const selected = typeof SELECTED !== 'undefined' && SELECTED && SELECTED.id === p.id;
    const name = typeof dl === 'function' ? dl(p) : (p.name || p.nameZh || p.id);
    const pin = createCampusMapPin(colorMap[p.cat] || 0x2F80ED, name, selected);
    pin.position.set(pos.x, groundY(pos.x, pos.z), pos.z);
    pin.userData.place = p;
    pin.traverse(child => { if (child.isMesh || child.isSprite) child.userData.place = p; });
    _c3dMarkerGroup.add(pin);
    _c3dPins.push(pin);
  });
  applyPinScale();
}
/* ---------- walker (you) + ground-level chase camera ---------- */
function updateWalkerGoal() {
  const pos = currentNavPos();
  if (!pos || !_c3dModelBox || !_c3dScene || !_walkGoal) return false;
  if (!isInsideCampus(pos.lat, pos.lon, 25)) return false;
  const p = latLonTo3D(pos.lat, pos.lon);
  if (!p) return false;
  p.y = groundY(p.x, p.z);

  const moved = _walkGoal.distanceTo(p);
  if (!_walkInit) { _walk.copy(p); _walkInit = true; }

  let h = null, nearestD = Infinity, ni = 0;
  if (_routePts.length > 3) {
    for (let i = 0; i < _routePts.length; i++) {
      const d = (_routePts[i].x - p.x) ** 2 + (_routePts[i].z - p.z) ** 2;
      if (d < nearestD) { nearestD = d; ni = i; }
    }
    const a = _routePts[ni], b = _routePts[Math.min(ni + 6, _routePts.length - 1)];
    h = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    _offRoute = Math.sqrt(nearestD) > 14 * _upm;
  } else {
    _offRoute = false;
    if (moved > 0.5 * _upm) h = new THREE.Vector3(p.x - _walkGoal.x, 0, p.z - _walkGoal.z);
  }
  if (h && h.lengthSq() > 1e-8) { h.normalize(); _headingGoal.copy(h); }
  _walkGoal.copy(p);

  if (!_navMarker) {
    _navMarker = createCampusMapPin(0x2F80ED, 'You', false);
    _c3dScene.add(_navMarker);
    _navMarker.position.copy(_walk);
  }
  _navMarker.visible = true;
  return true;
}

function setViewMode(ground, snap) {
  _navMode3D = ground;
  if (!_c3dCamera) return;
  _c3dCamera.fov = ground ? 72 : 45;
  _c3dCamera.near = Math.max(0.01, 0.35 * _upm);
  _c3dCamera.far = Math.max(2000, _c3dMaxDim * 30);
  _c3dCamera.updateProjectionMatrix();
  _c3dScene.fog = ground ? new THREE.Fog(0x9ECDF2, 220 * _upm, 900 * _upm) : null;
  if (snap) _snapCam = true;
  applyPinScale();
}

function updateChaseCamera(dt) {
  const kPos = 1 - Math.exp(-dt * 5), kHead = 1 - Math.exp(-dt * 3);
  _walk.lerp(_walkGoal, kPos);
  _heading.lerp(_headingGoal, kHead);
  if (_heading.lengthSq() < 1e-6) _heading.copy(_headingGoal);
  _heading.normalize();
  if (_navMarker) _navMarker.position.copy(_walk);
  if (!_navMode3D) return;

  const m = _upm, c = Math.cos(_yawOffset), s = Math.sin(_yawOffset);
  const hx = _heading.x * c - _heading.z * s, hz = _heading.x * s + _heading.z * c;
  const back = 0.35 * m * _zoomMul;
  const height = 1.55 * m * _heightMul;
  const camPos = new THREE.Vector3(_walk.x - hx * back, _walk.y + height, _walk.z - hz * back);
  const look = new THREE.Vector3(_walk.x + hx * 26 * m, _walk.y + 1.35 * m, _walk.z + hz * 26 * m);

  if (_snapCam) { _camPosS.copy(camPos); _camLookS.copy(look); _snapCam = false; }
  else { _camPosS.lerp(camPos, kPos); _camLookS.lerp(look, kPos); }
  _c3dCamera.position.copy(_camPosS);
  _c3dCamera.lookAt(_camLookS);
  if (_skyDome) _skyDome.position.copy(_camPosS);
  updateCampus3DCompass();
  applyPinScale();
}

function updateCampus3DCompass() {
  const label = document.getElementById('campus3dCompassLabel');
  const arrow = document.getElementById('campus3dCompassArrow');
  if (!label || !arrow) return;
  let heading = null;
  if (typeof compassHeading !== 'undefined' && compassHeading != null) heading = compassHeading;
  else if (typeof USER !== 'undefined' && USER && USER.heading != null) heading = USER.heading;
  else if (_heading) {
    heading = (Math.atan2(_heading.x, -_heading.z) * 180 / Math.PI + 360) % 360;
  }
  if (heading == null) return;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  label.textContent = dirs[Math.round(((heading % 360) / 45)) % 8];
  arrow.style.transform = `rotate(${heading}deg)`;
}

function campus3dFollowCurrentPos() {       // "Follow Me 3D" = ground-level view
  _userOverview = false; _yawOffset = 0; _zoomMul = 1; _heightMul = 1;
  if (!updateWalkerGoal()) { c3dToast('Waiting for your position inside campus'); return; }
  setViewMode(true, true);
  updateChaseCamera(0.016);
  updateCampus3DNavBanner();
}

function campus3dRecenter() {
  _userOverview = false;
  _yawOffset = 0;
  _zoomMul = 1;
  _heightMul = 1;
  _snapCam = true;
  if (!updateWalkerGoal()) { c3dToast('Waiting for your live position'); return; }
  setViewMode(true, true);
  updateChaseCamera(0.016);
  c3dToast('Repositioned to your road position');
}

function updateCampus3DNavBanner() {
  const banner = document.getElementById('campus3dNavBanner');
  if (!banner) return;
  if (typeof NAV === 'undefined' || !NAV.on || typeof ROUTE === 'undefined' || !ROUTE) { banner.style.display = 'none'; return; }
  const steps = ROUTE.steps || [];
  if (!steps.length) { banner.style.display = 'none'; return; }
  const idx = Math.min(Math.max(0, NAV.idx + 1), steps.length - 1);
  const step = steps[idx];
  const info = typeof stepInfo === 'function' ? stepInfo(step) : { icon: 'fa-arrow-up', text: '' };
  const nextProgress = step.prog != null ? step.prog : 0;
  const distance = Math.max(0, Math.round(nextProgress - (NAV.prog || 0)));
  const rot = info.rot ? ' style="transform:rotate(' + info.rot + 'deg)"' : '';
  banner.innerHTML = '<i class="fa-solid ' + info.icon + '"' + rot + '></i><span>' + (distance > 0 ? distance + ' m · ' : '') + info.text + '</span>';
  banner.style.display = 'flex';
}

/* ---------- route: walkway graph first, 2D route clipped to campus as fallback ---------- */
function extractPrimaryRouteCoords() {
  if (typeof routeLayer === 'undefined' || !routeLayer || !routeLayer.eachLayer) return [];
  const routes = [];
  routeLayer.eachLayer(layer => {
    if (!layer.getLatLngs) return;
    const latlngs = layer.getLatLngs();
    const flat = Array.isArray(latlngs[0]) ? latlngs.flat(2) : latlngs;
    const pts = flat.filter(ll => ll && ll.lat != null).map(ll => [ll.lat, ll.lng]);
    if (pts.length < 2) return;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    routes.push({ pts, len });
  });
  if (!routes.length) return [];
  routes.sort((a, b) => b.len - a.len);      // longest in distance = the main route
  return routes[0].pts;
}

function graphRouteLatLon(start, dest) {
  try {
    const g = window._campusGraph;
    if (!g || !g.nodes || !g.edges || !start || !dest) return [];
    const outdoorNodes = new Map();
    g.nodes.forEach(n => {
      if (n.lat != null && n.lon != null && n.sample !== true) outdoorNodes.set(String(n.id), n);
    });
    const nearest = (lat, lon) => {
      let best = null, bestD = Infinity;
      outdoorNodes.forEach(n => {
        const d = (n.lat - lat) ** 2 + (n.lon - lon) ** 2;
        if (d < bestD) { bestD = d; best = n; }
      });
      return best;
    };
    const sNode = nearest(start.lat, start.lon), dNode = nearest(dest.lat, dest.lon);
    if (!sNode || !dNode) return [];
    const sId = String(sNode.id), dId = String(dNode.id);

    const adj = {};
    g.edges.forEach(e => {
      const a = String(e.fromNodeId), b = String(e.toNodeId), w = e.distance || 1;
      if (!outdoorNodes.has(a) || !outdoorNodes.has(b)) return;
      (adj[a] = adj[a] || []).push({ to: b, w });
      (adj[b] = adj[b] || []).push({ to: a, w });
    });
    const dist = { [sId]: 0 }, prev = {}, done = new Set();
    while (true) {
      let u = null, ud = Infinity;
      for (const k in dist) if (!done.has(k) && dist[k] < ud) { u = k; ud = dist[k]; }
      if (u === null || u === dId) break;
      done.add(u);
      (adj[u] || []).forEach(({ to, w }) => {
        const nd = dist[u] + w;
        if (dist[to] == null || nd < dist[to]) { dist[to] = nd; prev[to] = u; }
      });
    }
    if (dist[dId] == null) return [];
    const path = [];
    for (let cur = dId; cur != null; cur = prev[cur]) path.unshift(cur);
    const byId = {};
    g.nodes.forEach(n => { byId[String(n.id)] = n; });
    const out = [[start.lat, start.lon]];
    path.forEach(id => { const n = byId[id]; if (n) out.push([n.lat, n.lon]); });
    out.push([dest.lat, dest.lon]);
    return out;
  } catch (e) { return []; }
}

function campusRouteLatLon(dest) {
  const pos = currentNavPos();
  let start = null;
  if (pos && isInsideCampus(pos.lat, pos.lon)) start = { lat: pos.lat, lon: pos.lon };

  // Campus graph is the only route source inside the university. It follows
  // outdoor walkway nodes and never creates a line across buildings/stadium.
  if (start) {
    const graph = graphRouteLatLon(start, dest);
    if (graph.length >= 2) return graph;
  }
  return graphRouteLatLon(start, dest);
}

function resamplePoints(pts, stepUnits) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += pts[i].distanceTo(pts[i - 1]);
  const step = Math.max(stepUnits, total / 600);
  const out = [pts[0].clone()];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / step));
    for (let k = 1; k <= n; k++) out.push(a.clone().lerp(b, k / n));
  }
  return out;
}

function buildRibbon(points, width, lift, color, opacity, order) {
  const half = width / 2, pos = [], idx = [], n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], a = points[Math.max(i - 1, 0)], b = points[Math.min(i + 1, n - 1)];
    let tx = b.x - a.x, tz = b.z - a.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len, nz = tx / len;
    pos.push(p.x + nx * half, p.y + lift, p.z + nz * half, p.x - nx * half, p.y + lift, p.z - nz * half);
    if (i < n - 1) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, side: THREE.DoubleSide,
    depthTest: true, depthWrite: false,                 // buildings hide the route, it never draws over them
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = order;
  return mesh;
}

function campus3dSyncRoute() {
  if (!_c3dRouteGroup || !_c3dModelBox) return;
  clearGroup(_c3dRouteGroup);               // always remove the old route: only ONE route is ever drawn
  _routePts = [];
  _lastSync = performance.now();
  _offRoute = false;
  build3DPins();                            // refresh selected-pin highlight

  const dest = (typeof SELECTED !== 'undefined' && SELECTED) ? SELECTED : null;
  _lastDest = dest ? dest.id : null;
  if (!dest) { updateCampus3DNavBanner(); return; }

  const ll = campusRouteLatLon(dest);
  if (ll.length < 2) return;
  let pts = ll.map(c => latLonTo3D(c[0], c[1])).filter(Boolean);
  if (pts.length < 2) return;

  pts = resamplePoints(pts, 2 * _upm);
  pts.forEach(p => { p.y = groundY(p.x, p.z); });
  for (let pass = 0; pass < 2; pass++) {    // smooth heights so the ribbon follows the ground gently
    const ys = pts.map(p => p.y);
    for (let i = 1; i < pts.length - 1; i++) pts[i].y = (ys[i - 1] + ys[i] + ys[i + 1]) / 3;
  }
  _routePts = pts;

  _c3dRouteGroup.add(buildRibbon(pts, 2.8 * _upm, 0.2 * _upm, 0x2F80ED, 1, 11));       // one blue route only
  updateWalkerGoal();
}

function createRealSky() {
  if (_skyDome) _c3dScene.remove(_skyDome);
  const skyRadius = Math.max(5000, _c3dMaxDim * 8);
  const geometry = new THREE.SphereGeometry(skyRadius, 48, 24);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      sunDirection: { value: new THREE.Vector3(-0.55, 0.72, -0.42).normalize() }
    },
    vertexShader:
      'varying vec3 vWorldPosition;' +
      'void main(){ vec4 worldPosition = modelMatrix * vec4(position,1.0); vWorldPosition = worldPosition.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader:
      'uniform vec3 sunDirection;' +
      'varying vec3 vWorldPosition;' +
      'float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7))) * 43758.5453123); }' +
      'float cloud(vec3 d){ vec2 p=d.xz/(abs(d.y)+0.18); float n=0.0; n+=sin(p.x*3.1+p.y*2.2)*0.5; n+=sin(p.x*7.0-p.y*5.1)*0.25; n+=sin(p.x*13.0+p.y*9.0)*0.125; n+=hash(floor(p*12.0))*0.18; return smoothstep(0.18,0.78,n); }' +
      'void main(){ vec3 d=normalize(vWorldPosition); float h=clamp(d.y*0.5+0.5,0.0,1.0); vec3 horizon=vec3(0.72,0.88,0.98); vec3 zenith=vec3(0.09,0.48,0.82); vec3 c=mix(horizon,zenith,smoothstep(0.12,0.82,h)); float sun=pow(max(dot(d,sunDirection),0.0),420.0); c+=vec3(1.0,0.86,0.55)*sun*2.2; c+=vec3(1.0,0.88,0.62)*pow(max(dot(d,sunDirection),0.0),18.0)*0.12;' +
      ' if(d.y>0.05){float clouds=cloud(d)*smoothstep(0.08,0.32,d.y)*smoothstep(0.82,0.45,d.y); c=mix(c,vec3(1.0,1.0,1.0),clouds*0.30);} gl_FragColor=vec4(c,1.0); }'
  });
  _skyDome = new THREE.Mesh(geometry, material);
  _skyDome.renderOrder = -1000;
  _skyDome.frustumCulled = false;
  _c3dScene.add(_skyDome);
}

/* ---------- scene init ---------- */
function initCampus3DScene() {
  _c3dContainer = document.getElementById('campus3dCanvas');
  const w = _c3dContainer.clientWidth || 360;
  const h = _c3dContainer.clientHeight || 480;

  if (!window._campusGraph) {
    fetch('campus-graph.json').then(r => r.ok ? r.json() : null).then(g => {
      if (g) { window._campusGraph = g; if (_c3dActive) campus3dSyncRoute(); }
    }).catch(() => {});
  }

  _walk = new THREE.Vector3(); _walkGoal = new THREE.Vector3();
  _heading = new THREE.Vector3(0, 0, -1); _headingGoal = new THREE.Vector3(0, 0, -1);
  _camPosS = new THREE.Vector3(); _camLookS = new THREE.Vector3();

  _c3dScene = new THREE.Scene();
  _c3dScene.background = new THREE.Color(0x9ECDF2);
  createRealSky();

  _c3dCamera = new THREE.PerspectiveCamera(45, w / h, 0.2, 20000);
  _c3dCamera.position.set(0, 200, 300);
  _c3dCamera.lookAt(0, 0, 0);

  _c3dRenderer = new THREE.WebGLRenderer({ antialias: true });
  _c3dRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  _c3dRenderer.setSize(w, h);
  _c3dContainer.appendChild(_c3dRenderer.domElement);

  _c3dScene.add(new THREE.AmbientLight(0xffffff, 1.25));
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(120, 350, 120);
  _c3dScene.add(sun);
  const fill = new THREE.DirectionalLight(0x88bbff, 1.0);
  fill.position.set(-120, 200, -120);
  _c3dScene.add(fill);

  _c3dTarget = new THREE.Vector3(0, 0, 0);
  _c3dRadius = 260; _c3dTheta = 0.6; _c3dPhi = 0.85;

  _c3dMarkerGroup = new THREE.Group(); _c3dScene.add(_c3dMarkerGroup);
  _c3dRouteGroup = new THREE.Group();  _c3dScene.add(_c3dRouteGroup);
  _c3dRaycaster = new THREE.Raycaster();
  _c3dMouse = new THREE.Vector2();

  _c3dUpdateCam = function () {
    const streetRadius = 90 * _upm;
    if (!_navMode3D && _c3dRadius <= streetRadius) {
      const ground = groundY(_c3dTarget.x, _c3dTarget.z);
      const hx = Math.sin(_c3dTheta), hz = Math.cos(_c3dTheta);
      const back = Math.max(0.35 * _upm, _c3dRadius * 0.04);
      _c3dCamera.position.set(
        _c3dTarget.x - hx * back,
        ground + 1.55 * _upm,
        _c3dTarget.z - hz * back
      );
      _c3dCamera.lookAt(
        _c3dTarget.x + hx * 18 * _upm,
        ground + 1.35 * _upm,
        _c3dTarget.z + hz * 18 * _upm
      );
      _c3dCamera.fov = 72;
      _c3dCamera.updateProjectionMatrix();
      if (_skyDome) _skyDome.position.copy(_c3dCamera.position);
      applyPinScale();
      return;
    }
    _c3dCamera.position.x = _c3dTarget.x + _c3dRadius * Math.sin(_c3dPhi) * Math.sin(_c3dTheta);
    _c3dCamera.position.y = _c3dTarget.y + _c3dRadius * Math.cos(_c3dPhi);
    _c3dCamera.position.z = _c3dTarget.z + _c3dRadius * Math.sin(_c3dPhi) * Math.cos(_c3dTheta);
    _c3dCamera.lookAt(_c3dTarget);
  };

  _c3dReset = function () {                 // overview of the whole campus
    _c3dTarget.set(0, 0, 0);
    _c3dRadius = _c3dMaxDim ? _c3dMaxDim * 1.15 : 260;
    _c3dPhi = 0.85;
    setViewMode(false);
    _c3dUpdateCam();
  };
  _c3dUpdateCam();

  /* ---- pointer input: drag = look around, wheel / pinch = zoom, tap = pick pin ---- */
  const el = _c3dContainer;
  const ptrs = new Map();
  let moved = 0, pinchD = 0;
  const pdist = () => { const a = [...ptrs.values()]; return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); };

  function zoom(f) {
    if (_navMode3D) _zoomMul = Math.max(0.35, Math.min(3, _zoomMul * f));
    else { _c3dRadius = Math.max(18 * _upm, Math.min(_c3dMaxDim * 3, _c3dRadius * f)); _c3dUpdateCam(); }
  }
  function rotate(dx, dy) {
    if (_navMode3D) {
      _yawOffset -= dx * 0.006;
      _heightMul = Math.max(0.35, Math.min(4, _heightMul + dy * 0.01));
    } else {
      _c3dTheta -= dx * 0.007;
      _c3dPhi = Math.max(0.15, Math.min(Math.PI / 2.05, _c3dPhi - dy * 0.007));
      if (_c3dRadius <= 90 * _upm) {
        const panScale = 0.08 * _upm * (_c3dRadius / (_upm * 18));
        const rx = Math.cos(_c3dTheta), rz = -Math.sin(_c3dTheta);
        const fx = Math.sin(_c3dTheta), fz = Math.cos(_c3dTheta);
        _c3dTarget.x -= dx * panScale * rx;
        _c3dTarget.z -= dx * panScale * rz;
        _c3dTarget.x -= dy * panScale * fx;
        _c3dTarget.z -= dy * panScale * fz;
      }
      _c3dUpdateCam();
    }
  }

  el.addEventListener('pointerdown', e => {
    if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (_) {} }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (ptrs.size === 2) pinchD = pdist();
  });
  el.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      const d = pdist();
      if (pinchD && d) zoom(pinchD / d);
      pinchD = d; moved += 99;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    rotate(dx, dy);
  });
  el.addEventListener('pointerup', e => {
    if (!ptrs.has(e.pointerId)) return;
    const tap = ptrs.size === 1 && moved < 6;
    ptrs.delete(e.pointerId);
    if (tap) pick3DPlace(e);
  });
  el.addEventListener('pointercancel', e => ptrs.delete(e.pointerId));
  el.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });

  function pick3DPlace(ev) {
    if (!_c3dPins.length || !_c3dRaycaster) return;
    const rect = _c3dContainer.getBoundingClientRect();
    _c3dMouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    _c3dMouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    _c3dRaycaster.setFromCamera(_c3dMouse, _c3dCamera);
    const hits = _c3dRaycaster.intersectObjects(_c3dPins.filter(p => p.visible), true);
    if (hits.length) {
      let obj = hits[0].object;
      while (obj && !obj.userData.place) obj = obj.parent;
      if (obj && obj.userData.place) {
        if (typeof selectPlace === 'function') selectPlace(obj.userData.place.id, false);
        campus3dSyncRoute();
      }
    }
  }

  /* ---- render loop (one only) ---- */
  let lastT = performance.now();
  function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (!_c3dActive) return;
    if (_walkInit) updateChaseCamera(dt);
    _c3dRenderer.render(_c3dScene, _c3dCamera);
  }
  if (!_animStarted) { _animStarted = true; animate(); }

  /* ---- load model ---- */
  const loader = new THREE.GLTFLoader();
  loader.load('campus.glb', gltf => {
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    model.position.sub(center);
    _c3dScene.add(model);
    model.updateMatrixWorld(true);

    _c3dModel = model;
    _c3dModelBox = new THREE.Box3().setFromObject(model);
    _c3dMaxDim = Math.max(size.x, size.z) || 100;
    computeModelScale();

    _c3d = {
      resize() {
        const W = _c3dContainer.clientWidth || 360;
        const H = _c3dContainer.clientHeight || 480;
        _c3dCamera.aspect = W / H;
        _c3dCamera.updateProjectionMatrix();
        _c3dRenderer.setSize(W, H);
      }
    };

    const ld = document.getElementById('campus3dLoading');
    if (ld) ld.style.display = 'none';

    _c3dReset();
    campus3dSyncRoute();                    // also builds pins
    const pos = currentNavPos();
    if (!_userOverview && pos && isInsideCampus(pos.lat, pos.lon)) campus3dFollowCurrentPos();
  }, xhr => {
    const ld = document.getElementById('campus3dLoading');
    if (ld && xhr.total) ld.textContent = 'Loading 3D campus… ' + Math.round(xhr.loaded / xhr.total * 100) + '%';
  }, err => {
    console.error('GLB load error:', err);
    const ld = document.getElementById('campus3dLoading');
    if (ld) { ld.style.display = 'block'; ld.style.color = '#ff6b6b'; ld.textContent = 'Failed to load campus.glb'; }
  });
}

/* ---------- hooks ---------- */
(function hookApp() {
  if (typeof startDirections === 'function') {
    const _orig = startDirections;
    window.startDirections = function () {
      try { _orig.apply(this, arguments); } catch (e) { console.error(e); }
      setTimeout(() => {
        const coords = extractPrimaryRouteCoords();
        if (coords.length > 1) window.ROUTE_COORDS = coords;
        if (_c3dActive) campus3dSyncRoute();
      }, 700);
    };
  }
  setInterval(checkEnterCampus3D, 800);      // auto 2D <-> 3D + live position
})();