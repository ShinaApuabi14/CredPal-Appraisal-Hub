/* =====================================================================
   CredPal Appraisal Hub - sample data generator
   Used by the website in demo mode (no API URL yet) and by the Apps
   Script setup to seed the Google Sheet. Keep both copies identical.
   The generator is seeded, so it produces the same 60 staff each time.
   ===================================================================== */

const SAMPLE_DEPARTMENTS = [
  { Department: 'Engineering',           DeptCode: 'ENG', HouseColour: '#2F80FF', Objective: 'Keep the lending platform fast, stable and secure' },
  { Department: 'Product',               DeptCode: 'PRD', HouseColour: '#00E0FF', Objective: 'Ship customer features that grow card usage' },
  { Department: 'Credit & Risk',         DeptCode: 'CRR', HouseColour: '#8B5CF6', Objective: 'Grow the loan book while holding default rates' },
  { Department: 'Sales & Growth',        DeptCode: 'SAG', HouseColour: '#10B981', Objective: 'Acquire and activate merchants and customers' },
  { Department: 'Customer Experience',   DeptCode: 'CXP', HouseColour: '#F472B6', Objective: 'Resolve customer issues quickly and well' },
  { Department: 'Finance',               DeptCode: 'FIN', HouseColour: '#FBBF24', Objective: 'Accurate books, tight cost control, clean audits' },
  { Department: 'Compliance & Legal',    DeptCode: 'CML', HouseColour: '#A3E635', Objective: 'Stay fully compliant with CBN and NDPC rules' },
  { Department: 'People Operations',     DeptCode: 'POP', HouseColour: '#FB923C', Objective: 'Hire, develop and keep great people' },
  { Department: 'Marketing',             DeptCode: 'MKT', HouseColour: '#E879F9', Objective: 'Build the CredPal brand and lower acquisition cost' },
  { Department: 'Business Intelligence', DeptCode: 'BIN', HouseColour: '#38BDF8', Objective: 'Give every team trusted data and dashboards' }
];

const SAMPLE_ROLES = {
  'Engineering':           ['Head of Engineering', 'Senior Backend Engineer', 'Frontend Engineer', 'DevOps Engineer', 'QA Engineer', 'Mobile Engineer'],
  'Product':               ['Head of Product', 'Senior Product Manager', 'Product Manager', 'Product Designer', 'UX Researcher', 'Product Analyst'],
  'Credit & Risk':         ['Head of Credit & Risk', 'Credit Risk Manager', 'Credit Analyst', 'Fraud Analyst', 'Underwriting Officer', 'Collections Officer'],
  'Sales & Growth':        ['Head of Sales & Growth', 'Merchant Acquisition Lead', 'Sales Executive', 'Business Development Officer', 'Partnerships Officer', 'Growth Associate'],
  'Customer Experience':   ['Head of Customer Experience', 'CX Team Lead', 'Customer Success Officer', 'Support Specialist', 'Quality Assurance Officer', 'Escalations Officer'],
  'Finance':               ['Head of Finance', 'Financial Controller', 'Accountant', 'Treasury Officer', 'Revenue Assurance Analyst', 'Accounts Officer'],
  'Compliance & Legal':    ['Head of Compliance & Legal', 'Compliance Manager', 'Legal Counsel', 'AML/CFT Officer', 'Documentation Officer', 'Compliance Analyst'],
  'People Operations':     ['Head of People Operations', 'HR Business Partner', 'Talent Acquisition Specialist', 'L&D Officer', 'Payroll Officer', 'People Ops Associate'],
  'Marketing':             ['Head of Marketing', 'Brand Manager', 'Content Strategist', 'Performance Marketer', 'Social Media Officer', 'Graphic Designer'],
  'Business Intelligence': ['Head of Business Intelligence', 'BI Manager', 'Business Intelligence Analyst', 'Data Engineer', 'Data Analyst', 'Reporting Analyst']
};

