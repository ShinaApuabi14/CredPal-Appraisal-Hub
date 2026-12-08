/* =====================================================================
   CredPal Appraisal Hub - shared definitions
   This file is used by BOTH the website (js/definitions.js) and the
   Apps Script backend (Definitions.gs). Keep the two copies identical.
   ===================================================================== */

const APP_NAME = 'CredPal Appraisal Hub';

const SHEET_NAMES = {
  STAFF: 'Staff',
  DEPARTMENTS: 'Departments',
  APPRAISALS: 'Personal_Appraisals',
  DEPT_SCORES: 'Departmental_Scorecards',
  DOCUMENTS: 'Documents',
  ACCOUNTS: 'Accounts',
  SETTINGS: 'Settings'
};

/* Rating scale used by both forms */
const RATING_LABELS = {
  5: 'Exceptional',
  4: 'Exceeds Expectations',
  3: 'Meets Expectations',
  2: 'Below Expectations',
  1: 'Unsatisfactory'
};

/* Score bands from the Departmental Scorecard (section 5) */
const SCORE_BANDS = [
  { min: 90, rating: 5, label: 'Exceptional' },
  { min: 80, rating: 4, label: 'Exceeds Expectations' },
  { min: 60, rating: 3, label: 'Meets Expectations' },
  { min: 50, rating: 2, label: 'Below Expectations' },
  { min: 0,  rating: 1, label: 'Unsatisfactory' }
];

/* Personal appraisal: core competencies (CredPal Performance Appraisal Form) */
const COMPETENCIES = [
  { key: 'C_Quality',    name: 'Quality of Work & Output',        criteria: 'Delivers accurate, reliable, high-quality work; shows technical mastery and high operational standards.' },
  { key: 'C_Innovation', name: 'Innovation & Problem Solving',    criteria: 'Spots process bottlenecks, suggests scalable solutions and drives continuous optimisation.' },
  { key: 'C_Product',    name: 'Product Knowledge & Productivity', criteria: "Understands CredPal's financial products, ecosystem and workflows; keeps strong execution velocity." },
  { key: 'C_Collab',     name: 'Collaboration & Teamwork',        criteria: 'Builds cross-functional alignment; communicates well with peers, leads and partner teams.' },
  { key: 'C_Comm',       name: 'Communication & Clarity',         criteria: 'Expresses ideas clearly and constructively in documents, Slack and verbal discussions.' },
  { key: 'C_Ownership',  name: 'Ownership & Accountability',      criteria: 'Takes end-to-end responsibility for commitments, manages time well and lives company values.' }
];

const KPI_COUNT = 4;
const KPI_EXAMPLES = [
  { objective: 'System Uptime & Reliability', target: 'Maintain 99.99% uptime, reduce latency by 15%' },
  { objective: 'Feature Execution',           target: 'Launch v2 Payment Gateway by Q2' },
  { objective: 'Operational Efficiency',      target: 'Automate 3 manual reconciliation steps' },
  { objective: 'Stakeholder / Customer Impact', target: 'Resolve 95% Tier-3 incidents within SLA' }
];

/* Accounts sheet: what the admin picks in the Status column */
const ACCOUNT_STATUSES = ['Pending', 'Approved', 'Rejected', 'Suspended'];

const APPRAISAL_TYPES = ['Probation', 'Annual', 'Quarterly'];
const SUBMITTER_ROLES = ['Appraisee', 'Line Manager'];
const PEOPLE_OPS_STATUSES = ['Confirmed / Approved', 'Extended Probation', 'Performance Improvement Plan', 'Unapproved / Exit'];

/* Departmental appraisal: every staff member rates each department from 1 to 5
   once a month. The department's score for the month is the average rating
   out of 100 (average / 5 x 100). */
const DEPT_RATING_FIELD = 'OverallRating';

/* Default settings - written to the Settings sheet on setup.
   Edit values in the sheet, not here, once the system is live. */
