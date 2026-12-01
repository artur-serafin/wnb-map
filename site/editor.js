(function () {
  'use strict';

  const C = CONFIG;
  const editor = window.WNB_EDITOR;
  const $ = id => document.getElementById(id);
  const LONG_PRESS_MS = 600;
  const VERTEX_SELECTABLE_SPACING_PX = 14;
  let T = {};
  let language = C.DEFAULT_LANG || 'en';
  let routePoints = [];
  let routeTitle = '';
  let initialState = '';
  let serverRouteExists = false;
  let saving = false;
  let routeLoaded = false;
  let editorReady = false;
  let statusTimer = 0;
  let suppressedMapClick = null;
  let suppressedMapClickTimer = 0;
  let pointerState = null;
  let cumulativeKm = [];

  const map = L.map('map', { zoomControl: false, zoomSnap: 0, doubleClickZoom: false })
    .setView([52.23, 21.01], 12);
  L.tileLayer(C.TILE_URL, {
    maxZoom: C.MAX_ZOOM,
    attribution: C.TILE_ATTRIBUTION
  }).addTo(map);
  map.createPane('editorPoiPane');
  map.getPane('editorPoiPane').style.zIndex = '610';
  const routeLayer = L.featureGroup().addTo(map);
  const poiLayer = L.layerGroup().addTo(map);
  const vertexRenderer = L.canvas({ padding: 0.5 }).addTo(map);
  const kmPopup = L.popup({ closeButton: false, autoPan: false, offset: [0, -4], className: 'editorKmPopup' });
  const mapElement = $('map');
  const vertexLayers = [];
  let routeLine = null;
  initialState = currentState();

  function setStatus(message, kind, duration) {
    const node = $('editorStatus');
    window.clearTimeout(statusTimer);
    node.className = 'editorStatus' + (kind ? ' ' + kind : '');
    node.replaceChildren();
    if (kind === 'success') {
      const icon = document.createElement('span');
      icon.className = 'editorStatusIcon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '✓';
      node.appendChild(icon);
    }
    node.appendChild(document.createTextNode(message));
    node.hidden = false;
    if (duration !== 0) {
      statusTimer = window.setTimeout(() => { node.hidden = true; }, duration || 3000);
    }
  }

  function reportError(error, fallback) {
    console.error(error);
    setStatus(fallback, 'error');
  }

  function currentState() {
    return JSON.stringify({ title: routeTitle, points: routePoints });
  }

  function isDirty() {
    return currentState() !== initialState;
  }

  function updateDirtyState() {
    $('saveRoute').dataset.dirty = isDirty() ? 'true' : 'false';
  }

  function formatKm(value) {
    return Number(value || 0).toLocaleString(language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    }) + ' km';
  }

  function updateDistance() {
    const length = cumulativeKm.length ? cumulativeKm[cumulativeKm.length - 1] : 0;
    $('routeDistance').textContent = formatKm(length);
    document.title = (routeTitle.trim() || T.EDITOR_NO_ROUTE_TITLE || 'WnB') + ' — ' + formatKm(length);
  }

  function setRoutePoints(points, fit) {
    routePoints = points.map(point => [Number(point[0]), Number(point[1])]);
    updateRouteMetrics();
    renderRoute(fit);
    updateDistance();
    updateDirtyState();
  }

  function updateRouteMetrics() {
    cumulativeKm = routePoints.length ? [0] : [];
    for (let i = 1; i < routePoints.length; i++) {
      cumulativeKm.push(cumulativeKm[i - 1] + WnBRoute.distanceKm(routePoints[i - 1], routePoints[i]));
    }
  }

  function moveRoutePoint(index, latlng) {
    routePoints[index] = [latlng.lat, latlng.lng];
    updateRouteMetrics();
    if (routeLine) routeLine.setLatLngs(routePoints);
    if (vertexLayers[index]) vertexLayers[index].setLatLng(latlng);
    updateDistance();
  }

  function startIcon() {
    const color = C.COLORS.start || '#2a9d8f';
    const html = '<svg viewBox="0 0 34 34" width="34" height="34" aria-hidden="true">' +
      '<circle cx="17" cy="17" r="13.5" fill="' + color + '" stroke="#fff" stroke-width="3"/>' +
      '<circle cx="17" cy="17" r="4" fill="#fff"/></svg>';
    return L.divIcon({
      className: 'editorStartIcon',
      html,
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });
  }

  function renderRoute(fit) {
    routeLayer.clearLayers();
    vertexLayers.length = 0;
    routeLine = null;
    if (routePoints.length > 1) {
      routeLine = L.polyline(routePoints, {
        color: C.COLORS.route || '#d1495b',
        weight: C.ROUTE_WIDTH || 4,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false
      }).addTo(routeLayer);
    }
    if (routePoints.length) {
      const start = L.marker(routePoints[0], {
        icon: startIcon(),
        keyboard: false,
        bubblingMouseEvents: false
      }).addTo(routeLayer);
      start.bindTooltip(T.START || 'Start', {
        permanent: true,
        direction: 'top',
        offset: [0, -12],
        className: 'editorStartTip'
      });
      vertexLayers[0] = start;
      for (let i = 1; i < routePoints.length; i++) {
        const current = map.latLngToContainerPoint(routePoints[i]);
        const previous = map.latLngToContainerPoint(routePoints[i - 1]);
        const next = i < routePoints.length - 1
          ? map.latLngToContainerPoint(routePoints[i + 1])
          : null;
        const minSpacing = Math.min(
          current.distanceTo(previous),
          next ? current.distanceTo(next) : Infinity
        );
        if (minSpacing < VERTEX_SELECTABLE_SPACING_PX) continue;
        vertexLayers[i] = L.circleMarker(routePoints[i], {
          renderer: vertexRenderer,
          radius: 5,
          weight: 2,
          color: '#fff',
          fillColor: C.COLORS.route || '#d1495b',
          fillOpacity: 1,
          interactive: false
        }).addTo(routeLayer);
      }
    }
    $('downloadRoute').hidden = routePoints.length === 0;
    $('fitRoute').hidden = routePoints.length < 2;
    if (fit) fitWholeRoute();
  }

  function fitWholeRoute() {
    if (routePoints.length > 1 && routeLine) {
      map.fitBounds(routeLine.getBounds(), {
        padding: [C.FIT_PADDING || 20, C.FIT_PADDING || 20],
        maxZoom: C.FOCUS_ZOOM || 16
      });
    } else if (routePoints.length === 1) {
      map.setView(routePoints[0], Math.max(map.getZoom(), C.FOCUS_ZOOM || 16));
    }
  }

  function parsePoiPosition(poi) {
    if (typeof poi.pos === 'string') {
      const match = poi.pos.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (!match) return null;
      const lat = Number(match[1]), lon = Number(match[2]);
      return Number.isFinite(lat) && Number.isFinite(lon) &&
        Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
    }
    if ((typeof poi.lat !== 'number' && typeof poi.lat !== 'string') ||
        (typeof poi.lon !== 'number' && typeof poi.lon !== 'string') ||
        String(poi.lat).trim() === '' || String(poi.lon).trim() === '') return null;
    const lat = Number(poi.lat), lon = Number(poi.lon);
    return Number.isFinite(lat) && Number.isFinite(lon) &&
      Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  }

  function poiOrder(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+$/.test(String(value))) return null;
    const order = Number(value);
    return Number.isSafeInteger(order) && order > 0 ? order : null;
  }

  function poiIcon(poi) {
    const type = WnBMapIcons.normalizeType(poi.type);
    const size = C.POI_ICON_SIZE_PX || 34;
    return L.divIcon({
      className: 'editorPoiIcon',
      html: WnBMapIcons.iconSvg(type, type === 'default' ? poiOrder(poi.order) : null),
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }

  function addPoiPopup(marker, poi) {
    const name = typeof poi.name === 'string' ? poi.name.trim() : '';
    const kmValue = poi.km == null ? '' : String(poi.km).trim();
    if (!name && !kmValue) return;
    const content = document.createElement('div');
    if (name) {
      const title = document.createElement('strong');
      title.textContent = name;
      content.appendChild(title);
    }
    if (kmValue) {
      const distance = document.createElement('div');
      distance.textContent = kmValue + ' km';
      content.appendChild(distance);
    }
    marker.bindPopup(content);
  }

  async function loadPois() {
    const response = await fetch(C.POI_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error('POI request failed with status ' + response.status);
    const pois = await response.json();
    if (!Array.isArray(pois)) throw new Error('POI data is not a list.');
    poiLayer.clearLayers();
    pois.forEach(poi => {
      if (!poi || typeof poi !== 'object') return;
      const position = parsePoiPosition(poi);
      if (!position) return;
      const marker = L.marker(position, {
        pane: 'editorPoiPane',
        icon: poiIcon(poi),
        keyboard: false,
        bubblingMouseEvents: false
      }).addTo(poiLayer);
      addPoiPopup(marker, poi);
    });
  }

  async function loadRoute() {
    const response = await fetch(C.GPX_URL, { cache: 'no-store' });
    if (response.status === 404) {
      serverRouteExists = false;
      routeTitle = C.NO_ROUTE_TITLE || T.EDITOR_NO_ROUTE_TITLE;
      $('routeTitle').value = routeTitle;
      setRoutePoints([], false);
      return;
    }
    if (!response.ok) throw new Error('Route request failed with status ' + response.status);
    const route = WnBRoute.parseGpx(await response.text());
    serverRouteExists = true;
    routeTitle = route.title || C.NO_ROUTE_TITLE || T.EDITOR_NO_ROUTE_TITLE;
    $('routeTitle').value = routeTitle;
    setRoutePoints(route.points, true);
  }

  async function post(action, data) {
    const response = await fetch(editor.endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ action, secret: editor.secret }, data || {}))
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error('Editor endpoint returned an invalid response.');
    }
    if (!response.ok) throw new Error(result.error || ('Editor request failed with status ' + response.status));
    return result;
  }

  async function fetchTranslations(code) {
    const response = await fetch(C.LANG_DIR + code + '.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Language request failed with status ' + response.status);
    const translations = await response.json();
    if (!translations || typeof translations !== 'object') throw new Error('Invalid language data.');
    return translations;
  }

  function applyTranslations() {
    document.documentElement.lang = language;
    $('routeTitleLabel').textContent = T.EDITOR_TITLE_LABEL;
    $('routeTitle').placeholder = T.EDITOR_TITLE_LABEL;
    $('routeTitle').setAttribute('aria-label', T.EDITOR_TITLE_LABEL);
    $('map').setAttribute('aria-label', T.EDITOR_MAP_ARIA || T.EDITOR_TITLE_LABEL);
    $('editorTools').setAttribute('aria-label', T.EDITOR_TOOLS || T.EDITOR_MENU);
    $('menuToggle').title = T.EDITOR_MENU;
    $('menuToggle').setAttribute('aria-label', T.EDITOR_MENU);
    $('menuClose').title = T.EDITOR_CLOSE_MENU;
    $('menuClose').setAttribute('aria-label', T.EDITOR_CLOSE_MENU);
    $('menuHeading').textContent = T.EDITOR_MENU;
    $('publicMapLink').textContent = T.EDITOR_OPEN_MAP;
    $('languageHeading').textContent = T.EDITOR_LANGUAGE;
    $('downloadRoute').title = T.EDITOR_DOWNLOAD;
    $('downloadRoute').setAttribute('aria-label', T.EDITOR_DOWNLOAD);
    $('uploadRoute').title = T.EDITOR_UPLOAD;
    $('uploadRoute').setAttribute('aria-label', T.EDITOR_UPLOAD);
    $('saveRoute').title = T.EDITOR_SAVE;
    $('saveRoute').setAttribute('aria-label', T.EDITOR_SAVE);
    $('clearRoute').title = T.EDITOR_CLEAR;
    $('clearRoute').setAttribute('aria-label', T.EDITOR_CLEAR);
    $('zoomIn').title = T.EDITOR_ZOOM_IN;
    $('zoomIn').setAttribute('aria-label', T.EDITOR_ZOOM_IN);
    $('zoomOut').title = T.EDITOR_ZOOM_OUT;
    $('zoomOut').setAttribute('aria-label', T.EDITOR_ZOOM_OUT);
    $('fitRoute').title = T.EDITOR_FIT;
    $('fitRoute').setAttribute('aria-label', T.EDITOR_FIT);
    document.querySelectorAll('.editorMenuLanguage button').forEach(button => {
      button.setAttribute('aria-pressed', button.dataset.lang === language ? 'true' : 'false');
    });
    updateDistance();
  }

  function showDistanceAt(result) {
    const before = cumulativeKm[result.segmentIndex] || 0;
    const partial = WnBRoute.distanceKm(
      routePoints[result.segmentIndex],
      [result.latlng.lat, result.latlng.lng]
    );
    const content = document.createElement('span');
    content.textContent = formatKm(before + partial);
    kmPopup.setLatLng(result.latlng).setContent(content).openOn(map);
  }

  function nearestRoutePoint(containerPoint) {
    let best = null;
    routePoints.forEach((point, index) => {
      if (!vertexLayers[index]) return;
      const pixel = map.latLngToContainerPoint(point);
      const distance = pixel.distanceTo(containerPoint);
      if (!best || distance < best.distance) best = { index, distance };
    });
    return best;
  }

  function nearestRouteSegment(containerPoint) {
    if (routePoints.length < 2) return null;
    let best = null;
    for (let i = 1; i < routePoints.length; i++) {
      const a = map.latLngToContainerPoint(routePoints[i - 1]);
      const b = map.latLngToContainerPoint(routePoints[i]);
      const dx = b.x - a.x, dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared
        ? Math.max(0, Math.min(1, ((containerPoint.x - a.x) * dx + (containerPoint.y - a.y) * dy) / lengthSquared))
        : 0;
      const projected = L.point(a.x + t * dx, a.y + t * dy);
      const distance = projected.distanceTo(containerPoint);
      if (!best || distance < best.distance) {
        best = {
          segmentIndex: i - 1,
          t,
          distance,
          latlng: map.containerPointToLatLng(projected)
        };
      }
    }
    return best;
  }

  function insertPoint(segmentIndex, latlng) {
    routePoints.splice(segmentIndex + 1, 0, [latlng.lat, latlng.lng]);
    setRoutePoints(routePoints, false);
  }

  function appendPoint(latlng) {
    const previous = routePoints[routePoints.length - 1];
    if (previous && previous[0] === latlng.lat && previous[1] === latlng.lng) return;
    routePoints.push([latlng.lat, latlng.lng]);
    setRoutePoints(routePoints, false);
    map.closePopup();
  }

  function deletePoint(index) {
    if (index === 0) {
      setStatus(T.EDITOR_START_LOCKED, 'error');
      return;
    }
    routePoints.splice(index, 1);
    setRoutePoints(routePoints, false);
  }

  function deleteBefore(index) {
    if (index > 0) {
      routePoints.splice(0, index);
      setRoutePoints(routePoints, false);
    }
  }

  function deleteAfter(index) {
    if (index < routePoints.length - 1) {
      routePoints.splice(index + 1);
      setRoutePoints(routePoints, false);
    }
  }

  function showPointMenu(index, latlng) {
    const content = document.createElement('div');
    content.className = 'editorPointMenu';
    const actions = [];
    if (index > 0) actions.push([T.EDITOR_DELETE_POINT, () => deletePoint(index)]);
    if (index > 0) actions.push([T.EDITOR_DELETE_BEFORE, () => deleteBefore(index)]);
    if (index < routePoints.length - 1) actions.push([T.EDITOR_DELETE_AFTER, () => deleteAfter(index)]);
    actions.forEach(action => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action[0];
      button.addEventListener('click', event => {
        event.stopPropagation();
        action[1]();
        map.closePopup();
      });
      content.appendChild(button);
    });
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'cancel';
    cancel.textContent = T.EDITOR_CANCEL;
    cancel.addEventListener('click', event => {
      event.stopPropagation();
      map.closePopup();
    });
    content.appendChild(cancel);
    kmPopup.setLatLng(latlng).setContent(content).openOn(map);
  }

  function pointAtEvent(event) {
    return map.mouseEventToContainerPoint(event);
  }

  function clearLongPressTimer(state) {
    if (state.longPressTimer) {
      window.clearTimeout(state.longPressTimer);
      state.longPressTimer = 0;
    }
  }

  function removeLongPressPreview(state) {
    if (state.previewMarker) {
      map.removeLayer(state.previewMarker);
      state.previewMarker = null;
    }
  }

  function suppressPointerClick(event) {
    window.clearTimeout(suppressedMapClickTimer);
    suppressedMapClick = {
      point: pointAtEvent(event),
      expires: Date.now() + 300
    };
    suppressedMapClickTimer = window.setTimeout(() => {
      suppressedMapClick = null;
      suppressedMapClickTimer = 0;
    }, 300);
  }

  function suppressMapClickEvent(event) {
    if (!suppressedMapClick || Date.now() > suppressedMapClick.expires ||
        event.target.closest('.leaflet-popup')) return;
    const clickPoint = pointAtEvent(event);
    if (clickPoint.distanceTo(suppressedMapClick.point) > 24) return;
    window.clearTimeout(suppressedMapClickTimer);
    suppressedMapClick = null;
    suppressedMapClickTimer = 0;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function triggerLongPress(state) {
    if (pointerState !== state || state.mode || state.longPressTriggered) return;
    state.longPressTriggered = true;
    if (state.type === 'point') {
      showPointMenu(state.index, routePoints[state.index]);
      return;
    }
    state.previewMarker = L.circleMarker(state.latlng, {
      radius: 8,
      color: '#fff',
      weight: 3,
      fillColor: C.COLORS.organizer || '#ffb703',
      fillOpacity: 1,
      className: 'editorRoutePreview',
      interactive: false
    }).addTo(map);
  }

  function beginPointer(event) {
    if (!editorReady || pointerState || !event.isPrimary || (event.button !== undefined && event.button !== 0)) return;
    if (!mapElement.contains(event.target) ||
        event.target.closest('.editorPoiIcon, .leaflet-popup')) return;
    const containerPoint = pointAtEvent(event);
    const point = nearestRoutePoint(containerPoint);
    const pointHitRadius = event.pointerType === 'touch' ? 15 : (point && point.index === 0 ? 17 : 8);
    if (point && point.distance <= pointHitRadius) {
      pointerState = {
        pointerId: event.pointerId,
        type: 'point',
        index: point.index,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startedAt: Date.now(),
        mode: null
      };
    } else {
      const segment = nearestRouteSegment(containerPoint);
      if (!segment || segment.distance > 22) return;
      pointerState = {
        pointerId: event.pointerId,
        type: 'segment',
        segmentIndex: segment.segmentIndex,
        latlng: segment.latlng,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startedAt: Date.now(),
        mode: null
      };
    }
    const state = pointerState;
    state.longPressTimer = window.setTimeout(() => triggerLongPress(state), LONG_PRESS_MS);
    map.dragging.disable();
    event.preventDefault();
    event.stopPropagation();
    if (mapElement.setPointerCapture && event.pointerId !== undefined) {
      try { mapElement.setPointerCapture(event.pointerId); } catch (error) { console.warn(error); }
    }
  }

  function movePointer(event) {
    if (!pointerState || event.pointerId !== pointerState.pointerId) return;
    const state = pointerState;
    const moved = Math.hypot(event.clientX - state.startX, event.clientY - state.startY);
    if (!state.mode && moved > 10) {
      clearLongPressTimer(state);
      if (state.longPressTriggered) {
        removeLongPressPreview(state);
        if (state.type === 'point') map.closePopup();
        state.mode = 'pan';
      } else {
        state.mode = state.type === 'point' ? 'drag' : 'pan';
      }
    }
    if (state.mode === 'drag') {
      const latlng = map.mouseEventToLatLng(event);
      moveRoutePoint(state.index, latlng);
    } else if (state.mode === 'pan') {
      map.panBy([state.lastX - event.clientX, state.lastY - event.clientY], { animate: false });
    }
    state.lastX = event.clientX;
    state.lastY = event.clientY;
    event.preventDefault();
    event.stopPropagation();
  }

  function endPointer(event, cancelled) {
    if (!pointerState || event.pointerId !== pointerState.pointerId) return;
    const state = pointerState;
    if (!cancelled && !state.mode && Date.now() - state.startedAt >= LONG_PRESS_MS) {
      triggerLongPress(state);
    }
    pointerState = null;
    clearLongPressTimer(state);
    map.dragging.enable();
    if (mapElement.releasePointerCapture && event.pointerId !== undefined) {
      try {
        if (mapElement.hasPointerCapture(event.pointerId)) mapElement.releasePointerCapture(event.pointerId);
      } catch (error) { console.warn(error); }
    }
    event.preventDefault();
    event.stopPropagation();
    if (cancelled) {
      removeLongPressPreview(state);
      return;
    }
    suppressPointerClick(event);
    if (state.mode === 'drag') {
      updateDirtyState();
      return;
    }
    if (state.mode === 'pan') {
      removeLongPressPreview(state);
      return;
    }
    if (state.longPressTriggered) {
      if (state.type === 'segment') {
        removeLongPressPreview(state);
        insertPoint(state.segmentIndex, state.latlng);
      }
      return;
    }
    if (state.type === 'point') {
      deletePoint(state.index);
    } else {
      showDistanceAt(state);
    }
  }

  mapElement.addEventListener('pointerdown', beginPointer, true);
  mapElement.addEventListener('click', suppressMapClickEvent, true);
  window.addEventListener('pointermove', movePointer, true);
  window.addEventListener('pointerup', event => endPointer(event, false), true);
  window.addEventListener('pointercancel', event => endPointer(event, true), true);
  mapElement.addEventListener('contextmenu', event => {
    if (pointerState) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  map.on('click', event => {
    if (!editorReady) return;
    const nearest = nearestRouteSegment(map.latLngToContainerPoint(event.latlng));
    if (nearest && nearest.distance <= 22) showDistanceAt(nearest);
    else appendPoint(event.latlng);
  });
  map.on('zoomend', () => {
    if (routePoints.length) renderRoute(false);
  });

  function enableEditor(enabled) {
    editorReady = enabled;
    routeLoaded = enabled;
    ['routeTitle', 'menuToggle', 'downloadRoute', 'uploadRoute', 'saveRoute', 'clearRoute', 'zoomIn', 'zoomOut']
      .forEach(id => { $(id).disabled = !enabled; });
    $('saveRoute').disabled = !enabled || saving;
  }

  async function readLocalFile(file) {
    if (typeof file.text === 'function') return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read the selected file.'));
      reader.readAsText(file);
    });
  }

  async function importRoute(file) {
    if (file.size > WnBRoute.MAX_GPX_BYTES) {
      setStatus(T.EDITOR_FILE_TOO_LARGE, 'error');
      return;
    }
    try {
      const route = WnBRoute.parseGpx(await readLocalFile(file));
      routeTitle = route.title || file.name.replace(/\.gpx$/i, '') || T.EDITOR_NO_ROUTE_TITLE;
      $('routeTitle').value = routeTitle;
      setRoutePoints(route.points, true);
      setStatus(T.EDITOR_IMPORTED, 'success');
    } catch (error) {
      reportError(error, T.EDITOR_IMPORT_ERROR);
    }
  }

  function downloadRoute() {
    if (!routePoints.length) return;
    const blob = new Blob([WnBRoute.serializeGpx(routeTitle, routePoints)], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = WnBRoute.downloadFilename(routeTitle);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function clearRoute() {
    if (!routePoints.length || !window.confirm(T.EDITOR_CONFIRM_CLEAR)) return;
    setRoutePoints([], false);
    map.closePopup();
  }

  async function saveRoute() {
    if (!routeLoaded || saving) return;
    if (!isDirty()) {
      setStatus(T.EDITOR_NO_CHANGES, '');
      return;
    }
    if (routePoints.length === 0) {
      if (!serverRouteExists) {
        setStatus(T.EDITOR_NO_ROUTE_TO_DELETE, '');
        return;
      }
      if (!window.confirm(T.EDITOR_CONFIRM_DELETE)) return;
      const submittedState = currentState();
      const deletedTitle = C.NO_ROUTE_TITLE || T.EDITOR_NO_ROUTE_TITLE;
      const savedState = JSON.stringify({ title: deletedTitle, points: [] });
      saving = true;
      $('saveRoute').disabled = true;
      try {
        await post('delete');
        serverRouteExists = false;
        if (currentState() === submittedState) {
          routeTitle = deletedTitle;
          $('routeTitle').value = routeTitle;
          setRoutePoints([], false);
        }
        initialState = savedState;
        updateDirtyState();
        setStatus(T.EDITOR_DELETED, 'success');
      } catch (error) {
        reportError(error, T.EDITOR_SAVE_ERROR);
      } finally {
        saving = false;
        $('saveRoute').disabled = !editorReady;
      }
      return;
    }
    if (routePoints.length < 2) {
      setStatus(T.EDITOR_TOO_FEW_POINTS, 'error');
      return;
    }
    let normalizedPoints;
    try {
      normalizedPoints = WnBRoute.normalizePoints(routePoints, 2);
    } catch (error) {
      setStatus(T.EDITOR_TOO_FEW_POINTS, 'error');
      return;
    }
    if (serverRouteExists && !window.confirm(T.EDITOR_CONFIRM_OVERWRITE)) return;
    const submittedState = currentState();
    const savedState = JSON.stringify({ title: routeTitle, points: normalizedPoints });
    saving = true;
    $('saveRoute').disabled = true;
    try {
      const gpx = WnBRoute.serializeGpx(routeTitle, normalizedPoints);
      await post('save', { gpx });
      serverRouteExists = true;
      if (currentState() === submittedState) setRoutePoints(normalizedPoints, false);
      initialState = savedState;
      updateDirtyState();
      setStatus(T.EDITOR_SAVED, 'success');
    } catch (error) {
      reportError(error, T.EDITOR_SAVE_ERROR);
    } finally {
      saving = false;
      $('saveRoute').disabled = !editorReady;
    }
  }

  function openMenu() {
    $('editorMenu').hidden = false;
    $('menuToggle').setAttribute('aria-expanded', 'true');
    $('menuClose').focus();
  }

  function closeMenu() {
    $('editorMenu').hidden = true;
    $('menuToggle').setAttribute('aria-expanded', 'false');
    $('menuToggle').focus();
  }

  $('routeTitle').addEventListener('input', () => {
    routeTitle = $('routeTitle').value;
    updateDistance();
    updateDirtyState();
  });
  $('downloadRoute').addEventListener('click', downloadRoute);
  $('uploadRoute').addEventListener('click', () => $('gpxFile').click());
  $('gpxFile').addEventListener('change', async event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (isDirty() && !window.confirm(T.EDITOR_CONFIRM_REPLACE)) return;
    await importRoute(file);
  });
  $('clearRoute').addEventListener('click', clearRoute);
  $('saveRoute').addEventListener('click', saveRoute);
  $('zoomIn').addEventListener('click', () => map.zoomIn());
  $('zoomOut').addEventListener('click', () => map.zoomOut());
  $('fitRoute').addEventListener('click', fitWholeRoute);
  $('menuToggle').addEventListener('click', openMenu);
  $('menuClose').addEventListener('click', closeMenu);
  $('editorMenu').addEventListener('click', event => {
    if (event.target === $('editorMenu')) closeMenu();
  });
  document.querySelectorAll('.editorMenuLanguage button').forEach(button => {
    button.addEventListener('click', async () => {
      const nextLanguage = button.dataset.lang;
      try {
        T = await fetchTranslations(nextLanguage);
        language = nextLanguage;
        try { localStorage.setItem('lang', language); } catch (error) { console.warn(error); }
        applyTranslations();
        renderRoute(false);
      } catch (error) {
        reportError(error, T.EDITOR_LOAD_ERROR || 'Could not change language.');
      }
    });
  });
  window.addEventListener('beforeunload', event => {
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  });

  async function initialize() {
    enableEditor(false);
    try {
      const storedLanguage = localStorage.getItem('lang');
      if (storedLanguage && C.LANGS && Object.prototype.hasOwnProperty.call(C.LANGS, storedLanguage)) {
        language = storedLanguage;
      } else {
        language = /^pl\b/i.test(navigator.language || '') ? 'pl' : (C.DEFAULT_LANG || 'en');
      }
    } catch (error) {
      language = /^pl\b/i.test(navigator.language || '') ? 'pl' : (C.DEFAULT_LANG || 'en');
      console.warn(error);
    }
    try {
      T = await fetchTranslations(language);
    } catch (error) {
      console.error(error);
      language = C.DEFAULT_LANG || 'en';
      T = await fetchTranslations(language);
    }
    applyTranslations();
    try {
      await post('verify');
    } catch (error) {
      reportError(error, T.EDITOR_AUTH_ERROR);
      return;
    }
    try {
      await loadRoute();
    } catch (error) {
      reportError(error, T.EDITOR_LOAD_ERROR);
      return;
    }
    initialState = currentState();
    updateDirtyState();
    routeLoaded = true;
    editorReady = true;
    enableEditor(true);
    try {
      await loadPois();
    } catch (error) {
      reportError(error, T.EDITOR_POI_LOAD_ERROR);
    }
  }

  initialize().catch(error => {
    console.error(error);
    setStatus(T.EDITOR_LOAD_ERROR || 'Could not initialize the route editor.', 'error', 0);
    enableEditor(false);
  });
})();
