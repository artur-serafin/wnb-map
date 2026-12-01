(function (root) {
  'use strict';

  const badges = {
    zabka: '<circle cx="17" cy="17" r="16" fill="#1e9b4d" stroke="#fff" stroke-width="2"/>' +
      '<ellipse cx="17" cy="20" rx="9.5" ry="6.8" fill="#fff"/>' +
      '<circle cx="12.3" cy="12.6" r="4.3" fill="#fff"/><circle cx="21.7" cy="12.6" r="4.3" fill="#fff"/>' +
      '<circle cx="12.3" cy="12.9" r="1.9" fill="#14213d"/><circle cx="21.7" cy="12.9" r="1.9" fill="#14213d"/>' +
      '<path d="M11.8 20.8Q17 25.6 22.2 20.8" fill="none" stroke="#1e9b4d" stroke-width="1.7" stroke-linecap="round"/>',
    lody: '<circle cx="17" cy="17" r="16" fill="#ff7aa8" stroke="#fff" stroke-width="2"/>' +
      '<path d="M11 16h12l-6 12z" fill="#d98c3f"/>' +
      '<circle cx="17" cy="12.5" r="6.8" fill="#fff6e0"/><path d="M13.3 11.2a4 4 0 0 1 3-2.4" fill="none" stroke="#ff7aa8" stroke-width="1.5" stroke-linecap="round"/>',
    odpoczynek: '<circle cx="17" cy="17" r="16" fill="#6c63a8" stroke="#fff" stroke-width="2"/>' +
      '<path d="M8.5 14.5h17v4h-17zM10.5 18.5v7M23.5 18.5v7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    default: '<circle cx="17" cy="17" r="16" fill="#14213d" stroke="#fff" stroke-width="2"/>'
  };
  const colors = Object.freeze({ zabka: '#1e9b4d', lody: '#ff7aa8', odpoczynek: '#6c63a8', default: '#14213d' });

  function normalizeType(value) {
    return Object.prototype.hasOwnProperty.call(badges, value) ? value : 'default';
  }

  function badgeMarkup(type, order) {
    type = normalizeType(type);
    let markup = badges[type];
    if (type === 'default' && order != null) {
      markup += '<text x="17" y="17" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-size="13" font-weight="800">' +
        String(order).replace(/[&<>'"]/g, '') + '</text>';
    }
    return markup;
  }

  function iconSvg(type, order) {
    return '<svg viewBox="0 0 34 34" width="34" height="34">' + badgeMarkup(type, order) + '</svg>';
  }

  root.WnBMapIcons = Object.freeze({ badges: Object.freeze(badges), colors, normalizeType, badgeMarkup, iconSvg });
})(typeof globalThis !== 'undefined' ? globalThis : this);
