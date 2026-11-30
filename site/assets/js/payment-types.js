/* =========================================================
   TCGC PayTrack — payment types tab
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var session = api.getSession ? api.getSession() : null;
  var COUNCIL = session && session.council ? api.normalizeCouncil(session.council) : "";

  var form = document.getElementById("payment-type-form");
  var nameInput = document.getElementById("payment-type-name");
  var amountInput = document.getElementById("payment-type-amount");
  var hint = document.getElementById("payment-hint");
  var termNote = document.getElementById("payment-term-note");
  var body = document.getElementById("payment-types-body");
  var tableWrap = document.getElementById("payment-types-table-wrap");
  var empty = document.getElementById("payment-types-empty");
  var termSelect = document.getElementById("payment-types-term");

  var dialog = document.getElementById("payment-type-dialog");
  var editForm = document.getElementById("payment-type-edit-form");
  var editName = document.getElementById("edit-payment-type-name");
  var editAmount = document.getElementById("edit-payment-type-amount");
  var editError = document.getElementById("payment-type-edit-error");
  var editClose = document.getElementById("payment-type-dialog-close");
  var editCancel = document.getElementById("payment-type-edit-cancel");

  var newButton = document.getElementById("new-payment-type");
  var createDialog = document.getElementById("new-payment-type-dialog");
  var createClose = document.getElementById("new-payment-type-close");
  var createCancel = document.getElementById("new-payment-type-cancel");

  if (!form || !body) return;

  var types = [];
  var editingType = null;
  var termData = null;

  function money(value) {
    return (
      "₱" +
      Number(value || 0).toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })
    );
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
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

  function setHint(message, tone) {
    if (!hint) return;
    hint.textContent = message || "";
    hint.setAttribute("data-state", tone || "");
  }

  function openCreateDialog() {
    if (!createDialog) return;

    var term = termSelect ? termSelect.value : "";

    if (!term) {
      setHint(
        "Select a semester / academic year / term in the filter above before creating a payment type.",
        "error"
      );
      if (termSelect) termSelect.focus();
      return;
    }

    setHint("");
    if (nameInput) nameInput.value = "";
    if (amountInput) amountInput.value = "";
    if (termNote) termNote.textContent = "For " + term;

    if (typeof createDialog.showModal === "function") createDialog.showModal();
    else createDialog.setAttribute("open", "open");

    window.setTimeout(function () {
      if (nameInput) nameInput.focus();
    }, 60);
  }

  function closeCreateDialog() {
    if (!createDialog) return;
    if (typeof createDialog.close === "function") createDialog.close();
    else createDialog.removeAttribute("open");
  }

  function fillTermOptions(data) {
    if (!termSelect || !window.TCGCTerms) return;

    if (data) termData = data;

    window.TCGCTerms.fillSelect(termSelect, termData || {
      types: types,
      records: [],
      semesters: []
    });
  }

  function render() {
    var term = termSelect ? termSelect.value : "";
    var hidden =
      window.TCGCTerms && termData
        ? window.TCGCTerms.hiddenTerms(termData)
        : {};
    var shown = types.filter(function (type) {
      var typeTerm = window.TCGCTerms
        ? window.TCGCTerms.termFrom(type)
        : "";

      if (typeTerm && hidden[typeTerm]) return false;
      if (!term) return true;

      return typeTerm === term;
    });

    if (!types.length) {
      body.innerHTML = "";
      if (tableWrap) tableWrap.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML =
          "<p>No payment types yet.</p><small>Create one above to use it in filters and Record Payment.</small>";
      }
      return;
    }

    if (!shown.length) {
      body.innerHTML = "";
      if (tableWrap) tableWrap.hidden = true;
      if (empty) {
        empty.hidden = false;
        empty.innerHTML =
          "<p>SELECT A SEMESTER / ACADEMIC YEAR / TERM TO DISPLAY CREATED PAYMENT TYPES</p>";
      }
      return;
    }

    if (empty) empty.hidden = true;
    if (tableWrap) tableWrap.hidden = false;

    body.innerHTML = shown
      .map(function (type) {
        var hidden = Boolean(type.locked);

        return (
          "<tr>" +
          '<td class="cell-name">' + esc(type.label || type.name || "Payment") + "</td>" +
          '<td class="num">' + money(type.amount) + "</td>" +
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
          esc(type.id) +
          '" data-hidden="' +
          (hidden ? "true" : "false") +
          '">' +
          actionIcon(hidden ? "show" : "hide") +
          "<span>" +
          (hidden ? "Show" : "Hide") +
          "</span></button>" +
          '<button class="row-action" type="button" data-action="edit" data-id="' +
          esc(type.id) +
          '" aria-label="Edit ' +
          esc(type.name || type.label || "payment type") +
          '">' +
          actionIcon("edit") +
          "<span>Edit</span></button>" +
          '<button class="row-action row-action--danger" type="button" data-action="delete" data-id="' +
          esc(type.id) +
          '" aria-label="Delete ' +
          esc(type.name || type.label || "payment type") +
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
    if (window.TCGCTerms) window.TCGCTerms.invalidate();

    if (!COUNCIL) {
      types = [];
      render();
      setHint("Your account has no Council/Organization assigned.", "error");
      return;
    }

    if (!window.TCGCFirebase || !window.TCGCFirebase.listPaymentTypes) {
      return;
    }

    var termsPromise = window.TCGCTerms
      ? window.TCGCTerms.load(true)
      : Promise.resolve(null);

    Promise.all([window.TCGCFirebase.listPaymentTypes(COUNCIL), termsPromise])
      .then(function (results) {
        types = results[0] || [];
        fillTermOptions(results[1]);
        render();
      })
      .catch(function (error) {
        console.warn("[payment-types] Could not load payment types:", error);
        setHint("Couldn't load payment types. Check your connection and rules.", "error");
      });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();

    var term = termSelect ? termSelect.value : "";
    var name = nameInput ? nameInput.value.trim().toUpperCase() : "";
    var amount = amountInput ? Number(amountInput.value) : 0;

    if (!COUNCIL) {
      setHint("Your account has no Council/Organization assigned.", "error");
      return;
    }
    if (!term) {
      setHint(
        "Select a semester / academic year / term in the filter above before creating a payment type.",
        "error"
      );
      if (termSelect) termSelect.focus();
      return;
    }
    if (!name) {
      setHint("Enter the payment type.", "error");
      if (nameInput) nameInput.focus();
      return;
    }
    if (!(amount > 0)) {
      setHint("Enter an amount greater than zero.", "error");
      if (amountInput) amountInput.focus();
      return;
    }

    var semesterItem =
      termData && window.TCGCTerms
        ? window.TCGCTerms.findSemester(termData, term)
        : null;
    var termParts = String(term).split(" · ");
    var semester = semesterItem
      ? String(semesterItem.semester || "").trim()
      : (termParts[0] || "").trim();
    var academicYear = semesterItem
      ? String(semesterItem.academicYear || "").trim()
      : (termParts[1] || "").trim();
    var termName = semesterItem
      ? String(semesterItem.term || "").trim().toUpperCase()
      : (termParts[2] || "").trim().toUpperCase();

    var label =
      semester +
      " - " +
      academicYear +
      (termName ? " (" + termName + ")" : "") +
      " | " +
      name;
    var submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    setHint("Creating " + label + "…");

    window.TCGCFirebase.createPaymentType({
      label: label,
      semester: semester,
      academicYear: academicYear,
      term: termName,
      name: name,
      amount: amount,
      council: COUNCIL,
      createdAt: new Date().toISOString()
    })
      .then(function () {
        if (window.TCGCTerms) window.TCGCTerms.invalidate();
        closeCreateDialog();
        setHint("Payment type created: " + label + " · " + money(amount), "success");
        if (api.toast) {
          api.toast(
            "Payment type created",
            label + " · " + money(amount),
            "success"
          );
        }
        if (nameInput) nameInput.value = "";
        if (amountInput) amountInput.value = "";
        load();
      })
      .catch(function (error) {
        console.warn("[payment-types] Create failed:", error);

        var code = error && error.code;

        if (code === "permission-denied") {
          setHint(
            "Firestore denied the write. Deploy the latest firestore.rules and make sure your profile has a council.",
            "error"
          );
        } else if (code === "auth") {
          setHint("Your session expired. Log out and log in again.", "error");
        } else {
          setHint(
            "Couldn't create the payment type. " +
              (error && error.message ? error.message : "Please try again."),
            "error"
          );
        }
      })
      .then(function () {
        if (submit) submit.disabled = false;
      });
  });

  function setEditError(message) {
    if (!editError) return;
    editError.textContent = message || "";
    editError.hidden = !message;
  }

  function closeEdit() {
    if (!dialog) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    editingType = null;
  }

  function openEdit(type) {
    if (!dialog || !type) return;

    editingType = type;
    if (editName) editName.value = type.name || type.label || "";
    if (editAmount) editAmount.value = Number(type.amount || 0).toFixed(2);
    setEditError("");

    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "open");

    window.setTimeout(function () {
      if (editName) editName.focus();
    }, 60);
  }

  if (editForm) {
    editForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!editingType) return;

      var name = editName ? editName.value.trim().toUpperCase() : "";
      var amount = editAmount ? Number(editAmount.value) : 0;

      if (!name) {
        setEditError("Enter the payment type.");
        return;
      }
      if (!(amount > 0)) {
        setEditError("Enter an amount greater than zero.");
        return;
      }

      var submit = editForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;

      window.TCGCFirebase.updatePaymentType(editingType.id, {
        name: name,
        amount: amount
      })
        .then(function () {
          closeEdit();
          setHint("Payment type updated: " + name, "success");
          load();
        })
        .catch(function (error) {
          console.warn("[payment-types] Update failed:", error);
          setEditError("Couldn't update the payment type. Check your session and rules.");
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
      var typeId = button.getAttribute("data-id");
      var type = types.filter(function (item) {
        return item.id === typeId;
      })[0];

      if (!type) return;

      if (action === "edit") {
        openEdit(type);
        return;
      }

      if (action === "delete") {
        if (!window.confirm("Delete payment type “" + (type.name || "this type") + "”?")) {
          return;
        }

        window.TCGCFirebase.deletePaymentType(typeId)
          .then(function () {
            setHint("Payment type deleted.", "success");
            load();
          })
          .catch(function (error) {
            console.warn("[payment-types] Delete failed:", error);
            setHint("Couldn't delete the payment type.", "error");
          });
        return;
      }

      if (action === "visibility") {
        var hidden = button.getAttribute("data-hidden") === "true";
        button.disabled = true;

        window.TCGCFirebase.setPaymentTypeLock(typeId, !hidden)
          .then(function () {
            setHint(
              hidden ? "Payment type is now visible." : "Payment type hidden.",
              "success"
            );
            load();
          })
          .catch(function (error) {
            console.warn("[payment-types] Visibility update failed:", error);
            button.disabled = false;
            setHint("Couldn't update the payment type.", "error");
          });
      }
    });
  }

  if (editClose) editClose.addEventListener("click", closeEdit);
  if (editCancel) editCancel.addEventListener("click", closeEdit);
  if (dialog) {
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) closeEdit();
    });
    dialog.addEventListener("close", function () {
      editingType = null;
    });
  }

  if (newButton) newButton.addEventListener("click", openCreateDialog);

  if (termSelect) {
    termSelect.addEventListener("change", render);
  }
  if (createClose) createClose.addEventListener("click", closeCreateDialog);
  if (createCancel) createCancel.addEventListener("click", closeCreateDialog);
  if (createDialog) {
    createDialog.addEventListener("click", function (event) {
      if (event.target === createDialog) closeCreateDialog();
    });
  }

  window.TCGCRefreshPaymentTypes = load;
  load();
})();
