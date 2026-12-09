// Collidoscope — controller profiles.
// Every page understands one "canonical" layout (the Axiom AIR Mini 32): knobs = CC 1–8, ⏹ 16, ⏵ 17, ⏺ 18,
// ▲ 19, ▼ 20, ▶ 21, ◀ 22, ● 23, sustain 64, pads = notes 36–43 on channel 10.
// A profile translates another controller into that layout. Profiles are learned once with a short wizard
// and stored in the browser, so every page (single, multitrack, song, studio) can use them.
(() => {
  'use strict';
  const LS = 'collidoscope.controllers.v1', LS_SEL = 'collidoscope.controller.sel';
  const STEPS = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ fn: 'k' + i, kind: 'knob', ask: `Turn knob ${i} to the right` })),
    { fn: 'play', kind: 'btn', ask: 'Press the button for PLAY (⏵)' },
    { fn: 'stop', kind: 'btn', ask: 'Press the button for STOP / panic (⏹)' },
    { fn: 'rec', kind: 'btn', ask: 'Press the button for RECORD (⏺)' },
    { fn: 'up', kind: 'btn', ask: 'Press a button for “knob row UP”' },
    { fn: 'down', kind: 'btn', ask: 'Press a button for “knob row DOWN”' },
    { fn: 'prev', kind: 'btn', ask: 'Press a button for PREVIOUS (◀ — track / selection)' },
    { fn: 'next', kind: 'btn', ask: 'Press a button for NEXT (▶ — track / selection)' },
    { fn: 'tap', kind: 'btn', ask: 'Press a button for TAP TEMPO (●)' },
    { fn: 'pad1', kind: 'pad', ask: 'Hit pad 1 (pads 1–8 then load presets)' },
  ];
  const CANON = { k1: 1, k2: 2, k3: 3, k4: 4, k5: 5, k6: 6, k7: 7, k8: 8, stop: 16, play: 17, rec: 18, up: 19, down: 20, next: 21, prev: 22, tap: 23 };
  const RESERVED = new Set([1, 2, 3, 4, 5, 6, 7, 8, 16, 17, 18, 19, 20, 21, 22, 23]);

  let profiles = load(), sel = localStorage.getItem(LS_SEL) || 'mini32';
  function load() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } }
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(profiles)); localStorage.setItem(LS_SEL, sel); } catch (e) { } };
  const virt = {};   // virtual absolute position for relative encoders

  // ---------- translation ----------
  function translate(d) {
    if (wiz) { feedWizard(d); return []; }
    const p = profiles[sel];
    if (!p) return [d];                                    // built-in Axiom AIR Mini 32: as is
    const t = d[0] & 0xf0, ch = (d[0] & 15) + 1;
    if (d[0] >= 0xF0) return [d];
    if (t === 0xB0) {
      const m = p.cc[ch + ':' + d[1]] || p.cc['*:' + d[1]];
      if (m) {
        if (m.fn[0] === 'k') {
          let v = d[2];
          if (m.rel) { const delta = m.rel === 'off64' ? v - 64 : v < 64 ? v : v - 128; virt[m.fn] = Math.max(0, Math.min(127, (virt[m.fn] ?? 64) + delta * 2)); v = virt[m.fn]; }
          return [[0xB0, CANON[m.fn], v]];
        }
        return d[2] > 0 ? [[0xB0, CANON[m.fn], 127], [0xB0, CANON[m.fn], 0]] : [];   // buttons: one clean press
      }
      return RESERVED.has(d[1]) ? [] : [d];                // keep e.g. the mod wheel from acting as knob 1
    }
    if (t === 0x90 || t === 0x80) {
      const m = p.note[ch + ':' + d[1]];
      if (m) return t === 0x90 && d[2] > 0 ? [[0xB0, CANON[m.fn], 127], [0xB0, CANON[m.fn], 0]] : [];
      if (p.pad && ch === p.pad.ch && d[1] >= p.pad.note && d[1] < p.pad.note + 8) return [[d[0] & 0xf0 | 9, 36 + d[1] - p.pad.note, d[2]]];
    }
    return [d];
  }

  // ---------- learn wizard ----------
  let wiz = null;
  function startWizard() {
    const name = prompt('Name for this controller', 'Axiom 61'); if (!name) return;
    wiz = { name, step: 0, prof: { name, cc: {}, note: {}, pad: null }, buf: [], timer: 0, last: '—' };
    showWizard();
  }
  function feedWizard(d) {
    if (d[0] >= 0xF0) return;
    const t = d[0] & 0xf0, ch = (d[0] & 15) + 1, st = STEPS[wiz.step]; if (!st) return;
    wiz.last = t === 0xB0 ? `CC ${d[1]} = ${d[2]} (ch ${ch})` : t === 0x90 ? `note ${d[1]} vel ${d[2]} (ch ${ch})` : t === 0xE0 ? 'pitch bend' : '…';
    if (st.kind === 'knob' && t === 0xB0) {
      if (wiz.buf.length && wiz.buf[0][1] !== d[1]) wiz.buf = [];
      wiz.buf.push(d);
      clearTimeout(wiz.timer);
      if (wiz.buf.length >= 6) finishKnob(); else wiz.timer = setTimeout(finishKnob, 900);
    } else if (st.kind === 'btn' && ((t === 0xB0 && d[2] > 0) || (t === 0x90 && d[2] > 0))) {
      const key = ch + ':' + d[1];
      if (t === 0xB0) wiz.prof.cc[key] = { fn: st.fn }; else wiz.prof.note[key] = { fn: st.fn };
      next();
    } else if (st.kind === 'pad' && t === 0x90 && d[2] > 0) {
      wiz.prof.pad = { ch, note: d[1] }; next();
    }
    renderWizard();
  }
  function finishKnob() {
    if (!wiz || !wiz.buf.length) return;
    const vals = wiz.buf.map(m => m[2]), first = wiz.buf[0], ch = (first[0] & 15) + 1;
    let rel = null;
    // an absolute knob sends each value once (60, 61, 62…); an endless encoder repeats a small step (65, 65, 66, 65…)
    const allIn = (a, b) => vals.every(v => v >= a && v <= b), repeats = new Set(vals).size < vals.length;
    if (repeats && allIn(65, 80)) rel = 'off64';                              // 64 = no move, 65+ = right
    else if (repeats && allIn(1, 16)) rel = 'twos';                           // 1+ = right, 127− = left
    wiz.prof.cc[ch + ':' + first[1]] = { fn: STEPS[wiz.step].fn, rel };
    wiz.buf = []; next(); renderWizard();
  }
  function next() { wiz.step++; if (wiz.step >= STEPS.length) finishWizard(); }
  function finishWizard() {
    const id = 'p' + Date.now().toString(36);
    profiles[id] = wiz.prof; sel = id; wiz = null; save(); hideWizard(); renderSelect();
  }
  // ---------- UI ----------
  let box = null;
  function showWizard() {
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:50;background:rgba(7,8,12,.88);display:flex;align-items:center;justify-content:center;font:14px/1.5 ui-monospace,Menlo,monospace;color:#d8dce6';
    box.innerHTML = `<div style="background:#0e1118;border:1px solid #2a2f3d;border-radius:12px;padding:24px 28px;width:min(520px,92vw)">
      <div style="color:#ffb84d;letter-spacing:.2em;font-size:12px">LEARN CONTROLLER · <span id="cmName"></span></div>
      <div id="cmStep" style="font-size:20px;margin:14px 0 6px"></div>
      <div id="cmHint" style="color:#7c8494;font-size:12px;min-height:34px"></div>
      <div style="height:6px;background:#1d2230;border-radius:3px;margin:14px 0"><div id="cmBar" style="height:6px;background:#ffb84d;border-radius:3px;width:0"></div></div>
      <div style="color:#7c8494;font-size:12px">last message: <span id="cmLast" style="color:#4dd2ff"></span></div>
      <div style="display:flex;gap:8px;margin-top:18px">
        <button id="cmSkip" style="background:#151821;color:#d8dce6;border:1px solid #2a2f3d;border-radius:6px;padding:6px 12px;font:inherit;cursor:pointer">Skip</button>
        <button id="cmBack" style="background:#151821;color:#d8dce6;border:1px solid #2a2f3d;border-radius:6px;padding:6px 12px;font:inherit;cursor:pointer">Back</button>
        <span style="flex:1"></span>
        <button id="cmCancel" style="background:#151821;color:#d8dce6;border:1px solid #2a2f3d;border-radius:6px;padding:6px 12px;font:inherit;cursor:pointer">Cancel</button>
      </div></div>`;
    document.body.appendChild(box);
    box.querySelector('#cmSkip').onclick = () => { clearTimeout(wiz.timer); wiz.buf = []; next(); if (wiz) renderWizard(); };
    box.querySelector('#cmBack').onclick = () => { if (wiz.step > 0) wiz.step--; wiz.buf = []; renderWizard(); };
    box.querySelector('#cmCancel').onclick = () => { wiz = null; hideWizard(); renderSelect(); };
    box.addEventListener('keydown', e => e.stopPropagation(), true);
    renderWizard();
  }
  function renderWizard() {
    if (!box || !wiz) return;
    const st = STEPS[wiz.step];
    box.querySelector('#cmName').textContent = wiz.name;
    box.querySelector('#cmStep').textContent = st ? `${wiz.step + 1}/${STEPS.length} · ${st.ask}` : 'done';
    box.querySelector('#cmHint').textContent = st && st.kind === 'knob' ? 'Turn it a little, clockwise. Endless encoders (relative) are detected automatically.'
      : st && st.kind === 'pad' ? 'The 8 pads are expected to send consecutive notes. Skip if you don’t want pads.'
      : 'If nothing shows up below, this button doesn’t send MIDI in the current preset — press Skip.';
    box.querySelector('#cmBar').style.width = (wiz.step / STEPS.length * 100) + '%';
    box.querySelector('#cmLast').textContent = wiz.last;
  }
  function hideWizard() { if (box) box.remove(); box = null; }

  let selEl = null;
  function renderSelect() {
    if (!selEl) return;
    selEl.innerHTML = `<option value="mini32">Axiom AIR Mini 32</option>` +
      Object.entries(profiles).map(([id, p]) => `<option value="${id}">${p.name.replace(/</g, '')}</option>`).join('') +
      `<option value="__learn">＋ Learn a controller…</option>` + (profiles[sel] ? `<option value="__del">✕ Delete “${profiles[sel].name.replace(/</g, '')}”</option>` : '');
    selEl.value = profiles[sel] ? sel : 'mini32';
  }
  function mount() {
    const slot = document.getElementById('ctlSlot'); if (!slot) return;
    selEl = document.createElement('select'); selEl.title = 'MIDI controller layout';
    selEl.onchange = () => {
      const v = selEl.value;
      if (v === '__learn') { renderSelect(); startWizard(); return; }
      if (v === '__del') { if (confirm('Delete this controller profile?')) { delete profiles[sel]; sel = 'mini32'; save(); } renderSelect(); return; }
      sel = v; save(); renderSelect();
    };
    selEl.addEventListener('keydown', e => e.stopPropagation());
    slot.appendChild(selEl); renderSelect();
  }
  addEventListener('storage', e => { if (e.key === LS || e.key === LS_SEL) { profiles = load(); sel = localStorage.getItem(LS_SEL) || 'mini32'; renderSelect(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  window.ColliMap = { translate, learn: startWizard, get profile() { return profiles[sel] ? profiles[sel].name : 'Axiom AIR Mini 32'; } };
})();
