// Inlined into every auth page. The server puts the page name and the already
// sanitized redirect target on <body>; nothing here reads `redirect` from the URL.
const page = document.body.dataset.page;
const redirect = document.body.dataset.redirect || "/";
const form = document.querySelector("form");
const statusBox = document.getElementById("status");
const submitButton = form?.querySelector("button[type=submit]");

const NETWORK_ERROR = "Could not reach the server. Check your connection and try again.";

function pageUrl(name) {
  return `/_auth/${name}?redirect=${encodeURIComponent(redirect)}`;
}

function showStatus(kind, text) {
  statusBox.className = `status ${kind}`;
  statusBox.setAttribute("role", kind === "error" ? "alert" : "status");
  statusBox.querySelector(".status-text").textContent = text;
  statusBox.hidden = false;
}

function setBusy(busy) {
  submitButton.disabled = busy;
  submitButton.setAttribute("aria-busy", String(busy));
}

async function post(path, payload) {
  const response = await fetch(`/_auth/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

function errorText(result) {
  if (result.status === 429) {
    return "Too many attempts. Wait a moment and try again.";
  }
  if (result.data?.code === "EMAIL_NOT_VERIFIED") {
    return "Verify your email address first. We sent you a new link.";
  }
  return result.data?.message || "Something went wrong. Try again.";
}

// Each action returns { go } to navigate, { done } to replace the form with a
// success message, or { error } to keep the form and show what went wrong.
const actions = {
  async login(fields) {
    const result = await post("/sign-in/email", {
      email: fields.email,
      password: fields.password,
    });
    if (!result.ok) {
      return { error: errorText(result) };
    }
    const mustChange = result.data?.user?.mustChangePassword === true;
    return { go: mustChange ? pageUrl("change-password") : redirect };
  },

  async signup(fields) {
    const result = await post("/sign-up/email", {
      name: fields.name,
      email: fields.email,
      password: fields.password,
      callbackURL: redirect,
    });
    if (!result.ok) {
      return { error: errorText(result) };
    }
    // No session token means that the rest happens by email. The server does not say whether the
    // address is new or already has an account.
    if (!result.data?.token) {
      return { done: "Check your inbox. The email we sent you says how to continue." };
    }
    return { go: redirect };
  },

  async "forgot-password"(fields) {
    const result = await post("/request-password-reset", {
      email: fields.email,
      redirectTo: pageUrl("reset-password"),
    });
    if (!result.ok) {
      return { error: errorText(result) };
    }
    return { done: "If that address has an account, a reset link is on its way." };
  },

  async "reset-password"(fields) {
    const token = new URLSearchParams(location.search).get("token");
    const result = await post("/reset-password", { newPassword: fields.newPassword, token });
    if (!result.ok) {
      return { error: errorText(result) };
    }
    return { done: "Your password was changed. You can sign in now." };
  },

  async "change-password"(fields) {
    const result = await post("/change-password", {
      currentPassword: fields.currentPassword,
      newPassword: fields.newPassword,
      revokeOtherSessions: true,
    });
    if (result.status === 401) {
      return { error: "Your session has expired. Sign in again." };
    }
    if (!result.ok) {
      return { error: errorText(result) };
    }
    return { go: redirect };
  },
};

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(form));

  // The pages that set a new password ask for it twice: a typo would lock the person out, and
  // an installation without email has no way to recover from it.
  if ("confirmPassword" in fields && fields.confirmPassword !== fields.newPassword) {
    showStatus("error", "The two passwords do not match.");
    return;
  }

  setBusy(true);
  const outcome = await actions[page](fields).catch(() => ({ error: NETWORK_ERROR }));

  if (outcome.go) {
    location.assign(outcome.go);
    return;
  }
  setBusy(false);
  if (outcome.done) {
    form.hidden = true;
    showStatus("success", outcome.done);
    return;
  }
  showStatus("error", outcome.error);
});

for (const button of document.querySelectorAll("button[data-provider]")) {
  button.addEventListener("click", async () => {
    button.disabled = true;
    const result = await post("/sign-in/social", {
      provider: button.dataset.provider,
      callbackURL: redirect,
    }).catch(() => null);

    if (result?.ok && result.data?.url) {
      location.assign(result.data.url);
      return;
    }
    button.disabled = false;
    showStatus("error", result === null ? NETWORK_ERROR : errorText(result));
  });
}
