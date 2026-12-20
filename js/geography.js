// Leaflet 1.9.4. Street layers are fetched only for the visible viewport.
// Embedded relief-free overview: Natural Earth 1:110m land and generalized
// OFS/swisstopo boundaries & lakes via swiss-maps 2026. See vendor licenses.
function createStreetMap(center) {
  const map=L.map('map',{zoomControl:false,minZoom:2,maxZoom:19,worldCopyJump:true}).setView(center,15);
  map.attributionControl.setPrefix(false);
  const status=document.getElementById('map-status');
  const overview=L.layerGroup();
  const cities=[['Fribourg',46.8065,7.1619],['Berne',46.948,7.447],['Genève',46.204,6.143],['Lausanne',46.52,6.633],['Zurich',47.377,8.541],['Bâle',47.56,7.59],['Lugano',46,8.95],['Sion',46.23,7.36],['Lucerne',47.05,8.3],['Paris',48.857,2.35],['Lyon',45.76,4.83],['Milan',45.47,9.19],['Londres',51.5,-.12],['Berlin',52.52,13.4],['Madrid',40.42,-3.7],['Rome',41.9,12.5]];
  let active,timer,details,version=0;
  const labels=L.layerGroup().addTo(overview);
  function drawGrid(){
    if(!map.hasLayer(overview))return;
    labels.clearLayers();
    const b=map.getBounds(),z=map.getZoom();
    const step=360/2**(z+1), digits=Math.max(0,Math.ceil(-Math.log10(step))+1);
    for(let x=Math.ceil(b.getWest()/step)*step;x<b.getEast();x+=step){
      const a=[b.getSouth(),x];
      L.polyline([a,[b.getNorth(),x]],{color:'#e5f5fa',opacity:.2,weight:1,interactive:false}).addTo(labels);
    }
    for(let y=Math.ceil(b.getSouth()/step)*step;y<b.getNorth();y+=step){
      L.polyline([[y,b.getWest()],[y,b.getEast()]],{color:'#e5f5fa',opacity:.2,weight:1,interactive:false}).addTo(labels);
      if(z>9)L.marker([y,b.getWest()],{interactive:false,keyboard:false,icon:L.divIcon({className:'vw-coord',html:y.toFixed(digits)+'°',iconAnchor:[-6,0]})}).addTo(labels);
    }
    const placed=[];
    for(const [name,y,x] of cities){
      if(!b.contains([y,x]))continue;
      const point=map.latLngToLayerPoint([y,x]);
      if(placed.some(p=>Math.abs(point.x-p.x)<83&&Math.abs(point.y-p.y)<25))continue;
      placed.push(point);
      L.marker([y,x],{interactive:false,keyboard:false,icon:L.divIcon({className:'vw-city',html:'• '+name,iconAnchor:[3,8]})}).addTo(labels);
    }
  }
  map.on('moveend resize',drawGrid);
  function offline(){
    if(!details){
      details=fetch('vendor/geography.json').then(r=>r.json()).then(data=>{
        data.forEach((geo,i)=>L.geoJSON(geo,{interactive:false,style:{weight:1,color:'#80b6bf',fillColor:['#224051','#396261','#163244'][i],fillOpacity:1}}).addTo(overview));
        drawGrid();
      }).catch(()=>{details=null});
    }
    overview.addTo(map);
    if(map.getZoom()>9)map.setZoom(8,{animate:false});
    drawGrid();
    map.attributionControl.addAttribution('Natural Earth · OFS / swisstopo');
    status.hidden=false;
  }
  function streets(second=false){
    const id=++version;
    clearTimeout(timer);
    active?.remove();
    let loaded=false, failures=0;
    function fail(){
      if(id!==version)return;
      ++version;
      clearTimeout(timer);
      active.remove();
      if(second)offline();else streets(true);
    }
    active=L.tileLayer(second?'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png':'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,updateWhenIdle:true,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'+(second?' · © <a href="https://carto.com/attributions">CARTO</a>':'')
    });
    active.on('loading',()=>{
      clearTimeout(timer);
      loaded=false;failures=0;
      timer=setTimeout(()=>{if(!loaded)fail()},6500);
    }).on('tileload',()=>{
      if(id!==version)return;
      loaded=true;clearTimeout(timer);
      if(map.hasLayer(overview)){
        overview.remove();
        map.attributionControl.removeAttribution('Natural Earth · OFS / swisstopo');
        status.hidden=true;
      }
    }).on('tileerror',()=>failures++).on('load',()=>{
      if(failures&&!loaded)setTimeout(fail,0);
    }).addTo(map);
  }
  document.getElementById('retry-map').onclick=()=>streets();
  document.getElementById('zoom-in').onclick=()=>map.zoomIn();
  document.getElementById('zoom-out').onclick=()=>map.zoomOut();
  window.addEventListener('online',()=>{if(map.hasLayer(overview))streets()});
  const fit=()=>requestAnimationFrame(()=>map.invalidateSize({pan:false,debounceMoveend:true}));
  if(window.ResizeObserver)new ResizeObserver(fit).observe(map.getContainer());
  window.addEventListener('pageshow',fit);
  document.addEventListener('visibilitychange',fit);
  streets();
  return map;
}
