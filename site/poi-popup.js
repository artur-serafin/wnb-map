(function (root) {
  'use strict';

  const MAX_WIDTH = 280;

  function formatDistance(km, locale) {
    if (km == null || (typeof km === 'string' && !km.trim())) return '';
    const value = Number(km);
    if (!Number.isFinite(value)) return '';
    return new Intl.NumberFormat(locale || 'en', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    }).format(value) + ' km';
  }

  function createContent(name, km, locale) {
    const title = typeof name === 'string' ? name.trim() : '';
    const distanceText = formatDistance(km, locale);

    const content = root.document.createElement('div');
    content.className = 'poiPopupContent';
    if (title) {
      const nameElement = root.document.createElement('span');
      nameElement.className = 'poiPopupName';
      nameElement.textContent = title;
      content.appendChild(nameElement);
    }
    if (distanceText) {
      const distance = root.document.createElement('span');
      distance.className = 'poiPopupDistance';
      distance.textContent = (title ? ' - ' : '') + distanceText;
      content.appendChild(distance);
    }
    return content;
  }

  root.WnBPoiPopup = Object.freeze({ MAX_WIDTH, createContent, formatDistance });
})(typeof globalThis !== 'undefined' ? globalThis : this);
