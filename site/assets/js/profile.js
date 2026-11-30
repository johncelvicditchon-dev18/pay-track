/* =========================================================
   TCGC PayTrack — officer account information dialog
   Shows the signed-in officer's details, lets them upload a
   profile photo, and change their password.
   ========================================================= */

(function () {
  "use strict";

  var api = window.TCGC;
  if (!api) return;

  var trigger = document.getElementById("officer-profile-trigger");
  var dialog = document.getElementById("officer-profile-dialog");
  if (!trigger || !dialog) return;

  var closeButton = document.getElementById("officer-profile-close");
  var cancelButton = document.getElementById("officer-profile-cancel");
  var passwordToggle = document.getElementById("profile-password-toggle");

  var avatarEl = document.getElementById("profile-avatar");
  var nameEl = document.getElementById("profile-name");
  var positionEl = document.getElementById("profile-position");
  var councilEl = document.getElementById("profile-council");
  var studentIdEl = document.getElementById("profile-student-id");
  var yearLevelEl = document.getElementById("profile-year-level");
  var councilValueEl = document.getElementById("profile-council-value");
  var positionValueEl = document.getElementById("profile-position-value");

  var photoInput = document.getElementById("profile-photo-input");
  var photoUpload = document.getElementById("profile-photo-upload");
  var photoRemove = document.getElementById("profile-photo-remove");

  var form = document.getElementById("officer-password-form");
  var usernameInput = document.getElementById("profile-username");
  var currentInput = document.getElementById("profile-current-password");
  var newInput = document.getElementById("profile-new-password");
  var confirmInput = document.getElementById("profile-confirm-password");
  var errorEl = document.getElementById("profile-password-error");
  var statusEl = document.getElementById("profile-password-status");
  var submitButton = document.getElementById("profile-password-submit");

  var busy = false;
  var photoDirty = false;

  function getSession() {
    return api.getSession ? api.getSession() : null;
  }

  function text(value) {
    var copy = String(value == null ? "" : value).trim();
    return copy || "—";
  }

  function setText(element, value) {
    if (element) element.textContent = text(value);
  }

  function setAvatar(element, session) {
    if (!element) return;

    element.innerHTML = "";
    var photo = session && session.photoURL ? String(session.photoURL) : "";

    if (photo) {
      var image = document.createElement("img");
      image.src = photo;
      image.alt = "";
      element.appendChild(image);
      element.classList.add("has-photo");
      return;
    }

    element.textContent = api.initials(session && session.name) || "S";
    element.classList.remove("has-photo");
  }

  function render() {
    var session = getSession() || {};
    var topAvatar = document.querySelector("[data-session-avatar]");
    var topName = document.querySelector('[data-session="name"]');
    var topPosition = document.querySelector('[data-session="position"]');

    setText(nameEl, session.name);
    setText(positionEl, session.position);
    setText(councilEl, session.council);
    setText(studentIdEl, session.studentId);
    setText(yearLevelEl, session.yearLevel);
    setText(councilValueEl, session.council);
    setText(positionValueEl, session.position);

    if (topName) topName.textContent = String(session.name || "Student").trim() || "Student";
    if (topPosition) {
      topPosition.textContent = String(session.position || "Position").trim() || "Position";
    }
    if (usernameInput) usernameInput.value = String(session.studentId || "");

    setAvatar(avatarEl, session);
    setAvatar(topAvatar, session);

    if (photoRemove) photoRemove.hidden = !session.photoURL;
  }

  function syncProfile() {
    var firebase = window.TCGCFirebase;
    if (!firebase || !firebase.getProfile) return;

    firebase
      .getProfile()
      .then(function (profile) {
        if (!profile) return;

        var session = getSession();
        if (!session) return;

        var updates = {};
        var repairs = {};

        ["name", "studentId", "position", "yearLevel", "council"].forEach(
          function (key) {
            var profileValue = profile[key];
            var sessionValue = session[key];

            if (!profileValue && sessionValue) {
              repairs[key] = sessionValue;
              return;
            }

            if (profileValue && profileValue !== sessionValue) {
              updates[key] = profileValue;
            }
          }
        );

        if (
          !photoDirty &&
          profile.photoURL &&
          profile.photoURL !== session.photoURL
        ) {
          updates.photoURL = profile.photoURL;
        }

        if (Object.keys(repairs).length && firebase.updateProfileFields) {
          firebase.updateProfileFields(repairs).catch(function (error) {
            console.warn(
              "[profile] Could not restore missing profile fields:",
              error
            );
          });
        }

        if (!Object.keys(updates).length) return;
        api.updateSession(updates);
        render();
      })
      .catch(function (error) {
        console.warn("[profile] Could not refresh the account details:", error);
      });
  }

  function setError(message) {
    if (!errorEl) return;
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
  }

  function setStatus(message, state) {
    if (!statusEl) return;
    statusEl.textContent = message || "";
    if (state) statusEl.setAttribute("data-state", state);
    else statusEl.removeAttribute("data-state");
  }

  function resetPasswordVisibility() {
    Array.prototype.forEach.call(
      dialog.querySelectorAll("[data-toggle-password]"),
      function (button) {
        var input = document.getElementById(
          button.getAttribute("data-toggle-password")
        );

        if (input) input.type = "password";
        button.setAttribute("aria-label", "Show password");
        button.setAttribute("aria-pressed", "false");

        var eye = button.querySelector(".icon-eye");
        var eyeOff = button.querySelector(".icon-eye-off");
        if (eye) eye.hidden = false;
        if (eyeOff) eyeOff.hidden = true;
      }
    );
  }

  function attachPasswordToggles() {
    Array.prototype.forEach.call(
      dialog.querySelectorAll("[data-toggle-password]"),
      function (button) {
        button.addEventListener("click", function () {
          var input = document.getElementById(
            button.getAttribute("data-toggle-password")
          );
          if (!input) return;

          var reveal = input.type === "password";
          input.type = reveal ? "text" : "password";
          button.setAttribute(
            "aria-label",
            reveal ? "Hide password" : "Show password"
          );
          button.setAttribute("aria-pressed", String(reveal));

          var eye = button.querySelector(".icon-eye");
          var eyeOff = button.querySelector(".icon-eye-off");
          if (eye) eye.hidden = reveal;
          if (eyeOff) eyeOff.hidden = !reveal;

          input.focus({ preventScroll: true });
        });
      }
    );
  }

  function clearPasswordForm() {
    if (form) form.reset();
    resetPasswordVisibility();
    setError("");
    setStatus("");
  }

  function showPasswordPanel() {
    if (!form) return;

    form.hidden = false;
    if (passwordToggle) {
      passwordToggle.hidden = true;
      passwordToggle.setAttribute("aria-expanded", "true");
    }

    window.setTimeout(function () {
      if (currentInput) currentInput.focus();
    }, 60);
  }

  function hidePasswordPanel() {
    if (form) form.hidden = true;
    if (passwordToggle) {
      passwordToggle.hidden = false;
      passwordToggle.setAttribute("aria-expanded", "false");
    }
    clearPasswordForm();
  }

  function openDialog() {
    if (dialog.open) return;

    hidePasswordPanel();
    render();
    syncProfile();

    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "open");
  }

  function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  trigger.addEventListener("click", openDialog);
  if (closeButton) closeButton.addEventListener("click", closeDialog);
  if (cancelButton) cancelButton.addEventListener("click", hidePasswordPanel);
  if (passwordToggle) {
    passwordToggle.addEventListener("click", showPasswordPanel);
  }

  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) closeDialog();
  });

  dialog.addEventListener("close", hidePasswordPanel);

  /* ---------- profile photo ---------- */
  function resizePhoto(dataUrl, done) {
    var image = new Image();

    image.onload = function () {
      var size = 240;
      var side = Math.min(image.width, image.height);
      var sx = (image.width - side) / 2;
      var sy = (image.height - side) / 2;
      var canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;

      var context = canvas.getContext("2d");
      if (!context) {
        done(dataUrl);
        return;
      }

      context.drawImage(image, sx, sy, side, side, 0, 0, size, size);

      var result;
      try {
        result = canvas.toDataURL("image/jpeg", 0.82);
      } catch (error) {
        result = dataUrl;
      }

      done(result);
    };

    image.onerror = function () {
      done(dataUrl);
    };

    image.src = dataUrl;
  }

  function persistPhoto(photoURL) {
    var session = getSession();
    if (!session) return;

    api.updateSession({ photoURL: photoURL });
    saveLocalPhoto(session.studentId, photoURL);
    render();

    if (
      window.TCGCFirebase &&
      window.TCGCFirebase.available &&
      window.TCGCFirebase.saveProfilePhoto
    ) {
      photoDirty = true;

      window.TCGCFirebase.saveProfilePhoto(photoURL)
        .catch(function (error) {
          console.warn("[profile] Could not sync the photo:", error);
          if (api.toast) {
            api.toast(
              "Photo saved on this device",
              "We couldn't sync it to Firebase. Check your session and connection.",
              "info"
            );
          }
        })
        .then(function () {
          photoDirty = false;
        });
    }
  }

  function handlePhoto(file) {
    if (!file) return;

    if (!/^image\//.test(String(file.type || ""))) {
      if (api.toast) {
        api.toast(
          "Unsupported file",
          "Choose an image file such as PNG, JPG, or WebP.",
          "error"
        );
      }
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      if (api.toast) {
        api.toast("Image too large", "Choose an image under 8 MB.", "error");
      }
      return;
    }

    var reader = new FileReader();

    reader.onload = function (event) {
      resizePhoto(String(event.target.result || ""), function (dataUrl) {
        persistPhoto(dataUrl);
        if (api.toast) {
          api.toast(
            "Profile photo updated",
            "Your photo is now showing on your account.",
            "success"
          );
        }
      });
    };

    reader.onerror = function () {
      if (api.toast) {
        api.toast("Couldn't read that image", "Please try another file.", "error");
      }
    };

    reader.readAsDataURL(file);
  }

  if (photoUpload && photoInput) {
    photoUpload.addEventListener("click", function () {
      photoInput.click();
    });
  }

  if (photoInput) {
    photoInput.addEventListener("change", function () {
      var file = photoInput.files && photoInput.files[0];
      if (file) handlePhoto(file);
      photoInput.value = "";
    });
  }

  if (photoRemove) {
    photoRemove.addEventListener("click", function () {
      persistPhoto("");
      if (api.toast) {
        api.toast(
          "Profile photo removed",
          "Your initials are showing again.",
          "info"
        );
      }
    });
  }

  /* ---------- password ---------- */
  function localAccount(studentId) {
    var needle = api.normalizeStudentId(studentId);
    var match = null;

    api.getUsers().forEach(function (user) {
      if (!match && api.normalizeStudentId(user.studentId) === needle) {
        match = user;
      }
    });

    return match;
  }

  function updateLocalAccount(studentId, updates) {
    var users = api.getUsers();
    var needle = api.normalizeStudentId(studentId);
    var index = -1;

    users.forEach(function (user, i) {
      if (api.normalizeStudentId(user.studentId) === needle) index = i;
    });

    if (index === -1) return false;

    users[index] = Object.assign({}, users[index], updates);
    api.saveUsers(users);
    return true;
  }

  function saveLocalPassword(studentId, password) {
    return updateLocalAccount(studentId, { password: password });
  }

  function saveLocalPhoto(studentId, photoURL) {
    return updateLocalAccount(studentId, { photoURL: photoURL });
  }

  function validPassword(value) {
    return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);
  }

  function setBusy(value) {
    busy = value;

    if (!submitButton) return;
    submitButton.disabled = value;
    submitButton.textContent = value ? "Updating…" : "Update password";
  }

  function passwordError(error) {
    var code = error && error.code;

    if (code === "invalid-credentials") {
      return "The current password is incorrect.";
    }
    if (code === "weak-password") {
      return "Use at least 8 characters with both letters and numbers.";
    }
    if (code === "too-many-requests") {
      return "Too many attempts. Wait a moment and try again.";
    }
    if (code === "unavailable") {
      return "Can't reach Firebase right now. Check your connection.";
    }
    if (code === "permission-denied") {
      return "Firestore denied the update. Log out and log in again.";
    }
    if (code === "auth") {
      return "Your session expired. Log out and log in again.";
    }

    return "Couldn't update your password. Please try again.";
  }

  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (busy) return;

      var session = getSession();
      if (!session) {
        setError("Your session expired. Log out and log in again.");
        return;
      }

      var currentPassword = currentInput ? currentInput.value : "";
      var newPassword = newInput ? newInput.value : "";
      var confirmPassword = confirmInput ? confirmInput.value : "";

      setError("");
      setStatus("");

      if (!currentPassword) {
        setError("Enter your current password.");
        if (currentInput) currentInput.focus();
        return;
      }

      if (!validPassword(newPassword)) {
        setError("Use at least 8 characters with both letters and numbers.");
        if (newInput) newInput.focus();
        return;
      }

      if (newPassword !== confirmPassword) {
        setError("The new passwords don't match.");
        if (confirmInput) confirmInput.focus();
        return;
      }

      if (newPassword === currentPassword) {
        setError("Choose a new password that is different from the current one.");
        if (newInput) newInput.focus();
        return;
      }

      var studentId = session.studentId;
      var firebase = window.TCGCFirebase;
      var useFirebase =
        firebase &&
        firebase.available &&
        firebase.signInAccount &&
        firebase.changePassword;

      function finishLocal() {
        saveLocalPassword(studentId, newPassword);
        clearPasswordForm();
        setStatus(
          "Password updated. Use the new password next time you log in.",
          "success"
        );

        if (api.toast) {
          api.toast(
            "Password updated",
            "Use your new password the next time you log in.",
            "success"
          );
        }
      }

      if (!useFirebase) {
        var local = localAccount(studentId);

        if (!local || String(local.password || "") !== currentPassword) {
          setError("The current password is incorrect.");
          if (currentInput) currentInput.focus();
          return;
        }

        finishLocal();
        return;
      }

      setBusy(true);

      firebase
        .signInAccount(studentId, currentPassword)
        .then(function (result) {
          if (api.updateSession) {
            api.updateSession({
              idToken: result.idToken || "",
              refreshToken: result.refreshToken || session.refreshToken || "",
              uid: result.uid || session.uid || ""
            });
          }

          if (firebase.setAuthToken) {
            firebase.setAuthToken(result.idToken || "");
          }

          return firebase.changePassword(newPassword);
        })
        .then(function () {
          finishLocal();
        })
        .catch(function (error) {
          // Accounts created before Firebase only live in this browser.
          if (error && error.code === "invalid-credentials") {
            var stored = localAccount(studentId);

            if (stored && String(stored.password || "") === currentPassword) {
              finishLocal();
              return;
            }
          }

          console.warn("[profile] Password change failed:", error);
          setError(passwordError(error));
          if (api.toast) {
            api.toast(
              "Couldn't update password",
              passwordError(error),
              "error"
            );
          }
        })
        .then(function () {
          setBusy(false);
        });
    });
  }

  attachPasswordToggles();

  /* Keep the header avatar and dialog fresh when returning to the tab. */
  window.addEventListener("focus", render);

  render();
  syncProfile();
})();