const SAMPLE_FIRST_NAMES = ['Adaeze', 'Babatunde', 'Chiamaka', 'Damilola', 'Emeka', 'Funmilayo', 'Gbenga', 'Halima', 'Ifeanyi', 'Jumoke',
  'Kelechi', 'Lola', 'Musa', 'Ngozi', 'Olumide', 'Precious', 'Rotimi', 'Sade', 'Tunde', 'Uche', 'Victoria', 'Wale', 'Yetunde', 'Zainab',
  'Aisha', 'Bolaji', 'Chinedu', 'Dayo', 'Ebere', 'Femi', 'Grace', 'Hassan', 'Ijeoma', 'Kunle', 'Moyo', 'Nkechi', 'Obinna', 'Ronke',
  'Segun', 'Temitope', 'Usman', 'Yemi', 'Amaka', 'Bisi', 'Chidi', 'Efe', 'Folake', 'Ibrahim', 'Kemi', 'Nnamdi', 'Oluwaseun', 'Simi',
  'Tobi', 'Zara', 'Ayomide', 'Ikenna', 'Mariam', 'Osas', 'Tolu', 'Fatima'];

const SAMPLE_LAST_NAMES = ['Adeyemi', 'Okafor', 'Bello', 'Nwosu', 'Balogun', 'Eze', 'Abubakar', 'Ogunleye', 'Okonkwo', 'Lawal',
  'Ibekwe', 'Adebayo', 'Mohammed', 'Chukwu', 'Ojo', 'Afolabi', 'Nnadi', 'Usman', 'Oyelaran', 'Obi', 'Salami', 'Ekwueme', 'Danjuma',
  'Fashola', 'Igwe', 'Olawale', 'Okeke', 'Yusuf', 'Ajayi', 'Onyeka', 'Akinola', 'Edet', 'Ogbonna', 'Shittu', 'Ikpe', 'Adewale'];

const SAMPLE_PASSWORD = 'Credpal@2026';   // password for the sample accounts; change it after setup

const SAMPLE_MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

function sampleRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleClampRating(x) {
  return Math.max(1, Math.min(5, Math.round(x)));
}

