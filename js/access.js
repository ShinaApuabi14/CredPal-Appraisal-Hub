/* =====================================================================
   CredPal Appraisal Hub - access rules
   Shared by the website (js/access.js) and Apps Script (Access.gs).
   On the live system these rules run on the SERVER, so a staff member
   never receives anyone else's records. Keep both copies identical.

   Who sees what
   - Staff:            own dashboard, own self-appraisal (only when the
                       AppraisalAccess box is ticked in the Staff sheet),
                       own department's scorecard results, House Cup.
   - Line manager:     anyone who appears as LineManagerID for another
                       person. Also sees "My Team" and reviews each direct
                       report once that report's appraisal is open.
   - Department rating: every staff member rates each department (1 to 5)
                       once a month, while DEPT_RATING_OPEN is Yes. Staff see
                       their own ratings and each department's average, never
                       who gave which rating. Admins see every rating.
   - ScorecardAccess:  may upload a Word scorecard for own department.
   - Admin:            everything, for every department.
   ===================================================================== */

const ROLE_OPTIONS = ['Staff', 'Department Lead', 'Admin'];

function isYes(v) {
  if (v === true) return true;
  return /^(true|yes|y|1|approved|open|enabled)$/i.test(String(v === null || v === undefined ? '' : v).trim());
}

function isActiveStaff(s) {
  return !s.Status || /^active$/i.test(String(s.Status).trim());
}

function normEmail(e) { return String(e || '').trim().toLowerCase(); }

/* '' when the address is allowed, otherwise the reason */
function emailProblem(email, domains) {
  const e = normEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'Enter a valid email address';
  const list = String(domains || '').split(',').map(function (d) { return d.trim().toLowerCase().replace(/^@/, ''); }).filter(Boolean);
  if (list.length && list.indexOf(e.split('@')[1]) === -1) return 'Use your official email (' + list.map(function (d) { return '@' + d; }).join(' or ') + ')';
  return '';
}

function passwordProblem(pw, minLength) {
  const min = Math.max(6, Number(minLength) || 8);
  const p = String(pw || '');
  if (p.length < min) return 'Password must be at least ' + min + ' characters';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'Password must contain at least one letter and one number';
  return '';
}

/* Accounts without password data, for the admin Sign-ups page */
function publicAccountRow(a) {
  return { Email: a.Email, FullName: a.FullName, StaffID: a.StaffID, Status: a.Status, RequestedAt: a.RequestedAt,
           ApprovedBy: a.ApprovedBy, ApprovedAt: a.ApprovedAt, LastLogin: a.LastLogin, Notes: a.Notes };
}

function publicStaffRow(s) {
  const o = {};
  Object.keys(s).forEach(function (k) { if (k !== 'PIN') o[k] = s[k]; });
  return o;
}

function buildUser(row, allStaff) {
  const id = String(row.StaffID);
  const role = ROLE_OPTIONS.indexOf(String(row.Role || '').trim()) > -1 ? String(row.Role).trim() : 'Staff';
  const reports = allStaff
    .filter(function (s) { return String(s.LineManagerID) === id && isActiveStaff(s); })
    .map(function (s) { return String(s.StaffID); });
  const isAdmin = role === 'Admin';
  return {
    StaffID: id,
    FullName: row.FullName,
    Email: row.Email,
    Department: row.Department,
    Designation: row.Designation,
    LineManagerID: row.LineManagerID,
    LineManager: row.LineManager,
    Role: role,
    isAdmin: isAdmin,
    isManager: reports.length > 0,
    reports: reports,
    canAppraise: isYes(row.AppraisalAccess),
    canScorecard: isAdmin || isYes(row.ScorecardAccess)
  };
}

