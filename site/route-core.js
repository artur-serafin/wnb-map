(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WnBRoute = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const EARTH_RADIUS_KM = 6371;
  const MAX_GPX_BYTES = 2000000;
  const MAX_ROUTE_POINTS = 5000;

  function normalizePoints(points, minimumCount) {
    if (!Array.isArray(points)) throw new Error('GPX points must be a list.');
    const normalized = [];
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (!Array.isArray(point) || point.length < 2) {
        throw new Error('Invalid GPX coordinates at point ' + (i + 1) + '.');
      }
      const rawLat = point[0], rawLon = point[1];
      if ((typeof rawLat !== 'number' && typeof rawLat !== 'string') ||
          (typeof rawLon !== 'number' && typeof rawLon !== 'string')) {
        throw new Error('Invalid GPX coordinates at point ' + (i + 1) + '.');
      }
      const latText = String(rawLat).trim(), lonText = String(rawLon).trim();
      const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
      if (!decimal.test(latText) || !decimal.test(lonText)) {
        throw new Error('Invalid GPX coordinates at point ' + (i + 1) + '.');
      }
      const lat = Number(latText), lon = Number(lonText);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new Error('Invalid GPX coordinates at point ' + (i + 1) + '.');
      }
      const previous = normalized[normalized.length - 1];
      if (!previous || previous[0] !== lat || previous[1] !== lon) {
        normalized.push([lat, lon]);
        if (normalized.length > MAX_ROUTE_POINTS) {
          throw new Error('GPX track exceeds ' + MAX_ROUTE_POINTS + ' distinct points.');
        }
      }
    }
    if (normalized.length < minimumCount) {
      throw new Error('GPX track must contain at least ' + minimumCount + ' distinct point(s).');
    }
    return normalized;
  }

  function distanceKm(a, b) {
    const radians = Math.PI / 180;
    const lat1 = Number(a[0]), lon1 = Number(a[1]);
    const lat2 = Number(b[0]), lon2 = Number(b[1]);
    const dLat = (lat2 - lat1) * radians;
    const dLon = (lon2 - lon1) * radians;
    const haversine = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, haversine)));
  }

  function cumulativeDistances(points) {
    const normalized = normalizePoints(points, 2);
    const cumulativeKm = [0];
    for (let i = 1; i < normalized.length; i++) {
      cumulativeKm.push(cumulativeKm[i - 1] + distanceKm(normalized[i - 1], normalized[i]));
    }
    return cumulativeKm;
  }

  function parseGpx(xml) {
    if (typeof xml !== 'string') throw new Error('GPX content must be text.');
    if (new root.Blob([xml]).size > MAX_GPX_BYTES) throw new Error('GPX file exceeds 2 MB.');
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('GPX must not contain DOCTYPE or ENTITY declarations.');
    if (!root.DOMParser) throw new Error('This browser does not support GPX parsing.');
    const document = new root.DOMParser().parseFromString(xml, 'application/xml');
    if (document.getElementsByTagName('parsererror').length ||
        !document.documentElement || document.documentElement.localName !== 'gpx') {
      throw new Error('Invalid GPX XML.');
    }
    const track = document.getElementsByTagName('trk')[0];
    if (!track) throw new Error('GPX does not contain a track.');
    const nameElement = track.getElementsByTagName('name')[0];
    const points = [];
    for (const point of track.getElementsByTagName('trkpt')) {
      points.push([point.getAttribute('lat'), point.getAttribute('lon')]);
    }
    const normalized = normalizePoints(points, 2);
    const cumulativeKm = cumulativeDistances(normalized);
    return {
      title: nameElement ? nameElement.textContent.trim() : '',
      points: normalized,
      cumulativeKm,
      distanceKm: cumulativeKm[cumulativeKm.length - 1]
    };
  }

  function escapeXml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function xmlCoordinate(value) {
    return value.toFixed(8).replace(/\.?0+$/, '');
  }

  function serializeGpx(title, points) {
    const normalized = normalizePoints(points, 1);
    const trackPoints = normalized.map(point =>
      '      <trkpt lat="' + xmlCoordinate(point[0]) + '" lon="' + xmlCoordinate(point[1]) + '"/>'
    ).join('\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<gpx version="1.1" creator="Wtorek na Bulwarach" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      '  <trk>\n' +
      '    <name>' + escapeXml(title) + '</name>\n' +
      '    <trkseg>\n' + trackPoints + '\n' +
      '    </trkseg>\n' +
      '  </trk>\n' +
      '</gpx>\n';
  }

  function downloadFilename(title) {
    const safeTitle = (title || '')
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/\.gpx$/i, '')
      .replace(/^[.-]+|[.-]+$/g, '');
    return (safeTitle || 'trasa') + '.gpx';
  }

  return {
    cumulativeDistances,
    distanceKm,
    downloadFilename,
    MAX_GPX_BYTES,
    MAX_ROUTE_POINTS,
    normalizePoints,
    parseGpx,
    serializeGpx
  };
});