function generateSampleData() {
  const rnd = sampleRandom(20261127);
  const pick = function (arr) { return arr[Math.floor(rnd() * arr.length)]; };
  const rndAccess = sampleRandom(4242);   // separate stream so names and scores stay the same as v1
  const usedNames = {};
  const staff = [];
  const departments = [];
  let counter = 1;

  SAMPLE_DEPARTMENTS.forEach(function (d) {
    const roles = SAMPLE_ROLES[d.Department];
    let leadId = '';
    let leadName = '';
    roles.forEach(function (role, idx) {
      let name;
      do { name = pick(SAMPLE_FIRST_NAMES) + ' ' + pick(SAMPLE_LAST_NAMES); } while (usedNames[name]);
      usedNames[name] = true;
      const id = 'CP-' + String(counter).padStart(4, '0');
      counter++;
      const year = 2019 + Math.floor(rnd() * 7);
      const month = 1 + Math.floor(rnd() * 12);
      const day = 1 + Math.floor(rnd() * 27);
      const email = name.toLowerCase().replace(/[^a-z ]/g, '').split(' ').join('.') + '@credpal.com';
      if (idx === 0) { leadId = id; leadName = name; }
      staff.push({
        StaffID: id,
        FullName: name,
        Email: email,
        Department: d.Department,
        Designation: role,
        LineManagerID: idx === 0 ? 'CP-EXEC' : leadId,
        LineManager: idx === 0 ? 'Executive Management' : leadName,
        DateJoined: year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'),
        Status: 'Active',
        Role: idx === 0 ? (d.Department === 'People Operations' ? 'Admin' : 'Department Lead') : 'Staff',
        _r: rndAccess(),                       // keeps the access pattern identical to earlier versions
        AppraisalAccess: idx === 0 ? true : rndAccess() < 0.75,
        ScorecardAccess: idx === 0
      });
    });
    departments.push({
      Department: d.Department,
      DeptCode: d.DeptCode,
      DepartmentLead: leadName,
      HouseColour: d.HouseColour,
      Objective: d.Objective
    });
  });

  /* Departmental scorecards: one per department per month */
  const deptScores = [];
  const deptStrength = {};
  departments.forEach(function (d) { deptStrength[d.Department] = 2.9 + rnd() * 1.6; });
  let rec = 1;
  departments.forEach(function (d) {
    SAMPLE_MONTHS.forEach(function (m, mi) {
      const drift = (mi - 2) * (rnd() - 0.4) * 0.25;
      const row = {
        RecordID: 'DS-' + String(rec++).padStart(4, '0'),
        Timestamp: m + '-25T16:00:00',
        Department: d.Department,
        Month: m,
        Reviewer: 'Executive Management'
      };
      DEPT_METRICS.forEach(function (met) {
        const r = sampleClampRating(deptStrength[d.Department] + drift + (rnd() - 0.5) * 1.6);
        row[met.key + '_Target'] = 'Agreed target';
        row[met.key + '_Actual'] = r >= 4 ? 'Above target' : (r === 3 ? 'On target' : 'Below target');
        row[met.key + '_Rating'] = r;
      });
      row.Achievements = '';
      row.Bottlenecks = '';
      row.Priorities = '';
      row.SupportRequired = '';
      row.ReviewerSummary = '';
      row.DocumentLink = '';
      deptScores.push(row);
    });
  });

  /* Personal appraisals: manager reviews for most staff, self reviews for many */
  const appraisals = [];
  let ap = 1;
  staff.forEach(function (s) {
    const ability = 2.4 + rnd() * 2.5;
    const roles = [];
    const wantMgr = rnd() < 0.82, wantSelf = rnd() < 0.86;
    if (!s.AppraisalAccess) return;          // locked appraisals have nothing on file yet
    if (wantMgr) roles.push('Line Manager');
    if (wantSelf) roles.push('Appraisee');
    roles.forEach(function (role) {
      const bias = role === 'Appraisee' ? 0.35 : 0;
      const row = {
        AppraisalID: 'PA-' + String(ap++).padStart(4, '0'),
        Timestamp: '2026-11-' + String(3 + Math.floor(rnd() * 20)).padStart(2, '0') + 'T10:00:00',
        StaffID: s.StaffID,
        StaffName: s.FullName,
        Department: s.Department,
        ReviewPeriod: 'H2 2026',
        AppraisalType: 'Annual',
        SubmittedBy: role,
        ReviewerName: role === 'Appraisee' ? s.FullName : s.LineManager
      };
      for (let i = 1; i <= KPI_COUNT; i++) {
        const ex = KPI_EXAMPLES[i - 1];
        row['KPI' + i + '_Objective'] = ex.objective;
        row['KPI' + i + '_Target'] = ex.target;
        row['KPI' + i + '_Actual'] = 'See supporting evidence';
        row['KPI' + i + '_Rating'] = sampleClampRating(ability + bias + (rnd() - 0.5) * 1.4);
        row['KPI' + i + '_Comment'] = '';
      }
      COMPETENCIES.forEach(function (c) {
        row[c.key] = sampleClampRating(ability + bias + (rnd() - 0.5) * 1.2);
      });
      row.CompetencyComments = '';
      row.Achievements = '';
      row.Bottlenecks = '';
      row.ProcessFeedback = '';
      row.DevelopmentPlan = '';
      row.OverallRating = '';
      row.SupervisorSummary = '';
      row.PeopleOpsAssessment = '';
      row.PeopleOpsStatus = '';
      row.DocumentLink = '';
      appraisals.push(row);
    });
  });

  staff.forEach(function (s) { delete s._r; });

  /* Sign-in accounts. Four approved sample logins (one per role) and two
     sign-up requests waiting for approval. Everyone else has to sign up. */
  const byRole = function (fn) { return staff.filter(fn)[0]; };
  const approved = [
    byRole(function (s) { return s.Role === 'Admin'; }),
    byRole(function (s) { return s.Role === 'Department Lead'; }),
    byRole(function (s) { return s.Role === 'Staff' && s.AppraisalAccess; }),
    byRole(function (s) { return s.Role === 'Staff' && !s.AppraisalAccess; })
  ];
  const pending = staff.filter(function (s) { return approved.indexOf(s) === -1 && s.Role === 'Staff'; }).slice(3, 5);
  const accounts = approved.map(function (s) {
    return { Email: s.Email, FullName: s.FullName, StaffID: s.StaffID, Status: 'Approved', RequestedAt: '2026-11-02T09:00:00',
             ApprovedBy: 'Sample data', ApprovedAt: '2026-11-02T10:00:00', LastLogin: '', Notes: '', PasswordHash: '', Salt: '' };
  }).concat(pending.map(function (s, i) {
    return { Email: s.Email, FullName: s.FullName, StaffID: s.StaffID, Status: 'Pending', RequestedAt: '2026-11-2' + (6 + i) + 'T08:30:00',
             ApprovedBy: '', ApprovedAt: '', LastLogin: '', Notes: '', PasswordHash: '', Salt: '' };
  }));

  return { departments: departments, staff: staff, appraisals: appraisals, deptScores: deptScores, documents: [], accounts: accounts };
}
