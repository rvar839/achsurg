// Qstream tests: the three-page demo shown to the user "qst".
//
//   Qstream    lists every source (question bank) it pulls from and generates a new test.
//   Current    tests that were started but not submitted. They can be resumed.
//   Completed  submitted tests with a percentage, and a review of correct and incorrect answers.
//
// Every test is multiple choice. Tests are saved in this browser under `absite.qst.<user>`:
//   { seq: 3, tests: [ { id, name, sample, sources: ['absite'], items: [{ s: 'absite', id: 'q001' }],
//                        answers: [0, null, 2], at: 0, created: ms, finished: ms | null } ] }
// `answers[i]` is the chosen choice index for `items[i]`, or null when unanswered.
(function (root) {
  'use strict';

  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  var SIZES = [5, 10, 20, 0]; // 0 = every question in the picked sources
  var PASS = 0.7;
  var PAGES = [
    ['qstream', 'Qstream', 'Sources and new test'],
    ['current', 'Current', 'Started, not finished'],
    ['completed', 'Completed', 'Scores and review']
  ];

  var sources = [];   // [{ id, name, full, file, questions, groups }]
  var byId = {};      // byId[sourceId][questionId] -> question
  var owner = '';
  var store = null;
  var data = { seq: 0, tests: [] };
  var ui = null;

  // ---- Logic (no DOM) ----------------------------------------------------

  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function groupOf(q) { return q.domain || q.score || q.topic; }

  // A source is one question bank. To add one, add an exam with a questions file to EXAMS in app.js.
  function buildSources(library, exams) {
    return Object.keys(exams).map(function (id) {
      var questions = library[id].questions;
      var counts = {};
      questions.forEach(function (q) { counts[groupOf(q)] = (counts[groupOf(q)] || 0) + 1; });
      var groups = Object.keys(counts).map(function (name) { return { name: name, count: counts[name] }; })
        .sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });
      return { id: id, name: exams[id].name, full: exams[id].full, file: exams[id].files[0], questions: questions, groups: groups };
    });
  }

  function pool(sourceIds) {
    var refs = [];
    sourceIds.forEach(function (s) {
      Object.keys(byId[s] || {}).forEach(function (id) { refs.push({ s: s, id: id }); });
    });
    return refs;
  }

  // `size` questions drawn at random, without repeats, from the picked sources. 0 means all of them.
  function createTest(sourceIds, size, now) {
    var refs = shuffle(pool(sourceIds));
    if (size > 0) refs = refs.slice(0, size);
    data.seq += 1;
    return {
      id: 't' + data.seq + '-' + now, name: 'Test ' + data.seq, sources: sourceIds.slice(), items: refs,
      answers: refs.map(function () { return null; }), at: 0, created: now, finished: null
    };
  }

  function question(test, i) { return byId[test.items[i].s][test.items[i].id]; }
  function answered(test) { return test.answers.filter(function (a) { return a !== null; }).length; }
  function isCorrect(test, i) { return test.answers[i] !== null && test.answers[i] === question(test, i).answer; }
  function correct(test) {
    var n = 0;
    test.items.forEach(function (_, i) { if (isCorrect(test, i)) n += 1; });
    return n;
  }
  function percent(test) { return test.items.length ? correct(test) / test.items.length : 0; }
  function current() { return data.tests.filter(function (t) { return !t.finished; }).sort(function (a, b) { return b.created - a.created; }); }
  function completed() { return data.tests.filter(function (t) { return t.finished; }).sort(function (a, b) { return b.finished - a.finished; }); }
  function find(id) { return data.tests.filter(function (t) { return t.id === id; })[0] || null; }

  // Example tests so every page has something to show the first time the demo is opened.
  function addSamples(now) {
    var day = 86400000;
    function sample(sourceIds, size, answeredCount, right, created, finished) {
      var t = createTest(sourceIds, size, created);
      t.sample = true;
      t.items.forEach(function (_, i) {
        if (i >= answeredCount) return;
        var q = question(t, i);
        t.answers[i] = i < right ? q.answer : (q.answer + 1) % q.choices.length;
      });
      t.at = Math.min(answeredCount, t.items.length - 1);
      t.finished = finished;
      data.tests.push(t);
    }
    var all = sources.map(function (s) { return s.id; });
    sample(all, 10, 10, 8, now - 3 * day, now - 3 * day + 14 * 60000);
    sample(all.slice(0, 1), 5, 5, 3, now - 2 * day, now - 2 * day + 6 * 60000);
    sample(all.slice(-1), 10, 4, 4, now - 3 * 3600000, null);
  }

  function load() {
    data = { seq: 0, tests: [] };
    var raw = store('absite.qst.' + owner);
    try {
      var saved = JSON.parse(raw || 'null');
      if (saved && saved.tests) {
        data.seq = saved.seq || saved.tests.length;
        // Drop any test that points at a question no longer in the content.
        data.tests = saved.tests.filter(function (t) {
          return t.items && t.answers && t.items.every(function (r) { return byId[r.s] && byId[r.s][r.id]; });
        });
      }
    } catch (e) { /* start fresh */ }
    if (!raw) { addSamples(Date.now()); save(); }
  }
  function save() { store('absite.qst.' + owner, JSON.stringify(data)); }

  function freshUI() {
    var pick = {};
    sources.forEach(function (s) { pick[s.id] = true; });
    return { page: 'qstream', pick: pick, size: 10, testId: null, reviewId: null, filter: 'all', confirm: null };
  }

  function init(options) {
    owner = options.user.toLowerCase();
    store = options.store;
    sources = buildSources(options.library, options.exams);
    byId = {};
    sources.forEach(function (s) {
      byId[s.id] = {};
      s.questions.forEach(function (q) { byId[s.id][q.id] = q; });
    });
    ui = freshUI();
    load();
  }

  // ---- Actions -----------------------------------------------------------

  function picked() { return sources.filter(function (s) { return ui.pick[s.id]; }).map(function (s) { return s.id; }); }

  // Returns true when the action belonged to this module. `top` asks the caller to scroll back to the top.
  function act(action, el) {
    var test = ui.testId ? find(ui.testId) : null;
    var arg = el ? el.getAttribute('data-arg') : null;
    var result = { top: true };
    switch (action) {
      case 'qs-page': ui.page = arg; ui.testId = null; ui.reviewId = null; ui.confirm = null; ui.filter = 'all'; break;
      case 'qs-source': ui.pick[arg] = !ui.pick[arg]; result.top = false; break;
      case 'qs-size': ui.size = Number(arg); result.top = false; break;
      case 'qs-generate':
        if (!picked().length) return result;
        test = createTest(picked(), ui.size, Date.now());
        data.tests.push(test);
        ui.page = 'current'; ui.testId = test.id; ui.confirm = null;
        break;
      case 'qs-resume': ui.page = 'current'; ui.testId = arg; ui.confirm = null; break;
      case 'qs-exit': ui.testId = null; ui.confirm = null; break;
      case 'qs-answer': if (test) { test.answers[test.at] = Number(arg); } result.top = false; break;
      case 'qs-goto': if (test) { test.at = Math.max(0, Math.min(test.items.length - 1, Number(arg))); ui.confirm = null; } break;
      case 'qs-submit':
        if (!test) break;
        if (answered(test) < test.items.length && ui.confirm !== 'submit') { ui.confirm = 'submit'; result.top = false; break; }
        test.finished = Date.now();
        ui.testId = null; ui.confirm = null; ui.page = 'completed'; ui.reviewId = test.id; ui.filter = 'all';
        break;
      case 'qs-cancel': ui.confirm = null; result.top = false; break;
      case 'qs-discard':
        if (ui.confirm !== 'discard:' + arg) { ui.confirm = 'discard:' + arg; result.top = false; break; }
        data.tests = data.tests.filter(function (t) { return t.id !== arg; });
        ui.confirm = null; result.top = false;
        break;
      case 'qs-review': ui.page = 'completed'; ui.reviewId = arg; ui.filter = 'all'; break;
      case 'qs-back': ui.reviewId = null; break;
      case 'qs-filter': ui.filter = arg; result.top = false; break;
      case 'qs-reset': data = { seq: 0, tests: [] }; addSamples(Date.now()); ui = freshUI(); break;
      case 'qs-clear': data = { seq: 0, tests: [] }; ui = freshUI(); break;
      default: return null;
    }
    save();
    return result;
  }

  // ---- Views -------------------------------------------------------------

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pct(v) { return Math.round(v * 100) + '%'; }
  function tone(v) { return v >= PASS ? 'good' : v >= 0.5 ? 'warn' : 'bad'; }
  function when(ms) {
    var d = new Date(ms);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' +
      d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  function sourceName(id) { return sources.filter(function (s) { return s.id === id; })[0].name; }
  function sourceNames(test) { return test.sources.map(sourceName).join(' + '); }
  function button(cls, action, arg, label, extra) {
    return '<button class="' + cls + '" data-action="' + action + '"' + (arg === null ? '' : ' data-arg="' + esc(arg) + '"') +
      (extra || '') + '>' + label + '</button>';
  }
  function pageHead(title, purpose) {
    return '<h1 class="qs-title">' + title + '</h1><p class="qs-lead">' + purpose + '</p>';
  }
  function sampleTag(test) { return test.sample ? ' <span class="qs-tag">Sample</span>' : ''; }
  function empty(title, text) {
    return '<div class="panel qs-empty"><b>' + title + '</b><p class="muted">' + text + '</p>' +
      button('btn inline', 'qs-page', 'qstream', 'Go to Qstream') + '</div>';
  }

  function qstreamHTML() {
    var ids = picked();
    var available = pool(ids).length;
    var count = ui.size > 0 ? Math.min(ui.size, available) : available;
    var total = pool(sources.map(function (s) { return s.id; })).length;

    var html = pageHead('Qstream', 'Qstream builds multiple-choice tests from the question banks listed below. ' +
      'Choose the sources, choose a length, and generate a test.');

    html += '<ol class="qs-steps">' +
      '<li><b>1. Generate</b><span>Qstream draws random questions from the sources you tick.</span></li>' +
      '<li><b>2. Take the test</b><span>It sits in Current until you submit it. Answers save as you go.</span></li>' +
      '<li><b>3. Review</b><span>Completed shows the percentage, and every correct and incorrect answer.</span></li></ol>';

    html += '<div class="label section">Sources Qstream pulls from (' + sources.length + ' banks, ' + total + ' questions)</div>' +
      '<div class="qs-sources">';
    sources.forEach(function (s) {
      var shown = s.groups.slice(0, 5).map(function (g) { return esc(g.name) + ' ' + g.count; }).join(' · ');
      var more = s.groups.length > 5 ? ' · and ' + (s.groups.length - 5) + ' more' : '';
      html += '<button class="panel qs-source' + (ui.pick[s.id] ? ' on' : '') + '" data-action="qs-source" data-arg="' + s.id +
        '" role="checkbox" aria-checked="' + (ui.pick[s.id] ? 'true' : 'false') + '">' +
        '<span class="qs-check" aria-hidden="true"></span>' +
        '<span class="qs-source-body"><span class="row"><b>' + esc(s.name) + '</b><b class="qs-num">' + s.questions.length + ' questions</b></span>' +
        '<span class="muted small">' + esc(s.full) + '</span>' +
        '<span class="small"><span class="muted">Format:</span> multiple choice, one best answer</span>' +
        '<span class="small"><span class="muted">' + s.groups.length + ' categories:</span> ' + shown + more + '</span>' +
        '<span class="small"><span class="muted">File:</span> <code>' + esc(s.file) + '</code></span></span></button>';
    });
    html += '</div>';

    html += '<div class="label section">Generate a new test</div><div class="panel">' +
      '<div class="label">Number of questions</div><div class="qs-chips">';
    SIZES.forEach(function (n) {
      html += button('qs-chip' + (ui.size === n ? ' on' : ''), 'qs-size', n, n ? n : 'All (' + available + ')');
    });
    html += '</div><p class="qs-summary">' + (ids.length
      ? '<b>' + count + ' multiple-choice questions</b>, picked at random from <b>' + esc(ids.map(sourceName).join(' + ')) +
        '</b> (' + available + ' available).'
      : '<span class="bad">Tick at least one source above.</span>') + '</p>' +
      button('btn inline', 'qs-generate', null, 'Generate new test', ids.length ? '' : ' disabled') +
      '<p class="muted small qs-after">The test opens straight away and is saved under Current.</p></div>';

    html += '<details class="qs-dev"><summary>Notes for the developer</summary><div class="panel small">' +
      '<p><b>Scope of this demo.</b> Three pages for the user "qst": Qstream (sources and test generation), ' +
      'Current (unfinished tests) and Completed (scored tests with review). Every question is multiple choice.</p>' +
      '<p><b>Code.</b> All of it is in <code>web/qst.js</code>; styles are the "Qstream tests" block in <code>web/app.css</code>. ' +
      'A user gets this layout with <code>layout: \'qst\'</code> in <code>USERS</code> in <code>web/app.js</code>.</p>' +
      '<p><b>Sources.</b> One source per exam in <code>EXAMS</code> in <code>web/app.js</code>. Add an exam with a questions file and it appears here.</p>' +
      '<p><b>Storage.</b> Tests are saved in this browser only, in <code>localStorage</code> under <code>absite.qst.' + esc(owner) +
      '</code>. There is no server yet, so tests do not follow the user to another device.</p>' +
      '<p><b>Grading.</b> Nothing is graded until the test is submitted. Unanswered questions count as incorrect. ' +
      'Scores of ' + pct(PASS) + ' or more are shown in green.</p>' +
      '<p><b>Sample data.</b> Tests tagged "Sample" are made up so each page has content on first sign-in.</p>' +
      '<div class="qs-btns">' + button('btn ghost inline', 'qs-reset', null, 'Reset to sample tests') +
      button('btn ghost inline', 'qs-clear', null, 'Delete all tests') + '</div></div></details>';
    return html;
  }

  // One row in a list of tests: optional leading block, then name and details, then `rest`.
  function testCard(test, lead, rest) {
    return '<div class="panel qs-test">' + lead + '<div class="qs-test-main"><div class="qs-test-name"><b>' + esc(test.name) + '</b>' +
      sampleTag(test) + '</div><div class="muted small">' + esc(sourceNames(test)) + ' · ' + test.items.length +
      ' questions · ' + (test.finished ? 'Completed ' + when(test.finished) : 'Started ' + when(test.created)) + '</div>' + rest;
  }

  function currentHTML() {
    var list = current();
    var html = pageHead('Current', 'Tests that were started but not submitted. Answers save as you go, so any test can be resumed where it was left.');
    if (!list.length) return html + empty('No tests in progress', 'Generate a test in Qstream and it will appear here until you submit it.');
    html += '<div class="label section">In progress (' + list.length + ')</div>';
    list.forEach(function (test) {
      var done = answered(test);
      var asking = ui.confirm === 'discard:' + test.id;
      html += testCard(test, '', '<div class="qs-progress"><div class="bar"><i class="bg-accent" style="width:' +
        (done / test.items.length * 100).toFixed(0) + '%"></i></div><span class="small">' + done + ' of ' + test.items.length +
        ' answered</span></div></div><div class="qs-test-side">' +
        (asking
          ? '<span class="small bad">Delete this test?</span>' + button('btn bad inline', 'qs-discard', test.id, 'Delete') +
            button('btn ghost inline', 'qs-cancel', null, 'Keep')
          : button('btn inline', 'qs-resume', test.id, 'Resume') + button('btn ghost inline', 'qs-discard', test.id, 'Discard')) +
        '</div></div>');
    });
    return html;
  }

  function takingHTML(test) {
    var i = test.at, q = question(test, i), total = test.items.length, done = answered(test);
    var html = button('qs-backlink', 'qs-exit', null, '&larr; Save and exit to Current') +
      '<div class="row qs-take-head"><h1 class="qs-title">' + esc(test.name) + sampleTag(test) + '</h1>' +
      '<span class="muted">Question ' + (i + 1) + ' of ' + total + '</span></div>' +
      '<div class="bar qs-take-bar"><i class="bg-accent" style="width:' + (done / total * 100).toFixed(0) + '%"></i></div>' +
      '<div class="row"><span class="chip">' + esc(sourceName(test.items[i].s) + ': ' + groupOf(q)) + '</span>' +
      '<span class="muted small">' + done + ' of ' + total + ' answered</span></div>' +
      '<p class="stem">' + esc(q.stem) + '</p><div class="choices">';
    q.choices.forEach(function (choice, c) {
      html += '<button class="choice' + (test.answers[i] === c ? ' picked' : '') + '" data-action="qs-answer" data-arg="' + c +
        '" aria-pressed="' + (test.answers[i] === c) + '"><span class="letter">' + LETTERS[c] + '</span><span>' + esc(choice) + '</span></button>';
    });
    html += '</div><div class="qs-btns">' +
      button('btn ghost inline', 'qs-goto', i - 1, 'Previous', i === 0 ? ' disabled' : '') +
      (i < total - 1 ? button('btn inline', 'qs-goto', i + 1, 'Next question') : '') +
      button('btn inline' + (i < total - 1 ? ' ghost' : ''), 'qs-submit', null, 'Submit test') + '</div>';
    if (ui.confirm === 'submit') {
      var left = total - done;
      html += '<div class="panel qs-confirm"><p><b>' + left + (left === 1 ? ' question is' : ' questions are') +
        ' unanswered</b> and will be marked incorrect.</p><div class="qs-btns">' +
        button('btn inline', 'qs-submit', null, 'Submit anyway') + button('btn ghost inline', 'qs-cancel', null, 'Keep working') + '</div></div>';
    }
    html += '<div class="label section">Jump to a question</div><div class="qs-grid">';
    test.items.forEach(function (_, n) {
      html += button('qs-cell' + (n === i ? ' on' : '') + (test.answers[n] !== null ? ' done' : ''), 'qs-goto', n, n + 1,
        ' aria-label="Question ' + (n + 1) + (test.answers[n] !== null ? ', answered' : ', not answered') + '"');
    });
    return html + '</div><p class="muted small qs-after">Filled squares are answered. Answers can be changed until the test is submitted; ' +
      'nothing is graded before then.</p>';
  }

  function completedHTML() {
    var list = completed();
    var html = pageHead('Completed', 'Submitted tests with their scores. Open a test to see which questions were correct and incorrect, with the explanations.');
    if (!list.length) return html + empty('No completed tests yet', 'Submit a test and its score will appear here.');
    var questions = 0, right = 0;
    list.forEach(function (t) { questions += t.items.length; right += correct(t); });
    html += '<div class="panel metrics qs-metrics"><div><b>' + list.length + '</b><span>Tests completed</span></div>' +
      '<div><b>' + pct(right / questions) + '</b><span>Overall score</span></div>' +
      '<div><b>' + right + ' / ' + questions + '</b><span>Questions correct</span></div></div>' +
      '<div class="label section">All completed tests (' + list.length + '), newest first</div>';
    list.forEach(function (test) {
      var p = percent(test), c = correct(test);
      html += testCard(test, '<div class="qs-score ' + tone(p) + '">' + pct(p) + '</div>', '<div class="small"><span class="good">' + c + ' correct</span> · <span class="bad">' +
          (test.items.length - c) + ' incorrect</span></div></div><div class="qs-test-side">' +
          button('btn inline', 'qs-review', test.id, 'Review answers') + '</div></div>');
    });
    return html;
  }

  function reviewHTML(test) {
    var total = test.items.length, c = correct(test), p = percent(test);
    var html = button('qs-backlink', 'qs-back', null, '&larr; All completed tests') +
      '<div class="panel qs-result"><div class="qs-score big ' + tone(p) + '">' + pct(p) + '</div><div>' +
      '<h1 class="qs-title">' + esc(test.name) + sampleTag(test) + '</h1>' +
      '<div class="muted small">' + esc(sourceNames(test)) + ' · Completed ' + when(test.finished) + '</div>' +
      '<div><span class="good strong">' + c + ' correct</span> · <span class="bad strong">' + (total - c) + ' incorrect</span> · ' + total + ' questions</div></div></div>';
    html += '<div class="qs-chips qs-filter">' +
      [['all', 'All', total], ['correct', 'Correct', c], ['incorrect', 'Incorrect', total - c]].map(function (f) {
        return button('qs-chip' + (ui.filter === f[0] ? ' on' : ''), 'qs-filter', f[0], f[1] + ' (' + f[2] + ')');
      }).join('') + '</div>';
    var shown = 0;
    test.items.forEach(function (ref, i) {
      var ok = isCorrect(test, i);
      if ((ui.filter === 'correct' && !ok) || (ui.filter === 'incorrect' && ok)) return;
      shown += 1;
      var q = question(test, i), mine = test.answers[i];
      html += '<div class="panel qs-item"><div class="row"><span class="strong">Question ' + (i + 1) + '</span>' +
        '<span class="qs-verdict ' + (ok ? 'good' : 'bad') + '">' + (ok ? 'Correct' : mine === null ? 'Not answered' : 'Incorrect') + '</span></div>' +
        '<span class="chip">' + esc(sourceName(ref.s) + ': ' + groupOf(q)) + '</span>' +
        '<p class="stem">' + esc(q.stem) + '</p><div class="choices">';
      q.choices.forEach(function (choice, n) {
        var cls = n === q.answer ? ' correct' : n === mine ? ' wrong' : ' dim';
        var mark = n === q.answer ? (n === mine ? 'Your answer, correct' : 'Correct answer') : n === mine ? 'Your answer' : '';
        html += '<div class="choice' + cls + '"><span class="letter">' + LETTERS[n] + '</span><span>' + esc(choice) +
          (mark ? '<small class="qs-mark">' + mark + '</small>' : '') + '</span></div>';
      });
      html += '</div><div class="label">Explanation</div><p class="small">' + esc(q.explanation) + '</p></div>';
    });
    if (!shown) html += '<p class="muted qs-after">No questions in this group.</p>';
    return html;
  }

  function html() {
    var counts = { qstream: sources.length, current: current().length, completed: completed().length };
    var taking = ui.page === 'current' && ui.testId ? find(ui.testId) : null;
    if (taking && taking.finished) taking = null;
    var reviewing = ui.page === 'completed' && ui.reviewId ? find(ui.reviewId) : null;
    var body = ui.page === 'qstream' ? qstreamHTML()
      : ui.page === 'current' ? (taking ? takingHTML(taking) : currentHTML())
      : (reviewing ? reviewHTML(reviewing) : completedHTML());
    return '<div class="qs"><aside class="qs-side"><div class="qs-brand">Absite<span>Qstream tests</span></div>' +
      '<div class="qs-navs" role="navigation">' + PAGES.map(function (p) {
        return '<button class="qs-nav' + (ui.page === p[0] ? ' on' : '') + '" data-action="qs-page" data-arg="' + p[0] + '"' +
          (ui.page === p[0] ? ' aria-current="page"' : '') + '><span><b>' + p[1] + '</b><small>' + p[2] + '</small></span>' +
          '<i>' + counts[p[0]] + '</i></button>';
      }).join('') + '</div>' +
      '<div class="qs-foot"><span class="muted small">Signed in as ' + esc(owner) + '</span>' +
      '<button class="link small" data-action="signout">Sign out</button></div></aside>' +
      '<section class="qs-main">' + body + '</section></div>';
  }

  var Qst = {
    init: init, act: act, html: html,
    // Exposed for tests.
    _state: function () { return { data: data, ui: ui, sources: sources }; },
    _correct: correct, _percent: percent, _answered: answered
  };
  root.Qst = Qst;
  if (typeof module !== 'undefined' && module.exports) module.exports = Qst;
})(typeof window !== 'undefined' ? window : globalThis);
