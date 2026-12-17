/* ==========================================================
   HR Health Check (/hr-health-check.html)
   Edit the QUESTIONS, AREAS and OUTCOMES blocks to change copy
   or scoring. If scoring or questions change, bump QUESTION_SET
   so old and new rows can be told apart in Notion.

   The gate form posts JSON to the forms Worker's /health-check
   route (see /worker), which writes one row to the
   "HR Health Check Results" database. The endpoint comes from
   health_check_endpoint in _config.yml via the form's
   data-endpoint attribute. Empty endpoint = nothing is sent.

   Add ?test=1 to the page address to mark a submission as a
   test (Test is checked in Notion, analytics events are off).
   ========================================================== */
(function () {
  'use strict';

  var FORM = document.getElementById('hq-form');
  if (!FORM) return;
  var ENDPOINT = FORM.getAttribute('data-endpoint') || '';
  var QUESTION_SET = 'v1';
  var TEST = /[?&]test=1(&|$)/.test(location.search);
  var SAVE_ERROR = 'We couldn\u2019t save your details just now. Please try again, or email info@rx2solutions.com.';

  /* Analytics: step-level events so drop-off shows up in Google Analytics.
     No answers and no contact details are ever sent, only how far someone got. */
  function track(name, params) {
    if (TEST || typeof window.gtag !== 'function') return;
    try { window.gtag('event', name, params || {}); } catch (e) {}
  }

  /* ---------- Questions ----------
     kind "fit"    : scores whether HR outsourcing is the right model (points in "fit")
     kind "strain" : scores how much is strained today (v: 0 solid, 1 mostly set, 2 strained, 3 open gap)
     kind "multi"  : not scored, optional, passed to sales as context
  */
  var QUESTIONS = [
    { id: 'size', group: 'Your company', kind: 'fit',
      text: 'How many people work at your company?',
      options: [
        { t: '1 to 10', fit: 5 }, { t: '11 to 25', fit: 15 }, { t: '26 to 50', fit: 25 },
        { t: '51 to 100', fit: 30 }, { t: '101 to 250', fit: 22 }, { t: 'More than 250', fit: 8 }
      ] },
    { id: 'owner', group: 'Your company', kind: 'fit',
      text: 'Who handles HR today?',
      options: [
        { t: 'The owner or CEO', fit: 30 }, { t: 'An office manager or finance lead', fit: 30 },
        { t: 'One dedicated HR person', fit: 22 }, { t: 'A full HR team', fit: 5 },
        { t: 'An outside provider or PEO', fit: 15 }
      ] },
    { id: 'growth', group: 'Your company', kind: 'fit',
      text: 'What’s your headcount plan for the next 12 months?',
      options: [
        { t: 'Holding steady or shrinking', fit: 5 }, { t: 'Growing up to 10%', fit: 10 },
        { t: 'Growing 10% to 25%', fit: 16 }, { t: 'Growing more than 25%', fit: 20 }
      ] },
    { id: 'states', group: 'Your company', kind: 'fit',
      text: 'How many states do you have employees in?',
      hint: 'Count remote employees where they live.',
      options: [ { t: 'One', fit: 6 }, { t: 'Two or three', fit: 14 }, { t: 'Four or more', fit: 20 } ] },

    { id: 'handbook', group: 'Compliance', kind: 'strain', area: 'compliance',
      text: 'When was your employee handbook last reviewed?',
      options: [
        { t: 'Within the last year', v: 0 }, { t: 'One to two years ago', v: 1 },
        { t: 'More than two years ago', v: 2 }, { t: 'We don’t have one', v: 3 }
      ] },
    { id: 'rules', group: 'Compliance', kind: 'strain', area: 'compliance',
      text: 'When a state changes a leave or pay rule, how do you find out?',
      options: [
        { t: 'We track changes and update our policies', v: 0 },
        { t: 'Our payroll provider or attorney tells us', v: 1 },
        { t: 'Usually after it’s already in effect', v: 3 },
        { t: 'We’re not sure we do', v: 3 }
      ] },
    { id: 'onboarding', group: 'Onboarding', kind: 'strain', area: 'onboarding',
      text: 'What does a new hire’s first week look like?',
      options: [
        { t: 'A set plan, with paperwork done before day one', v: 0 },
        { t: 'Paperwork on day one, then a loose plan', v: 1 },
        { t: 'It depends on the manager', v: 2 },
        { t: 'We figure it out each time', v: 3 }
      ] },
    { id: 'payroll', group: 'Payroll and timekeeping', kind: 'strain', area: 'payroll',
      text: 'How much of payroll and timekeeping is done by hand?',
      options: [
        { t: 'Almost none. Our systems talk to each other', v: 0 },
        { t: 'Some re-keying between systems', v: 1 },
        { t: 'Hours are entered by hand every pay period', v: 2 },
        { t: 'Mostly spreadsheets and paper', v: 3 }
      ] },
    { id: 'benefits', group: 'Benefits', kind: 'strain', area: 'benefits',
      text: 'Who runs benefits enrollment and answers employee questions?',
      options: [
        { t: 'A dedicated person or broker, with a clear process', v: 0 },
        { t: 'A broker, with someone here filling in', v: 1 },
        { t: 'Whoever has time', v: 2 },
        { t: 'Nobody owns it', v: 3 }
      ] },
    { id: 'relations', group: 'Employee relations', kind: 'strain', area: 'relations',
      text: 'When an employee complaint comes in, what happens?',
      options: [
        { t: 'A trained person follows a documented process', v: 0 },
        { t: 'A manager handles it and keeps notes', v: 1 },
        { t: 'The owner or a senior leader steps in each time', v: 2 },
        { t: 'We deal with it as it comes, with nothing written down', v: 3 }
      ] },
    { id: 'recruiting', group: 'Recruiting', kind: 'strain', area: 'recruiting',
      text: 'How does hiring get done?',
      options: [
        { t: 'A recruiter or outside partner runs it, and roles fill on schedule', v: 0 },
        { t: 'Managers hire for themselves, and it mostly works', v: 1 },
        { t: 'Managers hire for themselves, and roles sit open', v: 2 },
        { t: 'Hiring stalls until someone finds the time', v: 3 }
      ] },
    { id: 'time', group: 'Leadership time', kind: 'strain', area: 'time',
      text: 'How many hours a week do your leaders spend on HR tasks?',
      hint: 'Add up everyone on the leadership team.',
      options: [
        { t: 'Under 2', v: 0, hrs: [0, 2] }, { t: '2 to 5', v: 1, hrs: [2, 5] },
        { t: '5 to 10', v: 2, hrs: [5, 10] }, { t: 'More than 10', v: 3, hrs: [10, null] }
      ] },

    { id: 'trigger', group: 'One last thing', kind: 'multi', optional: true,
      text: 'What prompted you to look into this today?',
      hint: 'Pick any that apply, or skip it.',
      options: [
        { t: 'We’re growing fast' }, { t: 'A compliance scare or audit' },
        { t: 'We lost our HR person' }, { t: 'A hard employee situation' },
        { t: 'Leaders are stretched thin' }, { t: 'Just exploring' }
      ] }
  ];

  /* ---------- Areas shown in the breakdown ---------- */
  var AREA_ORDER = ['compliance', 'onboarding', 'payroll', 'benefits', 'relations', 'recruiting', 'time'];
  var AREAS = {
    compliance: { label: 'Compliance',
      gap: 'Policies that lag behind state rules leave you exposed when a rule changes.',
      rx2: 'Handbooks, training, and audits kept current with employment law.' },
    onboarding: { label: 'Onboarding',
      gap: 'When every start is handled differently, new hires lose their first days to paperwork.',
      rx2: 'Guided onboarding with digital paperwork, so new hires start ready.' },
    payroll: { label: 'Payroll and timekeeping',
      gap: 'Hand-entered hours invite errors and take time every pay period.',
      rx2: 'Payroll, tax, and timekeeping in one platform with clean reporting.' },
    benefits: { label: 'Benefits',
      gap: 'Without an owner, enrollment questions land on whoever is nearby.',
      rx2: 'Plan design, enrollment, and employee questions handled for you.' },
    relations: { label: 'Employee relations',
      gap: 'Complaints handled without a written process are hard to stand behind later.',
      rx2: 'Structured support for grievances, feedback, and conflict.' },
    recruiting: { label: 'Recruiting',
      gap: 'Open roles cost output while managers recruit on the side.',
      rx2: 'Our staffing and search teams work as part of your HR function.' },
    time: { label: 'Leadership time',
      gap: 'Hours spent on HR tasks are hours not spent running the business.',
      rx2: 'Day-to-day HR runs in the background while leaders get reporting.' }
  };
  var LEVELS = [
    { label: 'Solid', cls: 'l0', width: 100 },
    { label: 'Mostly set', cls: 'l1', width: 72 },
    { label: 'Strained', cls: 'l2', width: 44 },
    { label: 'Open gap', cls: 'l3', width: 18 }
  ];

  /* ---------- The four results ---------- */
  var OUTCOMES = {
    strong: { label: 'Strong fit',
      title: 'HR outsourcing is a strong fit.',
      body: 'Your size and growth plan match where an outsourced HR function works well, and several areas need an owner today. A conversation about a full or near-full handoff is worth your time.' },
    partial: { label: 'Partial fit',
      title: 'A partial fit: hand off the gaps.',
      body: 'Parts of HR are working. A few areas need an owner, and you can outsource those without changing the rest.' },
    notyet: { label: 'Not yet',
      title: 'Probably not yet.',
      body: 'At your size, a payroll provider or a PEO may cover what you need. The gaps below are still worth closing as you grow, and we’re glad to point you in the right direction.' },
    working: { label: 'In-house is working',
      title: 'Your in-house HR is working.',
      body: 'You have structure in most areas, so HR outsourcing probably isn’t the right move today. If hiring is the pressure point, our staffing and search teams can help with that alone.' }
  };

  /* ---------- State ---------- */
  var KEY = 'rx2-hr-check-v1';
  var TOTAL = QUESTIONS.length;
  var SCORED = QUESTIONS.filter(function (q) { return !q.optional; }).length;
  var state = { step: -1, answers: {}, unlocked: false };
  var contact = null;
  var busy = false;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function load() {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (s && typeof s.step === 'number' && s.answers) state = s;
    } catch (e) {}
  }

  var views = { intro: $('hq-intro'), quiz: $('hq-quiz'), result: $('hq-result') };
  function show(name) {
    Object.keys(views).forEach(function (k) { views[k].hidden = (k !== name); });
    window.scrollTo(0, 0);
  }

  /* ---------- Questions ---------- */
  function renderQuestion() {
    var q = QUESTIONS[state.step];
    $('hq-group').textContent = q.group;
    $('hq-count').textContent = q.optional ? 'Optional' : 'Question ' + (state.step + 1) + ' of ' + SCORED;
    var pct = Math.round((state.step / TOTAL) * 100);
    $('hq-fill').style.width = pct + '%';
    $('hq-progress').setAttribute('aria-valuenow', String(pct));
    $('hq-kbd').hidden = false;

    var wrap = el('div', 'hq-slide');
    var h = el('h2', 'hq-q', q.text);
    h.id = 'hq-q-title';
    h.tabIndex = -1;
    wrap.appendChild(h);
    if (q.hint) wrap.appendChild(el('p', 'hq-hint', q.hint));

    var multi = q.kind === 'multi';
    var list = el('div', 'hq-opts');
    list.setAttribute('role', multi ? 'group' : 'radiogroup');
    list.setAttribute('aria-labelledby', 'hq-q-title');
    var chosen = state.answers[q.id];
    q.options.forEach(function (o, k) {
      var b = el('button', 'hq-opt');
      b.type = 'button';
      b.setAttribute('role', multi ? 'checkbox' : 'radio');
      var on = multi ? (Array.isArray(chosen) && chosen.indexOf(k) > -1) : chosen === k;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('data-k', String(k));
      b.appendChild(el('span', 'k', String(k + 1)));
      b.appendChild(el('span', null, o.t));
      list.appendChild(b);
    });
    wrap.appendChild(list);

    var body = $('hq-body');
    body.textContent = '';
    body.appendChild(wrap);

    var actions = $('hq-actions');
    actions.textContent = '';
    if (multi) {
      var skip = el('button', 'hq-link', 'Skip');
      skip.type = 'button';
      skip.setAttribute('data-hq', 'skip');
      skip.style.marginRight = '14px';
      var go = el('button', 'btn', 'See my result');
      go.type = 'button';
      go.setAttribute('data-hq', 'next');
      actions.appendChild(skip);
      actions.appendChild(go);
      $('hq-kbd').hidden = true;
    }
    try { h.focus({ preventScroll: true }); } catch (e) {}
  }

  function choose(k) {
    var q = QUESTIONS[state.step];
    if (!q || busy || k < 0 || k >= q.options.length) return;
    var buttons = $('hq-body').querySelectorAll('.hq-opt');
    if (q.kind === 'multi') {
      var arr = Array.isArray(state.answers[q.id]) ? state.answers[q.id].slice() : [];
      var at = arr.indexOf(k);
      if (at > -1) arr.splice(at, 1); else arr.push(k);
      arr.sort(function (a, b) { return a - b; });
      state.answers[q.id] = arr;
      buttons[k].setAttribute('aria-checked', at > -1 ? 'false' : 'true');
      save();
      return;
    }
    busy = true;
    state.answers[q.id] = k;
    Array.prototype.forEach.call(buttons, function (b, n) {
      b.setAttribute('aria-checked', n === k ? 'true' : 'false');
    });
    save();
    setTimeout(function () { busy = false; move(1); }, 240);
  }

  function move(d) {
    state.step += d;
    if (state.step < 0) {
      // Arrived straight from another page (a link ending in #start): Back on question 1 returns there.
      if (state.direct && history.length > 1) { state.step = 0; save(); history.back(); return; }
      state.step = -1; save(); show('intro'); return;
    }
    if (state.step >= TOTAL) { state.step = TOTAL; save(); renderResult(true); return; }
    save();
    if (views.quiz.hidden) show('quiz');
    renderQuestion();
    track('hr_check_step', { step: state.step + 1 });
  }

  /* ---------- Scoring ---------- */
  function compute() {
    var a = state.answers, fit = 0, sum = 0, areas = {}, hours = null;
    QUESTIONS.forEach(function (q) {
      var k = a[q.id];
      if (q.kind === 'multi' || typeof k !== 'number') return;
      var o = q.options[k];
      if (!o) return;
      if (q.kind === 'fit') { fit += o.fit; return; }
      sum += o.v;
      areas[q.area] = Math.max(areas[q.area] || 0, o.v);
      if (o.hrs) hours = o.hrs;
    });
    var sizeIdx = a.size;
    if (sizeIdx === 0) fit = Math.min(fit, 35);          // very small teams: cap the fit score
    var strain = Math.round((sum / 24) * 100);            // 8 strain questions, 3 points each

    var key;
    if (strain < 25) key = 'working';
    else if (sizeIdx === 0) key = 'notyet';
    else if (fit >= 60 && strain >= 45) key = 'strong';
    else key = 'partial';

    // Internal lead grade. Never shown to the visitor.
    var grade = 'C';
    if (key === 'strong') grade = (sizeIdx >= 2 && sizeIdx <= 4) ? 'A' : 'B';
    else if (key === 'partial' && sizeIdx >= 1) grade = 'B';

    var gaps = AREA_ORDER.filter(function (k) { return (areas[k] || 0) >= 2; })
      .sort(function (x, y) { return areas[y] - areas[x]; }).slice(0, 3);

    return { fit: fit, strain: strain, key: key, outcome: OUTCOMES[key], grade: grade, areas: areas, gaps: gaps, hours: hours };
  }
  function fitWord(n) { return n >= 60 ? 'High' : n >= 40 ? 'Moderate' : 'Low'; }
  function strainWord(n) { return n >= 45 ? 'High' : n >= 25 ? 'Moderate' : 'Low'; }

  /* ---------- Result ---------- */
  var LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 9V7A5 5 0 0 0 7 7v2H5v13h14V9h-2zM9 7a3 3 0 0 1 6 0v2H9V7z"/></svg>';

  function renderResult(fresh) {
    var r = compute();
    $('hq-r-title').textContent = r.outcome.title;
    $('hq-r-body').textContent = r.outcome.body;
    $('hq-fit-word').textContent = fitWord(r.fit);
    $('hq-fit-bar').style.width = Math.max(6, r.fit) + '%';
    $('hq-strain-word').textContent = strainWord(r.strain);
    $('hq-strain-bar').style.width = Math.max(6, r.strain) + '%';

    var locked = $('hq-locked');
    locked.textContent = '';
    AREA_ORDER.forEach(function (k) {
      var li = el('li');
      li.appendChild(el('span', null, AREAS[k].label));
      li.appendChild(el('i'));
      li.insertAdjacentHTML('beforeend', LOCK);
      locked.appendChild(li);
    });

    $('hq-gate').hidden = state.unlocked;
    $('hq-breakdown').hidden = !state.unlocked;
    if (state.unlocked) renderBreakdown(r);

    show('result');
    if (fresh) {
      track('hr_check_complete', { result: r.outcome.label });
      try { $('hq-r-title').focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function renderBreakdown(r) {
    var rows = $('hq-rows');
    rows.textContent = '';
    AREA_ORDER.forEach(function (k) {
      var lv = LEVELS[r.areas[k] || 0];
      var row = el('div', 'hq-row ' + lv.cls);
      row.appendChild(el('div', 'hq-rname', AREAS[k].label));
      var bar = el('div', 'hq-rbar');
      var fill = el('i');
      fill.style.width = lv.width + '%';
      bar.appendChild(fill);
      row.appendChild(bar);
      row.appendChild(el('div', 'hq-chip', lv.label));
      rows.appendChild(row);
    });

    var hrs = $('hq-hours');
    if (r.hours && r.hours[0] >= 2) {
      var lo = r.hours[0], hi = r.hours[1];
      $('hq-hours-num').textContent = hi ? (lo * 52) + ' to ' + (hi * 52) + ' hours' : (lo * 52) + '+ hours';
      $('hq-hours-text').textContent = 'You told us your leaders spend ' +
        (hi ? lo + ' to ' + hi : 'more than ' + lo) + ' hours a week on HR tasks. Over a year, that comes to ' +
        (hi ? (lo * 52) + ' to ' + (hi * 52) : 'more than ' + (lo * 52)) + ' hours of leadership time.';
      hrs.hidden = false;
    } else {
      hrs.hidden = true;
    }

    var gaps = $('hq-gaps');
    gaps.textContent = '';
    if (!r.gaps.length) {
      $('hq-gaps-section').hidden = true;
    } else {
      $('hq-gaps-section').hidden = false;
      $('hq-gaps-title').textContent = r.gaps.length === 1 ? 'One area to close first.' : 'The ' + ['', '', 'two', 'three'][r.gaps.length] + ' areas to close first.';
      r.gaps.forEach(function (k) {
        var card = el('div', 'card hq-gap');
        card.appendChild(el('h3', null, AREAS[k].label));
        card.appendChild(el('p', null, AREAS[k].gap));
        var fit = el('div', 'fit');
        fit.appendChild(el('b', null, 'How RX2 handles it: '));
        fit.appendChild(document.createTextNode(AREAS[k].rx2));
        card.appendChild(fit);
        gaps.appendChild(card);
      });
    }
  }

  /* ---------- What gets sent ---------- */
  function buildPayload(r) {
    var answers = {};
    QUESTIONS.forEach(function (q) {
      var k = state.answers[q.id];
      if (q.kind === 'multi') answers[q.id] = Array.isArray(k) ? k.map(function (n) { return q.options[n].t; }).join('; ') : '';
      else answers[q.id] = typeof k === 'number' ? q.options[k].t : '';
    });
    var c = contact || {};
    return {
      name: c.name || '', email: c.email || '', company: c.company || '', phone: c.phone || '',
      result: r.outcome.label, lead_grade: r.grade, fit_score: r.fit, strain_score: r.strain,
      top_gaps: r.gaps.map(function (k) { return AREAS[k].label; }).join('; '),
      leadership_hours_per_week: r.hours ? (r.hours[1] ? r.hours[0] + ' to ' + r.hours[1] : r.hours[0] + '+') : '',
      prompted_by: answers.trigger,
      answers: answers,
      page: location.pathname,
      question_set: QUESTION_SET,
      test: TEST,
      submitted_at: new Date().toISOString(),
      company_website: c.hp || ''
    };
  }

  /* ---------- Gate form ---------- */
  function setErr(id, msg) {
    var input = $(id), err = $(id + '-err');
    if (msg) { err.textContent = msg; err.hidden = false; input.setAttribute('aria-invalid', 'true'); }
    else { err.hidden = true; input.removeAttribute('aria-invalid'); }
  }

  var saveFails = 0;
  function formErr(msg) {
    var p = $('hq-form-err');
    p.textContent = msg || '';
    p.hidden = !msg;
  }

  FORM.addEventListener('submit', function (e) {
    e.preventDefault();
    formErr('');
    var name = $('hq-name').value.trim(), email = $('hq-email').value.trim(), company = $('hq-company').value.trim();
    var first = null;
    if (!name) { setErr('hq-name', 'Enter your name.'); first = first || 'hq-name'; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { setErr('hq-email', 'Enter a work email address.'); first = first || 'hq-email'; }
    if (!company) { setErr('hq-company', 'Enter your company name.'); first = first || 'hq-company'; }
    if (first) { $(first).focus(); return; }

    contact = { name: name, email: email, company: company, phone: $('hq-phone').value.trim(), hp: $('hq-website').value };
    var btn = $('hq-submit');
    function ready() { btn.disabled = false; btn.textContent = 'Show my breakdown'; }
    function open() {
      state.unlocked = true;
      save();
      renderResult(false);
      var t = $('hq-b-title');
      $('hq-breakdown').scrollIntoView({ behavior: 'smooth', block: 'start' });
      try { t.focus({ preventScroll: true }); } catch (err) {}
      ready();
    }
    if (!ENDPOINT) { open(); return; }
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Sending...';
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload(compute()))
    }).then(function (res) {
      if (res.ok) return { ok: true };
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { ok: false, status: res.status, data: data || {} };
      });
    }, function () {
      return { ok: false, status: 0, data: {} };
    }).then(function (out) {
      if (out.ok) { track('hr_check_lead'); open(); return; }

      // The server did not accept a contact field: point at it and let them fix it.
      var bad = out.status === 400 && Array.isArray(out.data.fields) ? out.data.fields : [];
      var msgs = { name: 'Enter your name.', email: 'Enter a work email address.', company: 'Enter your company name.' };
      var focus = null;
      bad.forEach(function (f) {
        if (!msgs[f]) return;
        setErr('hq-' + f, msgs[f]);
        focus = focus || 'hq-' + f;
      });
      if (focus) { ready(); $(focus).focus(); return; }

      // Our side failed. Ask once for a retry; after a second failure show the
      // breakdown anyway, so a visitor is never locked out by our outage.
      saveFails += 1;
      track('hr_check_save_failed', { attempt: saveFails });
      if (saveFails >= 2) { open(); return; }
      formErr(SAVE_ERROR);
      ready();
    });
  });

  ['hq-name', 'hq-email', 'hq-company'].forEach(function (id) {
    $(id).addEventListener('input', function () { setErr(id, ''); });
  });

  /* ---------- Clicks and keys ---------- */
  document.addEventListener('click', function (e) {
    var opt = e.target.closest('.hq-opt');
    if (opt) { choose(parseInt(opt.getAttribute('data-k'), 10)); return; }
    var b = e.target.closest('[data-hq]');
    if (!b) return;
    var act = b.getAttribute('data-hq');
    if (act === 'start') { state = { step: 0, answers: {}, unlocked: false }; contact = null; save(); show('quiz'); renderQuestion(); track('hr_check_start', { entry: 'intro' }); }
    else if (act === 'back') { if (!busy) move(-1); }
    else if (act === 'next') { move(1); }
    else if (act === 'skip') { state.answers[QUESTIONS[state.step].id] = []; move(1); }
    else if (act === 'retake') { state = { step: 0, answers: {}, unlocked: false, direct: state.direct }; contact = null; saveFails = 0; formErr(''); save(); FORM.reset(); show('quiz'); renderQuestion(); track('hr_check_start', { entry: 'retake' }); }
  });

  document.addEventListener('keydown', function (e) {
    if (views.quiz.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key >= '1' && e.key <= '9') { choose(parseInt(e.key, 10) - 1); }
  });

  /* ---------- Start ---------- */
  load();
  // A link to /hr-health-check.html#start skips the intro and opens on question 1.
  // Someone partway through picks up where they left off.
  if (location.hash === '#start') {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    var resumed = state.step >= 0 && state.step < TOTAL;
    if (!resumed) state = { step: 0, answers: {}, unlocked: false };
    state.direct = true;
    save();
    if (!resumed) track('hr_check_start', { entry: 'direct' });
  }
  if (state.step >= TOTAL) renderResult(false);
  else if (state.step >= 0) { show('quiz'); renderQuestion(); }
})();
