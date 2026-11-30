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
  var SELECTED_KEY = "tcgc_paytrack_selected_term";
  var activeTermMemory = "";

  function getActiveTerm() {
    try {
      return window.localStorage.getItem(SELECTED_KEY) || "";
    } catch (error) {
      return activeTermMemory;
    }
  }

  function setActiveTerm(term) {
    var value = textOf(term);
    activeTermMemory = value;

    try {
      if (value) window.localStorage.setItem(SELECTED_KEY, value);
      else window.localStorage.removeItem(SELECTED_KEY);
    } catch (error) {
      /* memory fallback */
    }
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  var SEMESTER_ORDER = ["1ST SEMESTER", "2ND SEMESTER", "SUMMER"];
  var TERM_ORDER = ["MIDTERM", "FINAL"];

  function textOf(value) {
    return String(value == null ? "" : value).trim();
  }

  function termOf(source) {
    return textOf(source && source.term).toUpperCase();
  }

  // Semester / academic year without the term, e.g. "1ST SEMESTER · 2026-2027".
  function semesterKey(source) {
    var semester = textOf(source && source.semester);
    var year = textOf(source && source.academicYear);

    if (!semester && !year) return "";
    return (semester || "UNASSIGNED") + (year ? " · " + year : "");
  }

  // Full term key, e.g. "1ST SEMESTER · 2026-2027 · MIDTERM".
  function termFrom(source) {
    var base = semesterKey(source);
    var term = termOf(source);

    if (!base) return term;
    return base + (term ? " · " + term : "");
  }

  // Strip a trailing term from a full key, tolerating older bare keys.
  function semesterOf(term) {
    var parts = String(term == null ? "" : term).split("·");

    if (parts.length >= 3) {
      return textOf(parts[0]) + " · " + textOf(parts[1]);
    }

    return textOf(term);
  }

  function termPartOf(term) {
    var parts = String(term == null ? "" : term).split("·");
    return parts.length >= 3 ? textOf(parts[2]).toUpperCase() : "";
  }

  /*
   * Each term keeps its own imported roster. A student matches the exact term
   * stored in their terms list. Older students that only have a bare semester
   * key keep matching any term of that semester until they are re-imported.
   */
  function studentMatchesTerm(terms, term) {
    if (!term) return true;

    var list = Array.isArray(terms) ? terms : [];
    var selected = textOf(term);

    if (list.indexOf(selected) !== -1) return true;

    var hasTermSpecific = list.some(function (entry) {
      var value = textOf(entry);
      return value && semesterOf(value) !== value;
    });

    if (hasTermSpecific) return false;

    var semester = semesterOf(selected);
    return list.some(function (entry) {
      return textOf(entry) === semester;
    });
  }

  function sortTerms(a, b) {
    var aParts = String(a).split("·");
    var bParts = String(b).split("·");
    var aYear = textOf(aParts[1]);
    var bYear = textOf(bParts[1]);

    if (aYear !== bYear) return bYear.localeCompare(aYear);

    var ai = SEMESTER_ORDER.indexOf(textOf(aParts[0]));
    var bi = SEMESTER_ORDER.indexOf(textOf(bParts[0]));

    if (ai === -1) ai = 99;
    if (bi === -1) bi = 99;
    if (ai !== bi) return ai - bi;

    // Term-specific entries (MIDTERM, FINAL) come before bare semester keys.
    var aTerm =
      aParts.length >= 3
        ? TERM_ORDER.indexOf(textOf(aParts[2]).toUpperCase())
        : 99;
    var bTerm =
      bParts.length >= 3
        ? TERM_ORDER.indexOf(textOf(bParts[2]).toUpperCase())
        : 99;

    if (aTerm === -1) aTerm = 99;
    if (bTerm === -1) bTerm = 99;

    return aTerm - bTerm;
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
      (Array.isArray(record.payments) ? record.payments : []).forEach(function (payment) {
        add(termFrom(payment));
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
    var active = getActiveTerm();

    if (!terms.length) {
      select.innerHTML =
        '<option value="" disabled selected>NO SEMESTER / ACADEMIC YEAR / TERM YET</option>';
      select.value = "";
      return;
    }

    select.innerHTML = terms
      .map(function (term) {
        return '<option value="' + esc(term) + '">' + esc(term) + "</option>";
      })
      .join("");

    var target =
      terms.indexOf(active) !== -1
        ? active
        : terms.indexOf(current) !== -1
        ? current
        : terms[0];

    select.value = target;

    if (target !== active) setActiveTerm(target);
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

  document.addEventListener("change", function (event) {
    var target = event.target;
    if (!target || !target.matches || !target.matches("[data-term-select]")) {
      return;
    }

    setActiveTerm(target.value);
  });

  window.TCGCTerms = {
    load: load,
    options: options,
    fillSelect: fillSelect,
    findSemester: findSemester,
    hiddenTerms: hiddenTerms,
    studentIds: studentIds,
    termFrom: termFrom,
    semesterKey: semesterKey,
    semesterOf: semesterOf,
    termOf: termOf,
    termPartOf: termPartOf,
    studentMatchesTerm: studentMatchesTerm,
    getActiveTerm: getActiveTerm,
    setActiveTerm: setActiveTerm,
    invalidate: invalidate
  };
})();
