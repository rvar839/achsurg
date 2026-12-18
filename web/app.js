// Absite web app UI. Logic lives in core.js; progress is saved in this browser.
(function () {
  'use strict';

  var USERS = [
    { name: 'Achi', exam: 'absite', hash: 'c7349cb0d25b2d0c27f7f896c67b605fc51e207205db15c50cca2818448354d0' },
    { name: 'Mahe', exam: 'cdip', hash: '368c0eafc2fbd8da7ea98c0d0429b1e3292c4ef7914eeb6e47a11fa1c26b184d' },
    { name: 'Rahul', exam: 'cdip', hash: '45878fb4be730f671a50907dcdc8c4f78a5ea05cc4b586d98200e55c274c6f84' },
    { name: 'Meera', exam: 'absite', hash: '9367fb73c9f1d87053a4e03c77c288b804df94197be67706401a2751aa4bc496' },
    { name: 'Pooja', exam: 'absite', hash: '130400b0812eda744d8376680827ebb819dbe1103fd9241dd5bb9140f7c1c57d' },
    // `layout: 'qst'` swaps the study tabs for the Qstream tests demo in qst.js.
    { name: 'qst', exam: 'absite', layout: 'qst', hash: '3764469bf3831fd08a186948aab4cb45c9f3b25184de15ed9abb795040f84ba0' }
  ];
  // Each user studies for one focus exam. It decides the content in Learn, the domains and the goal.
  var EXAMS = {
    absite: {
      name: 'ABSITE', full: 'American Board of Surgery In-Training Examination', goal: 0.7,
      files: ['content/questions.json', 'content/cards.json'], chip: 'SCORE: ', domainTitle: 'By SCORE category, weakest first'
    },
    cdip: {
      name: 'CDIP', full: 'Certified Documentation Integrity Practitioner (AHIMA)', goal: 0.8,
      files: ['content/cdip-questions.json', 'content/cdip-cards.json'], chip: '', domainTitle: 'By exam domain',
      // AHIMA CDIP content outline (effective 06/01/2023): domains in exam order with their share of the exam.
      domains: [
        { name: 'Clinical Coding Practice', weight: '15-18%' },
        { name: 'Education and Leadership Development', weight: '21-26%' },
        { name: 'Record Review & Document Clarification', weight: '27-33%' },
        { name: 'CDI Metrics & Statistics', weight: '8-11%' },
        { name: 'Compliance', weight: '18-23%' }
      ]
    }
  };
  var QUESTION_SHARE = 0.35; // share of Learn items that are multiple-choice questions
  var LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  var app = document.getElementById('app');
  var library = null; // content for every exam, keyed by exam id
  var content = null; // the signed-in user's focus exam content
  var exam = null;
  var user = null;
  var qst = false; // true while the signed-in user has the Qstream tests layout
  var progress = Core.emptyProgress();
  var tab = 'learn';
  var login = { selected: null, failed: false };
  var learn = newLearn();

  // ---- Storage -----------------------------------------------------------

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    } catch (e) { /* private mode: keep working in memory */ }
    return null;
  }
  // ABSITE keeps the original key; other exams get their own, so progress never mixes between exams.
  function progressKey() {
    return 'absite.progress.' + user.toLowerCase() + (exam === EXAMS.absite ? '' : '.' + examId());
  }
  function examId() { return Object.keys(EXAMS).filter(function (k) { return EXAMS[k] === exam; })[0]; }
  function setUser(account) {
    user = account.name;
    exam = EXAMS[account.exam];
    content = library[account.exam];
    qst = account.layout === 'qst';
    if (qst) Qst.init({ library: library, exams: EXAMS, user: user, store: store });
    loadProgress();
  }
  function loadProgress() {
    progress = Core.emptyProgress();
    try {
      var saved = JSON.parse(store(progressKey()) || 'null');
      if (saved && saved.attempts && saved.cards) progress = Object.assign(progress, saved);
    } catch (e) { /* start fresh */ }
  }
  function save() { store(progressKey(), JSON.stringify(progress)); }

  // ---- Helpers -----------------------------------------------------------

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // `target` is the one blank this card tests; other blanks in the sentence are shown as plain text.
  function clozeHTML(text, revealed, target) {
    var k = -1;
    return Core.segments(text).map(function (s) {
      if (!s.cloze) return esc(s.text);
      k += 1;
      if (target !== undefined && k !== target) return esc(s.text);
      return revealed ? '<b class="cloze shown">' + esc(s.text) + '</b>'
                      : '<b class="cloze blank" aria-label="blank">&nbsp;</b>';
    }).join('');
  }
  function scoreClass(v) { return v >= content.goal ? 'good' : v >= 0.5 ? 'warn' : 'bad'; }
  // The exam domain shown on every question and flashcard: a CDIP domain, or the ABSITE SCORE category.
  function chip(item) { return '<span class="chip">' + esc(exam.chip + Core.domainOf(item)) + '</span>'; }
  // Signed change in percentage points, e.g. "+4.2".
  function points(v) {
    var n = Math.round(v * 1000) / 10;
    return (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n).toFixed(1);
  }
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ---- Learn: one continuous stream of questions and flashcards ----------

  function newLearn() {
    return { item: null, kind: null, selected: null, revealed: false, recent: [], lastQ: null, afterMiss: false };
  }

  // Unseen questions first, with missed ones mixed back in.
  function pickQuestion() {
    var last = Core.lastResults(progress);
    var all = content.questions;
    var unseen = all.filter(function (q) { return last[q.id] === undefined; });
    var missed = all.filter(function (q) { return last[q.id] === false; });
    var pool = all;
    if (unseen.length && (!missed.length || Math.random() < 0.75)) pool = unseen;
    else if (missed.length) pool = missed;
    var candidates = pool.filter(function (q) { return q.id !== learn.lastQ; });
    var from = candidates.length ? candidates : pool;
    return from[Math.floor(Math.random() * from.length)] || null;
  }

  // Cards never studied: missed-question cards first, then weak topics, then the rest.
  function newCards() {
    var fresh = Core.deck(content, progress).filter(function (c) { return !progress.cards[c.id]; });
    var weak = {};
    progress.attempts.forEach(function (a) { if (!a.correct) weak[a.topic] = true; });
    var fromMissed = fresh.filter(function (c) { return c.fromMissed; });
    var rest = shuffle(fresh.filter(function (c) { return !c.fromMissed; }));
    return fromMissed
      .concat(rest.filter(function (c) { return weak[c.topic]; }))
      .concat(rest.filter(function (c) { return !weak[c.topic]; }));
  }

  // Due cards first, then a new card, then whichever card is closest to due. Never a card whose
  // sentence was shown in the last few items or studied in the last 12 hours as a sibling blank
  // (seeing one blank filled in would give away the other).
  function pickCard() {
    var now = Date.now();
    var deck = Core.deck(content, progress);
    var blocked = {};
    learn.recent.forEach(function (parent) { blocked[parent] = true; });
    function free(c) { return !blocked[c.parent]; }
    var due = deck.filter(function (c) { return progress.cards[c.id] && progress.cards[c.id].due <= now && free(c); })
      .sort(function (a, b) { return progress.cards[a.id].due - progress.cards[b.id].due; });
    var fresh = newCards().filter(free);
    if (learn.afterMiss && fresh.length && fresh[0].fromMissed) return fresh[0];
    if (due.length) return due[0];
    var recent = now - 12 * 3600000;
    var studied = {};
    Object.keys(progress.cards).forEach(function (id) {
      if (progress.cards[id].last > recent) studied[id.replace(/\.\d+$/, '')] = true;
    });
    var unseen = fresh.filter(function (c) { return !studied[c.parent]; });
    if (unseen.length) return unseen[0];
    var rest = deck.filter(free);
    if (!rest.length) rest = deck;
    function dueAt(c) { return progress.cards[c.id] ? progress.cards[c.id].due : 0; }
    rest.sort(function (a, b) { return dueAt(a) - dueAt(b); });
    return rest[Math.floor(Math.random() * Math.min(10, rest.length))] || null;
  }

  function nextItem() {
    var q = null, card = null;
    if (!learn.afterMiss && Math.random() < QUESTION_SHARE) q = pickQuestion();
    if (!q) card = pickCard();
    if (!q && !card) q = pickQuestion();
    learn.afterMiss = false;
    learn.item = q || card;
    learn.kind = q ? 'q' : card ? 'c' : null;
    learn.selected = null;
    learn.revealed = false;
    if (q) learn.lastQ = q.id;
  }

  function choose(index) {
    var q = learn.item;
    if (learn.kind !== 'q' || learn.selected !== null || !q) return;
    learn.selected = index;
    var correct = index === q.answer;
    if (!correct) learn.afterMiss = true; // its key-point flashcard comes next
    var now = Date.now();
    Core.track(progress, content, now, function () { Core.recordAnswer(progress, q, correct, now); });
    save();
  }

  function answerCard(knew) {
    var card = learn.item;
    if (learn.kind !== 'c' || !card || !learn.revealed) return;
    var now = Date.now();
    Core.track(progress, content, now, function () { Core.recordReview(progress, card, knew, now); });
    save();
    learn.recent.push(card.parent);
    if (learn.recent.length > 6) learn.recent.shift();
    nextItem();
  }

  function questionHTML(q) {
    var answered = learn.selected !== null;
    var html = '<div class="row">' + chip(q) + '<span class="tag muted">Question</span></div>' +
      '<p class="stem">' + esc(q.stem) + '</p><div class="choices">';
    q.choices.forEach(function (choice, i) {
      var cls = 'choice';
      if (answered) cls += i === q.answer ? ' correct' : i === learn.selected ? ' wrong' : ' dim';
      html += '<button class="' + cls + '" data-action="choose" data-index="' + i + '">' +
        '<span class="letter">' + LETTERS[i] + '</span><span>' + esc(choice) + '</span></button>';
    });
    html += '</div>';
    if (answered) {
      var ok = learn.selected === q.answer;
      html += '<div class="panel">' +
        '<h3 class="' + (ok ? 'good' : 'bad') + '">' + (ok ? 'Correct' : 'Incorrect') + '</h3>' +
        '<p>' + esc(q.explanation) + '</p><hr>' +
        '<div class="label">Key point</div><p>' + clozeHTML(q.card.text, true) + '</p>' +
        (ok ? '' : '<p class="note">Its flashcard comes next</p>') + '</div>';
    }
    return { main: html, side: exam.name, actions: answered ? '<button class="btn primary" data-action="next">Next</button>' : '' };
  }

  function cardHTML(card) {
    var state = progress.cards[card.id];
    var points = (card.points && card.points.length ? card.points : [card.extra]);
    // Key-term cards hide the term and keep their two bullets on show as clues.
    var term = card.kind === 'term';
    var list = '<ul class="points">' + points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>';
    var html = '<div class="card' + (learn.revealed ? ' revealed' : '') + '" data-action="reveal">' +
      '<div class="row">' + chip(card) +
      '<span class="tag ' + (card.fromMissed ? 'warn' : 'muted') + '">' +
      (card.fromMissed ? 'Missed question' : !state ? 'New' : state.lapses ? 'Relearning' : 'Review') + '</span></div>' +
      '<p class="cloze-text' + (term ? ' term' : '') + '">' + clozeHTML(card.text, learn.revealed, card.target) + '</p>' +
      (learn.revealed || term ? list : '') +
      (learn.revealed ? '' : '<p class="hint">' + (term ? 'Name the term, then tap to check' : 'Tap to reveal') + '</p>') + '</div>';
    var off = learn.revealed ? '' : ' disabled';
    var now = Date.now();
    return {
      main: html,
      side: exam.name,
      actions: '<button class="btn bad two" data-action="dontknow"' + off + '><span>Don\'t know</span><small>again in ' +
               Core.formatInterval(Core.preview(state, false, now)) + '</small></button>' +
               '<button class="btn good two" data-action="know"' + off + '><span>Know</span><small>back in ' +
               Core.formatInterval(Core.preview(state, true, now)) + '</small></button>'
    };
  }

  function learnHTML() {
    if (!learn.item) return { main: '<p class="empty">There is nothing to study yet.</p>' };
    return learn.kind === 'q' ? questionHTML(learn.item) : cardHTML(learn.item);
  }

  // ---- Analytics ---------------------------------------------------------

  function ringHTML(score) {
    var r = 83, c = 2 * Math.PI * r;
    return '<div class="ring"><svg viewBox="0 0 200 200" aria-hidden="true">' +
      '<circle class="ring-track" cx="100" cy="100" r="' + r + '"/>' +
      '<circle class="ring-value ' + scoreClass(score) + '" cx="100" cy="100" r="' + r + '" ' +
      'stroke-dasharray="' + Math.max(0.5, score * c).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 100 100)"/>' +
      '<line class="ring-goal" x1="100" y1="6" x2="100" y2="28" transform="rotate(' + (360 * content.goal) + ' 100 100)"/>' +
      '</svg><div class="ring-label"><div class="score">' + Core.pct(score) + '</div>' +
      '<div class="goal">Goal ' + Core.pct(content.goal) + '</div></div></div>';
  }

  function domainsHTML(s) {
    var html = '<div class="label section">' + esc(exam.domainTitle) + '</div><div class="panel">';
    var listed = exam.domains ? s.domains : s.domains.filter(function (d) { return d.started; });
    listed.forEach(function (d) {
      var cls = scoreClass(d.score);
      html += '<div class="topic"><div class="row"><span>' + esc(d.name) + '</span>' +
        '<b class="' + cls + '">' + Core.pct(d.score) + '</b></div>' +
        '<div class="bar"><i class="bg-' + cls + '" style="width:' + Math.max(2, d.score * 100).toFixed(0) + '%"></i></div>' +
        (d.weight ? '<div class="muted small sub">' + esc(d.weight) + ' of the exam</div>' : '') + '</div>';
    });
    var untouched = exam.domains ? [] : s.domains.filter(function (d) { return !d.started; });
    if (!listed.length) html += '<p class="muted">Nothing studied yet.</p>';
    if (untouched.length) {
      html += '<p class="muted small">Not started: ' +
        esc(untouched.map(function (d) { return d.name; }).join(', ')) + '</p>';
    }
    return html + '</div>';
  }

  // Score over time as a single line, with the goal as a dashed reference.
  function trendChart(t) {
    var W = 320, H = 132, L = 6, R = 40, T = 12, B = 22;
    var x0 = t.series[0].day, x1 = Math.max(t.today, x0 + 7);
    var top = Math.min(1, Math.max(t.goal, t.series.reduce(function (m, p) { return Math.max(m, p.s); }, 0)) * 1.12);
    function x(day) { return L + (day - x0) / (x1 - x0) * (W - L - R); }
    function y(v) { return T + (1 - v / top) * (H - T - B); }
    var path = t.series.map(function (p, i) { return (i ? 'L' : 'M') + x(p.day).toFixed(1) + ' ' + y(p.s).toFixed(1); }).join(' ');
    var end = t.series[t.series.length - 1];
    var dots = t.series.length <= 31 ? t.series.slice(1).map(function (p) {
      return '<circle class="trend-dot" cx="' + x(p.day).toFixed(1) + '" cy="' + y(p.s).toFixed(1) + '" r="3.5">' +
        '<title>' + Core.dayLabel(p.day) + ': ' + Core.pct(p.s) + '</title></circle>';
    }).join('') : '';
    var gy = y(t.goal).toFixed(1), ey = y(end.s);
    // Keep the two right-hand labels from colliding.
    var labelY = Math.abs(ey - gy) < 13 ? (ey > gy ? +gy + 13 : +gy - 13) : ey;
    return '<svg class="trend" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Overall score over time, now ' +
      Core.pct(end.s) + ' against a goal of ' + Core.pct(t.goal) + '">' +
      '<line class="trend-base" x1="' + L + '" y1="' + y(0) + '" x2="' + (W - R) + '" y2="' + y(0) + '"/>' +
      '<line class="trend-goal" x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '"/>' +
      '<text class="trend-text" x="' + (W - R + 6) + '" y="' + (+gy + 4) + '">Goal</text>' +
      '<path class="trend-line" d="' + path + '"/>' + dots +
      '<circle class="trend-end" cx="' + x(end.day).toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="5"/>' +
      '<text class="trend-text strong" x="' + (W - R + 6) + '" y="' + (labelY + 4).toFixed(1) + '">' + Core.pct(end.s) + '</text>' +
      '<text class="trend-text" x="' + L + '" y="' + (H - 5) + '">Start</text>' +
      '<text class="trend-text" x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end">' +
      (x1 === t.today ? 'Today' : Core.dayLabel(x1)) + '</text></svg>';
  }

  function rateHTML(s) {
    var t = Core.trend(progress, s, content, Date.now());
    var goal = Core.pct(t.goal);
    var html = '<div class="label section">Rate of improvement</div><div class="panel">';
    var status = {
      atgoal: ['good', 'At goal', 'You have reached the ' + goal + ' goal. Keep reviewing to hold it.'],
      ahead: ['good', 'On pace', 'You are improving faster than the target rate.'],
      behind: ['bad', 'Behind pace', 'Raise your rate by ' + points(t.targetRate - (t.rate || 0)).replace('+', '') + ' points a week to hit the target.'],
      'new': ['muted', 'Just started', t.started ? 'Your weekly rate appears after two days of history.'
                                               : 'Study in Learn to start measuring your rate.']
    }[t.status];
    html += '<div class="metrics rate">' +
      '<div><b>' + (t.rate === null ? '--' : points(t.rate)) + '</b><span>Your rate, points/week</span></div>' +
      '<div><b>' + (t.gap > 0 ? points(t.targetRate) : '0.0') + '</b><span>Target rate, points/week</span></div></div>' +
      '<p class="pace"><b class="' + status[0] + '">' + status[1] + '.</b> ' + esc(status[2]) + '</p>';
    if (t.started) html += trendChart(t);

    function row(label, value) { return '<div class="row stat"><span>' + label + '</span><b>' + value + '</b></div>'; }
    html += '<hr>';
    if (t.rate !== null) html += row('Measured over', 'last ' + t.span + ' days');
    html += row('Today', points(t.todayGain) + ' points, ' + t.todayItems + (t.todayItems === 1 ? ' item' : ' items'));
    if (t.gap > 0) {
      html += row('Reach ' + goal + ' at your rate', t.projectedDay ? esc(Core.dayLabel(t.projectedDay)) : (t.rate === null ? 'Not enough data' : 'Not at this rate'));
      html += row('Target date', esc(Core.dayLabel(t.targetDay)) + ' (' + t.daysLeft + ' days)');
    }
    html += row('Study days, last 7', t.studyDays7 + ' of 7');
    html += row('Items per study day', t.studyDays7 ? Math.round(t.itemsPerStudyDay) : '--');
    html += row('Gain per 100 items', t.gainPer100 === null ? '--' : points(t.gainPer100) + ' points');
    if (t.lever && t.gap > 0) html += row('Most room to gain', esc(t.lever.name));
    html += '</div><p class="muted small">Points are percentage points of your overall score. ' +
      (t.hasExamDate ? 'The target rate gets you to ' + goal + ' by your exam date.'
        : (t.examPassed ? 'Your exam date has passed. ' : '') +
          'The target rate assumes an 8-week plan. Set your exam date in Settings for an exact target.') + '</p>';
    return html;
  }

  function analyticsHTML() {
    var s = Core.summarize(progress, content, Date.now());
    var html = '<div class="label section first">Overall</div>' + ringHTML(s.score) +
      '<p class="next">' + esc(s.hasData ? s.nextStep.replace('Keep going in the Qstream.', 'Keep going in Learn.').replace('Learn a new batch.', 'Keep going in Learn.') : 'Answer questions and review flashcards in Learn to build your score.') + '</p>' +
      '<div class="metrics">' +
      '<div><b>' + Core.pct(s.questionScore) + '</b><span>Questions ' + s.questionsSeen + '/' + s.questionsTotal + '</span></div>' +
      '<div><b>' + Core.pct(s.cardScore) + '</b><span>Cards ' + s.cardsSeen + '/' + s.cardsTotal + '</span></div>' +
      '<div><b>' + s.cardsDue + '</b><span>Due now</span></div></div>';

    html += domainsHTML(s) + rateHTML(s);
    if (!s.hasData) return { main: html };

    html += '<div class="label section">Insights</div><div class="panel">' +
      s.insights.map(function (line) { return '<p>' + esc(line) + '</p>'; }).join('') + '</div>';

    if (s.missed.length) {
      html += '<div class="label section">Review manually</div><div class="panel">';
      s.missed.slice(0, 12).forEach(function (m) {
        html += '<div class="missed"><div class="row"><span class="accent small strong">' + esc(m.topic) + '</span>' +
          '<span class="small ' + (m.resolved ? 'good' : 'bad') + '">' +
          (m.resolved ? 'Now correct' : 'Missed ' + m.misses + 'x') + '</span></div>' +
          '<p>' + esc(m.concept) + '</p></div>';
      });
      html += '</div>';
    }
    return { main: html, side: exam.name };
  }

  // ---- Settings & login --------------------------------------------------

  function settingsHTML() {
    return {
      main: '<div class="label section first">Focus exam</div><div class="panel">' +
        '<div class="exam">' + esc(exam.name) + '</div><p class="muted small">' + esc(exam.full) + '</p><hr>' +
        '<label class="row"><span>Exam date</span><input type="date" data-field="examdate" value="' +
        esc(progress.examDate || '') + '"></label></div>' +
        '<p class="muted small">Learn and Analytics follow your focus exam. The exam date sets your target rate in Analytics.</p>' +
        '<div class="label section">Account</div><div class="panel">' +
        '<div class="row"><span>Signed in as</span><b>' + esc(user) + '</b></div><hr>' +
        '<button class="link" data-action="signout">Sign out</button></div>' +
        '<p class="muted small">Progress is saved in this browser on this device. Use the same browser each time, and avoid private browsing.</p>' +
        '<div class="label section">About</div><div class="panel">' +
        '<a class="link" href="privacy.html">Privacy Policy</a><hr><a class="link" href="support.html">Support</a></div>'
    };
  }

  function loginHTML() {
    var html = '<div class="login"><h1>Absite</h1><p class="muted">Who\'s studying?</p><div class="users">';
    USERS.forEach(function (u) {
      html += '<button class="user' + (login.selected === u.name ? ' on' : '') + '" data-action="pick" data-name="' +
        esc(u.name) + '">' + esc(u.name) + '</button>';
    });
    html += '</div>';
    if (login.selected) {
      html += '<form data-form="login"><input id="passcode" type="password" placeholder="Passcode" ' +
        'autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false">' +
        (login.failed ? '<p class="bad small">Wrong passcode. Try again.</p>' : '') +
        '<button class="btn primary" type="submit">Unlock</button></form>';
    }
    return html + '</div>';
  }

  function unlock() {
    var input = document.getElementById('passcode');
    var account = USERS.filter(function (u) { return u.name === login.selected; })[0];
    if (!input || !account) return;
    if (Core.sha256('absite.v1:' + input.value) === account.hash) {
      setUser(account);
      store('absite.user', user);
      login = { selected: null, failed: false };
      startSession();
    } else {
      login.failed = true;
    }
  }

  function startSession() {
    tab = 'learn';
    learn = newLearn();
    if (!qst) nextItem();
  }

  // ---- Render ------------------------------------------------------------

  var TABS = [['learn', 'Learn'], ['analytics', 'Analytics'], ['settings', 'Settings']];

  function render(keepScroll) {
    if (!library) { app.innerHTML = '<p class="empty">Loading...</p>'; return; }
    if (!user) {
      document.body.classList.remove('wide');
      app.innerHTML = loginHTML();
      var input = document.getElementById('passcode');
      if (input) input.focus();
      return;
    }
    document.body.classList.toggle('wide', qst);
    if (qst) {
      var pane = document.querySelector('.qs-main');
      var top = keepScroll && pane ? pane.scrollTop : 0;
      var page = keepScroll ? window.scrollY : 0;
      app.innerHTML = Qst.html();
      document.querySelector('.qs-main').scrollTop = top;
      window.scrollTo(0, page);
      return;
    }
    var view = tab === 'learn' ? learnHTML() : tab === 'analytics' ? analyticsHTML() : settingsHTML();
    var title = TABS.filter(function (t) { return t[0] === tab; })[0][1];
    var main = document.querySelector('main');
    var scroll = keepScroll && main ? main.scrollTop : 0;
    app.innerHTML =
      '<header><span></span><h1>' + title + '</h1><span class="side">' + (view.side || '') + '</span></header>' +
      '<main>' + view.main + '</main>' +
      (view.actions ? '<div class="actions">' + view.actions + '</div>' : '') +
      '<nav>' + TABS.map(function (t) {
        return '<button data-action="tab" data-tab="' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</button>';
      }).join('') + '</nav>';
    document.querySelector('main').scrollTop = scroll;
  }

  app.addEventListener('click', function (event) {
    var el = event.target.closest('[data-action]');
    if (!el) {
      // An unrevealed flashcard: a tap anywhere above the answer buttons shows the answer.
      if (user && !qst && tab === 'learn' && learn.kind === 'c' && !learn.revealed &&
          !event.target.closest('nav, button')) {
        learn.revealed = true;
        render(true);
      }
      return;
    }
    var action = el.getAttribute('data-action');
    var keepScroll = false;
    if (qst && action !== 'signout') {
      var done = Qst.act(action, el);
      if (done) render(!done.top);
      return;
    }
    switch (action) {
      case 'pick': login.selected = el.getAttribute('data-name'); login.failed = false; break;
      case 'tab':
        tab = el.getAttribute('data-tab');
        if (tab === 'learn' && !learn.item) nextItem();
        break;
      case 'choose': choose(Number(el.getAttribute('data-index'))); keepScroll = true; break;
      case 'next': nextItem(); break;
      case 'reveal': if (learn.kind !== 'c' || learn.revealed) return; learn.revealed = true; keepScroll = true; break;
      case 'know': answerCard(true); break;
      case 'dontknow': answerCard(false); break;
      case 'signout': user = null; qst = false; exam = null; content = null; store('absite.user', null); progress = Core.emptyProgress(); break;
      default: return;
    }
    render(keepScroll);
  });

  // Swipe a revealed card: right = Know, left = Don't know.
  var touch = null;
  app.addEventListener('touchstart', function (event) {
    var el = event.target.closest('.card');
    if (!el || qst || tab !== 'learn' || learn.kind !== 'c' || !learn.revealed) { touch = null; return; }
    var t = event.touches[0];
    touch = { x: t.clientX, y: t.clientY, dx: 0, dy: 0, el: el };
  }, { passive: true });
  app.addEventListener('touchmove', function (event) {
    if (!touch) return;
    var t = event.touches[0];
    touch.dx = t.clientX - touch.x;
    touch.dy = t.clientY - touch.y;
    if (Math.abs(touch.dx) > Math.abs(touch.dy)) {
      touch.el.style.transform = 'translateX(' + touch.dx + 'px) rotate(' + (touch.dx / 40) + 'deg)';
      touch.el.style.boxShadow = '0 0 0 2px var(--' + (touch.dx > 0 ? 'good' : 'bad') + ')';
    }
  }, { passive: true });
  app.addEventListener('touchend', function () {
    if (!touch) return;
    var t = touch;
    touch = null;
    if (Math.abs(t.dx) > 80 && Math.abs(t.dx) > Math.abs(t.dy) * 1.5) {
      answerCard(t.dx > 0);
      render();
    } else {
      t.el.style.transform = '';
      t.el.style.boxShadow = '';
    }
  });

  // Keyboard on a computer: Space reveals, Right arrow = Know, Left arrow = Don't know.
  document.addEventListener('keydown', function (event) {
    if (!user || qst || tab !== 'learn' || learn.kind !== 'c' || !learn.item) return;
    if (event.target && event.target.tagName === 'INPUT') return;
    if (!learn.revealed && (event.key === ' ' || event.key === 'Enter')) { learn.revealed = true; }
    else if (learn.revealed && event.key === 'ArrowRight') { answerCard(true); }
    else if (learn.revealed && event.key === 'ArrowLeft') { answerCard(false); }
    else return;
    event.preventDefault();
    render(learn.kind === 'c' && learn.revealed);
  });

  app.addEventListener('change', function (event) {
    if (!user || event.target.getAttribute('data-field') !== 'examdate') return;
    var value = event.target.value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) progress.examDate = value; else delete progress.examDate;
    save();
  });

  app.addEventListener('submit', function (event) {
    event.preventDefault();
    unlock();
    render();
  });

  // ---- Start -------------------------------------------------------------

  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  render();
  var examIds = Object.keys(EXAMS);
  Promise.all(examIds.map(function (id) {
    return Promise.all(EXAMS[id].files.map(loadJSON));
  })).then(function (data) {
    library = {};
    examIds.forEach(function (id, i) {
      library[id] = { questions: data[i][0], cards: data[i][1], goal: EXAMS[id].goal, domains: EXAMS[id].domains };
    });
    var saved = store('absite.user');
    var account = USERS.filter(function (u) { return u.name === saved; })[0];
    if (account) {
      setUser(account);
      startSession();
    }
    render();
  }).catch(function () {
    app.innerHTML = '<p class="empty">Could not load the content. Check your connection and reload.</p>';
  });
})();
