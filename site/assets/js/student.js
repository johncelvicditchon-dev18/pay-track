/* =========================================================
   TCGC PayTrack — student payment dashboard
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var gate = document.getElementById("student-gate");
  var panel = document.getElementById("student-panel");
  var form = document.getElementById("student-id-form");
  var input = document.getElementById("student-id-input");
  var submitButton = form ? form.querySelector('button[type="submit"]') : null;
  var errorEl = document.getElementById("student-error");
  var statusEl = document.getElementById("student-status");
  var logoutButton = document.getElementById("student-logout");
  var identityEl = document.getElementById("student-header-identity");
  var identityNameEl = document.getElementById("student-header-name");
  var identityIdEl = document.getElementById("student-header-id");
  var groupsEl = document.getElementById("student-groups");
  var councilFilter = document.getElementById("student-council-filter");
  var semesterFilter = document.getElementById("student-semester-filter");
  var printButton = document.getElementById("student-print");

  var allRecords = [];
  var rosterCouncils = [];
  var termsByCouncil = {};
  var hiddenSemesters = {};
  var activeCouncil = "";
  var activeSemester = "";
  var busy = false;

  var SEMESTER_ORDER = ["1ST SEMESTER", "2ND SEMESTER", "SUMMER"];

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function money(value) {
    return (
      "₱" +
      Number(value || 0).toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })
    );
  }

  function formatName(student) {
    if (!student) return "";

    var lastName = String(student.lastName || "").trim();
    var given = [student.firstName, api.middleInitial(student.middleName)]
      .map(function (part) {
        return String(part || "").trim();
      })
      .filter(Boolean)
      .join(" ");

    if (lastName && given) return lastName + ", " + given;
    if (lastName) return lastName;
    if (given) return given;
    return String(student.name || "").trim();
  }

  function setError(message) {
    if (!errorEl) return;
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function setStatus(message) {
    if (!statusEl) return;
    statusEl.textContent = message || "";
  }

  function setBusy(value) {
    busy = Boolean(value);
    if (submitButton) submitButton.disabled = busy;
    if (form) form.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function studentSession() {
    var session = api.getSession ? api.getSession() : null;
    return session && session.role === "student" ? session : null;
  }

  function updateIdentity(name, studentId) {
    if (!identityEl) return;

    if (identityNameEl) identityNameEl.textContent = name || "Student";
    if (identityIdEl) identityIdEl.textContent = studentId || "";

    var printName = document.getElementById("print-student-name");
    var printId = document.getElementById("print-student-id");

    if (printName) printName.textContent = name || "Student";
    if (printId) printId.textContent = studentId || "";

    identityEl.hidden = !(name || studentId);
  }

  function showGate() {
    document.body.classList.remove("is-dashboard");
    if (gate) gate.hidden = false;
    if (panel) panel.hidden = true;
    if (logoutButton) logoutButton.hidden = true;
    if (identityEl) identityEl.hidden = true;
  }

  function showPanel() {
    document.body.classList.add("is-dashboard");
    if (gate) gate.hidden = true;
    if (panel) panel.hidden = false;
    if (logoutButton) logoutButton.hidden = false;
  }

  /* An unknown Student ID must never open the portal, even when the visitor
     typed it directly on this page or restored a stale session. */
  function denyAccess(studentId) {
    if (api.clearSession) api.clearSession();

    setStatus("");
    setBusy(false);
    allRecords = [];
    rosterCouncils = [];
    termsByCouncil = {};
    hiddenSemesters = {};
    activeCouncil = "";
    activeSemester = "";
    if (councilFilter) councilFilter.value = "";
    if (semesterFilter) semesterFilter.value = "";
    updatePrintState();
    if (groupsEl) groupsEl.innerHTML = "";
    showGate();
    setError(
      'No registered student record was found for "' + studentId +
        '". Only students with a class-list or payment record in the database can view payments.'
    );
    if (input) {
      input.value = "";
      input.focus();
    }
  }

  var TERM_ORDER = ["MIDTERM", "FINAL"];

  function normalizeSemester(value) {
    return String(value == null ? "" : value)
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase()
      .replace(/\./g, "")
      .replace(/\bFIRST\b/g, "1ST")
      .replace(/\bSECOND\b/g, "2ND")
      .replace(/\bTHIRD\b/g, "3RD")
      .replace(/\bFOURTH\b/g, "4TH")
      .replace(/\bSEM\b/g, "SEMESTER")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeTerm(value) {
    var text = String(value == null ? "" : value)
      .trim()
      .toUpperCase()
      .replace(/[\s\-_.]/g, "");

    if (text === "MIDTERM") return "MIDTERM";
    if (text === "FINAL" || text === "FINALS" || text === "FINALTERM") {
      return "FINAL";
    }

    return text;
  }

  function splitSemester(value) {
    var raw = String(value == null ? "" : value)
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase();
    var term = "";
    var match = raw.match(/^(.*?)[\s(]*\b(MIDTERM|MID TERM|FINALS?)\b[\s)]*$/);

    if (match) {
      raw = match[1].trim();
      term = normalizeTerm(match[2]);
    }

    return { semester: normalizeSemester(raw), term: term };
  }

  function normalizeYear(value) {
    return String(value == null ? "" : value)
      .trim()
      .replace(/[\u2010-\u2015\u2212]/g, "-")
      .replace(/\s*-\s*/g, "-")
      .replace(/\//g, "-")
      .replace(/\s+/g, "");
  }

  function compareSemesterKeys(a, b) {
    var aParts = String(a).split("·");
    var bParts = String(b).split("·");
    var aYear = String(aParts[1] || "").trim();
    var bYear = String(bParts[1] || "").trim();

    if (aYear !== bYear) return bYear.localeCompare(aYear);

    var ai = SEMESTER_ORDER.indexOf(String(aParts[0] || "").trim());
    var bi = SEMESTER_ORDER.indexOf(String(bParts[0] || "").trim());

    if (ai === -1) ai = 99;
    if (bi === -1) bi = 99;
    if (ai !== bi) return ai - bi;

    var at =
      aParts.length >= 3
        ? TERM_ORDER.indexOf(String(aParts[2] || "").trim().toUpperCase())
        : 99;
    var bt =
      bParts.length >= 3
        ? TERM_ORDER.indexOf(String(bParts[2] || "").trim().toUpperCase())
        : 99;

    if (at === -1) at = 99;
    if (bt === -1) bt = 99;

    return at - bt;
  }

  function groupCharges(charges) {
    var groups = {};

    charges.forEach(function (charge) {
      var split = splitSemester(charge.semester);
      var semester = split.semester;
      var year = normalizeYear(charge.academicYear);
      var term = normalizeTerm(charge.term) || split.term;
      var key = (semester || "UNASSIGNED") + "||" + year + "||" + term;

      if (!groups[key]) {
        groups[key] = {
          semester: semester || "UNASSIGNED",
          year: year,
          term: term,
          charges: []
        };
      }

      groups[key].charges.push(charge);
    });

    return Object.keys(groups)
      .map(function (key) {
        return groups[key];
      })
      .sort(function (a, b) {
        var ai = SEMESTER_ORDER.indexOf(a.semester.toUpperCase());
        var bi = SEMESTER_ORDER.indexOf(b.semester.toUpperCase());
        if (a.year !== b.year) return String(b.year).localeCompare(String(a.year));
        if (ai !== bi) {
          if (ai === -1) return 1;
          if (bi === -1) return -1;
          return ai - bi;
        }

        var at = TERM_ORDER.indexOf(a.term);
        var bt = TERM_ORDER.indexOf(b.term);
        if (at === -1) at = 99;
        if (bt === -1) bt = 99;
        return at - bt;
      });
  }

  function formatDate(value) {
    var raw = String(value || "").trim();
    if (!raw || raw === "—") return "";

    var parsed = new Date(raw.length <= 10 ? raw + "T00:00:00" : raw);
    if (isNaN(parsed.getTime())) return raw;

    return parsed.toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  function paymentStamp(payment) {
    var dateLabel = formatDate(payment.date);
    var stamp = String(payment.recordedAt || "").trim();
    var parsed = stamp ? new Date(stamp) : null;

    if (parsed && !isNaN(parsed.getTime())) {
      var timeLabel = parsed.toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit"
      });

      if (!dateLabel) {
        dateLabel = parsed.toLocaleDateString("en-PH", {
          month: "short",
          day: "numeric",
          year: "numeric"
        });
      }

      return dateLabel + " · " + timeLabel;
    }

    return dateLabel || "";
  }

  function semesterKey(charge) {
    var split = splitSemester(charge.semester);
    var semester = split.semester;
    var year = normalizeYear(charge.academicYear);
    var term = normalizeTerm(charge.term) || split.term;

    if (!semester && !year && !term) return "";

    return (
      (semester || "UNASSIGNED") +
      (year ? " · " + year : "") +
      (term ? " · " + term : "")
    );
  }

  function applyRecordFilters(records) {
    return records
      .map(function (record) {
        var council = String(record.council || "").toUpperCase();

        if (activeCouncil && council !== activeCouncil) return null;

        var charges = (Array.isArray(record.charges) ? record.charges : []).filter(
          function (charge) {
            var key = semesterKey(charge);
            if (hiddenSemesters[council + "||" + key]) return false;
            return !activeSemester || key === activeSemester;
          }
        );

        if (!charges.length) return null;

        return Object.assign({}, record, { charges: charges });
      })
      .filter(Boolean);
  }

  function updatePrintState() {
    if (!printButton) return;

    var ready = Boolean(activeCouncil && activeSemester);

    printButton.disabled = !ready;
    printButton.title = ready
      ? "Print the selected payment statement"
      : "Select a council/organization and semester / term first";
  }

  function populateFilters(records) {
    if (councilFilter) {
      var councils = {};

      (rosterCouncils || []).forEach(function (council) {
        councils[String(council || "").toUpperCase()] = true;
      });

      records.forEach(function (record) {
        if (!Array.isArray(record.charges) || !record.charges.length) return;

        var council = String(record.council || "").trim().toUpperCase();
        if (!council) return;
        councils[council] = true;
      });

      councilFilter.innerHTML =
        '<option value="">ALL COUNCILS/ORGS</option>' +
        Object.keys(councils)
          .sort()
          .map(function (council) {
            return (
              '<option value="' +
              esc(council) +
              '">' +
              esc(council) +
              "</option>"
            );
          })
          .join("");

      councilFilter.value = councils[activeCouncil] ? activeCouncil : "";
      activeCouncil = councilFilter.value;
    }

    if (semesterFilter) {
      var semesters = {};

      function addTerm(term, council) {
        if (!term) return;
        if (activeCouncil && council !== activeCouncil) return;
        if (hiddenSemesters[council + "||" + term]) return;
        semesters[term] = true;
      }

      Object.keys(termsByCouncil).forEach(function (council) {
        if (activeCouncil && council !== activeCouncil) return;

        Object.keys(termsByCouncil[council]).forEach(function (term) {
          addTerm(term, council);
        });
      });

      records.forEach(function (record) {
        var code = String(record.council || "").trim().toUpperCase();
        if (activeCouncil && code !== activeCouncil) return;

        (Array.isArray(record.charges) ? record.charges : []).forEach(
          function (charge) {
            addTerm(semesterKey(charge), code);
          }
        );
      });

      semesterFilter.innerHTML =
        '<option value="">ALL SEMESTERS / TERMS</option>' +
        Object.keys(semesters)
          .sort(compareSemesterKeys)
          .map(function (key) {
            return (
              '<option value="' + esc(key) + '">' + esc(key) + "</option>"
            );
          })
          .join("");

      semesterFilter.value = semesters[activeSemester] ? activeSemester : "";
      activeSemester = semesterFilter.value;
    }

    updatePrintState();
  }

  function loadCouncilTerms(records) {
    if (!window.TCGCFirebase || !window.TCGCFirebase.listSemesters) {
      return Promise.resolve({ termsByCouncil: {}, hidden: {} });
    }

    var councils = {};

    (rosterCouncils || []).forEach(function (council) {
      var code = String(council || "").trim().toUpperCase();
      if (code) councils[code] = true;
    });

    (records || []).forEach(function (record) {
      var code = String(record.council || "").trim().toUpperCase();
      if (code) councils[code] = true;
    });

    var list = Object.keys(councils);

    return Promise.all(
      list.map(function (council) {
        return window.TCGCFirebase.listSemesters(council).catch(function () {
          return [];
        });
      })
    ).then(function (results) {
      var terms = {};
      var hidden = {};

      results.forEach(function (items, index) {
        var council = list[index];

        (items || []).forEach(function (item) {
          var term = semesterKey(item);
          if (!term) return;

          if (item.locked) {
            hidden[council + "||" + term] = true;
            return;
          }

          if (!terms[council]) terms[council] = {};
          terms[council][term] = true;
        });
      });

      return { termsByCouncil: terms, hidden: hidden };
    });
  }

  function refreshCouncilTerms() {
    return loadCouncilTerms(allRecords).then(function (data) {
      termsByCouncil = (data && data.termsByCouncil) || {};
      hiddenSemesters = (data && data.hidden) || {};
      populateFilters(allRecords);
      render(allRecords);
    });
  }

  function printHeaderHtml(councilLabel, semesterLabel) {
    var name = identityNameEl ? identityNameEl.textContent : "Student";
    var studentId = identityIdEl ? identityIdEl.textContent : "";

    return (
      '<header class="print-doc-head">' +
      '<img class="print-doc-logo" src="../assets/logo-toggle.png" alt="Tangub City Global College" />' +
      "<h1>PAYMENT TRACKING SYSTEM</h1>" +
      "<p>TANGUB CITY GLOBAL COLLEGE</p>" +
      "<p>" +
      esc(councilLabel) +
      " · " +
      esc(semesterLabel) +
      "</p>" +
      '<p class="print-doc-student"><span id="print-student-name">' +
      esc(name) +
      '</span> · <span id="print-student-id">' +
      esc(studentId) +
      "</span></p>" +
      "</header>"
    );
  }

  function latestOfficer(charges) {
    var latest = null;

    charges.forEach(function (charge) {
      (Array.isArray(charge.payments) ? charge.payments : []).forEach(function (payment) {
        if (!payment.recordedBy) return;

        var stamp = String(payment.recordedAt || payment.date || "");
        var latestStamp = latest
          ? String(latest.recordedAt || latest.date || "")
          : "";

        if (!latest || stamp >= latestStamp) latest = payment;
      });
    });

    return latest;
  }

  function printFooterHtml(councilLabel, officer) {
    var officerName = officer && officer.recordedBy ? officer.recordedBy : "";
    var officerRole =
      (councilLabel ? councilLabel : "") +
      (officer && officer.recordedByPosition
        ? ", " + officer.recordedByPosition
        : "");

    return (
      '<div class="print-signatures">' +
      '<div class="print-sign">' +
      "<span>Assisted by:</span>" +
      '<p class="print-sign-name">' +
      esc(officerName || " ") +
      "</p>" +
      '<p class="print-sign-role">' +
      esc(officerRole) +
      "</p>" +
      "</div>" +
      '<div class="print-sign">' +
      "<span>Verify by:</span>" +
      "<i></i>" +
      '<p class="print-sign-role">Council/Org. Adviser</p>' +
      "</div>" +
      '<div class="print-sign">' +
      "<span>Approved:</span>" +
      "<i></i>" +
      '<p class="print-sign-role">Tangub City Global College, Dean</p>' +
      "</div>" +
      "</div>"
    );
  }

  function chargeRows(charge) {
    var remaining = Math.max(charge.amount - charge.paid, 0);
    var state = charge.locked
      ? "locked"
      : remaining <= 0
      ? "paid"
      : charge.paid > 0
      ? "partial"
      : "unpaid";
    var stateLabel = charge.locked
      ? "Locked"
      : remaining <= 0
      ? "Paid"
      : charge.paid > 0
      ? "Partial"
      : "Unpaid";
    var payments = Array.isArray(charge.payments) ? charge.payments : [];
    var rows = [];

    function rowHtml(options) {
      return (
        "<tr>" +
        '<td class="student-payments-table__type">' +
        esc(charge.typeLabel) +
        "</td>" +
        '<td class="num">' +
        money(charge.amount) +
        "</td>" +
        '<td class="num">' +
        money(options.paid) +
        "</td>" +
        '<td class="num' +
        (options.balance > 0 ? " is-due" : "") +
        '">' +
        money(options.balance) +
        "</td>" +
        '<td><span class="student-type__status is-' +
        options.state +
        '">' +
        options.label +
        "</span></td>" +
        '<td class="student-payments-table__date">' +
        options.date +
        "</td>" +
        '<td class="student-payments-table__ref">' +
        options.ref +
        "</td>" +
        '<td class="num student-payments-table__amount">' +
        options.amount +
        "</td>" +
        '<td class="student-payments-table__by">' +
        options.by +
        "</td>" +
        "</tr>"
      );
    }

    if (!payments.length) {
      rows.push(
        rowHtml({
          paid: charge.paid,
          balance: remaining,
          state: state,
          label: stateLabel,
          date: '<span class="student-payments-table__empty">—</span>',
          ref: '<span class="student-payments-table__empty">—</span>',
          amount: '<span class="student-payments-table__empty">—</span>',
          by: charge.locked ? "Locked" : "No payment yet"
        })
      );
      return rows.join("");
    }

    var matchedTotal = payments.reduce(function (sum, payment) {
      return sum + payment.amount;
    }, 0);
    var runningPaid = Math.max(charge.paid - matchedTotal, 0);

    payments.forEach(function (payment) {
      runningPaid += payment.amount;

      var balanceAfter =
        payment.balanceAfter == null
          ? Math.max(charge.amount - runningPaid, 0)
          : payment.balanceAfter;
      var assisted = payment.recordedBy
        ? "<b>" +
          esc(payment.recordedBy) +
          "</b>" +
          (payment.recordedByPosition
            ? '<span class="student-payments-table__position">' +
              esc(payment.recordedByPosition) +
              "</span>"
            : "")
        : "—";

      rows.push(
        rowHtml({
          paid: runningPaid,
          balance: balanceAfter,
          state: balanceAfter > 0 ? "partial" : "paid",
          label: payment.paymentStatus
            ? esc(payment.paymentStatus)
            : balanceAfter > 0
            ? "Partial"
            : "Full",
          date: esc(paymentStamp(payment) || "—"),
          ref: payment.ref
            ? esc("#" + String(payment.ref).replace(/^#+/, ""))
            : "—",
          amount: payment.amount > 0 ? money(payment.amount) : "—",
          by: assisted
        })
      );
    });

    return rows.join("");
  }

  function render(payments) {
    payments = applyRecordFilters(payments);

    var charges = [];

    payments.forEach(function (record) {
      var receipts = Array.isArray(record.payments) ? record.payments : [];

      (Array.isArray(record.charges) ? record.charges : []).forEach(function (charge) {
        var typeLabel = String(charge.typeLabel || charge.label || "Payment");
        var typeName = String(charge.label || typeLabel);
        var matches = receipts
          .filter(function (payment) {
            var label = String(payment.label || "");
            return label === typeLabel || label === typeName;
          })
          .sort(function (a, b) {
            return String(a.date || "").localeCompare(String(b.date || ""));
          });

        charges.push({
          typeLabel: typeLabel,
          semester: String(charge.semester || ""),
          academicYear: String(charge.academicYear || ""),
          amount: Number(charge.amount || 0),
          paid: Number(charge.paid || 0),
          locked: Boolean(charge.locked),
          payments: matches.map(function (payment) {
            return {
              date: String(payment.date || ""),
              recordedAt: String(payment.recordedAt || ""),
              ref: String(payment.ref || ""),
              amount: Number(payment.amount || 0),
              paymentStatus: String(payment.paymentStatus || ""),
              balanceAfter:
                payment.balanceAfter == null
                  ? null
                  : Number(payment.balanceAfter),
              recordedBy: String(payment.recordedBy || ""),
              recordedByPosition: String(payment.recordedByPosition || "")
            };
          })
        });
      });
    });

    if (!charges.length) {
      if (groupsEl) {
        groupsEl.innerHTML =
          '<div class="student-empty"><p>NO RECORDED PAYMENT TRANSACTIONS</p></div>';
      }
      return;
    }

    if (groupsEl) {
      var bodyRows = groupCharges(charges)
        .map(function (group) {
          return group.charges.map(chargeRows).join("");
        })
        .join("");

      var totalDue = 0;
      var totalPaid = 0;
      var totalBalance = 0;

      charges.forEach(function (charge) {
        var due = Number(charge.amount || 0);
        var paid = Number(charge.paid || 0);

        totalDue += due;
        totalPaid += paid;
        totalBalance += Math.max(due - paid, 0);
      });

      var totalRow =
        '<tfoot><tr class="student-payments-table__total">' +
        "<td>TOTAL</td>" +
        '<td class="num">' +
        money(totalDue) +
        "</td>" +
        '<td class="num">' +
        money(totalPaid) +
        "</td>" +
        '<td class="num' +
        (totalBalance > 0 ? " is-due" : "") +
        '">' +
        money(totalBalance) +
        "</td>" +
        '<td colspan="5">' +
        charges.length +
        (charges.length === 1 ? " charge record" : " charge records") +
        "</td>" +
        "</tr></tfoot>";

      var councilLabel = activeCouncil || "All councils / organizations";
      var semesterLabel = activeSemester || "All semesters / terms";
      var officer = latestOfficer(charges);

      groupsEl.innerHTML =
        '<div class="student-print-doc">' +
        printHeaderHtml(councilLabel, semesterLabel) +
        '<div class="student-table-wrap">' +
        '<table class="student-payments-table">' +
        "<thead><tr>" +
        "<th>Payment Type</th>" +
        '<th class="num">Amount Due</th>' +
        '<th class="num">Paid</th>' +
        '<th class="num">Balance</th>' +
        "<th>Status</th>" +
        "<th>Payment Date</th>" +
        "<th>OR Number</th>" +
        '<th class="num">Amount Paid</th>' +
        "<th>Assisted By</th>" +
        "</tr></thead>" +
        "<tbody>" +
        bodyRows +
        "</tbody>" +
        totalRow +
        "</table>" +
        "</div>" +
        printFooterHtml(councilLabel, officer) +
        "</div>";
    }
  }

  function load(studentId, label) {
    if (busy) return;

    showGate();
    setError("");
    setStatus("Checking your record…");
    setBusy(true);

    if (!window.TCGCFirebase || !window.TCGCFirebase.findStudentPayments) {
      setStatus("");
      setBusy(false);
      setError("Can't reach Firebase right now. Check your connection and try again.");
      return;
    }

    allRecords = [];
    rosterCouncils = [];
    termsByCouncil = {};
    hiddenSemesters = {};
    activeCouncil = "";
    activeSemester = "";
    if (councilFilter) councilFilter.value = "";
    if (semesterFilter) semesterFilter.value = "";
    updatePrintState();
    if (groupsEl) {
      groupsEl.innerHTML =
        '<div class="student-empty"><p><span class="spinner"></span> Loading your payments…</p></div>';
    }

    var displayName = label || "";

    function applyName(name) {
      if (name) displayName = name;
      if (!displayName) return;

      updateIdentity(displayName, studentId);

      if (api.updateSession) {
        api.updateSession({ name: displayName });
      }
    }

    var rosterPromise;

    if (window.TCGCFirebase.findStudents) {
      rosterPromise = window.TCGCFirebase.findStudents(studentId);
    } else if (window.TCGCFirebase.findStudent) {
      rosterPromise = window.TCGCFirebase.findStudent(studentId).then(
        function (student) {
          return student ? [student] : [];
        }
      );
    } else {
      rosterPromise = Promise.resolve([]);
    }

    Promise.all([
      rosterPromise.catch(function () {
        return [];
      }),
      window.TCGCFirebase.findStudentPayments(studentId)
    ])
      .then(function (results) {
        var students = Array.isArray(results[0]) ? results[0] : [];
        var payments = Array.isArray(results[1]) ? results[1] : [];
        var rosterStudent = students[0] || null;

        if (!rosterStudent && !payments.length) {
          denyAccess(studentId);
          return;
        }

        setStatus("");
        setBusy(false);
        showPanel();

        rosterCouncils = students
          .map(function (student) {
            return String(student.council || "").trim().toUpperCase();
          })
          .filter(Boolean);

        if (rosterStudent) {
          applyName(label || formatName(rosterStudent));
        }

        var record = payments[0];

        applyName(
          label ||
            formatName(rosterStudent) ||
            (record && record.name) ||
            studentId
        );

        if (!payments.length) {
          if (groupsEl) {
            groupsEl.innerHTML =
              '<div class="student-empty"><p>No assessment posted yet.</p><small>Your payment record will appear here once the Finance Office posts it.</small></div>';
          }
          populateFilters(allRecords);
          refreshCouncilTerms();
          return;
        }

        allRecords = payments.slice();
        populateFilters(allRecords);
        render(allRecords);
        refreshCouncilTerms();
      })
      .catch(function (error) {
        console.warn("[student] Payment load failed:", error);
        setStatus("");
        setBusy(false);
        setError(
          "We couldn't verify that Student ID right now. Check your connection and try again."
        );
        showGate();
        if (groupsEl) groupsEl.innerHTML = "";
      });
  }

  function start(studentId, label) {
    load(studentId, label);
  }

  if (form && input) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (busy) return;

      var studentId = api.normalizeStudentId(input.value);

      if (!studentId) {
        setError("Enter your Student ID.");
        input.focus();
        return;
      }

      api.setSession(
        {
          role: "student",
          studentId: studentId,
          name: "",
          signedInAt: new Date().toISOString()
        },
        true
      );

      start(studentId, "");
    });
  }

  if (logoutButton) {
    logoutButton.addEventListener("click", function () {
      api.clearSession();
      window.location.href = "../index.html";
    });
  }

  if (councilFilter) {
    councilFilter.addEventListener("change", function () {
      activeCouncil = councilFilter.value;
      populateFilters(allRecords);
      updatePrintState();
      render(allRecords);
    });
  }

  if (semesterFilter) {
    semesterFilter.addEventListener("change", function () {
      activeSemester = semesterFilter.value;
      updatePrintState();
      render(allRecords);
    });
  }

  if (printButton) {
    printButton.addEventListener("click", function () {
      if (!activeCouncil || !activeSemester) {
        if (api.toast) {
          api.toast(
            "Select filters first",
            "Choose a council/organization and a semester / term before printing.",
            "info"
          );
        }
        (activeCouncil ? semesterFilter : councilFilter).focus();
        return;
      }

      window.print();
    });
  }

  var brandLink = document.querySelector(".site-header .brand");
  if (brandLink) {
    brandLink.addEventListener("click", function (event) {
      event.preventDefault();
    });
  }

  var session = studentSession();
  if (session) {
    start(session.studentId, session.name || "");
  } else {
    showGate();
  }
})();