/* Cut the full database down to what one user is allowed to see */
function scopeData(all, user) {
  const settings = Object.assign({}, all.settings || {});
  delete settings.UPLOAD_FOLDER_ID;
  const staffAll = (all.staff || []).map(publicStaffRow);
  const counts = {};
  staffAll.forEach(function (s) { if (isActiveStaff(s)) counts[s.Department] = (counts[s.Department] || 0) + 1; });
  const departments = (all.departments || []).map(function (d) { return Object.assign({}, d, { StaffCount: counts[d.Department] || 0 }); });
  const appraisalsAll = all.appraisals || [];
  const managerReviewDone = appraisalsAll.some(function (a) {
    return String(a.StaffID) === user.StaffID && a.SubmittedBy === 'Line Manager' && String(a.ReviewPeriod) === String(settings.REVIEW_PERIOD);
  });
  const meta = { managerReviewDone: managerReviewDone, resultsVisible: user.isAdmin || isYes(settings.SHOW_RESULTS_TO_STAFF) };

  if (user.isAdmin) {
    return { settings: settings, departments: departments, staff: staffAll, appraisals: appraisalsAll,
             deptScores: all.deptScores || [], documents: all.documents || [], meta: meta,
             accounts: (all.accounts || []).map(publicAccountRow) };
  }

  const visible = {};
  visible[user.StaffID] = true;
  user.reports.forEach(function (id) { visible[id] = true; });

  const appraisals = appraisalsAll.filter(function (a) {
    const sid = String(a.StaffID);
    if (sid === user.StaffID) return a.SubmittedBy === 'Appraisee' || meta.resultsVisible;
    return user.reports.indexOf(sid) > -1;
  });

  /* Department ratings: the user's own in full; everyone else's as a bare
     number, with the rater and comment removed */
  const deptScores = latestDeptRatings(all.deptScores || []).map(function (r, i) {
    if (r.RaterID && String(r.RaterID) === user.StaffID) return r;
    const o = { RecordID: r.RecordID, Department: r.Department, Month: r.Month, RaterID: r.RaterID ? 'anon-' + i : '' };
    Object.keys(r).forEach(function (k) { if (k === DEPT_RATING_FIELD || /_Rating$/.test(k)) o[k] = r[k]; });
    return o;
  });

  const documents = (all.documents || []).filter(function (d) {
    if (d.FormType === 'Departmental Scorecard') return d.Department === user.Department && user.canScorecard;
    return !!visible[String(d.StaffID)];
  });

  return {
    settings: settings,
    departments: departments,
    staff: staffAll.filter(function (s) { return visible[String(s.StaffID)]; }),
    appraisals: appraisals,
    deptScores: deptScores,
    documents: documents,
    meta: meta
  };
}

/* One rating per person, department and month: a later row replaces an
   earlier one. Rows saved before peer rating (no RaterID) count as one. */
function latestDeptRatings(rows) {
  const map = {}, order = [];
  rows.forEach(function (r) {
    const k = (r.RaterID ? 'id:' + r.RaterID : 'legacy') + '|' + r.Department + '|' + r.Month;
    if (!(k in map)) order.push(k);
    map[k] = r;
  });
  return order.map(function (k) { return map[k]; });
}

/* Comments cell: one line per department, "Finance: comment" */
function deptCommentFor(text, dept) {
  const pre = dept + ': ';
  const line = String(text || '').split('\n').filter(function (l) { return l.indexOf(pre) === 0; })[0];
  return line ? line.slice(pre.length) : '';
}
function setDeptComment(text, dept, comment) {
  const pre = dept + ': ';
  const lines = String(text || '').split('\n').filter(function (l) { return l && l.indexOf(pre) !== 0; });
  const c = String(comment || '').replace(/\s+/g, ' ').trim();
  if (c) lines.push(pre + c);
  return lines.join('\n');
}

/* Sheet rows (one per person per month) -> one record per rating.
   Rows in the old layout (with a Department column) pass straight through. */
function deptRatingsToLong(rows, deptNames) {
  const out = [];
  rows.forEach(function (r) {
    if (r.Department) { out.push(r); return; }
    deptNames.forEach(function (n) {
      const v = r[n];
      if (v === '' || v === null || v === undefined) return;
      const o = { RecordID: r.RecordID + '|' + n, Timestamp: r.Timestamp, Department: n, Month: r.Month, RaterID: r.RaterID,
                  Reviewer: r.Rater, RaterDepartment: r.RaterDepartment, ReviewerSummary: deptCommentFor(r.Comments, n) };
      o[DEPT_RATING_FIELD] = v;
      out.push(o);
    });
  });
  return out;
}

