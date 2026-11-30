/* =========================================================
   TCGC PayTrack — transaction log
   Flat list of every recorded payment, filtered by the
   shared Semester / Academic Year / Term select.
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var body = document.getElementById("transactions-body");
  var tableWrap = document.getElementById("transactions-table-wrap");
  var empty = document.getElementById("transactions-empty");
  var searchInput = document.getElementById("transactions-search");
  var typeSelect = document.getElementById("transactions-type");
  var termSelect = document.getElementById("transactions-term");
  var statusEl = document.getElementById("transactions-status");

  if (!body) return;

  var session = api.getSession ? api.getSession() : null;
  var COUNCIL =
    session && session.council ? api.normalizeCouncil(session.council) : "";

  var records = [];
  var termData = null;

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

  function typeKey(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function setStatus(message) {
    if (statusEl) statusEl.textContent = message || "";
  }

  function formatDateTime(payment) {
    var stamp = String((payment && payment.recordedAt) || "").trim();
    var dateValue = String((payment && payment.date) || "").trim();
    var raw = stamp || dateValue;

    if (!raw) return "—";

    var parsed = new Date(raw.length <= 10 ? raw + "T00:00:00" : raw);
    if (isNaN(parsed.getTime())) return raw;

    var dateText = parsed.toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric"
    });

    if (!stamp && raw.length <= 10) return dateText;

    return (
      dateText +
      " · " +
      parsed.toLocaleTimeString("en-PH", {
        hour: "numeric",
        minute: "2-digit"
      })
    );
  }

  function normalizeId(value) {
    return String(value == null ? "" : value).trim().toUpperCase();
  }

  function orLabel(value) {
    var text = String(value == null ? "" : value).trim().replace(/^#+/, "");
    return text ? "#" + text : "—";
  }

  function formatStudentName(student) {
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

  function rosterNameMap() {
    var map = {};
    var roster =
      window.TCGCStudents && window.TCGCStudents.getStudents
        ? window.TCGCStudents.getStudents()
        : [];

    roster.forEach(function (student) {
      var id = normalizeId(student.studentId);
      if (!id) return;

      var name = formatStudentName(student);
      if (name) map[id] = name;
    });

    return map;
  }

  function typeNameOf(payment, charge) {
    var label = String(
      (payment && payment.label) ||
        (charge && charge.typeLabel) ||
        (charge && charge.label) ||
        ""
    );
    var parts = label.split("|");
    var name = (parts.length > 1 ? parts[parts.length - 1] : label).trim();

    return name || "Payment";
  }

  function chargeMatchesPayment(charge, payment) {
    var paymentTypeId = String((payment && payment.typeId) || "");
    var chargeTypeId = String((charge && charge.typeId) || "");

    if (paymentTypeId && chargeTypeId) {
      return paymentTypeId === chargeTypeId;
    }

    var paymentLabel = typeKey(
      (payment && (payment.label || payment.typeLabel)) || ""
    );
    var chargeLabel = typeKey(
      (charge && (charge.typeLabel || charge.label)) || ""
    );
    var chargeName = typeKey((charge && charge.label) || "");

    return paymentLabel === chargeLabel || paymentLabel === chargeName;
  }

  function findCharge(charges, payment) {
    return (
      charges.filter(function (charge) {
        return chargeMatchesPayment(charge, payment);
      })[0] || null
    );
  }

  function termFromLabel(label) {
    var match = String(label || "").match(
      /^(.+?)\s+-\s+(\d{4}\s*-\s*\d{4})(?:\s*\(([^)]+)\))?\s*\|/
    );

    if (!match) return "";

    return [match[1].trim(), match[2].trim(), (match[3] || "").trim().toUpperCase()]
      .filter(Boolean)
      .join(" · ");
  }

  function termKeyOf(payment, charge) {
    var key = window.TCGCTerms ? window.TCGCTerms.termFrom(payment) : "";
    if (key) return key;

    if (charge && window.TCGCTerms) {
      key = window.TCGCTerms.termFrom(charge);
      if (key) return key;
    }

    return termFromLabel(
      (payment && (payment.label || payment.typeLabel)) ||
        (charge && (charge.typeLabel || charge.label)) ||
        ""
    );
  }

  function termMatches(paymentTerm, selected) {
    if (!selected) return true;
    if (paymentTerm === selected) return true;

    var semesterOf =
      window.TCGCTerms && window.TCGCTerms.semesterOf
        ? window.TCGCTerms.semesterOf
        : function (value) {
            return String(value || "");
          };

    var selectedSemester = semesterOf(selected);
    var paymentSemester = semesterOf(paymentTerm);
    var selectedHasTerm = selectedSemester !== selected;
    var paymentHasTerm = paymentSemester !== paymentTerm;

    if (selectedHasTerm) {
      // A term-specific filter also matches older bare-semester payments.
      return !paymentHasTerm && paymentSemester === selectedSemester;
    }

    // A bare semester filter shows every term under that semester.
    return paymentSemester === selectedSemester;
  }

  function statusOf(payment, balance) {
    var value = String((payment && payment.paymentStatus) || "").trim();

    if (/^full$/i.test(value)) return { label: "Paid", tone: "paid" };
    if (/^partial$/i.test(value)) return { label: "Partial", tone: "lack" };
    if (value) return { label: value, tone: "paid" };
    if (payment && payment.status) {
      return { label: String(payment.status), tone: "paid" };
    }

    return balance > 0
      ? { label: "Partial", tone: "lack" }
      : { label: "Paid", tone: "paid" };
  }

  function rowsFromRecords() {
    var rows = [];
    var names = rosterNameMap();

    records.forEach(function (record) {
      var studentId = String(record.studentId || "").trim();
      var recordedName = String(record.name || "").trim();
      var rosterName = names[normalizeId(studentId)] || "";
      var fullName =
        rosterName ||
        (recordedName && normalizeId(recordedName) !== normalizeId(studentId)
          ? recordedName
          : "");
      var charges = Array.isArray(record.charges) ? record.charges : [];
      var payments = Array.isArray(record.payments) ? record.payments : [];

      payments.forEach(function (payment) {
        var charge = findCharge(charges, payment);
        var paid = Number(payment.amount || 0);
        var balance =
          payment.balanceAfter == null
            ? charge
              ? Math.max(
                  Number(charge.amount || 0) - Number(charge.paid || 0),
                  0
                )
              : 0
            : Math.max(Number(payment.balanceAfter), 0);
        var due = charge ? Number(charge.amount || 0) : paid + balance;
        var paymentType = typeNameOf(payment, charge);
        var assistedBy = String(payment.recordedBy || "").trim();
        var assistedPosition = String(payment.recordedByPosition || "").trim();
        var status = statusOf(payment, balance);
        var date = String(payment.date || "");
        var ref = String(payment.ref || "").trim();
        var dateTime = formatDateTime(payment);
        var termKey = termKeyOf(payment, charge);
        var searchText = [
          studentId,
          fullName,
          paymentType,
          status.label,
          assistedBy,
          ref,
          ref ? "#" + ref : "",
          dateTime
        ]
          .join(" ")
          .toLowerCase();

        rows.push({
          studentId: studentId,
          fullName: fullName || "—",
          paymentType: paymentType,
          due: due,
          balance: balance,
          paid: paid,
          ref: ref,
          status: status,
          date: date,
          dateTime: dateTime,
          assistedBy: assistedBy,
          assistedPosition: assistedPosition,
          termKey: termKey,
          sortDate: String(payment.recordedAt || date || ""),
          searchText: searchText
        });
      });
    });

    return rows.sort(function (a, b) {
      if (a.sortDate !== b.sortDate) {
        return String(b.sortDate).localeCompare(String(a.sortDate));
      }
      return String(a.studentId).localeCompare(String(b.studentId));
    });
  }

  function fillTypeSelect() {
    if (!typeSelect) return;

    var selectedTerm = termSelect ? termSelect.value : "";

    if (!selectedTerm) {
      typeSelect.innerHTML = '<option value="">All payment types</option>';
      typeSelect.value = "";
      return;
    }

    var current = typeSelect.value;
    var names = {};

    rowsFromRecords().forEach(function (row) {
      if (!termMatches(row.termKey, selectedTerm)) return;
      if (row.paymentType && row.paymentType !== "Payment") {
        names[row.paymentType] = true;
      }
    });

    var options = Object.keys(names).sort(function (a, b) {
      return a.localeCompare(b, "en", { sensitivity: "base" });
    });

    typeSelect.innerHTML =
      '<option value="">All payment types</option>' +
      options
        .map(function (name) {
          return (
            '<option value="' + esc(name) + '">' + esc(name) + "</option>"
          );
        })
        .join("");

    typeSelect.value = options.indexOf(current) !== -1 ? current : "";
  }

  function render() {
    var query = searchInput ? searchInput.value.trim().toLowerCase() : "";
    var selectedType = typeSelect ? typeSelect.value : "";
    var selectedTerm = termSelect ? termSelect.value : "";

    if (!selectedTerm) {
      body.innerHTML = "";
      if (tableWrap) tableWrap.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML =
          "<p>Select a Semester / Academic Year / Term to display transactions.</p>";
      }
      setStatus("");
      return;
    }

    var hidden =
      window.TCGCTerms && termData
        ? window.TCGCTerms.hiddenTerms(termData)
        : {};

    var rows = rowsFromRecords().filter(function (row) {
      if (hidden[row.termKey]) return false;
      if (!termMatches(row.termKey, selectedTerm)) return false;
      if (selectedType && row.paymentType !== selectedType) return false;
      if (query && row.searchText.indexOf(query) === -1) return false;
      return true;
    });

    if (!rows.length) {
      body.innerHTML = "";
      if (tableWrap) tableWrap.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML =
          records.length && (query || selectedTerm || selectedType)
            ? "<p>No transactions match your search or filter.</p>"
            : "<p>No transactions yet.</p><small>Payments recorded in this council will appear here.</small>";
      }
      setStatus("");
      return;
    }

    if (empty) empty.hidden = true;
    if (tableWrap) tableWrap.hidden = false;

    body.innerHTML = rows
      .map(function (row) {
        var statusClass =
          row.status.tone === "lack" ? "pay-status--lack" : "pay-status--paid";

        return (
          "<tr>" +
          '<td data-label="ID Number">' +
          esc(row.studentId || "—") +
          "</td>" +
          '<td data-label="Full Name" class="cell-name">' +
          esc(row.fullName) +
          "</td>" +
          '<td data-label="Payment Type">' +
          esc(row.paymentType) +
          "</td>" +
          '<td data-label="Due" class="num">' +
          money(row.due) +
          "</td>" +
          '<td data-label="Balance" class="num">' +
          money(row.balance) +
          "</td>" +
          '<td data-label="Paid" class="num">' +
          money(row.paid) +
          "</td>" +
          '<td data-label="OR Number">' +
          esc(orLabel(row.ref)) +
          "</td>" +
          '<td data-label="Status"><span class="pay-status ' +
          statusClass +
          '">' +
          esc(row.status.label) +
          "</span></td>" +
          '<td data-label="Date of Payment">' +
          esc(row.dateTime) +
          "</td>" +
          '<td data-label="Assisted By"><span class="transaction-assist"><b>' +
          esc(row.assistedBy || "—") +
          "</b>" +
          (row.assistedPosition
            ? "<small>" + esc(row.assistedPosition) + "</small>"
            : "") +
          "</span></td>" +
          "</tr>"
        );
      })
      .join("");

    var filterLabels = [];
    if (selectedTerm) filterLabels.push(selectedTerm);
    if (selectedType) filterLabels.push(selectedType);

    setStatus(
      "Showing " +
        rows.length +
        (rows.length === 1 ? " transaction" : " transactions") +
        (filterLabels.length ? " for " + filterLabels.join(" · ") : "") +
        "."
    );
  }

  function load(force) {
    if (!COUNCIL) {
      records = [];
      render();
      setStatus("Your account has no Council/Organization assigned.");
      return Promise.resolve();
    }

    if (!window.TCGCTerms) {
      records = [];
      render();
      return Promise.resolve();
    }

    return window.TCGCTerms.load(force)
      .then(function (data) {
        termData = data || null;
        records = (data && data.records) || [];
        window.TCGCTerms.fillSelect(termSelect, data);
        fillTypeSelect();
        render();
      })
      .catch(function (error) {
        console.warn("[transactions] Could not load transactions:", error);
        termData = null;
        records = [];
        render();
        setStatus("Couldn't load transactions. Check your connection and rules.");
      });
  }

  if (searchInput) searchInput.addEventListener("input", render);
  if (typeSelect) typeSelect.addEventListener("change", render);
  if (termSelect) {
    termSelect.addEventListener("change", function () {
      fillTypeSelect();
      render();
    });
  }

  window.TCGCRefreshTransactions = function () {
    return load(true);
  };

  load();
})();
