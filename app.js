(() => {
  "use strict";

  const STORAGE_KEY = "oc_simple_v1";

  /** @type {{ profile: {name:string, email:string}, classrooms: any[], selectedId: string|null }} */
  const state = loadState();

  // ---------- DOM ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const tabs = $$(".tab");
  const panels = $$(".panel");

  const toastEl = $("#toast");

  const formCreate = $("#form-create-classroom");
  const formJoin = $("#form-join-classroom");
  const formCall = $("#form-call");
  const formInvite = $("#form-invite");
  const formProfile = $("#form-profile");

  const classroomListEl = $("#classroom-list");
  const classroomDetailEl = $("#classroom-detail");

  const callFrame = $("#call-frame");
  const callPlaceholder = $("#call-placeholder");

  // Quick actions
  $("#qa-create-classroom").addEventListener("click", () => goTo("classrooms", () => $("#create-name").focus()));
  $("#qa-join-classroom").addEventListener("click", () => goTo("classrooms", () => $("#join-code").focus()));
  $("#qa-start-call").addEventListener("click", () => goTo("call", () => $("#call-room").focus()));

  $("#btn-refresh").addEventListener("click", () => renderAll());
  $("#btn-reset").addEventListener("click", () => {
    if (!confirm("Reset all classrooms and profile data on this device?")) return;
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });

  $("#btn-call-open-tab").addEventListener("click", () => {
    const room = sanitizeRoom($("#call-room").value);
    if (!room) return toast("Enter a room name first.");
    window.open(meetingUrl(room), "_blank", "noopener,noreferrer");
  });

  $("#btn-call-copy").addEventListener("click", async () => {
    const room = sanitizeRoom($("#call-room").value);
    if (!room) return toast("Enter a room name first.");
    await copyText(meetingUrl(room));
    toast("Invite link copied.");
  });

  $("#btn-call-close").addEventListener("click", () => closeCallPreview());

  $("#btn-invite-copy").addEventListener("click", async () => {
    const msg = $("#invite-message").value.trim();
    if (!msg) return toast("Create an invite message first.");
    await copyText(msg);
    toast("Invite message copied.");
  });

  // ---------- Tabs ----------
  tabs.forEach((t) =>
    t.addEventListener("click", () => {
      const id = t.getAttribute("data-tab");
      goTo(id);
    }),
  );

  // Deep-link: #tab=call&room=abc
  applyHashRoute();
  window.addEventListener("hashchange", applyHashRoute);

  // ---------- Forms ----------
  formCreate.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#create-name").value.trim();
    const host = $("#create-host").value.trim();
    if (!name || !host) return;

    const code = generateCode();
    const id = cryptoSafeId();

    const classroom = {
      id,
      code,
      name,
      createdAt: Date.now(),
      createdBy: host,
      participants: uniquePeople([
        {
          name: host,
          email: state.profile.email || "",
          role: "Teacher",
          addedAt: Date.now(),
        },
      ]),
      announcements: [],
      chat: [],
      defaultRoom: defaultRoomName(name, code),
    };

    state.classrooms.unshift(classroom);
    state.selectedId = id;
    saveState(state);

    $("#create-name").value = "";
    $("#create-host").value = "";

    renderAll();
    toast(`Created classroom. Code: ${code}`);
  });

  formJoin.addEventListener("submit", (e) => {
    e.preventDefault();
    const rawCode = $("#join-code").value.trim();
    const code = normalizeCode(rawCode);
    const joinerName = $("#join-name").value.trim();
    if (!code || !joinerName) return;

    const existing = state.classrooms.find((c) => c.code === code);
    if (!existing) {
      toast("Classroom not found on this device. Ask the host to share the classroom code AND create it on your device, or use the Call tab with a room name.");
      return;
    }

    existing.participants = uniquePeople(
      existing.participants.concat({
        name: joinerName,
        email: state.profile.email || "",
        role: "Student",
        addedAt: Date.now(),
      }),
    );
    state.selectedId = existing.id;
    saveState(state);

    $("#join-code").value = "";
    $("#join-name").value = "";

    renderAll();
    toast(`Joined: ${existing.name}`);
  });

  formCall.addEventListener("submit", (e) => {
    e.preventDefault();
    const room = sanitizeRoom($("#call-room").value);
    if (!room) return toast("Enter a valid room name.");
    openCallPreview(room);
    updateHash({ tab: "call", room });
  });

  formInvite.addEventListener("submit", (e) => {
    e.preventDefault();
    const room = sanitizeRoom($("#call-room").value) || sanitizeRoom(getSelectedClassroom()?.defaultRoom || "");
    if (!room) return toast("Enter a room name (Call tab) or select a classroom.");

    const emails = parseEmails($("#invite-emails").value);
    if (emails.invalid.length) {
      toast(`Invalid email(s): ${emails.invalid.slice(0, 2).join(", ")}${emails.invalid.length > 2 ? "…" : ""}`);
      return;
    }

    const classInfo = getSelectedClassroom();
    const title = classInfo ? `${classInfo.name} (${classInfo.code})` : "Online Classroom";
    const link = meetingUrl(room);

    const lines = [
      `You are invited to: ${title}`,
      `Call link: ${link}`,
      "",
      emails.valid.length ? `To: ${emails.valid.join(", ")}` : "To: (add emails above)",
      "",
      "Tip: Open the link, allow camera/mic, and join. Use the same link for everyone.",
    ];

    $("#invite-message").value = lines.join("\n");
    toast("Invite message created.");
  });

  formProfile.addEventListener("submit", (e) => {
    e.preventDefault();
    state.profile.name = $("#profile-name").value.trim();
    state.profile.email = $("#profile-email").value.trim();
    saveState(state);
    toast("Profile saved.");
    renderAll();
  });

  // ---------- Render ----------
  function renderAll() {
    renderClassroomList();
    renderClassroomDetail();
    renderProfile();
    renderCallDefaults();
  }

  function renderProfile() {
    $("#profile-name").value = state.profile.name || "";
    $("#profile-email").value = state.profile.email || "";
  }

  function renderClassroomList() {
    classroomListEl.innerHTML = "";
    const classrooms = state.classrooms;

    if (!classrooms.length) {
      const div = document.createElement("div");
      div.className = "empty";
      div.innerHTML = `<div><h3>No classrooms yet</h3><p class="muted">Create one (or ask your teacher for the code).</p></div>`;
      classroomListEl.appendChild(div);
      return;
    }

    classrooms.forEach((c) => {
      const item = document.createElement("div");
      item.className = "list-item" + (c.id === state.selectedId ? " is-active" : "");
      item.setAttribute("role", "listitem");
      item.innerHTML = `
        <div>
          <div class="list-title">${escapeHtml(c.name)}</div>
          <div class="list-sub">Host: ${escapeHtml(c.createdBy)} • ${c.participants.length} member(s)</div>
        </div>
        <div class="pill">${escapeHtml(c.code)}</div>
      `;
      item.addEventListener("click", () => {
        state.selectedId = c.id;
        saveState(state);
        renderAll();
      });
      classroomListEl.appendChild(item);
    });
  }

  function renderClassroomDetail() {
    const c = getSelectedClassroom();
    if (!c) {
      classroomDetailEl.innerHTML = `
        <div class="empty">
          <div>
            <h3>Select a classroom</h3>
            <p class="muted">Pick a classroom on the left to manage it.</p>
          </div>
        </div>
      `;
      return;
    }

    const room = sanitizeRoom(c.defaultRoom) || defaultRoomName(c.name, c.code);
    c.defaultRoom = room;

    classroomDetailEl.innerHTML = `
      <div class="section">
        <div class="section__title">
          <div>
            <h3>${escapeHtml(c.name)}</h3>
            <p class="muted">Code: <span class="pill">${escapeHtml(c.code)}</span> • Host: ${escapeHtml(c.createdBy)}</p>
          </div>
          <div class="row row-wrap">
            <button class="btn" id="btn-copy-code" type="button">Copy code</button>
            <button class="btn btn-primary" id="btn-start-class-call" type="button">Start class call</button>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section__title">
          <strong>Participants</strong>
          <span class="badge">${c.participants.length} total</span>
        </div>

        <form id="form-add-person" class="stack" autocomplete="off">
          <div class="row row-wrap">
            <input class="input" id="person-name" placeholder="Name" required />
            <input class="input" id="person-email" placeholder="Email (optional)" inputmode="email" />
            <select class="input" id="person-role" aria-label="Role">
              <option>Student</option>
              <option>Teacher</option>
            </select>
            <button class="btn btn-primary" type="submit">Add</button>
          </div>
        </form>

        <div style="height:10px"></div>
        <div class="table-wrap">
          <table class="table" aria-label="Participants table">
            <thead>
              <tr>
                <th style="width:32%">Name</th>
                <th style="width:38%">Email</th>
                <th style="width:15%">Role</th>
                <th style="width:15%">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${c.participants
                .map(
                  (p) => `
                <tr>
                  <td>${escapeHtml(p.name)}</td>
                  <td class="mono">${escapeHtml(p.email || "-")}</td>
                  <td><span class="badge">${escapeHtml(p.role || "Student")}</span></td>
                  <td><button class="btn btn-danger" data-remove="${escapeHtml(p._key)}" type="button">Remove</button></td>
                </tr>
              `,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="section">
        <div class="section__title">
          <strong>Announcements</strong>
          <button class="btn" id="btn-post-ann" type="button">Post</button>
        </div>
        <label class="field">
          <span class="field__label">New announcement</span>
          <textarea class="input" id="ann-text" rows="2" placeholder="e.g., Quiz on Friday."></textarea>
        </label>
        <div id="ann-list" class="stack"></div>
      </div>

      <div class="section">
        <div class="section__title">
          <strong>Class call room</strong>
          <button class="btn" id="btn-copy-room" type="button">Copy room link</button>
        </div>
        <p class="muted">Room name (shareable): <span class="pill mono">${escapeHtml(room)}</span></p>
      </div>
    `;

    // Bind detail actions
    $("#btn-copy-code").addEventListener("click", async () => {
      await copyText(c.code);
      toast("Classroom code copied.");
    });

    $("#btn-start-class-call").addEventListener("click", () => {
      $("#call-room").value = room;
      goTo("call", () => openCallPreview(room));
      updateHash({ tab: "call", room });
    });

    $("#btn-copy-room").addEventListener("click", async () => {
      await copyText(meetingUrl(room));
      toast("Room link copied.");
    });

    $("#form-add-person").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("#person-name").value.trim();
      const email = $("#person-email").value.trim();
      const role = $("#person-role").value;
      if (!name) return;
      if (email && !isValidEmail(email)) return toast("Invalid email format.");

      c.participants = uniquePeople(
        c.participants.concat({
          name,
          email,
          role,
          addedAt: Date.now(),
        }),
      );
      saveState(state);
      renderAll();
      toast("Participant added.");
    });

    $$("#classroom-detail [data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-remove");
        c.participants = c.participants.filter((p) => p._key !== key);
        saveState(state);
        renderAll();
        toast("Removed.");
      });
    });

    $("#btn-post-ann").addEventListener("click", () => {
      const text = $("#ann-text").value.trim();
      if (!text) return toast("Type an announcement first.");
      c.announcements.unshift({ id: cryptoSafeId(), text, at: Date.now() });
      $("#ann-text").value = "";
      saveState(state);
      renderAll();
      toast("Posted.");
    });

    const annList = $("#ann-list");
    if (!c.announcements.length) {
      annList.innerHTML = `<p class="muted">No announcements yet.</p>`;
    } else {
      annList.innerHTML = c.announcements
        .slice(0, 8)
        .map(
          (a) => `
            <div class="notice">
              <div style="display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap">
                <strong>${formatTime(a.at)}</strong>
                <button class="btn btn-danger" data-del-ann="${escapeHtml(a.id)}" type="button">Delete</button>
              </div>
              <div style="margin-top:6px; white-space:pre-wrap">${escapeHtml(a.text)}</div>
            </div>
          `,
        )
        .join("");

      $$("#classroom-detail [data-del-ann]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-del-ann");
          c.announcements = c.announcements.filter((x) => x.id !== id);
          saveState(state);
          renderAll();
          toast("Deleted.");
        });
      });
    }
  }

  function renderCallDefaults() {
    // Prefill room name if a classroom is selected and room input is empty
    const current = $("#call-room").value.trim();
    if (current) return;
    const c = getSelectedClassroom();
    if (!c) return;
    $("#call-room").value = sanitizeRoom(c.defaultRoom || "") || defaultRoomName(c.name, c.code);
  }

  // ---------- Call embed ----------
  function openCallPreview(room) {
    const url = meetingUrl(room);
    callFrame.src = url;
    callFrame.style.display = "block";
    callPlaceholder.style.display = "none";
    toast("Opening call…");
  }

  function closeCallPreview() {
    callFrame.src = "about:blank";
    callFrame.style.display = "none";
    callPlaceholder.style.display = "grid";
    toast("Call preview closed.");
  }

  // ---------- Routing ----------
  function goTo(tabId, cb) {
    tabs.forEach((t) => t.classList.toggle("is-active", t.getAttribute("data-tab") === tabId));
    panels.forEach((p) => p.classList.toggle("is-active", p.id === `panel-${tabId}`));
    if (typeof cb === "function") setTimeout(cb, 0);
  }

  function applyHashRoute() {
    const hash = location.hash.startsWith("#") ? location.hash.slice(1) : "";
    const params = new URLSearchParams(hash.replace(/^\/?/, ""));
    const tab = params.get("tab");
    const room = params.get("room");
    if (tab) goTo(tab);
    if (room) {
      $("#call-room").value = sanitizeRoom(room);
      if (tab === "call") openCallPreview(sanitizeRoom(room));
    }
  }

  function updateHash({ tab, room }) {
    const params = new URLSearchParams();
    if (tab) params.set("tab", tab);
    if (room) params.set("room", room);
    location.hash = params.toString();
  }

  // ---------- Helpers ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeLoadedState(JSON.parse(raw));
    } catch {}
    return normalizeLoadedState({ profile: { name: "", email: "" }, classrooms: [], selectedId: null });
  }

  function normalizeLoadedState(s) {
    const out = {
      profile: {
        name: (s?.profile?.name || "").toString(),
        email: (s?.profile?.email || "").toString(),
      },
      classrooms: Array.isArray(s?.classrooms) ? s.classrooms : [],
      selectedId: s?.selectedId || null,
    };

    out.classrooms = out.classrooms
      .map((c) => ({
        id: (c?.id || cryptoSafeId()).toString(),
        code: normalizeCode(c?.code || generateCode()),
        name: (c?.name || "Classroom").toString(),
        createdAt: Number(c?.createdAt || Date.now()),
        createdBy: (c?.createdBy || "Host").toString(),
        participants: uniquePeople(Array.isArray(c?.participants) ? c.participants : []),
        announcements: Array.isArray(c?.announcements) ? c.announcements : [],
        chat: Array.isArray(c?.chat) ? c.chat : [],
        defaultRoom: sanitizeRoom(c?.defaultRoom || "") || defaultRoomName(c?.name || "class", c?.code || "room"),
      }))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (out.selectedId && !out.classrooms.some((c) => c.id === out.selectedId)) {
      out.selectedId = out.classrooms[0]?.id || null;
    }
    if (!out.selectedId && out.classrooms.length) out.selectedId = out.classrooms[0].id;
    return out;
  }

  function saveState(s) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }

  function getSelectedClassroom() {
    return state.classrooms.find((c) => c.id === state.selectedId) || null;
  }

  function generateCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const part = () => Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
    return `${part()}-${part()}`;
  }

  function normalizeCode(code) {
    return String(code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "")
      .replace(/--+/g, "-")
      .trim();
  }

  function cryptoSafeId() {
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint32Array(4);
      crypto.getRandomValues(a);
      return Array.from(a)
        .map((n) => n.toString(16).padStart(8, "0"))
        .join("");
    }
    return Math.random().toString(16).slice(2) + Date.now().toString(16);
  }

  function defaultRoomName(name, code) {
    const base = `${name}-${code}`.toLowerCase();
    return sanitizeRoom(base);
  }

  function sanitizeRoom(value) {
    const v = String(value || "").trim().toLowerCase();
    if (!v) return "";
    // keep a-z 0-9 and dashes; convert spaces/underscores to dashes
    const cleaned = v
      .replace(/[\s_]+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "");
    return cleaned.slice(0, 64);
  }

  // Using a public Jitsi server for simple "Google Meet-like" room calls.
  // If your network blocks embeds, use "Open in new tab".
  function meetingUrl(room) {
    const safe = sanitizeRoom(room);
    const name = encodeURIComponent(state.profile.name || "Guest");
    return `https://meet.jit.si/${encodeURIComponent(safe)}#userInfo.displayName="${name}"`;
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-show");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove("is-show"), 2600);
  }

  async function copyText(text) {
    const t = String(text || "");
    try {
      await navigator.clipboard.writeText(t);
      return true;
    } catch {
      // fallback
      const ta = document.createElement("textarea");
      ta.value = t;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      return true;
    }
  }

  function parseEmails(raw) {
    const parts = String(raw || "")
      .split(/[,;\n]/g)
      .map((s) => s.trim())
      .filter(Boolean);
    const valid = [];
    const invalid = [];
    for (const p of parts) (isValidEmail(p) ? valid : invalid).push(p);
    return { valid: Array.from(new Set(valid)), invalid: Array.from(new Set(invalid)) };
  }

  function isValidEmail(s) {
    const v = String(s || "").trim();
    // Simple email check for UI purposes.
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  function uniquePeople(arr) {
    const out = [];
    const seen = new Set();
    for (const p of arr || []) {
      const name = String(p?.name || "").trim();
      const email = String(p?.email || "").trim();
      const role = String(p?.role || "Student").trim() || "Student";
      if (!name && !email) continue;
      const keyBase = (email || name).toLowerCase();
      if (seen.has(keyBase)) continue;
      seen.add(keyBase);
      out.push({
        _key: cryptoSafeId(),
        name: name || email,
        email,
        role,
        addedAt: Number(p?.addedAt || Date.now()),
      });
    }
    return out;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatTime(ms) {
    const d = new Date(Number(ms || Date.now()));
    return d.toLocaleString();
  }

  // ---------- Boot ----------
  renderAll();
})();