/* One record per rating -> sheet rows (used to convert the old layout) */
function deptRatingsToWide(rows) {
  const groups = {}, order = [];
  latestDeptRatings(rows).forEach(function (r) {
    let rating = r[DEPT_RATING_FIELD];
    if (rating === '' || rating === null || rating === undefined) {
      const vals = Object.keys(r).filter(function (k) { return /_Rating$/.test(k) && r[k] !== '' && r[k] !== null && r[k] !== undefined; })
        .map(function (k) { return Number(r[k]); }).filter(function (v) { return !isNaN(v); });
      rating = vals.length ? Math.round(vals.reduce(function (a, b) { return a + b; }, 0) / vals.length * 100) / 100 : '';
    }
    if (rating === '' || !r.Department || !r.Month) return;
    const k = (r.RaterID ? r.RaterID : 'legacy:' + (r.Reviewer || '')) + '|' + r.Month;
    if (!groups[k]) {
      groups[k] = { RecordID: r.RecordID, Timestamp: r.Timestamp, Month: r.Month, RaterID: r.RaterID || '', Rater: r.Reviewer || '',
                    RaterDepartment: r.RaterDepartment || '', Comments: '' };
      order.push(k);
    }
    const g = groups[k];
    g[r.Department] = Number(rating);
    if (String(r.Timestamp) > String(g.Timestamp)) g.Timestamp = r.Timestamp;
    if (r.ReviewerSummary) g.Comments = setDeptComment(g.Comments, r.Department, r.ReviewerSummary);
  });
  return order.map(function (k) { return groups[k]; });
}

function deptRatingOpen(settings) {
  const v = settings ? settings.DEPT_RATING_OPEN : '';
  return (v === undefined || v === null || String(v).trim() === '') ? true : isYes(v);
}
function ownDeptRatingAllowed(settings) { return isYes(settings ? settings.ALLOW_OWN_DEPT_RATING : ''); }

/* Each check returns '' when allowed, or the reason it is not */
function checkAppraisalPermission(user, target, submittedBy) {
  if (!target) return 'Unknown staff member';
  if (!isActiveStaff(target)) return target.FullName + ' is not an active staff member';
  if (user.isAdmin) return '';
  if (submittedBy === 'Appraisee') {
    if (String(target.StaffID) !== user.StaffID) return 'You can only fill in your own self-appraisal';
    if (!user.canAppraise) return 'Your appraisal has not been opened yet. People Operations will open it for you.';
    return '';
  }
  if (submittedBy === 'Line Manager') {
    if (String(target.LineManagerID) !== user.StaffID) return 'You can only review staff who report to you';
    if (!isYes(target.AppraisalAccess)) return target.FullName + "'s appraisal has not been opened yet";
    return '';
  }
  return 'Unknown reviewer role';
}

function checkScorecardPermission(user, department) {
  if (user.isAdmin) return '';
  if (!user.canScorecard) return 'You have not been approved to submit the departmental scorecard';
  if (String(department) !== String(user.Department)) return 'You can only submit the scorecard for your own department';
  return '';
}

function checkDeptRatingPermission(user, department, settings) {
  if (!deptRatingOpen(settings)) return 'Department rating is closed at the moment';
  if (String(department) === String(user.Department) && !ownDeptRatingAllowed(settings)) return 'You can\'t rate your own department';
  return '';
}

function checkUploadPermission(user, meta, target) {
  if (user.isAdmin) return '';
  if (meta.FormType === 'Departmental Scorecard') return checkScorecardPermission(user, meta.Department);
  if (!target) return 'Unknown staff member';
  return checkAppraisalPermission(user, target, String(target.StaffID) === user.StaffID ? 'Appraisee' : 'Line Manager');
}
