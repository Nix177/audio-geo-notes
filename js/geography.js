"use strict";

// The sound layer and the user's selection never depend on tile availability.
// World and Swiss outlines from Natural Earth and swiss-maps (see vendor).
function installGeography(map) {
  const status = document.getElementById("map-status");
  const retry = document.getElementById("retry-map");
  map.attributionControl.setPrefix(false);
  const pane = map.createPane("overview");
  pane.style.zIndex = "250";
  pane.style.pointerEvents = "none";
  const fallback = L.layerGroup();
  const detail = L.layerGroup().addTo(fallback);
  const outlines = L.layerGroup();
  const credit = "Natural Earth · OFS / swisstopo";
  const style = { pane:"overview", interactive:false, keyboard:false };
  const cities=[['Fribourg',46.8065,7.1619],['Berne',46.948,7.447],['Genève',46.204,6.143],['Lausanne',46.52,6.633],['Zurich',47.377,8.541],['Bâle',47.56,7.59],['Lugano',46,8.95],['Sion',46.23,7.36],['Lucerne',47.05,8.3],['Paris',48.857,2.35],['Lyon',45.76,4.83],['Milan',45.47,9.19],['Londres',51.5,-.12],['Berlin',52.52,13.4],['Madrid',40.42,-3.7],['Rome',41.9,12.5]];
  // Schematic landmarks for the six tracks. This is not a street or navigation layer.
  const paris = [
    ["Les Halles",48.8621,2.3467],["Hôtel de Ville",48.8568,2.3521],
    ["Le Marais",48.8602,2.3573],["Île de la Cité",48.8546,2.3478],
    ["Pont Louis-Philippe",48.8552,2.3547],["Île Saint-Louis",48.8517,2.3572],
    ["Louvre",48.8606,2.3376],["Quartier latin",48.8499,2.344],
    ["République",48.8674,2.3637],["Bastille",48.8531,2.3691]
  ];
  const seine = [
    [[48.864,2.297],[48.863,2.318],[48.858,2.337],[48.8575,2.3406]],
    [[48.8575,2.3406],[48.8569,2.3472],[48.8555,2.3522],[48.8539,2.3556],[48.8509,2.3628],[48.8497,2.3638]],
    [[48.8575,2.3406],[48.8544,2.3439],[48.853,2.3476],[48.8524,2.352],[48.8513,2.3557],[48.8497,2.3638]],
    [[48.8539,2.3556],[48.852,2.3538]],
    [[48.8497,2.3638],[48.8462,2.3667],[48.838,2.377],[48.82,2.399]]
  ];
  let data, active, timer, generation = 0;
  function draw() {
    if (!map.hasLayer(fallback)) return;
    detail.clearLayers();
    const bounds = map.getBounds(), zoom = map.getZoom();
    const step = 360 / 2 ** (Math.floor(zoom) + 1);
    const grid = { ...style, weight:1, color:"#bed5ea", opacity:.12, dashArray:"3 6" };
    for (let x = Math.ceil(bounds.getWest()/step)*step; x < bounds.getEast(); x+=step) {
      L.polyline([[bounds.getSouth(),x],[bounds.getNorth(),x]],grid).addTo(detail);
    }
    for (let y = Math.ceil(bounds.getSouth()/step)*step; y < bounds.getNorth(); y+=step) {
      L.polyline([[y,bounds.getWest()],[y,bounds.getEast()]],grid).addTo(detail);
    }
    const inParis = zoom >= 12 && bounds.intersects([[48.82,2.297],[48.872,2.4]]);
    if (inParis) {
      for (const line of seine) L.polyline(line,{
        ...style, color:"#346c8e", opacity:1, weight:Math.max(3,Math.min(102,22*2**(zoom-15)))
      }).addTo(detail);
    }
    const used = Array.from(document.querySelectorAll(
      "#map .marker, #map .here, #explorer, #actions, #zoom, #player, #new, #mobile-list, #map-status"
    ), el => el.getBoundingClientRect()).filter(r => r.width && r.height);
    for (const [name,y,x] of inParis ? paris : cities) {
      if (!bounds.contains([y,x])) continue;
      const p = map.latLngToContainerPoint([y,x]);
      const half = Math.ceil(name.length * 3.6 + 7);
      const offset = [27, -49].find(top => {
        const rect = { left:p.x-half, right:p.x+half, top:p.y+top, bottom:p.y+top+20 };
        if (rect.left<4 || rect.right>map.getSize().x-4 || rect.top<4 || rect.bottom>map.getSize().y-16) return false;
        if (used.some(r => r.left<rect.right+4 && r.right>rect.left-4 && r.top<rect.bottom+3 && r.bottom>rect.top-3)) return false;
        used.push(rect);
        return true;
      });
      if (offset === undefined) continue;
      L.marker([y,x], { ...style, icon:L.divIcon({
        className:"vw-city", html:name, iconSize:[half*2,20], iconAnchor:[half,-offset]
      }) }).addTo(detail);
    }
    const center = map.getCenter().wrap();
    status.querySelector("span").textContent = inParis ? "Paris · plan simplifié" :
      zoom < 10 ? "Plan simplifié" : center.lat.toFixed(3)+"°  "+center.lng.toFixed(3)+"°";
  }
  function overview() {
    if (!map.hasLayer(fallback)) {
      map.attributionControl.addAttribution(credit);
      fallback.addTo(map);
    }
    status.hidden = false;
    retry.disabled = false;
    draw();
    if (!data) {
      data = fetch("vendor/geography.json").then(r => r.json()).then(shapes => {
        shapes.forEach((geo,i) => L.geoJSON(geo,{...style,style:{
          weight:1, color:"#7397af", fillColor:["#24384a","#234548","#122838"][i], fillOpacity:1
        }}).addTo(outlines));
        outlines.addTo(fallback);
        draw();
      }).catch(() => { data = null; });
    }
  }
  function streets(alternate=false) {
    const token = ++generation;
    clearTimeout(timer);
    active?.remove();
    retry.disabled = true;
    let loaded = 0, failed = 0, round = 0;
    const valid = () => token === generation;
    function switchLayer() {
      if (!valid()) return;
      ++generation;
      clearTimeout(timer);
      active.remove();
      if (!alternate) streets(true);
      else overview();
    }
    const source = alternate ? "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png"
      : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    active = L.tileLayer(source, {
      maxNativeZoom:19, maxZoom:20, updateWhenIdle:true,
      attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' +
        (alternate ? ' · © <a href="https://carto.com/attributions">CARTO</a>' : '')
    });
    active.on("loading", () => {
      if (!valid()) return;
      clearTimeout(timer);
      loaded = failed = 0;
      round++;
      timer = setTimeout(() => { if (!loaded) switchLayer(); }, 4200);
    }).on("tileload", () => {
      if (!valid()) return;
      loaded++;
      clearTimeout(timer);
      if (map.hasLayer(fallback)) {
        fallback.remove();
        map.attributionControl.removeAttribution(credit);
        status.hidden = true;
      }
    }).on("tileerror", () => failed++).on("load", () => {
      const batch = round;
      if (failed && !loaded) setTimeout(() => { if (round === batch && !loaded) switchLayer(); }, 0);
    }).addTo(map);
  }
  let frame;
  function schedule() {
    if (frame || !map.hasLayer(fallback)) return;
    frame = requestAnimationFrame(() => { frame = 0; draw(); });
  }
  map.on("moveend resize soundmarkers",schedule);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(schedule);
    for (const id of ["explorer","player","mobile-list"]) observer.observe(document.getElementById(id));
  }
  const refresh = () => streets();
  retry.onclick = refresh;
  window.addEventListener("online", () => { if (map.hasLayer(fallback)) refresh(); });
  const fit = () => requestAnimationFrame(() => map.invalidateSize({pan:false,debounceMoveend:true}));
  if (window.ResizeObserver) new ResizeObserver(fit).observe(map.getContainer());
  window.addEventListener("pageshow",fit);
  document.addEventListener("visibilitychange",fit);
  streets();
  return refresh;
}
