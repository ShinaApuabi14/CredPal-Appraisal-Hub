/* =====================================================================
   CredPal Appraisal Hub - scoring engine
   Every score on the site is recalculated from the raw ratings in the
   Google Sheet, so editing a rating in the sheet changes the website.
   ===================================================================== */

const Scoring = (function () {

  function num(v) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  }

  function avg(list) {
    const vals = list.filter(function (v) { return v !== null; });
    if (!vals.length) return null;
    return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
  }

  function setting(settings, key, fallback) {
    const v = settings && settings[key];
    if (v === undefined || v === '') return fallback;
    const n = Number(v);
    return isNaN(n) ? v : n;
  }

  function band(score) {
    if (score === null || score === undefined) return null;
    for (let i = 0; i < SCORE_BANDS.length; i++) {
      if (score >= SCORE_BANDS[i].min) return SCORE_BANDS[i];
    }
    return SCORE_BANDS[SCORE_BANDS.length - 1];
  }

  /* One appraisal record -> 0..100 */
  function appraisalScore(a, settings) {
    const kpiW = setting(settings, 'KPI_WEIGHT', 0.6);
    const compW = setting(settings, 'COMPETENCY_WEIGHT', 0.4);
    const kpis = [];
    for (let i = 1; i <= KPI_COUNT; i++) kpis.push(num(a['KPI' + i + '_Rating']));
    const comps = COMPETENCIES.map(function (c) { return num(a[c.key]); });
    const kpiAvg = avg(kpis);
    const compAvg = avg(comps);
    const kpiPct = kpiAvg === null ? null : kpiAvg / 5 * 100;
    const compPct = compAvg === null ? null : compAvg / 5 * 100;
    let score = null;
    if (kpiPct !== null && compPct !== null) score = (kpiPct * kpiW + compPct * compW) / (kpiW + compW);
    else if (kpiPct !== null) score = kpiPct;
    else if (compPct !== null) score = compPct;
    return { kpiAvg: kpiAvg, compAvg: compAvg, kpiPct: kpiPct, compPct: compPct, score: score, comps: comps, kpis: kpis };
  }

  /* One departmental rating -> 0..100 (rating / 5 x 100).
     Rows saved before the switch to a single rating have no OverallRating,
     so their old metric ratings are averaged instead. */
  function deptRecordScore(r) {
    let rating = num(r[DEPT_RATING_FIELD]);
    if (rating === null) {
      rating = avg(Object.keys(r || {}).filter(function (k) { return /_Rating$/.test(k); }).map(function (k) { return num(r[k]); }));
    }
    return { rating: rating, score: rating === null ? null : rating / 5 * 100 };
  }

  /* Department label taken from the average rating, so a 2 reads "Below Expectations" */
  function ratingBand(score) {
    if (score === null || score === undefined) return null;
    const r = Math.max(1, Math.min(5, Math.round(score / 20)));
    return { rating: r, label: RATING_LABELS[r] };
  }

  function monthInWindow(month, settings) {
    const start = String(setting(settings, 'PERIOD_START_MONTH', '0000-00'));
    const end = String(setting(settings, 'PERIOD_END_MONTH', '9999-99'));
    return month >= start && month <= end;
  }

  /* Build every derived number the site needs */
  function compute(data) {
    const settings = data.settings || {};
    const period = String(setting(settings, 'REVIEW_PERIOD', ''));
    const w = Math.max(0, Math.min(1, setting(settings, 'DEPT_INFLUENCE_WEIGHT', 0.2)));
    const mgrW = setting(settings, 'MANAGER_WEIGHT', 0.7);
    const selfW = setting(settings, 'SELF_WEIGHT', 0.3);

    /* Departments: latest scorecard per month */
    const depts = {};
    (data.departments || []).forEach(function (d) {
      depts[d.Department] = Object.assign({}, d, { months: {}, members: [], periodAvg: null, housePoints: 0 });
    });
    latestDeptRatings(data.deptScores || []).forEach(function (r) {
      const d = depts[r.Department];
      if (!d || !r.Month) return;
      (d.months[r.Month] = d.months[r.Month] || { records: [] }).records.push(r);
    });
    /* month score = average of everyone's ratings for that department */
    Object.keys(depts).forEach(function (k) {
      Object.keys(depts[k].months).forEach(function (m) {
        const mo = depts[k].months[m];
        const ratings = mo.records.map(function (r) { return deptRecordScore(r).rating; }).filter(function (v) { return v !== null; });
        const avgR = avg(ratings);
        mo.record = mo.records[mo.records.length - 1];
        mo.result = { rating: avgR, count: ratings.length, score: avgR === null ? null : avgR / 5 * 100 };
      });
    });
    const allMonths = {};
    Object.keys(depts).forEach(function (k) {
      const d = depts[k];
      const inWin = [];
      Object.keys(d.months).forEach(function (m) {
        allMonths[m] = true;
        const s = d.months[m].result.score;
        if (s !== null && monthInWindow(m, settings)) inWin.push(s);
      });
      d.periodAvg = avg(inWin);
      d.housePoints = inWin.reduce(function (a, b) { return a + b; }, 0);
      d.monthsScored = inWin.length;
      const sortedMonths = Object.keys(d.months).sort();
      d.latestMonth = sortedMonths[sortedMonths.length - 1] || null;
      d.latestScore = d.latestMonth ? d.months[d.latestMonth].result.score : null;
      d.band = ratingBand(d.periodAvg);
    });

    /* Staff: latest manager and self appraisal for the current period */
    const staff = (data.staff || []).map(function (s) {
      const mine = (data.appraisals || []).filter(function (a) {
        return a.StaffID === s.StaffID && (!period || String(a.ReviewPeriod) === period);
      });
      function latest(role) {
        // the last matching row in the sheet is the current one
        const list = mine.filter(function (a) { return a.SubmittedBy === role; });
        return list.length ? list[list.length - 1] : null;
      }
      const mgr = latest('Line Manager');
      const self = latest('Appraisee');
      const mgrRes = mgr ? appraisalScore(mgr, settings) : null;
      const selfRes = self ? appraisalScore(self, settings) : null;
      let personal = null;
      let status = 'Pending';
      if (mgrRes && selfRes && mgrRes.score !== null && selfRes.score !== null) {
        personal = (mgrRes.score * mgrW + selfRes.score * selfW) / (mgrW + selfW);
        status = 'Complete';
      } else if (mgrRes && mgrRes.score !== null) {
        personal = mgrRes.score; status = 'Manager only';
      } else if (selfRes && selfRes.score !== null) {
        personal = selfRes.score; status = 'Self only';
      }
      const dept = depts[s.Department];
      const deptAvg = dept ? dept.periodAvg : null;
      let final = personal;
      if (personal !== null && deptAvg !== null) final = personal * (1 - w) + deptAvg * w;
      const houseEffect = (personal !== null && final !== null) ? final - personal : null;
      const out = Object.assign({}, s, {
        managerReview: mgr, selfReview: self, managerResult: mgrRes, selfResult: selfRes,
        personal: personal, deptAvg: deptAvg, final: final, houseEffect: houseEffect,
        status: status, band: band(final)
      });
      if (dept) dept.members.push(out);
      return out;
    });

    const ranked = staff.filter(function (s) { return s.final !== null; })
      .sort(function (a, b) { return b.final - a.final; });
    ranked.forEach(function (s, i) { s.rank = i + 1; });

    const deptList = Object.keys(depts).map(function (k) { return depts[k]; })
      .sort(function (a, b) { return b.housePoints - a.housePoints; });
    deptList.forEach(function (d, i) {
      d.rank = i + 1;
      d.avgFinal = avg(d.members.map(function (m) { return m.final; }));
      d.completed = d.members.filter(function (m) { return m.status === 'Complete'; }).length;
    });

    return {
      settings: settings, period: period, influence: w,
      staff: staff, ranked: ranked, departments: deptList, deptMap: depts,
      months: Object.keys(allMonths).sort(),
      documents: data.documents || []
    };
  }

  return { compute: compute, appraisalScore: appraisalScore, deptRecordScore: deptRecordScore, band: band, ratingBand: ratingBand, num: num, avg: avg };
})();
