const soonButton = document.querySelector("[data-soon]");
const toast = document.querySelector(".toast");
let toastTimer;

const revealItems = document.querySelectorAll(
  ".signal-strip > div, .section-heading, .plan-card, .account-shell, .dashboard-shell, .site-footer",
);

revealItems.forEach((item, index) => {
  item.classList.add("reveal");
  item.style.setProperty("--reveal-delay", `${Math.min(index * 90, 360)}ms`);
});

if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return;
        }

        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    },
    {
      rootMargin: "0px 0px -10% 0px",
      threshold: 0.16,
    },
  );

  revealItems.forEach((item) => revealObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

soonButton?.addEventListener("click", () => {
  toast?.classList.add("is-visible");
  toast?.setAttribute("aria-hidden", "false");

  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast?.classList.remove("is-visible");
    toast?.setAttribute("aria-hidden", "true");
  }, 2400);
});

const authModal = document.querySelector("[data-auth-modal]");
const authMessage = document.querySelector("[data-auth-message]");
const accountGuest = document.querySelector("[data-account-guest]");
const accountDashboard = document.querySelector("[data-account-dashboard]");
const discordInput = document.querySelector("#discord-name");

function showToast(message) {
  if (!toast) {
    return;
  }

  toast.textContent = message;
  toast.classList.add("is-visible");
  toast.setAttribute("aria-hidden", "false");

  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
    toast.setAttribute("aria-hidden", "true");
  }, 2600);
}

function setAuthMessage(message, type = "") {
  if (!authMessage) {
    return;
  }

  authMessage.textContent = message;
  authMessage.classList.toggle("is-error", type === "error");
  authMessage.classList.toggle("is-success", type === "success");
}

function openAuthModal() {
  authModal?.classList.add("is-visible");
  authModal?.setAttribute("aria-hidden", "false");
  setAuthMessage("");
}

function closeAuthModal() {
  authModal?.classList.remove("is-visible");
  authModal?.setAttribute("aria-hidden", "true");
}

async function api(path, options = {}) {
  let response;

  try {
    response = await fetch(path, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      credentials: "same-origin",
      ...options,
    });
  } catch (_error) {
    throw new Error("Account server is not reachable. Reload the page and try again.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Request failed.");
  }

  return data;
}

function renderAccount(user) {
  if (!accountGuest || !accountDashboard) {
    return;
  }

  const isSignedIn = Boolean(user);
  accountGuest.hidden = isSignedIn;
  accountDashboard.hidden = !isSignedIn;

  if (!user) {
    return;
  }

  document.querySelector("[data-account-username]").textContent = user.username;
  document.querySelector("[data-account-email]").textContent = user.email;
  document.querySelector("[data-account-plan]").textContent = user.planName || "Free";
  document.querySelector("[data-account-created]").textContent = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString()
    : "-";

  if (discordInput) {
    discordInput.value = user.discordName || "";
  }
}

async function refreshAccount() {
  try {
    const data = await api("/api/account");
    renderAccount(data.user);
  } catch (_error) {
    renderAccount(null);
  }
}

document.querySelectorAll("[data-account-open]").forEach((button) => {
  button.addEventListener("click", () => {
    if (accountDashboard && !accountDashboard.hidden) {
      document.querySelector("#account")?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    openAuthModal();
  });
});

document.querySelector("[data-auth-close]")?.addEventListener("click", closeAuthModal);

authModal?.addEventListener("click", (event) => {
  if (event.target === authModal) {
    closeAuthModal();
  }
});

document.querySelectorAll("[data-auth-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    const mode = button.dataset.authTab;

    document.querySelectorAll("[data-auth-tab]").forEach((tab) => {
      tab.classList.toggle("is-active", tab === button);
    });

    document.querySelectorAll("[data-auth-form]").forEach((form) => {
      form.classList.toggle("is-active", form.dataset.authForm === mode);
    });

    setAuthMessage("");
  });
});

document.querySelectorAll("[data-auth-form]").forEach((form) => {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = form.dataset.authForm;
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    try {
      setAuthMessage("Connecting...", "success");
      const data = await api(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      renderAccount(data.user);
      closeAuthModal();
      form.reset();
      document.querySelector("#account")?.scrollIntoView({ behavior: "smooth" });
      showToast("Account is ready.");
    } catch (error) {
      setAuthMessage(error.message, "error");
    }
  });
});

document.querySelector("[data-logout]")?.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
    renderAccount(null);
    showToast("Logged out.");
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector("[data-discord-form]")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    const data = await api("/api/account", {
      method: "PATCH",
      body: JSON.stringify({
        discordName: discordInput?.value || "",
      }),
    });

    renderAccount(data.user);
    showToast("Discord name saved.");
  } catch (error) {
    showToast(error.message);
  }
});

refreshAccount();
