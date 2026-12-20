(function () {
  'use strict';
  var M = window.M1U;
  var S = M.site;

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function link(url) { return url; }

  function currentPath() {
    var p = location.pathname.replace(/index\.html$/, '');
    return p.endsWith('/') ? p : p + '/';
  }

  function pointsHere(url) {
    if (!url) return true;
    var path = url.split('#')[0] || '/';
    if (!path.endsWith('/')) path += '/';
    return path === currentPath() && currentPath() !== '/';
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function fmtDate(iso, withWeekday) {
    if (!iso) return '';
    var p = iso.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var opts = { month: 'long', day: 'numeric', year: 'numeric' };
    if (withWeekday) opts.weekday = 'long';
    return d.toLocaleDateString('en-US', opts);
  }

  function visible(item) { return true; }

  function statusPill(key, label, map) {
    var text = label || (map || M.statuses)[key];
    if (!key || !text) return '';
    return '<span class="status status--' + esc(key) + '">' + esc(text) + '</span>';
  }

  function pillFor(item, key, label, map) { return statusPill(key, label, map); }

  function action(cfg, fallbackHref) {
    if (!cfg) return '';
    var href = cfg.href || fallbackHref || null;
    if (href) {
      var ext = /^https?:/.test(href);
      return '<a class="m-btn m-btn--primary" href="' + esc(link(href)) + '"' +
        (ext ? ' target="_blank" rel="noopener" aria-label="' + esc(cfg.label) + ' (opens in a new tab)"' : '') + '>' + esc(cfg.label) + '</a>';
    }
    
    return '';
  }

  function learnMore(url, label, name) {
    if (!url || pointsHere(url)) return '';
    return '<a class="m-btn m-btn--secondary" href="' + esc(link(url)) + '" aria-label="' +
      esc((label || 'Learn more') + ': ' + name) + '">' + esc(label || 'Learn more') + '</a>';
  }

  function paragraphs(list) {
    return (list || []).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('');
  }

  function actions(html) {
    return html.trim() ? '<div class="m-card-actions">' + html + '</div>' : '';
  }

  function kindLabel(item) { return M.relationships[item.relationship] || ''; }

  function grid(el, n, cols) {
    var max = +cols || 3;
    var c = Math.max(1, Math.min(max, n === 4 && max === 3 ? 2 : n));
    el.className = 'card-grid ' + ['', 'is-single', 'is-two', 'is-three', 'is-four'][c];
  }

  function setGroup(el, show) {
    var wrap = el.closest('[data-m1u-group]');
    if (wrap) wrap.hidden = !show;
    el.hidden = !show;
  }

  function hasImpact() { return M.impact.length > 0; }

  function eventStatus(e) {
    var st = String(e.status || 'scheduled').toLowerCase();
    return st === 'cancelled' ? 'canceled' : st;
  }
  function eventEnd(e) { return e.endDate || e.date; }
  function datePassed(e) { return eventEnd(e) < today(); }
  function allEvents() { return (M.events || []).filter(function (e) { return visible(e, true); }); }

  function eventPlacement(e) {
    var st = eventStatus(e);
    if (st === 'completed') return 'past';
    if (st === 'postponed') return 'upcoming';
    if (st === 'canceled') return datePassed(e) ? 'hidden' : 'upcoming';
    return datePassed(e) ? 'past' : 'upcoming';
  }

  function nonEmpty(a) { return !!(a && a.length); }

  function speakerName(sp) { return typeof sp === 'string' ? sp : (sp && sp.name) || ''; }
  function speakerNames(e) { return (e.speakers || []).map(speakerName).filter(Boolean).join(' and '); }
  function speakerProfiles(e) { return (e.speakers || []).filter(function (sp) { return sp && typeof sp === 'object' && (sp.title || sp.bio); }); }
  function hasFlyer(e) { return !!(e.flyer && e.flyer.src); }

  function recapVisible(e) {
    return !!(e.recap && nonEmpty(e.recap.text) && visible(e.recap, true) && datePassed(e));
  }

  function hasDetails(e) {
    if (eventStatus(e) === 'canceled') return false;
    return recapVisible(e) || nonEmpty(e.photos) || !!(e.recording && e.recording.href) || nonEmpty(e.resources) || nonEmpty(e.outcomes) ||
      nonEmpty(e.topics) || nonEmpty(speakerProfiles(e)) || hasFlyer(e);
  }
  function eventUrl(e) { return '/events/' + e.id + '/'; }
  function upcomingEvents() {
    return allEvents().filter(function (e) { return eventPlacement(e) === 'upcoming'; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }

  function pastEvents() {
    return allEvents().filter(function (e) { return eventPlacement(e) === 'past'; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  function eventButton(e) {
    var st = eventStatus(e);
    if (st === 'scheduled' && eventPlacement(e) === 'upcoming') return e.registration || null;
    if (st === 'postponed' || st === 'canceled') return e.statusLink || null;
    return null;
  }
  function eventById(id) { return (M.events || []).filter(function (e) { return e.id === id; })[0] || null; }
  function eventWhen(e) { return fmtDate(e.date, true) + (e.time ? ' at ' + e.time : ''); }

  function linkedEventState(item) {
    var e = item.eventId ? eventById(item.eventId) : null;
    if (!e) return null;
    var st = eventStatus(e);
    if (st === 'postponed') return 'postponed';
    if (st === 'canceled') return datePassed(e) ? null : 'canceled';
    if (!e.registration) return null;
    if (st === 'scheduled' && !datePassed(e)) return 'open';
    return null;
  }
  function registrationClosed(item) {
    var s = linkedEventState(item);
    return !!s && s !== 'open';
  }

  function eventDetails(e, compact) {
    if (!e) return '';
    if (compact) {
      var p = e.date.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
      var short = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      return '<p class="m-card-when"><span aria-hidden="true">📅</span><span>' + esc(short) +
        (e.time ? ' · <span class="nowrap">' + esc(e.time) + '</span>' : '') + '</span></p>';
    }
    return '<dl class="m-card-meta m-card-event">' +
      metaRow('Next session', e.title) +
      metaRow('Date', fmtDate(e.date, true)) +
      metaRow('Time', e.time) +
      metaRow('Location', e.location) +
      metaRow('Topic', e.topic) +
      metaRow('Format', e.format) +
      metaRow(e.speakerLabel || 'Speakers', speakerNames(e)) +
    '</dl>';
  }

  function initiativeCard(item, variant) {
    var full = variant === 'full';
    var closed = registrationClosed(item);
    var linked = linkedEventState(item);
    var status = linked === 'postponed' ? 'postponed' : linked === 'canceled' ? 'canceled' : closed ? 'closed' : item.status;
    var emphasis = status === 'active' || status === 'registration';
    return '' +
      '<article class="m-card' + (emphasis ? ' is-emphasis' : '') + '"' + (full ? ' id="' + esc(item.id) + '"' : '') + '>' +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(kindLabel(item)) + '</span>' +
          pillFor(item, status, closed ? null : item.statusLabel) + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(item.name) + '</h3>' +
          (full && item.detailsReplaceSummary ? '' : '<p>' + esc(item.summary) + '</p>') +
          (full ? paragraphs(item.details) : '') +
          eventDetails(item.eventId && eventById(item.eventId) && eventPlacement(eventById(item.eventId)) === 'upcoming' ? eventById(item.eventId) : null, !full) +
        '</div>' +
        actions(learnMore(item.learnMore, item.learnMoreLabel, item.name) + eventLinks(item) +
          (item.action ? (closed ? '' : action(item.action)) : (item.eventId && eventById(item.eventId) ? action(eventButton(eventById(item.eventId))) : ''))) +
      '</article>';
  }

  function ctaStatus(item) {
    if (item.status === 'active' && item.period && item.period.end && item.period.end < today()) return 'ended';
    return item.status;
  }

  function ctaCard(item, variant) {
    var full = variant === 'full';
    var st = ctaStatus(item);
    var period = '';
    if (item.period && (item.period.start || item.period.end)) {
      var txt = item.period.start && item.period.end
        ? fmtDate(item.period.start) + ' to ' + fmtDate(item.period.end)
        : item.period.end ? 'Through ' + fmtDate(item.period.end) : 'From ' + fmtDate(item.period.start);
      period = '<dl class="m-card-meta"><div><dt>Campaign period</dt><dd>' + esc(txt) + '</dd></div></dl>';
    }
    var support = (st === 'active') ? action(item.support, item.minar360DonationUrl) : '';
    return '' +
      '<article class="m-card' + (st === 'active' ? ' is-emphasis' : '') + '"' + (full ? ' id="' + esc(item.id) + '"' : '') + '>' +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(kindLabel(item)) + '</span>' +
          pillFor(item, st) + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(item.name) + '</h3>' +
          (item.location ? '<div class="m-card-loc"><span aria-hidden="true">📍</span>' + esc(item.location) + '</div>' : '') +
          '<p>' + esc(item.summary) + '</p>' +
          (full ? paragraphs(item.details) : '') +
          period +
        '</div>' +
        actions(learnMore(item.learnMore, null, item.name) + support) +
      '</article>';
  }

  function metaRow(label, value) {
    if (value == null || value === '') {
      
      return '';
    }
    return '<div><dt>' + esc(label) + '</dt><dd>' + esc(Array.isArray(value) ? value.join('; ') : value) + '</dd></div>';
  }

  function impactCard(item) {

    var facts = (item.facts || []).map(function (f) { return metaRow(f.label, f.value); }).join('');
    var rows = metaRow('M1U contribution', item.contribution) + facts +
               (item.timeframe === false ? '' : metaRow('Timeframe', item.timeframe)) +
               (item.currentStatus === false ? '' : metaRow('Current status', item.currentStatus || (item.status ? M.statuses[item.status] : null))) +
               metaRow('Results', item.outcomes);
    var name = item.org;
    return '' +
      '<article class="m-card" id="' + esc(item.id) + '">' +
        (item.image ? '<div class="m-card-media"><img src="' + esc(item.image.src) + '" alt="' + esc(item.image.alt || '') + '" loading="lazy"></div>' : '') +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(M.relationships[item.relationship] || '') + '</span>' +
          pillFor(item, item.status, null, null, true) + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(name) + '</h3>' +
          (rows ? '<dl class="m-card-meta">' + rows + '</dl>' : '') +
        '</div>' +
        actions(item.link && item.link.href ? externalLink(item.link) : '') +
      '</article>';
  }

  function externalLink(l) {
    return '<a class="m-btn m-btn--secondary" href="' + esc(l.href) + '" target="_blank" rel="noopener" aria-label="' +
      esc(l.label) + ' (opens in a new tab)">' + esc(l.label) + '<span class="ext-mark" aria-hidden="true">↗</span></a>';
  }

  function f4tEventCard(e) {
    var when = fmtDate(e.date, true) + (e.time ? ' · ' + e.time : '');
    return '' +
      '<article class="m-card' + (e.status === 'scheduled' ? ' is-emphasis' : '') + '" id="' + esc(e.id) + '">' +
        '<div class="m-card-top"><span class="m-card-kind">Distribution</span>' +
          pillFor(e, eventStatus(e), null, M.eventStatuses, true) + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(when) + '</h3>' +
          (e.location ? '<div class="m-card-loc"><span aria-hidden="true">📍</span>' + esc(e.location) + '</div>' : '') +
          (e.note ? '<p>' + esc(e.note) + '</p>' : '') +
        '</div>' +
        actions(e.status === 'scheduled' ? action(e.signup) : '') +
      '</article>';
  }

  function f4tNeedCard(n) {
    return '' +
      '<article class="m-card" id="' + esc(n.id) + '">' +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(n.type === 'supplies' ? 'Supplies needed' : 'Support needed') + '</span>' +
          pillFor(n, null, null, null, true) + '</div>' +
        '<div class="m-card-body"><h3>' + esc(n.title) + '</h3>' + (n.detail ? '<p>' + esc(n.detail) + '</p>' : '') +
          (n.until ? '<dl class="m-card-meta"><div><dt>Needed by</dt><dd>' + esc(fmtDate(n.until)) + '</dd></div></dl>' : '') +
        '</div>' +
        actions(action(n.action)) +
      '</article>';
  }

  function f4tResultCard(r) {
    var figs = (r.figures || []).map(function (f) { return metaRow(f.label, f.value); }).join('');
    return '' +
      '<article class="m-card" id="' + esc(r.id) + '">' +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(r.period || '') + '</span>' +
          pillFor(r, null, null, null, true) + '</div>' +
        '<div class="m-card-body"><h3>' + esc(r.title) + '</h3>' + (r.summary ? '<p>' + esc(r.summary) + '</p>' : '') +
          (figs ? '<dl class="m-card-meta">' + figs + '</dl>' : '') +
        '</div>' +
      '</article>';
  }

  function reviewNote() { return ''; }

  function renderInitiatives(el) {
    var filter = el.dataset.filter, variant = el.dataset.variant || 'summary';
    var items = M.initiatives.filter(function (i) {
      return i.status !== 'archived' && visible(i) && (filter !== 'featured' || i.featured);
    });
    grid(el, items.length, el.dataset.columns);
    el.innerHTML = items.map(function (i) { return initiativeCard(i, variant); }).join('');
  }

  function renderCalls(el) {
    var group = el.dataset.group || 'current', variant = el.dataset.variant || 'summary';
    var items = M.callsToAction.filter(function (c) {
      var st = ctaStatus(c);
      if (st === 'archived' || !visible(c)) return false;
      if (group === 'past') return st === 'completed' || st === 'ended';
      return st === 'active' && (el.dataset.filter !== 'featured' || c.featured);
    });
    if (!items.length) {
      if (group === 'past') { setGroup(el, false); return; }
      el.className = '';
      el.innerHTML = '<div class="empty-state"><h3>No open calls to action right now</h3>' +
        '<p>When M1U verifies a community need, it is featured here with a clear way to help. ' +
        'To bring a need to our attention, <a href="mailto:' + esc(S.email) + '">contact us</a>.</p></div>';
      return;
    }
    setGroup(el, true);
    grid(el, items.length, '2');
    el.innerHTML = items.map(function (c) { return ctaCard(c, variant); }).join('');
  }

  function renderImpact(el) {
    var items = M.impact.filter(function (i) { return visible(i, true); });
    var section = el.closest('[data-m1u-hide-empty]');
    if (section) section.hidden = !items.length;
    if (!items.length) { el.innerHTML = ''; return; }
    grid(el, items.length);
    el.innerHTML = items.map(impactCard).join('');
  }

  function renderMetrics(el) {
    var items = M.metrics;
    setGroup(el, items.length > 0);
    if (!items.length) return;
    el.className = 'metrics';
    el.setAttribute('role', 'list');
    el.innerHTML = items.map(function (m) {
      return '<div class="metric" role="listitem"><span class="metric-value">' + (m.value != null ? esc(m.value) : '') + '</span>' +
        '<span class="metric-label">' + esc(m.label) + '</span></div>';
    }).join('');
  }

  var F = M.food4thought || {};

  function renderF4tOverview(el) {
    var item = M.initiatives.filter(function (i) { return i.id === 'food4thought'; })[0];
    if (!item) return;
    el.innerHTML = '<div class="f4t-status">' + pillFor(item, item.status, item.statusLabel) + '</div>' +
      '<p class="f4t-lede">' + esc(item.summary) + '</p>' + paragraphs(item.details);
  }

  function renderF4tVolunteer(el) {
    var html = action(F.volunteer);
    setGroup(el, !!html);
    el.innerHTML = html;
  }

  function renderF4tList(el, list, card, noteKey) {
    var items = (list || []).filter(function (x) { return visible(x, true); });
    if (!items.length) {
      var note = reviewNote(noteKey);
      setGroup(el, !!note);
      el.className = ''; el.innerHTML = note;
      return;
    }
    setGroup(el, true);
    grid(el, items.length, '2');
    el.innerHTML = items.map(card).join('');
  }

  function renderF4tEvents(el) {
    var now = today();
    var upcoming = (F.events || []).filter(function (e) { return e.date >= now && e.status !== 'completed'; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    renderF4tList(el, upcoming, f4tEventCard, 'events');
  }

  function renderF4tNeeds(el) {
    var now = today();
    var current = (F.needs || []).filter(function (n) { return !n.until || n.until >= now; });
    renderF4tList(el, current, f4tNeedCard, 'needs');
  }

  function renderF4tResults(el) {
    renderF4tList(el, F.results, f4tResultCard, 'results');
  }

  function currentFeatured() {
    return upcomingEvents().filter(function (e) { return e.featured; });
  }

  function renderFeatured(el) {
    var items = currentFeatured();
    var section = el.closest('[data-m1u-hide-empty]');
    if (section) section.hidden = !items.length;
    if (!items.length) { el.innerHTML = ''; return; }
    el.className = 'featured-list' + (items.length > 1 ? ' is-multi' : '');
    var label = section && section.querySelector('.featured-label');
    if (label) label.textContent = items.length > 1 ? 'Featured Programs' : 'Featured Program';
    var more = section && section.querySelector('.featured-more');
    if (more) more.hidden = false;
    el.innerHTML = items.map(function (f) {
      var when = eventWhen(f);
      var st = eventStatus(f);
      var btn = action(eventButton(f));
      return '<article class="featured-item" id="' + esc(f.id) + '">' +
        '<div class="featured-copy">' +
          (st !== 'scheduled' ? statusPill(st, null, M.eventStatuses) : pillFor(f, null, null, null, true)) +
          '<h3 class="featured-title">' + esc(f.title) + '</h3>' +
          (f.statusNote && st !== 'scheduled' ? '<p class="featured-note">' + esc(f.statusNote) + '</p>' : '') +
          (f.presenter ? '<p class="featured-presenter">' + esc(f.presenter) + '</p>' : '') +
          '<ul class="featured-meta">' +
            (when ? '<li><span aria-hidden="true">📅</span>' + esc(when) + '</li>' : '') +
            (f.format ? '<li><span aria-hidden="true">💻</span>' + esc(f.format) + '</li>' : '') +
          '</ul>' +
        '</div>' +
        (btn ? '<div class="featured-action">' + btn + '</div>' : '') +
      '</article>';
    }).join('');
  }

  function eventMeta(e) {
    var st = eventStatus(e);
    return metaRow(st === 'postponed' || st === 'canceled' ? 'Original date' : 'Date', fmtDate(e.date, true)) +
      metaRow('Time', e.time) + metaRow('Location', e.location) + metaRow('Topic', e.topic) + metaRow('Format', e.format) +
      metaRow('Audience', e.audience) + metaRow(e.speakerLabel || 'Speakers', speakerNames(e));
  }

  function topicsList(e, heading) {
    if (!nonEmpty(e.topics)) return '';
    return '<div class="event-topics"><h4>' + esc(heading) + '</h4><ul>' +
      e.topics.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
  }

  function upcomingCard(e, opts) {
    var st = eventStatus(e);
    return '' +
      '<article class="m-card event-card' + (st === 'scheduled' ? ' is-emphasis' : ' is-notice') + '" id="' + esc(e.id) + '">' +
        '<div class="m-card-top"><span class="m-card-kind">' + esc(st === 'scheduled' ? 'Upcoming event' : 'Event update') + '</span>' +
          pillFor(e, st, null, M.eventStatuses, true) + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(e.title) + '</h3>' +
          (e.presenter ? '<p class="event-presenter">' + esc(e.presenter) + '</p>' : '') +
          (e.statusNote && st !== 'scheduled' ? '<p class="event-status-note">' + esc(e.statusNote) + '</p>' : '') +
          (e.description ? '<p>' + esc(e.description) + '</p>' : '') +
          '<dl class="m-card-meta m-card-event">' + eventMeta(e) + '</dl>' +
          topicsList(e, 'Topics') +
        '</div>' +
        actions(action(eventButton(e)) + (opts && opts.inProgram ? '' : eventLinks(e)) + (hasDetails(e) ? detailsButton(e) : '')) +
      '</article>';
  }

  function eventLinks(e) {
    return (e.links || []).map(function (l) {
      return '<a class="m-btn m-btn--secondary" href="' + esc(link(l.href)) + '">' + esc(l.label) + '</a>';
    }).join('');
  }

  function detailsButton(e, label) {
    label = label || 'View Event Details';
    return '<a class="m-btn m-btn--secondary" href="' + esc(eventUrl(e)) + '" aria-label="' + esc(label + ': ' + e.title) + '">' + esc(label) + '</a>';
  }

  function autoMovedNote() { return ''; }

  function pastCard(e) {
    var badge = eventStatus(e) === 'completed' ? pillFor(e, 'completed', null, M.eventStatuses, true) : pillFor(e, null, null, null, true);
    return '' +
      '<article class="m-card event-card is-past" id="' + esc(e.id) + '">' +
        '<div class="m-card-top"><span class="m-card-kind">Past event</span>' + badge + '</div>' +
        '<div class="m-card-body">' +
          '<h3>' + esc(e.title) + '</h3>' +
          '<p class="event-date"><span aria-hidden="true">📅</span>' + esc(fmtDate(e.date, true)) + '</p>' +
          (e.summary || e.description ? '<p>' + esc(e.summary || e.description) + '</p>' : '') +
          autoMovedNote(e) +
        '</div>' +
        actions(hasDetails(e) ? detailsButton(e) : '') +
      '</article>';
  }

  function eventCard(e, past) { return past ? pastCard(e) : upcomingCard(e); }

  function renderEventList(el, items, past, emptyText) {
    if (!items.length) {
      if (past) { setGroup(el, false); return; }
      el.className = ''; el.innerHTML = '<p class="events-empty">' + esc(emptyText) + '</p>';
      return;
    }
    setGroup(el, true);
    grid(el, items.length, '2');
    el.innerHTML = items.map(function (e) { return eventCard(e, past); }).join('');
  }
  function renderEventsUpcoming(el) { renderEventList(el, upcomingEvents(), false, 'New events are posted here when they are scheduled.'); }
  function renderEventsPast(el) { renderEventList(el, pastEvents(), true); }

  function youTubeId(url) {
    var m = String(url || '').match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }
  // Training videos uploaded through the CMS play in the browser's own player.
  function videoBlock(e, rec) {
    var cross = !!rec.captions && /^https?:/.test(rec.captions) && rec.captions.indexOf(location.origin + '/') !== 0;
    return '<div class="video-frame"><video controls preload="metadata" playsinline' +
      (rec.poster ? ' poster="' + esc(rec.poster) + '"' : '') + (cross ? ' crossorigin="anonymous"' : '') +
      ' aria-label="' + esc('Recording: ' + e.title) + '">' +
      '<source src="' + esc(rec.href) + '" type="video/mp4">' +
      (rec.captions ? '<track kind="captions" src="' + esc(rec.captions) + '" srclang="en" label="English" default>' : '') +
      '<p>This browser cannot play the video. <a href="' + esc(rec.href) + '">Download the recording</a>.</p>' +
      '</video></div>';
  }

  function recordingBlock(e) {
    var rec = e.recording; if (!rec || !rec.href) return '';
    if (rec.type === 'video') return videoBlock(e, rec);
    var id = youTubeId(rec.href);
    if (!id) return externalLink({ label: rec.label || 'Watch the recording', href: rec.href });
    var watch = '<a class="video-watch" href="' + esc(rec.href) + '" target="_blank" rel="noopener" aria-label="' +
      esc((rec.label || 'Watch on YouTube') + ': ' + e.title + ' (opens in a new tab)') + '">' + esc(rec.label || 'Watch on YouTube') + '<span class="ext-mark" aria-hidden="true">↗</span></a>';
    return '<div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/' + id + '?rel=0" ' +
      'title="' + esc('Recording: ' + e.title) + '" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" ' +
      'allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>' + watch;
  }

  function sessionCard(e) {
    var video = recordingBlock(e);
    return '' +
      '<article class="m-card session-card' + (video ? '' : ' is-text') + '" id="session-' + esc(e.id) + '">' +
        (video ? '<div class="session-video">' + video + '</div>' : '') +
        '<div class="session-text">' +
          '<div class="m-card-top"><span class="m-card-kind">Past training</span>' + (eventStatus(e) === 'completed' ? pillFor(e, 'completed', null, M.eventStatuses, true) : pillFor(e, null, null, null, true)) + '</div>' +
          '<h3>' + esc(e.title) + '</h3>' +
          '<p class="event-date"><span aria-hidden="true">📅</span>' + esc(fmtDate(e.date, true)) + '</p>' +
          (e.summary || e.description ? '<p>' + esc(e.summary || e.description) + '</p>' : '') +
          (speakerNames(e) ? '<p class="session-speakers">' + esc((e.speakerLabel || 'Speakers') + ': ' + speakerNames(e)) + '</p>' : '') +
          (!video && hasDetails(e) ? '<div class="session-actions">' + detailsButton(e) + '</div>' : '') +
        '</div>' +
      '</article>';
  }
  function renderProgramTrainings(el) {
    var prog = el.dataset.program;
    var up = upcomingEvents().filter(function (e) { return e.program === prog; });
    var past = pastEvents().filter(function (e) { return e.program === prog; });
    var wrap = el.closest('[data-m1u-group]');
    if (wrap) wrap.hidden = !(up.length || past.length);
    el.innerHTML = '' +
      (up.length ? '<h3 class="trainings-subhead">Upcoming training</h3><div class="card-grid ' + (up.length === 1 ? 'is-single' : 'is-two') + '">' + up.map(function (e) { return upcomingCard(e, { inProgram: true }); }).join('') + '</div>' : '') +
      (past.length ? '<h3 class="trainings-subhead">Past Training Sessions</h3><div class="session-list">' + past.map(sessionCard).join('') + '</div>' : '');
  }

  function renderEventDetail(el) {
    var id = document.body.getAttribute('data-event-id') || new URLSearchParams(location.search).get('id');
    var e = id ? eventById(id) : null;
    if (!e || !visible(e, true) || eventPlacement(e) === 'hidden') {
      el.innerHTML = '<header class="page-head"><div class="container"><nav class="page-crumb" aria-label="Breadcrumb"><a href="' + esc(link('/')) + '">Home</a> <span aria-hidden="true">/</span> <a href="' + esc(link('/events/')) + '">Events</a></nav>' +
        '<h1>Event not found</h1><p>This event is not available. See all events on the <a href="' + esc(link('/events/')) + '">Events page</a>.</p></div></header>';
      return;
    }
    document.title = e.title + ' – M1U';
    var st = eventStatus(e), place = eventPlacement(e);
    var kind = place === 'past' ? 'Past event' : st === 'scheduled' ? 'Upcoming event' : 'Event update';
    var badge = place === 'past' ? (st === 'completed' ? pillFor(e, 'completed', null, M.eventStatuses, true) : pillFor(e, null, null, null, true))
                                 : pillFor(e, st, null, M.eventStatuses, true);
    var recap = recapVisible(e)
      ? '<section class="event-section"><h2>Recap</h2>' + pillFor(e.recap, null, null, null, true) + paragraphs(e.recap.text) + '</section>' : '';
    var photos = nonEmpty(e.photos)
      ? '<section class="event-section"><h2>Photos</h2><div class="event-gallery">' + e.photos.map(function (ph) {
          return '<figure><img src="' + esc(ph.src) + '" alt="' + esc(ph.alt || '') + '" loading="lazy">' + (ph.caption ? '<figcaption>' + esc(ph.caption) + '</figcaption>' : '') + '</figure>';
        }).join('') + '</div></section>' : '';
    var recording = e.recording && e.recording.href
      ? '<section class="event-section"><h2>Recording</h2>' + recordingBlock(e) + '</section>' : '';
    var resources = nonEmpty(e.resources)
      ? '<section class="event-section"><h2>Resources</h2><ul class="event-resources">' + e.resources.map(function (r) {
          return '<li><a href="' + esc(r.href) + '" target="_blank" rel="noopener" aria-label="' + esc(r.label) + ' (opens in a new tab)">' + esc(r.label) + '<span class="ext-mark" aria-hidden="true">↗</span></a></li>';
        }).join('') + '</ul></section>' : '';
    var outcomes = nonEmpty(e.outcomes)
      ? '<section class="event-section"><h2>Outcomes</h2><ul class="event-outcome-list">' + e.outcomes.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul></section>' : '';
    var btn = action(eventButton(e));
    var about = (place === 'past' && e.useSummaryAfterEvent && e.summary) ? e.summary : e.description;
    var topics = nonEmpty(e.topics)
      ? '<section class="event-section"><h2>What this training covers</h2><ul class="event-topic-list">' +
          e.topics.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></section>' : '';
    var speakers = nonEmpty(speakerProfiles(e))
      ? '<section class="event-section"><h2>About the speaker' + (speakerProfiles(e).length > 1 ? 's' : '') + '</h2>' +
          speakerProfiles(e).map(function (sp) {
            return '<div class="event-speaker"><h3>' + esc(sp.name) + '</h3>' + (sp.title ? '<p class="event-speaker-title">' + esc(sp.title) + '</p>' : '') +
              (sp.bio ? '<p>' + esc(sp.bio) + '</p>' : '') + '</div>';
          }).join('') + '</section>' : '';
    var flyer = hasFlyer(e)
      ? '<aside class="event-flyer" aria-labelledby="event-flyer-title"><h2 id="event-flyer-title">Event Flyer</h2>' +
          (place === 'past' ? '<p class="event-flyer-past">' + statusPill('past', 'Past event') + '<span>This flyer promoted the session on ' + esc(fmtDate(e.date, true)) + '.</span></p>' : '') +
          '<a class="event-flyer-link" href="' + esc(e.flyer.src) + '" target="_blank" rel="noopener" aria-label="Open the full-size flyer (opens in a new tab)">' +
            '<img src="' + esc(e.flyer.src) + '" alt="' + esc(e.flyer.alt || '') + '" loading="lazy"></a>' +
          '<a class="event-flyer-open" href="' + esc(e.flyer.src) + '" target="_blank" rel="noopener">Open full-size flyer<span class="ext-mark" aria-hidden="true">↗</span></a>' +
        '</aside>' : '';
    el.innerHTML = '' +
      '<header class="page-head"><div class="container">' +
        '<nav class="page-crumb" aria-label="Breadcrumb"><a href="' + esc(link('/')) + '">Home</a> <span aria-hidden="true">/</span> <a href="' + esc(link('/events/')) + '">Events</a></nav>' +
        '<span class="eyebrow">' + esc(kind) + '</span>' +
        '<h1>' + esc(e.title) + '</h1>' +
        (e.presenter ? '<p>' + esc(e.presenter) + '</p>' : '') +
      '</div></header>' +
      '<section class="section initiatives-area"><div class="container event-detail' + (flyer ? ' has-flyer' : '') + '">' +
        (flyer ? '<div class="event-detail-main">' : '') +
        '<div class="event-detail-top">' + badge +
          (e.statusNote && st !== 'scheduled' && st !== 'completed' ? '<p class="event-status-note">' + esc(e.statusNote) + '</p>' : '') + '</div>' +
        '<dl class="m-card-meta m-card-event event-detail-meta">' + eventMeta(e) + '</dl>' +
        (btn ? '<div class="event-detail-action">' + btn + '</div>' : '') +
        (about ? '<section class="event-section"><h2>About this event</h2><p>' + esc(about) + '</p></section>' : '') +
        topics + speakers +
        recap + photos + recording + resources + outcomes +
        (flyer ? '</div>' + flyer : '') +
        '<p class="event-back"><a href="' + esc(link('/events/')) + '">← All events</a></p>' +
      '</div></section>';
  }

  function currentMilestones() {
    var now = today();
    return (M.milestones || []).filter(function (m) { return visible(m, true) && (!m.showUntil || m.showUntil >= now); });
  }

  function highlightEvent(e) {
    var p = e.date.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    var st = eventStatus(e);
    var btn = action(eventButton(e));
    var meta = [];
    if (e.time) meta.push('<li><span aria-hidden="true">🕐</span>' + esc(e.time) + '</li>');
    if (e.location) meta.push('<li><span aria-hidden="true">📍</span>' + esc(e.location) + '</li>');
    if (e.format) meta.push('<li><span aria-hidden="true">💻</span>' + esc(e.format) + '</li>');
    if (speakerNames(e)) meta.push('<li><span aria-hidden="true">🎤</span>' + esc((e.speakerLabel || 'Speakers') + ': ' + speakerNames(e)) + '</li>');
    return '' +
      '<article class="hl-event" id="hl-' + esc(e.id) + '">' +
        '<div class="hl-date" aria-hidden="true">' +
          '<span class="hl-month">' + esc(d.toLocaleDateString('en-US', { month: 'short' })) + '</span>' +
          '<span class="hl-day">' + d.getDate() + '</span>' +
          '<span class="hl-wd">' + esc(d.toLocaleDateString('en-US', { weekday: 'short' })) + '</span>' +
        '</div>' +
        '<div class="hl-body">' +
          '<div class="hl-kicker"><span>Upcoming event</span>' + (st !== 'scheduled' ? statusPill(st, null, M.eventStatuses) : pillFor(e, null, null, null, true)) + '</div>' +
          '<h3>' + esc(e.title) + '</h3>' +
          '<p class="hl-when">' + esc(fmtDate(e.date, true)) + '</p>' +
          (e.highlight && e.highlight !== e.title ? '<p class="hl-sub">' + esc(e.highlight) + '</p>' : '') +
          (meta.length ? '<ul class="hl-meta">' + meta.join('') + '</ul>' : '') +
          (e.presenter ? '<p class="hl-program">' + esc(e.presenter) + '</p>' : '') +
          '<div class="hl-actions">' + btn + (hasDetails(e) ? detailsButton(e, 'Event Details') : eventLinks(e)) + '</div>' +
        '</div>' +
      '</article>';
  }

  function highlightMilestone(m) {
    return '' +
      '<article class="hl-ms hl-ms--' + esc(m.status) + '" id="hl-' + esc(m.id) + '">' +
        '<div class="hl-ms-top"><h3>' + esc(m.title) + '</h3>' + pillFor(m, m.status, null, null, true) + '</div>' +
        '<p>' + esc(m.text) + '</p>' +
        (m.link && m.link.href ? '<a class="hl-ms-link" href="' + esc(link(m.link.href)) + '">' + esc(m.link.label) + ' <span aria-hidden="true">→</span></a>' : '') +
      '</article>';
  }

  function renderHighlights(el) {
    var events = upcomingEvents().filter(function (e) { return e.featured; });
    var ms = currentMilestones();
    var section = el.closest('[data-m1u-hide-empty]');
    if (section) section.hidden = !(events.length || ms.length);
    el.innerHTML = '' +
      (events.length ? '<div class="hl-events' + (events.length === 1 ? ' is-single' : '') + '">' + events.map(highlightEvent).join('') + '</div>' : '') +
      (ms.length ? '<h3 class="hl-subhead" id="hl-ms-title">Recent Milestones &amp; Ongoing Initiatives</h3>' +
        '<div class="hl-milestones" role="region" aria-labelledby="hl-ms-title" tabindex="0">' + ms.map(highlightMilestone).join('') + '</div>' : '');
  }

  function applyRequirements() {
    if (hasImpact()) return;
    document.querySelectorAll('[data-m1u-requires="impact"]').forEach(function (el) {
      if (el.tagName === 'A') el.replaceWith(document.createTextNode(el.textContent));
      else el.hidden = true;
    });
  }

  var NAV = [
    { label: 'About',           href: '/#about' },
    { label: 'Initiatives',     href: '/initiatives/' },
    { label: 'Events',          href: '/events/' },
    { label: 'Calls to Action', href: '/calls-to-action/' },
    { label: 'Our Impact',      href: '/impact/', requires: 'impact' },
    { label: 'Our People',      href: '/#people' }
  ];

  function logoImg(cls, alt) {
    return '<img src="' + esc(S.logo) + '" alt="' + esc(alt) + '" class="' + cls + '" ' +
      'onerror="this.onerror=null;this.src=\'' + esc(S.logoFallback) + '\'">';
  }

  function isCurrent(href) {
    var here = currentPath();
    if (href.indexOf('#') !== -1) return false;
    return href === here || (href !== '/' && here.indexOf(href) === 0);
  }

  function donateButton() {
    if (S.donateUrl) return '<a href="' + esc(S.donateUrl) + '" class="nav-donate">Donate</a>';
    
    return '';
  }

  function renderNav(el) {
    var showImpact = hasImpact();
    var links = NAV.filter(function (n) { return n.requires !== 'impact' || showImpact; }).map(function (n) {
      return '<li><a href="' + esc(link(n.href)) + '"' + (isCurrent(n.href) ? ' aria-current="page"' : '') + '>' + esc(n.label) + '</a></li>';
    }).join('');
    el.outerHTML = '' +
      '<a class="skip-link" href="#main">Skip to content</a>' +
      '<nav class="site-nav" aria-label="Main">' +
        '<a href="' + esc(link('/')) + '" class="nav-logo" aria-label="Mission 1 Ummah home">' +
          logoImg('nav-logo-img', '') +
          '<span class="nav-logo-text">Mission 1 Ummah</span></a>' +
        '<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="navMenu" aria-label="Open menu">' +
          '<span class="nav-toggle-bars" aria-hidden="true"></span></button>' +
        '<div class="nav-menu" id="navMenu">' +
          '<ul class="nav-links">' + links + '</ul>' +
          '<div class="nav-actions">' +
            '<a href="' + esc(S.bookingUrl) + '" class="nav-outline" target="_blank" rel="noopener">Book a Call</a>' +
            donateButton() +
          '</div>' +
        '</div>' +
      '</nav>';
    wireNav();
  }

  function wireNav() {
    var btn = document.querySelector('.nav-toggle');
    var menu = document.getElementById('navMenu');
    if (!btn || !menu) return;
    function set(open) {
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      menu.classList.toggle('is-open', open);
      document.body.classList.toggle('nav-open', open);
    }
    btn.addEventListener('click', function () { set(btn.getAttribute('aria-expanded') !== 'true'); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menu.classList.contains('is-open')) { set(false); btn.focus(); }
    });
    window.matchMedia('(min-width: 1181px)').addEventListener('change', function (mq) { if (mq.matches) set(false); });
  }

  function partnersSection() {
    var items = (M.partners || []).filter(function (x) { return visible(x, true) && x.url; });
    if (!items.length) return '';
    return '' +
      '<section class="partners" aria-labelledby="partners-title">' +
        '<div class="container">' +
          '<h2 class="partners-title" id="partners-title">Our Partners</h2>' +
          '<ul class="partners-list">' + items.map(function (x) {
            var inner = x.logo
              ? '<img src="' + esc(x.logo.src) + '" alt="' + esc(x.name) + '" loading="lazy">'
              : '<span class="partner-name">' + esc(x.name) + '</span>';
            inner += '<svg class="partner-ext" aria-hidden="true" focusable="false" viewBox="0 0 16 16" width="14" height="14"><path d="M6 3h7v7M13 3 6.5 9.5M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
            return '<li>' + pillFor(x, null, null, null, true) +
              '<a class="partner-link' + (x.logo ? ' has-logo' : '') + '" href="' + esc(x.url) + '" target="_blank" rel="noopener" ' +
              'aria-label="' + esc(x.name) + ' (opens in a new tab)">' + inner + '</a></li>';
          }).join('') + '</ul>' +
        '</div>' +
      '</section>';
  }

  function renderFooter(el) {
    function li(label, href, ext) {
      return '<li><a href="' + esc(ext ? href : link(href)) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + esc(label) + '</a></li>';
    }
    el.outerHTML = partnersSection() +
      '<footer class="site-footer">' +
        '<div class="footer-top">' +
          '<div class="f-brand">' + logoImg('f-logo', 'Mission 1 Ummah') +
            '<p>Mission 1 Ummah unites masajid, nonprofits, businesses, and community leaders around a shared mission of service.</p>' +
            '<div class="f-socials"><a href="' + esc(S.instagram) + '">Instagram</a><a href="' + esc(S.youtube) + '">YouTube</a></div>' +
          '</div>' +
          '<div class="f-col"><h4>Organization</h4><ul>' +
            li('About M1U', '/#about') + li('Initiatives', '/initiatives/') + li('Thabaat', '/#thabaat') +
            li('Food4Thought', '/initiatives/food4thought/') + li('Events', '/events/') + li('Calls to Action', '/calls-to-action/') +
            (hasImpact() ? li('Our Impact', '/impact/') : '') +
            li('Our People', '/#people') + li('Imam Support & Education', '/initiatives/#imam-support') +
          '</ul></div>' +
          '<div class="f-col"><h4>Connect</h4><ul>' +
            li('Book a Call', S.bookingUrl, true) +
            '<li><a href="mailto:' + esc(S.email) + '">Contact Us</a></li>' +
            li('Volunteer', S.volunteerUrl, true) +
            '<li><a href="' + esc(S.minar360) + '">Minar360</a></li>' +
          '</ul></div>' +
        '</div>' +
        '<div class="f-notice" id="giving" tabindex="-1">' +
          '<strong>A note on giving:</strong> M1U is not accepting online donations through this site at this time. ' +
          'If you would like to support our work, please <a href="mailto:' + esc(S.email) + '">contact us directly</a> and a member of our team will follow up.' +
        '</div>' +
        '<div class="footer-bottom">' +
          '<p>© ' + new Date().getFullYear() + ' M1U Foundation Inc. All Rights Reserved.' +
            (S.adminUrl ? '<span class="f-admin"><span aria-hidden="true"> · </span><a href="' + esc(S.adminUrl) + '" rel="nofollow">Admin sign in</a></span>' : '') + '</p>' +
          '<p class="f-powered">Community platform by <strong>Minar360</strong></p>' +
        '</div>' +
      '</footer>';
  }

  var RENDER = {
    nav: renderNav, footer: renderFooter,
    initiatives: renderInitiatives, 'calls-to-action': renderCalls,
    impact: renderImpact, metrics: renderMetrics, featured: renderFeatured, highlights: renderHighlights,
    'program-trainings': renderProgramTrainings, 'events-upcoming': renderEventsUpcoming, 'events-past': renderEventsPast, 'event-detail': renderEventDetail,
    'f4t-overview': renderF4tOverview, 'f4t-volunteer': renderF4tVolunteer,
    'f4t-events': renderF4tEvents, 'f4t-needs': renderF4tNeeds, 'f4t-results': renderF4tResults
  };

  function mount() {
    document.querySelectorAll('[data-m1u]').forEach(function (el) {
      var fn = RENDER[el.dataset.m1u];
      if (fn) fn(el);
    });
    applyRequirements();
    
    if (location.hash.length > 1) {
      var t = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (t) t.scrollIntoView();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
