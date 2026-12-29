/* Connects the simulator to the planner. This is the only file of the add-on that the planner loads: it puts the button "Sail in 3D" on the map, and when you press it,
 * opens index.html of this folder over the planner and hands it the trip that is on the screen. */
(function () {
  'use strict';
  const own = document.currentScript.src, here = own.replace(/[^/]*$/, ''), version = (own.match(/\?v=\w+$/) || [''])[0]; let frame = null;      // version: on the web page every file has the number of the version in its address
  const css = document.createElement('style'); css.textContent = '#sail3d { background: #C2007B; color: #fff; } #sail3d svg { width: 15px; height: 15px; } #sail3d:focus-visible { outline-offset: -5px; outline-color: #fff; } #sim3d { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; z-index: 100; background: #9DB9C9; }'; document.head.append(css);
  const button = document.createElement('button'); button.type = 'button'; button.id = 'sail3d'; button.hidden = true; button.title = 'Sail the routes in real time, with a ghost boat on each of them'; button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 1v10H1.5C4 8.500 6 5 7 1zM8.500 3.500C11 5.500 12.500 8 13 11H8.500zM1 12.500h14L13 15H3z" fill="currentColor"/></svg>Sail in 3D';

  function open() {
    if (frame) return; const trip = window.PLANNER.trip(); if (!trip) return; const marks = window.PLANNER.marks(trip);
    frame = document.createElement('iframe'); frame.id = 'sim3d'; frame.title = 'Sail simulator'; frame.allow = 'fullscreen'; frame.trip = marks.then(l => ({ ...trip, marks: l })); frame.src = here + 'index.html' + version; document.body.append(frame); document.body.style.overflow = 'hidden'; frame.focus();
    try { history.pushState({ sim3d: true }, ''); } catch { /* opened from a folder */ }                                       // so that the back button of a phone closes the simulator and not the page
  }
  function close(back) { if (!frame) return; frame.remove(); frame = null; document.body.style.overflow = ''; button.focus(); if (back !== false) try { if (history.state && history.state.sim3d) history.back(); } catch { /* the same */ } }
  addEventListener('message', e => { if (!frame || e.source !== frame.contentWindow || !e.data) return; if (e.data.sim3d === 'ready') { const to = frame, ready = to.trip; to.trip = null; if (ready) ready.then(trip => { if (frame === to) { to.contentWindow.postMessage({ sim3d: 'trip', trip }, '*'); to.contentWindow.focus(); } }); } else if (e.data.sim3d === 'close') close(); else { frame.dataset.state = e.data.sim3d; if (e.data.text) frame.dataset.text = e.data.text; } });      // 'sailing' or 'failed', for the tests
  addEventListener('popstate', () => close(false)); button.onclick = open;
  // the planner makes itself known when it is ready
  const wait = setInterval(() => { if (!window.PLANNER) return; clearInterval(wait); document.querySelector('.view').append(button); window.PLANNER.onRoutes(there => { button.hidden = !there; }); }, 120);
})();