const DEFAULT_SETTINGS = [
  ['COMPANY_NAME',          'CredPal',                 'Shown in the header'],
  ['APP_TITLE',             'CredPal Appraisal Hub',   'Browser tab and header title'],
  ['REVIEW_PERIOD',         'H2 2026',                 'Label for the current review period'],
  ['PERIOD_START_MONTH',    '2026-07',                 'First month (YYYY-MM) whose departmental scores count'],
  ['PERIOD_END_MONTH',      '2026-12',                 'Last month (YYYY-MM) whose departmental scores count'],
  ['DEPT_INFLUENCE_WEIGHT', '0.20',                    'Share of the final score that comes from the department (0 to 1)'],
  ['MANAGER_WEIGHT',        '0.70',                    'Weight of the line manager review in the personal score'],
  ['SELF_WEIGHT',           '0.30',                    'Weight of the self-appraisal in the personal score'],
  ['KPI_WEIGHT',            '0.60',                    'Weight of KPIs/OKRs inside one appraisal'],
  ['COMPETENCY_WEIGHT',     '0.40',                    'Weight of core competencies inside one appraisal'],
  ['SHOW_RESULTS_TO_STAFF', 'Yes',                     'Yes = staff can see their manager review and final score. No = hide until results are released'],
  ['ALLOWED_EMAIL_DOMAIN',  'credpal.com',             'Only emails ending in @this domain can sign up (separate several with commas)'],
  ['VERIFY_EMAIL',          'Yes',                     'Yes = send a 6-digit code to the email before a sign-up or password reset is accepted'],
  ['ADMIN_NOTIFY_EMAIL',    '',                        'Optional: email address told about each new sign-up request'],
  ['MIN_PASSWORD_LENGTH',   '8',                       'Minimum password length (must also contain a letter and a number)'],
  ['SESSION_HOURS',         '6',                       'How long a login lasts (maximum 6 hours)'],
  ['DEPT_RATING_OPEN',      'Yes',                     'Yes = staff can rate each department for the current month. No = close department rating'],
  ['ALLOW_OWN_DEPT_RATING', 'No',                      'Yes = staff may also rate their own department'],
  ['UPLOAD_FOLDER_ID',      '',                        'Google Drive folder for uploaded Word documents (filled by setup)']
];

/* Column layouts for each sheet */
function buildAppraisalHeaders() {
  const h = ['AppraisalID', 'Timestamp', 'StaffID', 'StaffName', 'Department', 'ReviewPeriod', 'AppraisalType', 'SubmittedBy', 'ReviewerName'];
  for (let i = 1; i <= KPI_COUNT; i++) {
    h.push('KPI' + i + '_Objective', 'KPI' + i + '_Target', 'KPI' + i + '_Actual', 'KPI' + i + '_Rating', 'KPI' + i + '_Comment');
  }
  COMPETENCIES.forEach(function (c) { h.push(c.key); });
  h.push('CompetencyComments', 'Achievements', 'Bottlenecks', 'ProcessFeedback', 'DevelopmentPlan',
         'OverallRating', 'SupervisorSummary', 'PeopleOpsAssessment', 'PeopleOpsStatus', 'DocumentLink');
  return h;
}

/* Departmental_Scorecards sheet: one row per person per month, one column
   per department (named exactly as in the Departments sheet), then Comments.
   An empty department cell means that person hasn't rated it. */
const DEPT_BASE_COLUMNS = ['RecordID', 'Timestamp', 'Month', 'RaterID', 'Rater', 'RaterDepartment'];
function deptSheetHeaders(deptNames) { return DEPT_BASE_COLUMNS.concat(deptNames, ['Comments']); }

const SHEET_HEADERS = {
  Staff: ['StaffID', 'FullName', 'Email', 'Department', 'Designation', 'LineManagerID', 'LineManager', 'DateJoined', 'Status',
          'Role', 'AppraisalAccess', 'ScorecardAccess'],
  Departments: ['Department', 'DeptCode', 'DepartmentLead', 'HouseColour', 'Objective'],
  Personal_Appraisals: buildAppraisalHeaders(),
  Departmental_Scorecards: deptSheetHeaders([]),   // department columns are added from the Departments sheet
  Documents: ['DocID', 'Timestamp', 'StaffID', 'StaffName', 'Department', 'FormType', 'SubmittedBy', 'ReviewPeriod', 'FileName', 'FileUrl', 'Notes'],
  Accounts: ['Email', 'FullName', 'StaffID', 'Status', 'RequestedAt', 'ApprovedBy', 'ApprovedAt', 'LastLogin', 'Notes', 'PasswordHash', 'Salt'],
  Settings: ['Key', 'Value', 'Description']
};
