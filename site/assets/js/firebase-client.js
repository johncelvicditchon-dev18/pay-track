/* =========================================================
   TCGC PayTrack — Firestore client for the static dashboard
   Uses the Firestore REST API (no SDK bundle). Writes the
   imported class list to the shared "students" collection.
   ========================================================= */

(function () {
  "use strict";

  var PROJECT_ID = "tcgc-payment-tracking-system";
  var API_KEY = "AIzaSyB0CH4x8ORDadrG2Q7J8v4DR7Mj3UGCZ2M";
  var COLLECTION = "students";
  var PAYMENTS_COLLECTION = "paymentRecords";
  var TYPES_COLLECTION = "paymentTypes";
  var SEMESTERS_COLLECTION = "semesters";
  var BATCH_SIZE = 450;
  var BASE_URL =
    "https://firestore.googleapis.com/v1/projects/" +
    PROJECT_ID +
    "/databases/(default)/documents";
  var KEY_PARAM = "?key=" + API_KEY;

  var token = null;
  var tokenPromise = null;

  var client = {
    available: typeof window.fetch === "function",
    authError: null
  };

  client.setAuthToken = function (value) {
    token = value || null;
    tokenPromise = value ? Promise.resolve(value) : null;
    return client;
  };

  function storedSession() {
    try {
      var raw =
        window.localStorage.getItem("tcgc_paytrack_session") ||
        window.sessionStorage.getItem("tcgc_paytrack_session");
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function refreshAuthToken() {
    var session = storedSession();
    var refreshToken = session && session.refreshToken;

    if (!refreshToken) {
      return Promise.reject(makeError("Session expired.", "auth"));
    }

    return window
      .fetch("https://securetoken.googleapis.com/v1/token" + KEY_PARAM, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body:
          "grant_type=refresh_token&refresh_token=" +
          encodeURIComponent(refreshToken)
      })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok) {
            throw makeError("Session expired.", "auth");
          }

          token = data.id_token || null;
          tokenPromise = token ? Promise.resolve(token) : null;
          client.authError = null;

          if (window.TCGC && window.TCGC.updateSession) {
            window.TCGC.updateSession({
              idToken: data.id_token || "",
              refreshToken: data.refresh_token || refreshToken
            });
          }

          return token;
        });
      });
  }

  function authorizedFetch(url, options) {
    var settings = options || {};

    function run(authToken) {
      settings.headers = Object.assign(
        {},
        settings.headers || {},
        authToken ? { Authorization: "Bearer " + authToken } : {}
      );

      return window.fetch(url, settings);
    }

    return run(token).then(function (response) {
      if (response.status !== 401 && response.status !== 403) return response;

      return refreshAuthToken()
        .then(function () {
          return run(token);
        })
        .catch(function () {
          return response;
        });
    });
  }

  // Reuse the signed-in account's token when the page reloads.
  try {
    var cachedSessionRaw =
      window.localStorage.getItem("tcgc_paytrack_session") ||
      window.sessionStorage.getItem("tcgc_paytrack_session");
    var cachedSession = cachedSessionRaw ? JSON.parse(cachedSessionRaw) : null;
    if (cachedSession && cachedSession.idToken) {
      client.setAuthToken(cachedSession.idToken);
    }
  } catch (error) {
    /* ignore unreadable sessions */
  }

  function makeError(message, code) {
    var error = new Error(message || "Firebase request failed.");
    error.code = code || "unknown";
    return error;
  }

  function statusCodeToError(response) {
    if (response.status === 401 || response.status === 403) {
      return "permission-denied";
    }
    if (response.status === 404) return "not-found";
    if (response.status === 409) return "already-exists";
    if (response.status === 429) return "resource-exhausted";
    if (response.status >= 500) return "unavailable";
    return "invalid-argument";
  }

  // Anonymous sign-in is only needed when the deployed rules require auth.
  // If it is disabled, requests continue unauthenticated (test-mode rules).
  function ensureToken() {
    if (token) return Promise.resolve(token);

    if (!tokenPromise) {
      tokenPromise = window
        .fetch(
          "https://identitytoolkit.googleapis.com/v1/accounts:signUp" + KEY_PARAM,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ returnSecureToken: true })
          }
        )
        .then(function (response) {
          return response.json().then(function (data) {
            if (!response.ok) {
              throw makeError(
                (data.error && data.error.message) || "Anonymous sign-in failed.",
                "auth"
              );
            }
            token = data.idToken || null;
            client.authError = null;
            return token;
          });
        })
        .catch(function (error) {
          tokenPromise = null;
          client.authError = error;
          console.warn("[firebase] Anonymous sign-in unavailable:", error.message);
          return null;
        });
    }

    return tokenPromise;
  }

  function readJson(response) {
    return response
      .json()
      .catch(function () {
        return {};
      })
      .then(function (data) {
        if (!response.ok) {
          throw makeError(
            (data.error && data.error.message) || "Firestore request failed.",
            statusCodeToError(response)
          );
        }
        return data;
      });
  }

  function perform(url, options, authToken) {
    var settings = options || {};
    var headers = { "Content-Type": "application/json" };

    if (authToken) {
      headers.Authorization = "Bearer " + authToken;
    }

    settings.headers = Object.assign({}, headers, settings.headers || {});

    return window
      .fetch(url, settings)
      .catch(function (error) {
        throw makeError(error.message, "unavailable");
      })
      .then(readJson);
  }

  function request(url, options) {
    // Try with the current token first. Public collections answer even without
    // one. If the rules reject the request, refresh the signed-in officer's
    // session and retry; only then fall back to an anonymous token. This keeps
    // the dashboard working when anonymous sign-in is disabled or a session
    // token has expired.
    return perform(url, options, token).catch(function (error) {
      if (error.code !== "permission-denied") throw error;

      return refreshAuthToken()
        .then(function () {
          return perform(url, options, token);
        })
        .catch(function () {
          token = null;
          tokenPromise = null;

          return ensureToken().then(function (authToken) {
            if (!authToken) throw error;
            return perform(url, options, authToken);
          });
        });
    });
  }

  function studentDocName(council, studentId) {
    var docId = String(council || "").toUpperCase() + "::" + String(studentId || "");
    return (
      "projects/" +
      PROJECT_ID +
      "/databases/(default)/documents/" +
      COLLECTION +
      "/" +
      encodeURIComponent(docId)
    );
  }

  function studentFields(student) {
    var terms = Array.isArray(student.terms) ? student.terms : [];

    return {
      studentId: { stringValue: String(student.studentId || "") },
      council: { stringValue: String(student.council || "").toUpperCase() },
      lastName: { stringValue: student.lastName || "" },
      firstName: { stringValue: student.firstName || "" },
      middleName: { stringValue: student.middleName || "" },
      program: { stringValue: student.program || "" },
      year: { stringValue: student.year || "" },
      classification: { stringValue: student.classification || "" },
      terms: {
        arrayValue: {
          values: terms.map(function (term) {
            return { stringValue: String(term) };
          })
        }
      },
      updatedAt: { timestampValue: new Date().toISOString() }
    };
  }

  function fieldValue(fields, key) {
    var field = fields && fields[key];
    return field && typeof field.stringValue === "string" ? field.stringValue : "";
  }

  function decodeValue(value) {
    if (!value) return null;
    if (typeof value.stringValue === "string") return value.stringValue;
    if (typeof value.booleanValue === "boolean") return value.booleanValue;
    if (value.integerValue != null) return Number(value.integerValue);
    if (value.doubleValue != null) return Number(value.doubleValue);
    if (value.timestampValue != null) return value.timestampValue;
    if (value.arrayValue) {
      return (value.arrayValue.values || []).map(decodeValue);
    }
    if (value.mapValue) {
      return decodeFields(value.mapValue.fields || {});
    }
    return null;
  }

  function decodeFields(fields) {
    var out = {};
    Object.keys(fields || {}).forEach(function (key) {
      out[key] = decodeValue(fields[key]);
    });
    return out;
  }

  function fromDocument(document) {
    var fields = document.fields || {};
    var docId = String(document.name || "").split("/").pop();

    return {
      studentId:
        fieldValue(fields, "studentId") ||
        decodeURIComponent(docId).split("::").pop(),
      council: fieldValue(fields, "council") || decodeURIComponent(docId).split("::")[0],
      lastName: fieldValue(fields, "lastName"),
      firstName: fieldValue(fields, "firstName"),
      middleName: fieldValue(fields, "middleName"),
      program: fieldValue(fields, "program"),
      year: fieldValue(fields, "year"),
      classification: fieldValue(fields, "classification"),
      terms: (decodeValue(fields.terms) || []).map(function (term) {
        return String(term);
      })
    };
  }

  function commit(writes) {
    if (!writes.length) return Promise.resolve();

    return request(BASE_URL + ":commit" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({ writes: writes })
    });
  }

  // Firestore rules are not filters: a council-scoped read must use a query
  // that already filters by council, so use runQuery instead of listing all.
  function queryDocuments(collectionId, field, value) {
    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: field },
              op: "EQUAL",
              value: { stringValue: value }
            }
          }
        }
      })
    }).then(function (rows) {
      return (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean);
    });
  }

  function inChunks(items, size) {
    var chunks = [];

    for (var i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }

    return chunks;
  }

  client.loadStudents = function (council) {
    var filter = String(council || "").toUpperCase();

    if (filter) {
      return queryDocuments(COLLECTION, "council", filter).then(function (documents) {
        return documents.map(fromDocument);
      });
    }

    var students = [];

    function loadPage(pageToken) {
      var url =
        BASE_URL +
        "/" +
        COLLECTION +
        KEY_PARAM +
        "&pageSize=500" +
        (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");

      return request(url).then(function (data) {
        (data.documents || []).forEach(function (document) {
          students.push(fromDocument(document));
        });

        if (data.nextPageToken) return loadPage(data.nextPageToken);
        return students;
      });
    }

    return loadPage(null);
  };

  client.findStudent = function (studentId) {
    var id = String(studentId || "").trim().toUpperCase();
    if (!id) return Promise.resolve(null);

    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: "studentId" },
              op: "EQUAL",
              value: { stringValue: id }
            }
          },
          limit: 1
        }
      })
    }).then(function (rows) {
      var found = (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean)[0];

      return found ? fromDocument(found) : null;
    });
  };

  client.findStudents = function (studentId) {
    var id = String(studentId || "").trim().toUpperCase();
    if (!id) return Promise.resolve([]);

    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: "studentId" },
              op: "EQUAL",
              value: { stringValue: id }
            }
          }
        }
      })
    }).then(function (rows) {
      return (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean)
        .map(fromDocument);
    });
  };

  client.saveStudents = function (students) {
    if (!students || !students.length) return Promise.resolve();

    var writes = students.map(function (student) {
      return {
        update: {
          name: studentDocName(student.council, student.studentId),
          fields: studentFields(student)
        }
      };
    });

    return inChunks(writes, BATCH_SIZE).reduce(function (chain, chunk) {
      return chain.then(function () {
        return commit(chunk);
      });
    }, Promise.resolve());
  };

  client.loadPayments = function (council) {
    var filter = String(council || "").toUpperCase();

    function recordFromDocument(document) {
      var record = decodeFields(document.fields || {});
      var docId = String(document.name || "").split("/").pop();
      var parts = decodeURIComponent(docId).split("::");
      var councilFromId = parts.length > 1 ? parts[0] : "";
      var studentFromId =
        parts.length > 1 ? parts.slice(1).join("::") : parts[0] || "";
      record.studentId = record.studentId || studentFromId;
      record.council = record.council || councilFromId;
      return record;
    }

    if (filter) {
      return queryDocuments(PAYMENTS_COLLECTION, "council", filter).then(
        function (documents) {
          return documents.map(recordFromDocument);
        }
      );
    }

    var records = [];

    function loadPage(pageToken) {
      var url =
        BASE_URL +
        "/" +
        PAYMENTS_COLLECTION +
        KEY_PARAM +
        "&pageSize=300" +
        (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");

      return request(url).then(function (data) {
        (data.documents || []).forEach(function (document) {
          records.push(recordFromDocument(document));
        });

        if (data.nextPageToken) return loadPage(data.nextPageToken);
        return records;
      });
    }

    return loadPage(null);
  };

  client.deleteStudent = function (studentId, council) {
    return request(BASE_URL + ":commit" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        writes: [{ delete: studentDocName(council, studentId) }]
      })
    });
  };

  client.deleteAllStudents = function () {
    return client.loadStudents().then(function (students) {
      if (!students.length) return;

      var writes = students.map(function (student) {
        return { delete: studentDocName(student.council, student.studentId) };
      });

      return inChunks(writes, BATCH_SIZE).reduce(function (chain, chunk) {
        return chain.then(function () {
          return commit(chunk);
        });
      }, Promise.resolve());
    });
  };

  /* ---------- accounts (Firebase Auth + Firestore users) ---------- */
  var AUTH_BASE = "https://identitytoolkit.googleapis.com/v1/accounts:";
  var USERS_COLLECTION = "users";
  var STUDENT_EMAIL_DOMAIN = "students.tcgc.local";

  function studentEmail(studentId) {
    return String(studentId || "").trim().toLowerCase() + "@" + STUDENT_EMAIL_DOMAIN;
  }

  function authErrorCode(message) {
    var text = String(message || "").toUpperCase();
    if (text.indexOf("EMAIL_EXISTS") !== -1) return "email-in-use";
    if (text.indexOf("WEAK_PASSWORD") !== -1) return "weak-password";
    if (text.indexOf("INVALID_LOGIN_CREDENTIALS") !== -1 ||
        text.indexOf("INVALID_PASSWORD") !== -1 ||
        text.indexOf("EMAIL_NOT_FOUND") !== -1) {
      return "invalid-credentials";
    }
    if (text.indexOf("OPERATION_NOT_ALLOWED") !== -1) return "auth-disabled";
    if (text.indexOf("UNAUTHORIZED_DOMAIN") !== -1) return "unauthorized-domain";
    if (text.indexOf("TOO_MANY_ATTEMPTS") !== -1) return "too-many-requests";
    return "auth";
  }

  function authRequest(path, payload) {
    return window
      .fetch(AUTH_BASE + path + KEY_PARAM, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
      .catch(function (error) {
        throw makeError(error.message, "unavailable");
      })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            if (!response.ok) {
              var message =
                (data.error && data.error.message) || "Firebase sign-in failed.";
              throw makeError(message, authErrorCode(message));
            }
            return data;
          });
      });
  }

  function userFields(profile) {
    return {
      name: { stringValue: profile.name || "" },
      studentId: { stringValue: profile.studentId || "" },
      position: { stringValue: profile.position || "" },
      yearLevel: { stringValue: profile.yearLevel || "" },
      council: { stringValue: profile.council || "" },
      photoURL: { stringValue: profile.photoURL || "" },
      createdAt: {
        timestampValue: profile.createdAt || new Date().toISOString()
      }
    };
  }

  function profileFromDocument(document) {
    var fields = document.fields || {};
    return {
      uid: String(document.name || "").split("/").pop(),
      name: fieldValue(fields, "name"),
      studentId: fieldValue(fields, "studentId"),
      position: fieldValue(fields, "position"),
      yearLevel: fieldValue(fields, "yearLevel"),
      council: fieldValue(fields, "council"),
      photoURL: fieldValue(fields, "photoURL")
    };
  }

  function userDocUrl(uid) {
    return (
      BASE_URL +
      "/" +
      USERS_COLLECTION +
      "/" +
      encodeURIComponent(uid) +
      KEY_PARAM
    );
  }

  function tokenUid(idToken) {
    try {
      var part = String(idToken || "").split(".")[1];
      if (!part) return "";

      var base64 = part.replace(/-/g, "+").replace(/_/g, "/");
      var padding = base64 + "===".slice((base64.length + 3) % 4);
      var payload = JSON.parse(window.atob(padding));

      return payload.user_id || payload.sub || "";
    } catch (error) {
      return "";
    }
  }

  /*
   * Firestore's PATCH replaces the document unless an update mask is supplied.
   * Always mask the fields we write so unrelated profile data is preserved.
   */
  function withUpdateMask(url, data) {
    var keys = Object.keys(data || {});
    if (!keys.length) return url;

    return (
      url +
      keys
        .map(function (key) {
          return "&updateMask.fieldPaths=" + encodeURIComponent(key);
        })
        .join("")
    );
  }

  function patchProfile(uid, data) {
    return authorizedFetch(withUpdateMask(userDocUrl(uid), data), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: encodeFields(data) })
    }).then(readJson);
  }

  /*
   * Read-only check for the signed-in officer's users/{uid} profile. It never
   * creates or patches a document: access must already exist in Firestore.
   * Resolves to null when the profile does not exist.
   */
  client.getProfile = function () {
    var session = storedSession();
    var uid = String(
      (session && session.uid) ||
        tokenUid(session && session.idToken) ||
        ""
    );

    if (!uid) return Promise.resolve(null);

    return authorizedFetch(userDocUrl(uid), {}).then(function (response) {
      if (response.status === 404) return null;

      if (!response.ok) {
        throw makeError(
          "Could not load the account profile.",
          statusCodeToError(response)
        );
      }

      return response.json().then(profileFromDocument);
    });
  };

  client.ensureProfile = function () {
    return client.getProfile();
  };

  /*
   * Patch selected profile fields without touching the rest of the document.
   * Used to restore fields that older photo uploads accidentally replaced.
   */
  client.updateProfileFields = function (fields) {
    var session = storedSession();
    var uid = String(
      (session && session.uid) ||
        tokenUid(session && session.idToken) ||
        ""
    );

    if (!uid) return Promise.reject(makeError("Session expired.", "auth"));
    if (!fields || !Object.keys(fields).length) return Promise.resolve(true);

    return patchProfile(uid, fields).then(function () {
      return true;
    });
  };

  /*
   * Save the officer's profile photo as a compact data URL on their
   * users/{uid} document. Firestore has no Storage bucket in this project,
   * and the image is resized in the browser before it gets here.
   */
  client.saveProfilePhoto = function (photoURL) {
    var session = storedSession();
    var uid = String(
      (session && session.uid) ||
        tokenUid(session && session.idToken) ||
        ""
    );

    if (!uid) return Promise.reject(makeError("Session expired.", "auth"));

    return patchProfile(uid, {
      photoURL: String(photoURL || "")
    }).then(function () {
      return true;
    });
  };

  /*
   * Change the signed-in account's password. The caller verifies the current
   * password first (signInAccount) and passes the refreshed token through the
   * session, so this only needs the new password.
   */
  client.changePassword = function (newPassword) {
    var session = storedSession();
    var idToken = String(
      (session && session.idToken) || token || ""
    );

    if (!idToken) return Promise.reject(makeError("Session expired.", "auth"));

    return authRequest("update", {
      idToken: idToken,
      password: newPassword,
      returnSecureToken: true
    }).then(function (data) {
      if (data && data.idToken) {
        token = data.idToken;
        tokenPromise = Promise.resolve(token);
      }

      if (window.TCGC && window.TCGC.updateSession) {
        window.TCGC.updateSession({
          idToken: (data && data.idToken) || idToken,
          refreshToken:
            (data && data.refreshToken) ||
            (session && session.refreshToken) ||
            ""
        });
      }

      return true;
    });
  };

  function bytesToHex(bytes) {
    return Array.prototype.map
      .call(bytes, function (byte) {
        return ("0" + byte.toString(16)).slice(-2);
      })
      .join("");
  }

  /*
   * Firebase Auth keeps its own password hash. This extra PBKDF2 hash is for
   * the Firestore profile so the record includes a salted password digest
   * instead of the plain password. Firestore stores only the single
   * `passwordHash` field, formatted as:
   *   pbkdf2_sha256$<iterations>$<salt>$<digest>
   * It is never used to sign in.
   */
  function hashPassword(password) {
    var cryptoApi = window.crypto || window.msCrypto;

    if (
      !cryptoApi ||
      !cryptoApi.subtle ||
      !cryptoApi.getRandomValues ||
      typeof TextEncoder !== "function"
    ) {
      console.warn("[firebase] Web Crypto is unavailable; skipping password hash.");
      return Promise.resolve(null);
    }

    var iterations = 150000;
    var salt = cryptoApi.getRandomValues(new Uint8Array(16));
    var encoder = new TextEncoder();

    return cryptoApi.subtle
      .importKey("raw", encoder.encode(password), { name: "PBKDF2" }, false, [
        "deriveBits"
      ])
      .then(function (key) {
        return cryptoApi.subtle.deriveBits(
          {
            name: "PBKDF2",
            salt: salt,
            iterations: iterations,
            hash: "SHA-256"
          },
          key,
          256
        );
      })
      .then(function (bits) {
        // Store one self-describing value so Firestore only needs the hash
        // field: algorithm$iterations$salt$digest.
        return (
          "pbkdf2_sha256$" +
          iterations +
          "$" +
          bytesToHex(salt) +
          "$" +
          bytesToHex(new Uint8Array(bits))
        );
      })
      .catch(function (error) {
        console.warn("[firebase] Could not hash the password:", error);
        return null;
      });
  }

  client.createAccount = function (account) {
    var email = studentEmail(account.studentId);

    function signUp() {
      return authRequest("signUp", {
        email: email,
        password: account.password,
        returnSecureToken: true
      }).catch(function (error) {
        if (error.code !== "email-in-use") throw error;

        // A previous attempt may have created the Auth login without the
        // Firestore profile. If the password matches and no profile exists,
        // finish that account instead of reporting a duplicate.
        return authRequest("signInWithPassword", {
          email: email,
          password: account.password,
          returnSecureToken: true
        })
          .then(function (data) {
            return window
              .fetch(userDocUrl(data.localId), {
                headers: { Authorization: "Bearer " + data.idToken }
              })
              .then(function (response) {
                if (response.ok) throw error;
                return data;
              });
          })
          .catch(function (recoveryError) {
            if (recoveryError === error) throw error;
            throw error;
          });
      });
    }

    return signUp().then(function (data) {
      var profile = {
        name: account.name || "",
        studentId: account.studentId || "",
        position: account.position || "",
        yearLevel: account.yearLevel || "",
        council: account.council || "",
        createdAt: new Date().toISOString()
      };

      return hashPassword(account.password).then(function (hash) {
        var fields = userFields(profile);

        if (hash) {
          fields.passwordHash = { stringValue: hash };
        }

        return window
          .fetch(userDocUrl(data.localId), {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + data.idToken
            },
            body: JSON.stringify({ fields: fields })
          })
          .then(readJson)
          .then(function () {
            return {
              uid: data.localId,
              idToken: data.idToken,
              profile: profile,
              profileSaved: true
            };
          })
          .catch(function (error) {
            // The Auth login exists; the Firestore profile can be retried later.
            console.warn("[firebase] Could not save the user profile:", error);
            return {
              uid: data.localId,
              idToken: data.idToken,
              profile: profile,
              profileSaved: false
            };
          });
      });
    });
  };

  client.signInAccount = function (studentId, password) {
    return authRequest("signInWithPassword", {
      email: studentEmail(studentId),
      password: password,
      returnSecureToken: true
    }).then(function (data) {
      return window
        .fetch(userDocUrl(data.localId), {
          headers: { Authorization: "Bearer " + data.idToken }
        })
        .then(readJson)
        .then(function (document) {
          var profile = profileFromDocument(document);
          if (!profile.studentId) profile.studentId = studentId;
          return {
            uid: data.localId,
            idToken: data.idToken,
            refreshToken: data.refreshToken,
            profile: profile,
            profileFound: true
          };
        })
        .catch(function (error) {
          // The login exists, but no registered profile was found. Do not let
          // this Auth account into the dashboards.
          if (error && error.code === "not-found") {
            return {
              uid: data.localId,
              idToken: data.idToken,
              refreshToken: data.refreshToken,
              profile: null,
              profileFound: false
            };
          }

          throw error;
        });
    });
  };

  client.listUserAccounts = function (idToken) {
    var users = [];

    if (!idToken) return Promise.resolve(users);

    function loadPage(pageToken) {
      var url =
        BASE_URL +
        "/" +
        USERS_COLLECTION +
        KEY_PARAM +
        "&pageSize=300" +
        (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");

      return window
        .fetch(url, { headers: { Authorization: "Bearer " + idToken } })
        .then(readJson)
        .then(function (data) {
          (data.documents || []).forEach(function (document) {
            users.push(profileFromDocument(document));
          });
          if (data.nextPageToken) return loadPage(data.nextPageToken);
          return users;
        });
    }

    return loadPage(null);
  };

  client.findStudentPayment = function (studentId) {
    var id = String(studentId || "").trim().toUpperCase();
    if (!id) return Promise.resolve(null);

    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: PAYMENTS_COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: "studentId" },
              op: "EQUAL",
              value: { stringValue: id }
            }
          },
          limit: 1
        }
      })
    }).then(function (rows) {
      var found = (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean)[0];

      if (!found) return null;

      var record = decodeFields(found.fields || {});
      record.studentId = record.studentId || id;
      return record;
    });
  };

  client.findPaymentRecord = function (studentId, council) {
    var code = String(council || "").toUpperCase();
    var id = String(studentId || "").trim().toUpperCase();
    if (!code || !id) return Promise.resolve(null);

    var docId = code + "::" + id;
    var url =
      BASE_URL +
      "/" +
      PAYMENTS_COLLECTION +
      "/" +
      encodeURIComponent(docId) +
      KEY_PARAM;

    return request(url)
      .then(function (document) {
        var record = decodeFields(document.fields || {});
        record.studentId = record.studentId || id;
        record.council = record.council || code;
        return record;
      })
      .catch(function (error) {
        if (error && error.code === "not-found") return null;
        throw error;
      });
  };

  client.findStudentRecord = function (studentId) {
    var id = String(studentId || "").trim().toUpperCase();
    if (!id) return Promise.resolve(null);

    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: "studentId" },
              op: "EQUAL",
              value: { stringValue: id }
            }
          },
          limit: 1
        }
      })
    }).then(function (rows) {
      var found = (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean)[0];

      return found ? decodeFields(found.fields || {}) : null;
    });
  };

  client.findStudentPayments = function (studentId) {
    var id = String(studentId || "").trim().toUpperCase();
    if (!id) return Promise.resolve([]);

    return request(BASE_URL + ":runQuery" + KEY_PARAM, {
      method: "POST",
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: PAYMENTS_COLLECTION }],
          where: {
            fieldFilter: {
              field: { fieldPath: "studentId" },
              op: "EQUAL",
              value: { stringValue: id }
            }
          }
        }
      })
    }).then(function (rows) {
      return (rows || [])
        .map(function (row) {
          return row && row.document;
        })
        .filter(Boolean)
        .map(function (document) {
          var record = decodeFields(document.fields || {});
          record.studentId = record.studentId || id;
          return record;
        });
    });
  };

  function typeFromDocument(document) {
    var type = decodeFields(document.fields || {});
    type.id = String(document.name || "").split("/").pop();
    type.locked = Boolean(type.locked);
    return type;
  }

  client.listPaymentTypes = function (council) {
    var code = String(council || "").toUpperCase();
    if (!code) return Promise.resolve([]);

    return queryDocuments(TYPES_COLLECTION, "council", code).then(
      function (documents) {
        return documents
          .map(typeFromDocument)
          .sort(function (a, b) {
            var first = String(a.createdAt || "");
            var second = String(b.createdAt || "");

            if (first && second) return first.localeCompare(second);
            if (first) return -1;
            if (second) return 1;

            return String(a.name || a.label || "").localeCompare(
              String(b.name || b.label || "")
            );
          });
      }
    );
  };

  client.createPaymentType = function (type) {
    var payload = Object.assign({ locked: false }, type, {
      locked: Boolean(type.locked)
    });

    return authorizedFetch(BASE_URL + "/" + TYPES_COLLECTION + KEY_PARAM, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ fields: encodeFields(payload) })
    })
      .then(readJson)
      .then(typeFromDocument);
  };

  client.updatePaymentType = function (typeId, updates) {
    var path = TYPES_COLLECTION + "/" + encodeURIComponent(typeId);

    return getDocumentOrNull(path).then(function (document) {
      if (!document) throw makeError("Payment type not found.", "not-found");

      var type = decodeFields(document.fields || {});

      if (updates.term !== undefined) {
        type.term = String(updates.term || "").trim().toUpperCase();
      }
      if (updates.name) {
        type.name = String(updates.name).trim().toUpperCase();
        type.label =
          type.semester && type.academicYear
            ? type.semester +
              " - " +
              type.academicYear +
              (type.term ? " (" + type.term + ")" : "") +
              " | " +
              type.name
            : type.name;
      }
      if (updates.amount != null) {
        type.amount = Number(updates.amount);
      }

      return patchDocument(path, type).then(function () {
        return type;
      });
    });
  };

  client.setPaymentTypeLock = function (typeId, locked) {
    var path = TYPES_COLLECTION + "/" + encodeURIComponent(typeId);

    return getDocumentOrNull(path).then(function (document) {
      if (!document) throw makeError("Payment type not found.", "not-found");

      var type = decodeFields(document.fields || {});
      type.locked = Boolean(locked);

      return patchDocument(path, type).then(function () {
        return type;
      });
    });
  };

  client.deletePaymentType = function (typeId) {
    return authorizedFetch(
      BASE_URL +
        "/" +
        TYPES_COLLECTION +
        "/" +
        encodeURIComponent(typeId) +
        KEY_PARAM,
      {
        method: "DELETE"
      }
    )
      .then(function (response) {
        if (!response.ok) {
          throw makeError("Could not delete the payment type.", "delete-failed");
        }
        return true;
      });
  };

  /* ---------- semester / academic year catalog ---------- */
  function semesterFromDocument(document) {
    var item = decodeFields(document.fields || {});
    item.id = String(document.name || "").split("/").pop();
    item.locked = Boolean(item.locked);
    return item;
  }

  client.listSemesters = function (council) {
    var code = String(council || "").toUpperCase();
    if (!code) return Promise.resolve([]);

    return queryDocuments(SEMESTERS_COLLECTION, "council", code).then(
      function (documents) {
        return documents
          .map(semesterFromDocument)
          .sort(function (a, b) {
            var first = String(a.createdAt || "");
            var second = String(b.createdAt || "");

            if (first && second) return first.localeCompare(second);

            return String(a.label || "").localeCompare(String(b.label || ""));
          });
      }
    );
  };

  client.createSemester = function (item) {
    var payload = Object.assign({ locked: false }, item, {
      locked: Boolean(item.locked)
    });

    return authorizedFetch(BASE_URL + "/" + SEMESTERS_COLLECTION + KEY_PARAM, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ fields: encodeFields(payload) })
    })
      .then(readJson)
      .then(semesterFromDocument);
  };

  client.updateSemester = function (semesterId, updates) {
    var path = SEMESTERS_COLLECTION + "/" + encodeURIComponent(semesterId);

    return getDocumentOrNull(path).then(function (document) {
      if (!document) throw makeError("Semester not found.", "not-found");

      var item = decodeFields(document.fields || {});

      if (updates.semester) {
        item.semester = String(updates.semester).trim().toUpperCase();
      }
      if (updates.academicYear) {
        item.academicYear = String(updates.academicYear).trim();
      }
      if (updates.term !== undefined) {
        item.term = String(updates.term || "").trim().toUpperCase();
      }

      item.label =
        (item.semester || "") +
        (item.academicYear ? " · " + item.academicYear : "") +
        (item.term ? " · " + item.term : "");

      return patchDocument(path, item).then(function () {
        return item;
      });
    });
  };

  client.setSemesterLock = function (semesterId, locked) {
    var path = SEMESTERS_COLLECTION + "/" + encodeURIComponent(semesterId);

    return getDocumentOrNull(path).then(function (document) {
      if (!document) throw makeError("Semester not found.", "not-found");

      var item = decodeFields(document.fields || {});
      item.locked = Boolean(locked);

      return patchDocument(path, item).then(function () {
        return item;
      });
    });
  };

  client.deleteSemester = function (semesterId) {
    return authorizedFetch(
      BASE_URL +
        "/" +
        SEMESTERS_COLLECTION +
        "/" +
        encodeURIComponent(semesterId) +
        KEY_PARAM,
      {
        method: "DELETE"
      }
    ).then(function (response) {
      if (!response.ok) {
        throw makeError("Could not delete the semester.", "delete-failed");
      }
      return true;
    });
  };

  client.addCharge = function (options) {
    var council = String(options.council || "").toUpperCase();
    var studentId = String(options.studentId || "").trim().toUpperCase();
    var type = options.type || {};
    var student = options.student || {};
    var amount = Number(options.amount || 0);
    var paid = Number(options.paid || 0);
    var dueDate = String(options.dueDate || "");
    var docId = council + "::" + studentId;
    var path = PAYMENTS_COLLECTION + "/" + encodeURIComponent(docId);

    if (!council || !studentId) {
      return Promise.reject(
        makeError("Missing council or Student ID.", "invalid-argument")
      );
    }

    return getDocumentOrNull(path).then(function (document) {
      var record = document ? decodeFields(document.fields || {}) : {};
      var charges = Array.isArray(record.charges) ? record.charges.slice() : [];
      var payments = Array.isArray(record.payments) ? record.payments.slice() : [];

      charges.push({
        id: "charge-" + Date.now(),
        label: type.name || "Payment",
        category: type.category || "Miscellaneous",
        scope: type.scope || "Organization",
        unit: type.council || council,
        semester: type.semester || "",
        academicYear: type.academicYear || "",
        term: type.term || "",
        typeLabel: type.label || type.name || "Payment",
        amount: amount,
        paid: Math.min(paid, amount),
        dueDate: dueDate
      });

      var total = charges.reduce(function (sum, charge) {
        return sum + Number(charge.amount || 0);
      }, 0);
      var paidTotal = charges.reduce(function (sum, charge) {
        return sum + Number(charge.paid || 0);
      }, 0);
      var openDates = charges
        .filter(function (charge) {
          return Number(charge.amount || 0) - Number(charge.paid || 0) > 0;
        })
        .map(function (charge) {
          return charge.dueDate || "";
        })
        .filter(Boolean)
        .sort();

      var fullName = [student.firstName, student.middleName, student.lastName]
        .filter(Boolean)
        .join(" ")
        .trim();

      var nextRecord = Object.assign({}, record, {
        council: council,
        studentId: studentId,
        name: record.name || fullName || studentId,
        institute: record.institute || student.institute || "",
        program: record.program || student.program || "",
        yearLevel: record.yearLevel || student.year || "",
        statement:
          record.statement ||
          [type.semester, type.academicYear, type.term]
            .filter(Boolean)
            .join(" - "),
        updated: new Date().toLocaleDateString("en-PH", {
          year: "numeric",
          month: "long",
          day: "numeric"
        }),
        nextDue:
          total - paidTotal > 0
            ? openDates[0] || "See charges"
            : "Fully paid for this semester",
        charges: charges,
        payments: payments
      });

      return patchDocument(path, nextRecord).then(function () {
        return nextRecord;
      });
    });
  };

  client.recordPayment = function (options) {
    var council = String(options.council || "").toUpperCase();
    var studentId = String(options.studentId || "").trim().toUpperCase();
    var amount = Number(options.amount || 0);
    var date = String(options.date || "");
    var ref = String(options.ref || "").trim();
    var method = String(options.method || "").trim();
    var docId = council + "::" + studentId;
    var path = PAYMENTS_COLLECTION + "/" + encodeURIComponent(docId);

    if (!council || !studentId) {
      return Promise.reject(
        makeError("Missing council or Student ID.", "invalid-argument")
      );
    }

    return getDocumentOrNull(path).then(function (document) {
      if (!document) {
        throw makeError("No payment record was found for that student.", "not-found");
      }

      var record = decodeFields(document.fields || {});
      var charges = (Array.isArray(record.charges) ? record.charges : []).map(
        function (charge) {
          return Object.assign({}, charge, {
            amount: Number(charge.amount || 0),
            paid: Number(charge.paid || 0)
          });
        }
      );

      var remaining = amount;
      var anyOpen = charges.some(function (charge) {
        return charge.amount - charge.paid > 0;
      });
      var openCharges = charges
        .map(function (charge, index) {
          return { charge: charge, index: index };
        })
        .filter(function (entry) {
          return !entry.charge.locked && entry.charge.amount - entry.charge.paid > 0;
        })
        .sort(function (a, b) {
          var da = Date.parse(a.charge.dueDate || "");
          var db = Date.parse(b.charge.dueDate || "");
          if (isNaN(da) && isNaN(db)) return a.index - b.index;
          if (isNaN(da)) return 1;
          if (isNaN(db)) return -1;
          return da - db;
        });

      if (anyOpen && !openCharges.length) {
        throw makeError("All open charges are locked.", "locked");
      }

      openCharges.forEach(function (entry) {
        if (remaining <= 0) return;
        var charge = entry.charge;
        var due = charge.amount - charge.paid;
        var apply = Math.min(due, remaining);
        charge.paid += apply;
        remaining -= apply;
      });

      var payments = (Array.isArray(record.payments) ? record.payments : []).slice();
      payments.push({
        id: "pay-" + Date.now(),
        label: "Payment",
        date: date,
        ref: ref,
        method: method,
        amount: amount,
        status: "Verified"
      });

      var total = charges.reduce(function (sum, charge) {
        return sum + charge.amount;
      }, 0);
      var paidTotal = charges.reduce(function (sum, charge) {
        return sum + charge.paid;
      }, 0);
      var openDates = charges
        .filter(function (charge) {
          return charge.amount - charge.paid > 0;
        })
        .map(function (charge) {
          return charge.dueDate || "";
        })
        .filter(Boolean)
        .sort();

      var nextRecord = Object.assign({}, record, {
        council: council,
        studentId: studentId,
        charges: charges,
        payments: payments,
        updated: new Date().toLocaleDateString("en-PH", {
          year: "numeric",
          month: "long",
          day: "numeric"
        }),
        nextDue:
          total - paidTotal > 0
            ? openDates[0] || "See charges"
            : "Fully paid for this semester"
      });

      return patchDocument(path, nextRecord).then(function () {
        return nextRecord;
      });
    });
  };

  function paymentDocName(council, studentId) {
    return (
      "projects/" +
      PROJECT_ID +
      "/databases/(default)/documents/" +
      PAYMENTS_COLLECTION +
      "/" +
      encodeURIComponent(String(council) + "::" + String(studentId))
    );
  }

  function normalizeOr(value) {
    var text = String(value == null ? "" : value)
      .trim()
      .replace(/^#/, "")
      .toUpperCase();

    return /^\d+$/.test(text) ? String(parseInt(text, 10)) : text;
  }

  /*
   * One Firestore document per council + semester + year + term + payment type
   * + OR number. Creating it with an exists:false precondition makes the
   * number unique even when two officers record payments at the same time.
   */
  function orDocName(council, type, ref) {
    var key = [
      council,
      type.semester || "",
      type.academicYear || "",
      type.term || "",
      type.id || type.name || type.label || "",
      normalizeOr(ref)
    ]
      .map(function (part) {
        return encodeURIComponent(String(part || "").trim());
      })
      .join("::");

    return (
      "projects/" +
      PROJECT_ID +
      "/databases/(default)/documents/orNumbers/" +
      key
    );
  }

  client.normalizeOr = normalizeOr;

  client.applyPaymentType = function (options) {
    var council = String(options.council || "").toUpperCase();
    var name = String(options.name || "").trim();
    var amount = Number(options.amount || 0);
    var students = Array.isArray(options.students) ? options.students : [];

    if (!council || !name || !(amount > 0) || !students.length) {
      return Promise.reject(
        makeError("Missing payment type, amount, or students.", "invalid-argument")
      );
    }

    return client.loadPayments(council).then(function (records) {
      var byStudent = {};
      records.forEach(function (record) {
        byStudent[String(record.studentId || "").toUpperCase()] = record;
      });

      var seen = {};
      var writes = [];
      var now = new Date().toISOString();

      students.forEach(function (student, index) {
        var studentId = String(student.studentId || "").trim().toUpperCase();
        if (!studentId || seen[studentId]) return;
        seen[studentId] = true;

        var record =
          byStudent[studentId] ||
          {
            council: council,
            studentId: studentId,
            name: "",
            charges: [],
            payments: []
          };

        var charges = (Array.isArray(record.charges) ? record.charges : []).slice();
        charges.push({
          id: "charge-" + Date.now() + "-" + index,
          label: name,
          category: "Miscellaneous",
          scope: "Organization",
          unit: council,
          typeLabel: name,
          semester: "",
          academicYear: "",
          term: "",
          amount: amount,
          paid: 0,
          dueDate: "",
          locked: false
        });

        var fullName = [student.firstName, student.middleName, student.lastName]
          .filter(Boolean)
          .join(" ")
          .trim();

        var nextRecord = Object.assign({}, record, {
          council: council,
          studentId: studentId,
          name: record.name || fullName || studentId,
          statement: record.statement || "",
          updated: now.slice(0, 10),
          nextDue: "See charges",
          charges: charges,
          payments: Array.isArray(record.payments) ? record.payments : []
        });

        writes.push({
          update: {
            name: paymentDocName(council, studentId),
            fields: encodeFields(nextRecord)
          }
        });
      });

      return inChunks(writes, BATCH_SIZE).reduce(function (chain, chunk) {
        return chain.then(function () {
          return commit(chunk);
        });
      }, Promise.resolve()).then(function () {
        return { students: Object.keys(seen).length };
      });
    });
  };

  client.recordTypedPayment = function (options) {
    var council = String(options.council || "").toUpperCase();
    var studentId = String(options.studentId || "").trim().toUpperCase();
    var type = options.type || {};
    var amount = Number(options.amount || 0);
    var date = String(options.date || "");
    var ref = String(options.ref || "").trim();
    var method = String(options.method || "").trim();
    var officer = options.officer || {};
    var typeName = String(type.name || type.label || "Payment").trim();
    var typeLabel = String(type.label || typeName).trim();
    var chargeAmount = Number(type.amount || 0) || amount;
    var docId = council + "::" + studentId;
    var path = PAYMENTS_COLLECTION + "/" + encodeURIComponent(docId);

    if (!council || !studentId || !typeName || !(amount > 0)) {
      return Promise.reject(
        makeError("Missing student, payment type, or amount.", "invalid-argument")
      );
    }

    if (type.locked) {
      return Promise.reject(
        makeError("That payment type is hidden.", "locked-type")
      );
    }

    return getDocumentOrNull(path).then(function (document) {
      var record = document ? decodeFields(document.fields || {}) : {
        council: council,
        studentId: studentId,
        name: "",
        charges: [],
        payments: []
      };

      var charges = (Array.isArray(record.charges) ? record.charges : []).map(
        function (charge) {
          return Object.assign({}, charge, {
            amount: Number(charge.amount || 0),
            paid: Number(charge.paid || 0)
          });
        }
      );

      var typeTerm = String(type.term || "").trim().toUpperCase();

      var existing = charges.filter(function (charge) {
        var label = String(charge.typeLabel || charge.label || "").toLowerCase();
        var name = String(charge.label || "").toLowerCase();
        var chargeTerm = String(charge.term || "").trim().toUpperCase();
        var sameTerm = !typeTerm || !chargeTerm || chargeTerm === typeTerm;

        return (
          sameTerm &&
          !charge.locked &&
          charge.paid < charge.amount &&
          (label === typeLabel.toLowerCase() ||
            label === typeName.toLowerCase() ||
            name === typeName.toLowerCase())
        );
      })[0];

      var available = existing
        ? Math.max(existing.amount - existing.paid, 0)
        : chargeAmount;

      if (!(available > 0)) {
        return Promise.reject(
          makeError("This payment is already settled.", "overpaid")
        );
      }

      var appliedAmount = Math.min(amount, available);

      if (existing) {
        existing.paid = existing.paid + appliedAmount;
        existing.assessedBy = officer.name || existing.assessedBy || "";
        existing.assessedById = officer.studentId || existing.assessedById || "";
      } else {
        charges.push({
          id: "charge-" + Date.now(),
          typeId: type.id || "",
          label: typeName,
          category: type.category || "Miscellaneous",
          scope: type.scope || "Organization",
          unit: type.council || council,
          typeLabel: typeLabel,
          semester: type.semester || "",
          academicYear: type.academicYear || "",
          term: type.term || "",
          amount: chargeAmount,
          paid: appliedAmount,
          dueDate: "",
          locked: false,
          assessedBy: officer.name || "",
          assessedById: officer.studentId || ""
        });
      }

      var payments = (Array.isArray(record.payments) ? record.payments : []).slice();
      var chargeTotal = existing ? existing.amount : chargeAmount;
      var paidAfter = existing ? existing.paid : appliedAmount;
      var balanceAfter = Math.max(chargeTotal - paidAfter, 0);

      payments.push({
        id: "pay-" + Date.now(),
        typeId: type.id || "",
        label: typeLabel,
        semester: type.semester || "",
        academicYear: type.academicYear || "",
        term: type.term || "",
        date: date,
        ref: ref,
        method: method,
        amount: appliedAmount,
        status: "Verified",
        paymentStatus: balanceAfter > 0 ? "Partial" : "Full",
        balanceAfter: balanceAfter,
        recordedBy: officer.name || "",
        recordedByPosition: officer.position || "",
        recordedById: officer.studentId || "",
        recordedAt: new Date().toISOString()
      });

      var total = charges.reduce(function (sum, charge) {
        return sum + charge.amount;
      }, 0);
      var paidTotal = charges.reduce(function (sum, charge) {
        return sum + charge.paid;
      }, 0);

      var nextRecord = Object.assign({}, record, {
        council: council,
        studentId: studentId,
        charges: charges,
        payments: payments,
        updated: new Date().toLocaleDateString("en-PH", {
          year: "numeric",
          month: "long",
          day: "numeric"
        }),
        nextDue:
          total - paidTotal > 0
            ? "See charges"
            : "Fully paid for this semester"
      });

      var writes = [
        {
          update: {
            name: paymentDocName(council, studentId),
            fields: encodeFields(nextRecord)
          }
        },
        {
          update: {
            name: orDocName(council, type, ref),
            fields: encodeFields({
              council: council,
              studentId: studentId,
              typeId: type.id || "",
              typeLabel: typeLabel,
              semester: type.semester || "",
              academicYear: type.academicYear || "",
              term: type.term || "",
              ref: ref,
              normalizedRef: normalizeOr(ref),
              amount: appliedAmount,
              date: date,
              recordedBy: officer.name || "",
              recordedById: officer.studentId || "",
              createdAt: new Date().toISOString()
            })
          },
          currentDocument: { exists: false }
        }
      ];

      return commit(writes)
        .then(function () {
          return nextRecord;
        })
        .catch(function (error) {
          if (
            error &&
            (error.code === "already-exists" ||
              /ALREADY_EXISTS|FAILED_PRECONDITION|precondition|already exists/i.test(
                String(error.message || "")
              ))
          ) {
            throw makeError(
              "That OR number is already used for " +
                typeName +
                ". Use a different OR number.",
              "or-duplicate"
            );
          }
          throw error;
        });
    });
  };

  client.setChargeLock = function (options) {
    var council = String(options.council || "").toUpperCase();
    var studentId = String(options.studentId || "").trim().toUpperCase();
    var locked = Boolean(options.locked);
    var path = PAYMENTS_COLLECTION + "/" + encodeURIComponent(council + "::" + studentId);

    return getDocumentOrNull(path).then(function (document) {
      if (!document) throw makeError("No payment record found.", "not-found");

      var record = decodeFields(document.fields || {});
      var charges = (Array.isArray(record.charges) ? record.charges : []).map(
        function (charge) {
          return Object.assign({}, charge);
        }
      );

      var target = null;
      if (options.chargeId) {
        target = charges.filter(function (charge) {
          return charge.id === options.chargeId;
        })[0];
      }
      if (!target && typeof options.index === "number") {
        target = charges[options.index];
      }
      if (!target) throw makeError("Charge not found.", "not-found");

      target.locked = locked;
      record.charges = charges;

      return patchDocument(path, record).then(function () {
        return record;
      });
    });
  };

  function encodeValue(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number") {
      return Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    }
    if (Array.isArray(value)) {
      return { arrayValue: { values: value.map(encodeValue) } };
    }
    if (typeof value === "object") {
      return { mapValue: { fields: encodeFields(value) } };
    }
    return { nullValue: null };
  }

  function encodeFields(object) {
    var fields = {};
    Object.keys(object || {}).forEach(function (key) {
      fields[key] = encodeValue(object[key]);
    });
    return fields;
  }

  function patchDocument(path, data) {
    return authorizedFetch(
      withUpdateMask(BASE_URL + "/" + path + KEY_PARAM, data),
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ fields: encodeFields(data) })
      }
    ).then(readJson);
  }

  function getDocumentOrNull(path) {
    return authorizedFetch(BASE_URL + "/" + path + KEY_PARAM, {})
      .then(readJson)
      .catch(function (error) {
        if (error && error.code === "not-found") return null;
        throw error;
      });
  }

  window.TCGCFirebase = client;
})();
