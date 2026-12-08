// Monochrome line icons (24x24, stroke = currentColor). Keeps the UI one colour family.
const wrap = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${extra}</svg>`;
export const ICONS = {
  water:         wrap('<path d="M12 3.5c3.2 4.2 6 7.4 6 10.6a6 6 0 0 1-12 0c0-3.2 2.8-6.4 6-10.6z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2 2.4"/>'),
  food:          wrap('<path d="M5 8.5h14v9.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><ellipse cx="12" cy="8.5" rx="7" ry="2.5"/><path d="M5 12.5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>'),
  medical:       wrap('<rect x="3.5" y="6" width="17" height="14" rx="2"/><path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M12 10v6M9 13h6"/>'),
  shelter:       wrap('<path d="M3.5 11.5 12 4l8.5 7.5"/><path d="M6 10v9.5h12V10"/><path d="M10 19.5v-5h4v5"/>'),
  power:         wrap('<path d="M13 2.5 5.5 13.5H12l-1 8 7.5-11H12z"/>'),
  communication: wrap('<rect x="3.5" y="9" width="17" height="11" rx="2"/><path d="M7 9 17 4M7.5 13.5h6M16.5 15.5h.01"/><circle cx="16.5" cy="15.5" r="1.6"/>'),
  security:      wrap('<path d="M12 3 4.5 6v5.5c0 4.5 3.2 7.8 7.5 9.5 4.3-1.7 7.5-5 7.5-9.5V6z"/><path d="M9 12l2 2 4-4"/>'),
  reference:     wrap('<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v15H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 18.5a2 2 0 0 1 2-2H19M8.5 7.5h6"/>'),
  skills:        wrap('<path d="M14.5 4.5a4 4 0 0 0-5.3 5.3L3.5 15.5l5 5 5.7-5.7a4 4 0 0 0 5.3-5.3l-2.7 2.7-2.5-2.5z"/>'),
  people:        wrap('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.6-3.8 3.4-5.5 7-5.5s6.4 1.7 7 5.5"/>'),
  inventory:     wrap('<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>'),
  contacts:      wrap('<path d="M5 4.5h3.5l1.8 4.2-2.2 1.6a11 11 0 0 0 5.6 5.6l1.6-2.2 4.2 1.8V19a1.5 1.5 0 0 1-1.6 1.5C10.4 20 4 13.6 3.5 6.1A1.5 1.5 0 0 1 5 4.5z"/>'),
  recipes:       wrap('<path d="M4.5 10.5h15l-1 9.5h-13z"/><path d="M8 10.5a4 4 0 0 1 8 0M2.5 10.5h19M12 3.5v2"/>'),
  notes:         wrap('<path d="M4 20l4.2-1 10.6-10.6a2 2 0 0 0 0-2.8l-.4-.4a2 2 0 0 0-2.8 0L5 15.8z"/><path d="M13.5 7.5l3 3"/>'),
  log:           wrap('<path d="M5 6.5h14M5 12h14M5 17.5h9"/><circle cx="3" cy="6.5" r=".6" fill="currentColor"/>'),
  library:       wrap('<path d="M4 4.5h4v15H4zM9 4.5h4v15H9z"/><path d="m14.5 5.5 3.8-1 3.7 14.5-3.8 1z"/>'),
  maps:          wrap('<path d="m3.5 6 5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2z"/><path d="M9 4v14M15 6v14"/>'),
  ask:           wrap('<path d="M12 3.5c.6 4.2 2.3 6 6.5 6.5-4.2.6-6 2.3-6.5 6.5-.6-4.2-2.3-6-6.5-6.5 4.2-.6 6-2.3 6.5-6.5z"/><path d="M18.5 15.5c.3 1.6 1 2.3 2.5 2.5-1.6.3-2.3 1-2.5 2.5-.3-1.6-1-2.3-2.5-2.5 1.6-.3 2.3-1 2.5-2.5z"/>'),
  files:         wrap('<path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  export:        wrap('<rect x="3.5" y="13" width="17" height="7" rx="1.5"/><path d="M12 3.5v9M8.5 9l3.5 3.5L15.5 9M17 16.5h.01"/>'),
  clock:         wrap('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  search:        wrap('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
};
export const icon = k => ICONS[k] || '';
