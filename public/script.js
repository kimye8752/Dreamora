const emailForm = document.getElementById("emailForm");
const codeForm = document.getElementById("codeForm");
const emailInput = document.getElementById("emailInput");
const codeInput = document.getElementById("codeInput");
const emailStep = document.getElementById("emailStep");
const codeStep = document.getElementById("codeStep");
const successStep = document.getElementById("successStep");
const statusMessage = document.getElementById("statusMessage");
const resendButton = document.getElementById("resendButton");
const resendLabel = document.getElementById("resendLabel");
let activeEmail = "";
let resendTimer = null;

function showMessage(message, type = "") {
  statusMessage.textContent = message;
  statusMessage.className = `status-message${type ? ` ${type}` : ""}`;
}

function setLoading(button, loading) {
  button.disabled = loading;
  button.classList.toggle("is-loading", loading);
}

async function postJson(url, payload) {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an invalid response. Please try again.");
  }

  if (!response.ok) {
    const error = new Error(result.error || "The request could not be completed.");
    error.retryAfterSeconds = result.retryAfterSeconds;
    throw error;
  }
  return result;
}

function startResendCountdown(seconds) {
  window.clearInterval(resendTimer);
  let remaining = Math.max(0, Math.ceil(seconds));
  const updateCountdown = () => {
    resendButton.disabled = remaining > 0;
    resendLabel.textContent = remaining > 0 ? `Resend code in ${remaining}s` : "Resend code";
    if (remaining <= 0) {
      window.clearInterval(resendTimer);
      resendTimer = null;
    }
    remaining -= 1;
  };
  updateCountdown();
  if (remaining >= 0) resendTimer = window.setInterval(updateCountdown, 1000);
}

async function sendCode(email, button, isResend = false) {
  setLoading(button, true);
  showMessage(isResend ? "Sending another code…" : "Sending your verification code…");
  try {
    const result = await postJson("/api/send-code", { email });
    activeEmail = email;
    document.getElementById("sentToEmail").textContent = email;
    codeInput.value = "";
    emailStep.hidden = true;
    codeStep.hidden = false;
    document.getElementById("emailStepDot").classList.remove("active");
    document.getElementById("codeStepDot").classList.add("active");
    showMessage(isResend ? "A new code has been sent." : "Code sent. Check your inbox and spam folder.", "success");
    startResendCountdown(result.resendAfterSeconds || 60);
    codeInput.focus();
  } catch (error) {
    const retryAfter = Number(error.retryAfterSeconds);
    if (isResend && retryAfter > 0) startResendCountdown(retryAfter);
    showMessage(error.message, "error");
  } finally {
    setLoading(button, false);
    if (isResend && resendTimer) resendButton.disabled = true;
  }
}

emailForm.addEventListener("submit", event => {
  event.preventDefault();
  const email = emailInput.value.trim().toLowerCase();
  if (!emailInput.validity.valid || !email) {
    showMessage("Enter a valid email address to continue.", "error");
    emailInput.focus();
    return;
  }
  sendCode(email, document.getElementById("sendButton"));
});

codeForm.addEventListener("submit", async event => {
  event.preventDefault();
  const code = codeInput.value.trim();
  if (!/^\d{6}$/.test(code)) {
    showMessage("Enter the 6-digit code from your email.", "error");
    codeInput.focus();
    return;
  }

  const button = document.getElementById("verifyButton");
  setLoading(button, true);
  showMessage("Checking your code…");
  try {
    await postJson("/api/verify-code", { email: activeEmail, code });
    window.clearInterval(resendTimer);
    emailStep.hidden = true;
    codeStep.hidden = true;
    successStep.hidden = false;
    document.getElementById("codeStepDot").classList.add("active");
    document.getElementById("verifiedEmail").textContent = activeEmail;
    showMessage("Verification complete.", "success");
    window.location.replace("/dreamora");
  } catch (error) {
    showMessage(error.message, "error");
    codeInput.select();
  } finally {
    setLoading(button, false);
  }
});

resendButton.addEventListener("click", () => {
  if (activeEmail && !resendButton.disabled) {
    sendCode(activeEmail, resendButton, true);
  }
});

document.getElementById("changeEmailButton").addEventListener("click", () => {
  window.clearInterval(resendTimer);
  emailStep.hidden = false;
  codeStep.hidden = true;
  document.getElementById("emailStepDot").classList.add("active");
  document.getElementById("codeStepDot").classList.remove("active");
  showMessage("");
  emailInput.focus();
});

document.getElementById("restartButton").addEventListener("click", () => {
  activeEmail = "";
  emailInput.value = "";
  codeInput.value = "";
  successStep.hidden = true;
  emailStep.hidden = false;
  document.getElementById("emailStepDot").classList.add("active");
  document.getElementById("codeStepDot").classList.remove("active");
  showMessage("");
  emailInput.focus();
});

codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
});
