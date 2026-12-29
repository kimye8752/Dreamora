require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const nodemailer = require("nodemailer");

const app = express();
const port = Number(process.env.PORT || "3000");
const gmailUser = (process.env.GMAIL_USER || "").trim();
const gmailAppPassword = (process.env.GMAIL_APP_PASS || "").replace(/\s/g, "");
const smtpHost = "smtp.gmail.com";
const smtpPort = 587;
const smtpSecure = false;
const smtpFamily = 4;
const codeLifetimeMs = 5 * 60 * 1000;
const resendCooldownMs = 60 * 1000;
const maxVerificationAttempts = 5;
const verificationCodes = new Map();
const resendAvailableAt = new Map();

const mailer = nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: smtpSecure,
  requireTLS: true,
  family: smtpFamily,
  // Local testing only: bypass the self-signed certificate validation error.
  tls: {
    rejectUnauthorized: false
  },
  auth: {
    user: gmailUser,
    pass: gmailAppPassword
  }
});

app.disable("x-powered-by");
app.use(express.json({ limit: "10kb" }));
app.use("/api", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
app.get(/^\/dreamora\/$/, (request, response) => {
  response.redirect(308, "/dreamora");
});
app.get("/dreamora", (request, response) => {
  response.sendFile(path.join(__dirname, "index.html"));
});
app.get("/styles.css", (request, response) => {
  response.sendFile(path.join(__dirname, "styles.css"));
});
app.get("/script.js", (request, response) => {
  response.sendFile(path.join(__dirname, "script.js"));
});
app.get("/verification-style.css", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "style.css"));
});
app.get("/verification-script.js", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "script.js"));
});
app.use(express.static(path.join(__dirname, "public")));

function normalizeEmail(value) {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : "";
}

function sendCodeEmail(email, code) {
  return mailer.sendMail({
    from: {
      name: "Dreamora Verification",
      address: gmailUser
    },
    to: email,
    subject: "Your Dreamora verification code",
    text: `Your Dreamora verification code is ${code}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:24px auto;padding:28px;border:1px solid #ead9e2;border-radius:16px;color:#3e2940"><p style="color:#a46383;font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase">Dreamora</p><h1 style="font-size:24px">Verify your email</h1><p>Enter this 6-digit code to finish verifying your email address:</p><p style="font-size:34px;font-weight:bold;letter-spacing:8px;color:#a34673">${code}</p><p style="color:#766b78;font-size:13px">This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>`
  });
}

app.post("/api/send-code", async (request, response) => {
  const email = normalizeEmail(request.body?.email);
  if (!email) {
    response.status(400).json({ error: "Enter a valid email address." });
    return;
  }
  if (!gmailUser || !gmailAppPassword) {
    response.status(503).json({ error: "Email delivery is not configured. Add GMAIL_USER and GMAIL_APP_PASS to your .env file." });
    return;
  }

  const now = Date.now();
  const availableAt = resendAvailableAt.get(email) || 0;
  if (availableAt > now) {
    response.status(429).json({
      error: "Please wait before requesting another code.",
      retryAfterSeconds: Math.ceil((availableAt - now) / 1000)
    });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  try {
    await sendCodeEmail(email, code);
  } catch (error) {
    console.error("Could not send a verification email:", error.code || error.name);
    response.status(502).json({ error: "Could not send the email. Check your Gmail address and App Password, then try again." });
    return;
  }

  const sentAt = Date.now();
  verificationCodes.set(email, {
    code,
    expiresAt: sentAt + codeLifetimeMs,
    attempts: 0
  });
  resendAvailableAt.set(email, sentAt + resendCooldownMs);
  response.status(200).json({
    message: "Verification code sent.",
    expiresInSeconds: codeLifetimeMs / 1000,
    resendAfterSeconds: resendCooldownMs / 1000
  });
});

app.post("/api/verify-code", (request, response) => {
  const email = normalizeEmail(request.body?.email);
  const code = request.body?.code;
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    response.status(400).json({ error: "Enter a valid email address and 6-digit code." });
    return;
  }

  const savedCode = verificationCodes.get(email);
  if (!savedCode) {
    response.status(400).json({ error: "No active code was found. Request a new code and try again." });
    return;
  }
  if (savedCode.expiresAt <= Date.now()) {
    verificationCodes.delete(email);
    response.status(410).json({ error: "That code has expired. Request a new code." });
    return;
  }
  if (savedCode.attempts >= maxVerificationAttempts) {
    verificationCodes.delete(email);
    response.status(429).json({ error: "Too many incorrect attempts. Request a new code." });
    return;
  }
  if (savedCode.code !== code) {
    savedCode.attempts += 1;
    if (savedCode.attempts >= maxVerificationAttempts) {
      verificationCodes.delete(email);
      response.status(429).json({ error: "Too many incorrect attempts. Request a new code." });
      return;
    }
    response.status(400).json({
      error: "That code is incorrect. Check the email and try again.",
      attemptsRemaining: maxVerificationAttempts - savedCode.attempts
    });
    return;
  }

  verificationCodes.delete(email);
  resendAvailableAt.delete(email);
  response.status(200).json({ message: "Your email has been verified." });
});

setInterval(() => {
  const now = Date.now();
  for (const [email, savedCode] of verificationCodes) {
    if (savedCode.expiresAt <= now) verificationCodes.delete(email);
  }
  for (const [email, availableAt] of resendAvailableAt) {
    if (availableAt <= now) resendAvailableAt.delete(email);
  }
}, 60 * 1000).unref();

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error.type === "entity.parse.failed") {
    response.status(400).json({ error: "The request body must be valid JSON." });
    return;
  }
  if (error.type === "entity.too.large") {
    response.status(413).json({ error: "The request body is too large." });
    return;
  }
  console.error("Request failed:", error.code || error.name);
  response.status(500).json({ error: "The server could not process this request." });
});

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid port number between 1 and 65535.");
}

app.listen(port, () => {
  console.log(`Email verification app is running at http://localhost:${port}`);
  if (!gmailUser || !gmailAppPassword) {
    console.warn("Gmail delivery is not configured. Set GMAIL_USER and GMAIL_APP_PASS in .env.");
  }
});
