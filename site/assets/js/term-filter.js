/* =========================================================
   TCGC PayTrack — shared semester / academic-year term filter
   Provides one combined term list used by Analytics, Students,
   and Payment Record.
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var session = api.getSession ? api.getSession() : null;
  var COUNCIL = session && session.council ? api.normalizeCouncil(session.council) : "";

  var cache = null;
  var pending = null;

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function termFrom(source) {
    var semester = String((source && source.semester) || "").trim();
    var year = String((source && source.academicYear) || "").trim();

    if (!semester && !year) return "";
    return (semester || "UNASSIGNED") + (year ? " · " + year : "");
  }

  function sortTerms(a, b) {
    var aParts = String(a).split("·");
    var bParts = String(b).split("·");
    var aYear = (aParts[1] || "").trim();
    var bYear = (bParts[1] || "").trim();

    if (aYear !== bYear) return bYear.localeCompare(aYear);

    var order = ["1ST SEMESTER", "2ND SEMESTER", "SUMMER"];
    var ai = order.indexOf((aParts[0] || "").trim());
    var bi = order.indexOf((bParts[0] || "").trim());

    if (ai === -1) ai = 99;
    if (bi === -1) bi = 99;

    return ai - bi;
  }

  function load(force) {
    if (force) {
      cache = null;
      pending = null;
    }

    if (cache) return Promise.resolve(cache);
    if (pending) return pending;

    var typesPromise =
      window.TCGCFirebase && window.TCGCFirebase.listPaymentTypes
        ? window.TCGCFirebase.listPaymentTypes(COUNCIL)
        : Promise.resolve([]);
    var recordsPromise =
      window.TCGCFirebase && window.TCGCFirebase.loadPayments
        ? window.TCGCFirebase.loadPayments(COUNCIL)
        : Promise.resolve([]);
    var semestersPromise =
      window.TCGCFirebase && window.TCGCFirebase.listSemesters
        ? window.TCGCFirebase.listSemesters(COUNCIL)
        : Promise.resolve([]);

    pending = Promise.all([typesPromise, recordsPromise, semestersPromise])
      .then(function (results) {
        cache = {
          types: results[0] || [],
          records: results[1] || [],
          semesters: results[2] || []
        };
        pending = null;
        return cache;
      })
      .catch(function (error) {
        console.warn("[terms] Could not load term data:", error);
        pending = null;
        return { types: [], records: [], semesters: [] };
      });

    return pending;
  }

  function hiddenTerms(data) {
    var hidden = {};

    (data && data.semesters ? data.semesters : []).forEach(function (item) {
      if (!item.locked) return;

      var term = termFrom(item);
      if (term) hidden[term] = true;
    });

    return hidden;
  }

  function options(data) {
    var seen = {};
    var values = [];
    var hidden = hiddenTerms(data);

    function add(term) {
      if (!term || hidden[term] || seen[term]) return;
      seen[term] = true;
      values.push(term);
    }

    (data && data.semesters ? data.semesters : []).forEach(function (item) {
      if (!item.locked) add(termFrom(item));
    });

    (data && data.types ? data.types : []).forEach(function (type) {
      add(termFrom(type));
    });

    (data && data.records ? data.records : []).forEach(function (record) {
      (Array.isArray(record.charges) ? record.charges : []).forEach(function (charge) {
        add(termFrom(charge));
      });
    });

    return values.sort(sortTerms);
  }

  function findSemester(data, term) {
    var list = data && data.semesters ? data.semesters : [];

    return (
      list.filter(function (item) {
        return termFrom(item) === term;
      })[0] || null
    );
  }

  function fillSelect(select, data) {
    if (!select) return;

    var terms = options(data);
    var current = select.value;

    if (!terms.length) {
      select.innerHTML =
        '<option value="" disabled selected>NO SEMESTER / ACADEMIC YEAR YET</option>';
      select.value = "";
      return;
    }

    select.innerHTML = terms
      .map(function (term) {
        return '<option value="' + esc(term) + '">' + esc(term) + "</option>";
      })
      .join("");

    select.value = terms.indexOf(current) !== -1 ? current : terms[0];
  }

  function studentIds(data, term) {
    if (!term) return null;

    var ids = {};

    (data && data.records ? data.records : []).forEach(function (record) {
      var hit = (Array.isArray(record.charges) ? record.charges : []).some(
        function (charge) {
          return termFrom(charge) === term;
        }
      );

      if (hit) ids[api.normalizeStudentId(record.studentId)] = true;
    });

    return ids;
  }

  function invalidate() {
    cache = null;
    pending = null;
  }

  window.TCGCTerms = {
    load: load,
    options: options,
    fillSelect: fillSelect,
    findSemester: findSemester,
    hiddenTerms: hiddenTerms,
    studentIds: studentIds,
    termFrom: termFrom,
    invalidate: invalidate
  };
})();
