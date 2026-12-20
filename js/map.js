"use strict";

function createSoundMap({ select, filter, moved, chosen }) {
  const home = [48.85825, 2.352];
  const map = L.map("map", { zoomControl: false, minZoom: 3, maxZoom: 20, zoomSnap: .25, worldCopyJump:true });
  const layer = L.layerGroup().addTo(map);

  const speaker = '<svg viewBox="0 0 24 24"><path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor" stroke="none"/><path d="M16 8q4 4 0 8m3-11q7 7 0 14"/></svg>';
  const el = id => document.getElementById(id);
  const latLng = n => L.latLng(n.lat, n.lng);
  let data = [], selected, group, user, placement, lastDraw;
  const desktop = () => window.innerWidth > 760;
  // In a short landscape window the player docks under the results.
  const coveredHeight = () => desktop() && window.innerHeight <= 535 ? 0 : el("player").offsetHeight;
  function focus(coords, zoom = map.getZoom()) {
    const x = desktop() ? el("explorer").offsetWidth / 2 : 0;
    const y = -coveredHeight() / 2;
    const center = map.unproject(map.project(coords, zoom).subtract([x, y]), zoom);
    map.setView(center, zoom, { animate: false });
  }
  function showExamples() {
    group = null;
    const size = map.getSize();
    const w = Math.max(180, size.x - (desktop() ? el("explorer").offsetWidth + 142 : 98));
    const h = Math.max(146, size.y - 210 - coveredHeight());
    const zoom = Math.min(16, 15 + Math.log2(Math.min(w / 248, h / 268)));
    focus(home, Math.floor(zoom * 4) / 4);
  }
  function userPosition(point, recenter = false) {
    if (user) user.setLatLng(point);
    else user = L.marker(point, {
      interactive: false, keyboard: false, zIndexOffset: 100,
      icon: L.divIcon({ className: "here", iconSize: [18, 18] })
    }).addTo(map);
    if (recenter) { group = null; focus(point, 16); }
  }
  function place(point) {
    if (placement) placement.remove();
    placement = point && L.marker(point, {
      icon: L.divIcon({ className: "here placing", iconSize: [20, 20] }),
      interactive: false, keyboard: false
    }).addTo(map);
    el("map").classList.toggle("choosing", Boolean(point));
    if (point) chosen(point);
  }
  function pin(n) {
    const negative = n.downvotes + n.reports * 2;
    const weight = n.likes + negative;
    const score = weight >= 3 ? (n.likes - negative) / weight : 0;
    const size = Math.round(39 + Math.max(0, score) * 10);
    const opacity = Math.max(.32, 1 + Math.min(0, score));
    const cls = [n.live ? "air" : "", n.private ? "private" : "", score > .65 ? "bright" : ""].join(" ");
    return L.divIcon({
      className: "marker" + (n.id === selected ? " selected" : ""),
      iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      html: '<div class="sound ' + cls + '" style="opacity:' + opacity + '">' + speaker + '</div>'
    });
  }
  function marker(point, icon, label, action, z = 0) {
    const item = L.marker(point, { icon, title: label, autoPanOnFocus: false, zIndexOffset: z });
    item.on("click", event => { L.DomEvent.stopPropagation(event); action(); });
    item.addTo(layer);
    const button = item.getElement();
    button.setAttribute("aria-label", label);
    button.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); action(); }
    });
  }
  function single(n, point = latLng(n)) {
    marker(point, pin(n), (n.live ? "Live : " : "Écouter : ") + n.title, () => select(n.id), n.id === selected ? 600 : 100);
  }
  function bubble(bucket, open) {
    const { items, point } = bucket;
    const red = items.filter(n => n.live).length, blue = items.length - red;
    const label = blue + " audio" + (blue > 1 ? "s" : "") + " et " + red + " live" + (red > 1 ? "s" : "");
    const halves = (blue ? "<b>" + blue + "</b>" : "") + (red ? '<b class="air">' + red + "</b>" : "");
    const width = Math.max(46, (red && blue ? 58 : 36) + String(items.length).length * 7);
    marker(point, L.divIcon({ className: "marker cluster" + (open ? " opened" : ""),
      iconSize: [width, 44], html: halves
    }), (open ? "Fermer : " : "Ouvrir : ") + label, () => {
      if (open) return clearGroup();
      group = { ids: items.map(n => n.id), point };
      focus(point);
      draw();
    }, 450);
    if (!open) return;
    // Fan out just the selected bucket. Never substitute display coordinates for the real location.
    const max = Math.min(items.length, desktop() ? 12 : 8);
    const center = map.latLngToContainerPoint(point);
    const radius = max > 8 ? 113 : 86;
    const others = [...layer.getLayers()].filter(m => m instanceof L.Marker)
      .map(m => map.latLngToContainerPoint(m.getLatLng()));
    // Rotate the fan away from nearby markers and the edge of the usable viewport.
    const score = angle => {
      let clearance = Infinity;
      for (let i = 0; i < max; i++) {
        const a = angle + i * 2 * Math.PI / max;
        const p = center.add([radius * Math.cos(a), radius * Math.sin(a)]);
        const edge = Math.min(p.x - (desktop() ? el("explorer").offsetWidth + 30 : 0),
          map.getSize().x - p.x, p.y - 62, map.getSize().y - p.y - coveredHeight() - 55);
        clearance = Math.min(clearance, edge, ...others.map(q => p.distanceTo(q) - 22));
      }
      return clearance;
    };
    let start = max === 2 ? 0 : -Math.PI / 2;
    let best = score(start);
    for (let i=1; best<39 && i<12; i++) {
      const a = i * 2 * Math.PI / (12 * max);
      const room = score(a);
      if (room > best) { best=room; start=a; }
    }
    items.slice(0, max).forEach((n, i) => {
      const angle = i * 2 * Math.PI / max + start;
      const end = map.containerPointToLatLng(center.add([radius * Math.cos(angle), radius * Math.sin(angle)]));
      L.polyline([point, end], { color: n.live ? "#ff7878" : "#92bfff", weight: 2,
        interactive: false, dashArray: "3 5", opacity: .9 }).addTo(layer);
      single(n, end);
    });
  }

  function draw() {
    const bounds = map.getBounds().pad(.08);
    const visible = data.filter(n => bounds.contains(latLng(n)));
    const byId = group && new Map(data.map(n => [n.id,n]));
    const active = group?.ids.map(id => byId.get(id)).filter(Boolean) || [];
    if (active.length < 2 || !bounds.contains(group.point)) group = null;
    const key = [map.getZoom(), selected, group?.ids, visible.map(n =>
      [n.id, n.lat, n.lng, n.live, n.likes, n.downvotes, n.reports])];
    const fingerprint = JSON.stringify(key);
    if (lastDraw !== fingerprint) {
      lastDraw = fingerprint;
      layer.clearLayers();
      const buckets = [], cells = new Map();
      const threshold = 58;
      for (const n of visible.slice().sort((a,b) => a.id.localeCompare(b.id))) {
        if (group?.ids.includes(n.id)) continue;
        const point = latLng(n), pixel = map.project(point);
        const x = Math.floor(pixel.x / threshold), y = Math.floor(pixel.y / threshold);
        let match;
        for (let dx = -1; dx <= 1 && !match; dx++) {
          for (let dy = -1; dy <= 1 && !match; dy++) {
            match = cells.get([x + dx, y + dy].join())?.find(b => b.pixel.distanceTo(pixel) < threshold);
          }
        }
        if (match) match.items.push(n);
        else {
          const bucket = { point, pixel, items: [n] };
          buckets.push(bucket);
          const key = [x,y].join();
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(bucket);
        }
      }
      for (const b of buckets) {
        if (b.items.length === 1) single(b.items[0]);
        else bubble(b, false);
      }
      if (group) bubble({ items: active, point: group.point }, true);
      map.fire("soundmarkers");
    }
    filter(group ? active : visible, !!group);
  }
  function clearGroup() { group = null; draw(); }
  map.on("click", ev => {
    if (placement) place(ev.latlng.wrap());
    else { clearGroup(); moved(); }
  });
  map.on("zoomstart", () => { group = null; });
  map.on("moveend", draw);
  el("zoom-in").onclick = () => map.zoomIn();
  el("zoom-out").onclick = () => map.zoomOut();
  el("cluster-close").onclick = clearGroup;
  showExamples();
  const retryTiles = installGeography(map);
  return {
    showExamples, place, userPosition, clearGroup, retryTiles,
    center: () => map.getCenter().wrap(),
    fribourg() { group = null; focus([46.8065, 7.1619], 15); },
    jump(n) { group = null; focus(latLng(n), Math.max(map.getZoom(), 15)); },
    update(notes, id) { data = notes; selected = id; draw(); },
    frame(n) {
      if (group?.ids.includes(n.id)) return;
      const { x, y } = map.latLngToContainerPoint(latLng(n));
      const size = map.getSize();
      if (x < (desktop() ? el("explorer").offsetWidth + 75 : 40) || y < 90 ||
          y > size.y - coveredHeight() - 65 || x > size.x - 68) {
        // Keep the other tracks in the list when opening the player from the tour.
        if (n.demo && data.filter(item=>item.demo).every(item=>map.getBounds().contains(latLng(item)))) {
          showExamples();
        } else focus(latLng(n));
      }
    }
  };
}
