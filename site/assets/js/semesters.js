/* =========================================================
   TCGC PayTrack — semester / academic year catalog
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var session = api.getSession ? api.getSession() : null;
  var COUNCIL = session && session.council ? api.normalizeCouncil(session.council) : "";

  var body = document.getElementById("semesters-body");
  var tableWrap = document.getElementById("semesters-table-wrap");
  var empty = document.getElementById("semesters-empty");
  var newButton = document.getElementById("new-semester");

  var createDialog = document.getElementById("new-semester-dialog");
  var createForm = document.getElementById("new-semester-form");
  var createValue = document.getElementById("new-semester-value");
  var createYear = document.getElementById("new-semester-year");
  var createTerm = document.getElementById("new-semester-term");
  var createHint = document.getElementById("semester-hint");
  var createClose = document.getElementById("new-semester-close");
  var createCancel = document.getElementById("new-semester-cancel");

  var editDialog = document.getElementById("semester-dialog");
  var editForm = document.getElementById("semester-edit-form");
  var editValue = document.getElementById("edit-semester-value");
  var editYear = document.getElementById("edit-semester-year");
  var editTerm = document.getElementById("edit-semester-term");
  var editError = document.getElementById("semester-edit-error");
  var editClose = document.getElementById("semester-dialog-close");
  var editCancel = document.getElementById("semester-edit-cancel");

  if (!body) return;

  var SEMESTERS = ["1ST SEMESTER", "2ND SEMESTER", "SUMMER"];
  var TERMS = ["MIDTERM", "FINAL"];
  var items = [];
  var editingItem = null;

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function labelOf(item) {
    var semester = String(item.semester || "").trim();
    var year = String(item.academicYear || "").trim();
    if (!semester && !year) return item.label || "";
    return (semester || "UNASSIGNED") + (year ? " · " + year : "");
  }

  function termOf(item) {
    return String(item && item.term ? item.term : "").trim().toUpperCase();
  }

  function fullLabel(semester, year, term) {
    var sem = String(semester || "").trim();
    var yr = String(year || "").trim();
    var tm = String(term || "").trim().toUpperCase();

    if (!sem && !yr) return tm;
    return (sem || "UNASSIGNED") + (yr ? " · " + yr : "") + (tm ? " · " + tm : "");
  }

  function actionIcon(name) {
    var paths = {
      edit:
        '<path d="M12 20h9" />' +
        '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />',
      delete:
        '<path d="M3 6h18" />' +
        '<path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />' +
        '<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />' +
        '<path d="M10 11v6M14 11v6" />',
      hide:
        '<path d="m3 3 18 18" />' +
        '<path d="M10.6 10.7a3 3 0 0 0 4.2 4.2" />' +
        '<path d="M9.4 5.2A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3 3.9" />' +
        '<path d="M6.4 6.5A17.3 17.3 0 0 0 2 12s3.6 7 10 7a10.8 10.8 0 0 0 4.2-.8" />',
      show:
        '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />' +
        '<circle cx="12" cy="12" r="3" />'
    };

    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true">' +
      paths[name] +
      "</svg>"
    );
  }

  function setCreateHint(message, tone) {
    if (!createHint) return;
    createHint.textContent = message || "";
    createHint.setAttribute("data-state", tone || "");
  }

  function setEditError(message) {
    if (!editError) return;
    editError.textContent = message || "";
    editError.hidden = !message;
  }

  function fillSemesterOptions(select) {
    if (!select) return;

    select.innerHTML =
      SEMESTERS.map(function (semester) {
        return (
          '<option value="' + esc(semester) + '">' + esc(semester) + "</option>"
        );
      }).join("");
  }

  function fillTermOptions(select) {
    if (!select) return;

    select.innerHTML =
      TERMS.map(function (term) {
        return '<option value="' + esc(term) + '">' + esc(term) + "</option>";
      }).join("");
  }

  function invalidateTerms() {
    if (window.TCGCTerms) window.TCGCTerms.invalidate();
  }

  function render() {
    if (!items.length) {
      body.innerHTML = "";
      if (tableWrap) tableWrap.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }

    if (empty) empty.hidden = true;
    if (tableWrap) tableWrap.hidden = false;

    body.innerHTML = items
      .map(function (item) {
        var hidden = Boolean(item.locked);

        return (
          "<tr>" +
          '<td class="cell-name">' +
          esc(labelOf(item)) +
          "</td>" +
          "<td>" +
          (termOf(item) ? esc(termOf(item)) : "—") +
          "</td>" +
          '<td><span class="pay-status ' +
          (hidden ? "pay-status--due" : "pay-status--paid") +
          '">' +
          (hidden ? "Hidden" : "Visible") +
          "</span></td>" +
          '<td class="cell-actions">' +
          '<span class="row-actions">' +
          '<button class="row-action' +
          (hidden ? "" : " row-action--danger") +
          '" type="button" data-action="visibility" data-id="' +
          esc(item.id) +
          '" data-hidden="' +
          (hidden ? "true" : "false") +
          '">' +
          actionIcon(hidden ? "show" : "hide") +
          "<span>" +
          (hidden ? "Show" : "Hide") +
          "</span></button>" +
          '<button class="row-action" type="button" data-action="edit" data-id="' +
          esc(item.id) +
          '">' +
          actionIcon("edit") +
          "<span>Edit</span></button>" +
          '<button class="row-action row-action--danger" type="button" data-action="delete" data-id="' +
          esc(item.id) +
          '">' +
          actionIcon("delete") +
          "<span>Delete</span></button>" +
          "</span>" +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function load() {
    if (!COUNCIL) {
      items = [];
      render();
      setCreateHint("Your account has no Council/Organization assigned.", "error");
      return;
    }

    if (!window.TCGCFirebase || !window.TCGCFirebase.listSemesters) {
      return;
    }

    window.TCGCFirebase.listSemesters(COUNCIL)
      .then(function (rows) {
        items = rows || [];
        render();
      })
      .catch(function (error) {
        console.warn("[semesters] Could not load semesters:", error);
        setCreateHint("Couldn't load the semester catalog. Check your connection and rules.", "error");
      });
  }

  function findItem(id) {
    return (
      items.filter(function (item) {
        return item.id === id;
      })[0] || null
    );
  }

  function openCreateDialog() {
    if (!createDialog) return;

    setCreateHint("");
    if (createValue) createValue.selectedIndex = 0;
    if (createYear) createYear.value = "";
    if (createTerm) createTerm.selectedIndex = 0;

    if (typeof createDialog.showModal === "function") createDialog.showModal();
    else createDialog.setAttribute("open", "open");

    window.setTimeout(function () {
      if (createValue) createValue.focus();
    }, 60);
  }

  function closeCreate() {
    if (!createDialog) return;
    if (typeof createDialog.close === "function") createDialog.close();
    else createDialog.removeAttribute("open");
  }

  function openEdit(item) {
    if (!editDialog || !item) return;

    editingItem = item;
    if (editValue) editValue.value = item.semester || SEMESTERS[0];
    if (editYear) editYear.value = item.academicYear || "";
    if (editTerm) editTerm.value = termOf(item) || TERMS[0];
    setEditError("");

    if (typeof editDialog.showModal === "function") editDialog.showModal();
    else editDialog.setAttribute("open", "open");

    window.setTimeout(function () {
      if (editValue) editValue.focus();
    }, 60);
  }

  function closeEdit() {
    if (!editDialog) return;
    if (typeof editDialog.close === "function") editDialog.close();
    else editDialog.removeAttribute("open");
    editingItem = null;
  }

  function validYear(value) {
    return /^\d{4}\s*-\s*\d{4}$/.test(String(value || "").trim());
  }

  function duplicateLabel(semester, year, term, exceptId) {
    var key = fullLabel(semester, year, term);

    return items.some(function (item) {
      return item.id !== exceptId && fullLabel(item.semester, item.academicYear, termOf(item)) === key;
    });
  }

  fillSemesterOptions(createValue);
  fillSemesterOptions(editValue);
  fillTermOptions(createTerm);
  fillTermOptions(editTerm);

  if (createForm) {
    createForm.addEventListener("submit", function (event) {
      event.preventDefault();

      var semester = createValue ? createValue.value : "";
      var academicYear = createYear ? createYear.value.trim() : "";
      var term = createTerm ? String(createTerm.value || "").trim().toUpperCase() : "";
      var label = fullLabel(semester, academicYear, term);

      if (!semester) {
        setCreateHint("Select a semester.", "error");
        if (createValue) createValue.focus();
        return;
      }
      if (!validYear(academicYear)) {
        setCreateHint("Use an academic year like 2026-2027.", "error");
        if (createYear) createYear.focus();
        return;
      }
      if (!term) {
        setCreateHint("Select a term (Midterm or Final).", "error");
        if (createTerm) createTerm.focus();
        return;
      }
      if (duplicateLabel(semester, academicYear, term)) {
        setCreateHint("That semester / academic year / term already exists.", "error");
        if (term) createTerm.focus();
        return;
      }
      if (!COUNCIL) {
        setCreateHint("Your account has no Council/Organization assigned.", "error");
        return;
      }

      var submit = createForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      setCreateHint("Creating " + label + "…");

      window.TCGCFirebase.createSemester({
        semester: semester,
        academicYear: academicYear,
        term: term,
        label: label,
        council: COUNCIL,
        createdAt: new Date().toISOString()
      })
        .then(function () {
          closeCreate();
          invalidateTerms();
          setCreateHint("Semester / academic year / term created.", "success");
          if (api.toast) {
            api.toast(
              "Semester / Academic Year / Term created",
              label,
              "success"
            );
          }
          load();
        })
        .catch(function (error) {
          console.warn("[semesters] Create failed:", error);
          setCreateHint(
            "Couldn't create the semester / academic year / term. Check your session and rules.",
            "error"
          );
        })
        .then(function () {
          if (submit) submit.disabled = false;
        });
    });
  }

  if (editForm) {
    editForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!editingItem) return;

      var semester = editValue ? editValue.value : "";
      var academicYear = editYear ? editYear.value.trim() : "";
      var term = editTerm ? String(editTerm.value || "").trim().toUpperCase() : "";

      if (!semester) {
        setEditError("Select a semester.");
        return;
      }
      if (!validYear(academicYear)) {
        setEditError("Use an academic year like 2026-2027.");
        return;
      }
      if (!term) {
        setEditError("Select a term (Midterm or Final).");
        return;
      }
      if (duplicateLabel(semester, academicYear, term, editingItem.id)) {
        setEditError("That semester / academic year / term already exists.");
        return;
      }

      var submit = editForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;

      window.TCGCFirebase.updateSemester(editingItem.id, {
        semester: semester,
        academicYear: academicYear,
        term: term
      })
        .then(function () {
          closeEdit();
          invalidateTerms();
          load();
        })
        .catch(function (error) {
          console.warn("[semesters] Update failed:", error);
          setEditError("Couldn't update the semester / academic year / term.");
        })
        .then(function () {
          if (submit) submit.disabled = false;
        });
    });
  }

  if (body) {
    body.addEventListener("click", function (event) {
      var button =
        event.target && event.target.closest
          ? event.target.closest("[data-action]")
          : null;
      if (!button) return;

      var action = button.getAttribute("data-action");
      var id = button.getAttribute("data-id");
      var item = findItem(id);

      if (!item) return;

      if (action === "edit") {
        openEdit(item);
        return;
      }

      if (action === "delete") {
        if (
          !window.confirm(
            "Delete term “" +
              fullLabel(item.semester, item.academicYear, termOf(item)) +
              "”? Payment types already created under it will keep their records."
          )
        ) {
          return;
        }

        window.TCGCFirebase.deleteSemester(id)
          .then(function () {
            invalidateTerms();
            load();
          })
          .catch(function (error) {
            console.warn("[semesters] Delete failed:", error);
            if (api.toast) {
              api.toast("Couldn't delete", "Check your session and rules.", "error");
            }
          });
        return;
      }

      if (action === "visibility") {
        var hidden = button.getAttribute("data-hidden") === "true";
        button.disabled = true;

        window.TCGCFirebase.setSemesterLock(id, !hidden)
          .then(function () {
            invalidateTerms();
            load();
          })
          .catch(function (error) {
            console.warn("[semesters] Visibility update failed:", error);
            button.disabled = false;
            if (api.toast) {
              api.toast("Couldn't update", "Check your session and rules.", "error");
            }
          });
      }
    });
  }

  if (newButton) newButton.addEventListener("click", openCreateDialog);
  if (createClose) createClose.addEventListener("click", closeCreate);
  if (createCancel) createCancel.addEventListener("click", closeCreate);
  if (createDialog) {
    createDialog.addEventListener("click", function (event) {
      if (event.target === createDialog) closeCreate();
    });
  }

  if (editClose) editClose.addEventListener("click", closeEdit);
  if (editCancel) editCancel.addEventListener("click", closeEdit);
  if (editDialog) {
    editDialog.addEventListener("click", function (event) {
      if (event.target === editDialog) closeEdit();
    });
    editDialog.addEventListener("close", function () {
      editingItem = null;
    });
  }

  window.TCGCRefreshSemesters = load;
  load();
})();
