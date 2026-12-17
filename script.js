const books = [
  { id: 1, title: "The Quiet Season", author: "Ada Laurent", price: 18.00, category: "Fiction", image: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&w=500&q=85" },
  { id: 2, title: "A Map of Stars", author: "Theo Bell", price: 22.00, category: "Romance", image: "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=500&q=85" },
  { id: 3, title: "The Last Orchard", author: "Mara Voss", price: 16.50, category: "Fiction", image: "https://images.unsplash.com/photo-1516979187457-637abb4f9353?auto=format&fit=crop&w=500&q=85" },
  { id: 4, title: "Under Violet Skies", author: "Elena Wren", price: 20.00, category: "Mystery", image: "https://images.unsplash.com/photo-1511108690759-009324a90311?auto=format&fit=crop&w=500&q=85" },
  { id: 5, title: "Saltwater Letters", author: "Jonas Reed", price: 19.50, category: "Romance", image: "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=500&q=85" },
  { id: 6, title: "The Glass Room", author: "Clara Finch", price: 21.00, category: "Mystery", image: "https://images.unsplash.com/photo-1528208079124-a2387f6c3d0b?auto=format&fit=crop&w=500&q=85" },
  { id: 7, title: "North of Morning", author: "Samira Holt", price: 17.50, category: "Fiction", image: "https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&w=500&q=85" },
  { id: 8, title: "A Winter Between", author: "Louis Gray", price: 24.00, category: "Romance", image: "https://images.unsplash.com/photo-1541963463532-d68292c34b0?auto=format&fit=crop&w=500&q=85" }
];

let cart = [];
let activeCategory = "All";
let chapterCount = 3;
let writingMode = "story";
let activeSection = 1;
const sectionDrafts = new Map();
const sectionTitles = new Map();

function sectionTitle(index) {
  const savedTitle = sectionTitles.get(`${writingMode}:${index}`);
  if (savedTitle) return savedTitle;
  if (writingMode === "script") {
    const names = ["One", "Two", "Three"];
    return `Act ${names[index - 1] || index}`;
  }
  const names = ["One", "Two", "Three"];
  return `Chapter ${names[index - 1] || index}`;
}

function configureWritingMode(mode) {
  saveActiveSection();
  writingMode = mode;
  document.querySelector(".writer-shell").classList.toggle("script-mode", mode === "script");
  document.getElementById("storyToolbar").hidden = mode === "script";
  document.getElementById("screenplayToolbar").hidden = mode !== "script";
  document.getElementById("screenplayTitlePage").hidden = mode !== "script";
  document.getElementById("manuscriptTitle").textContent = mode === "script" ? "Untitled Movie Script" : "Untitled Novel";
  document.querySelector("#addChapter").innerHTML = `<i data-lucide="plus"></i> Add ${mode === "script" ? "act" : "chapter"}`;

  document.querySelectorAll(".chapter").forEach(chapter => {
    const index = Number(chapter.dataset.chapter);
    chapter.querySelector("strong").textContent = sectionTitle(index);
  });

  const activeChapter = document.querySelector(".chapter.active");
  if (activeChapter) {
    activeSection = Number(activeChapter.dataset.chapter);
    document.getElementById("chapterTitleInput").value = sectionTitle(activeSection);
    document.getElementById("writingArea").value = sectionDrafts.get(`${writingMode}:${activeSection}`) || "";
    updateWordCount();
  }
  lucide.createIcons();
}

function saveActiveSection() {
  const area = document.getElementById("writingArea");
  if (area) sectionDrafts.set(`${writingMode}:${activeSection}`, area.value);
}

function getDocumentSections() {
  saveActiveSection();
  return [...document.querySelectorAll(".chapter")].map(chapter => {
    const index = Number(chapter.dataset.chapter);
    const isActive = index === activeSection;
    return {
      title: isActive ? document.getElementById("chapterTitleInput").value || sectionTitle(index) : chapter.querySelector("strong").textContent,
      content: sectionDrafts.get(`${writingMode}:${index}`) || ""
    };
  });
}

function getScreenplayTitlePage() {
  return {
    title: document.getElementById("screenplayTitle").value.trim(),
    author: document.getElementById("screenplayAuthor").value.trim(),
    date: document.getElementById("screenplayDate").value
  };
}

function documentFileName(extension) {
  const title = writingMode === "script"
    ? getScreenplayTitlePage().title || document.getElementById("manuscriptTitle").textContent
    : document.getElementById("manuscriptTitle").textContent;
  const safeTitle = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "dreamora-document";
  return `${safeTitle}.${extension}`;
}

function exportDocument(format) {
  const title = document.getElementById("manuscriptTitle").textContent;
  const sections = getDocumentSections();
  const titlePage = writingMode === "script" ? getScreenplayTitlePage() : null;
  const titlePageText = titlePage
    ? format === "md"
      ? `## Title Page\n\nTitle: ${titlePage.title}\n\nWritten by: ${titlePage.author}\n\nDate: ${titlePage.date}`
      : `TITLE PAGE\n\nTITLE: ${titlePage.title}\n\nWRITTEN BY: ${titlePage.author}\n\nDATE: ${titlePage.date}`
    : "";
  const documentContent = sections.map(section => format === "md"
    ? `## ${section.title}\n\n${section.content}`
    : `${section.title.toUpperCase()}\n\n${section.content}`).join("\n\n");
  const content = format === "md"
    ? `# ${title}\n\n${titlePageText}${titlePageText ? "\n\n" : ""}${documentContent}`
    : `${title}\n\n${titlePageText}${titlePageText ? "\n\n" : ""}${documentContent}`;
  const mimeType = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
  const blob = new Blob(["\uFEFF", content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = documentFileName(format);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${format.toUpperCase()} with English and Khmer text support`);
}

function parseImportedDocument(text) {
  const titlePage = {
    title: text.match(/^(?:TITLE|Title):\s*(.*)$/im)?.[1]?.trim() || "",
    author: text.match(/^(?:WRITTEN BY|Written by):\s*(.*)$/im)?.[1]?.trim() || "",
    date: text.match(/^DATE:\s*(.*)$/im)?.[1]?.trim() || ""
  };
  const markdownPattern = /^##\s+(Act|Chapter)\s+(.+?)\s*$/gim;
  const plainTextPattern = /^(ACT|CHAPTER)\s+([A-Z0-9]+)\s*$/gim;
  const markers = [...text.matchAll(markdownPattern)].map(match => ({
    index: match.index,
    end: match.index + match[0].length,
    title: `${match[1]} ${match[2].trim()}`,
    mode: match[1].toLowerCase() === "act" ? "script" : "story"
  }));
  if (!markers.length) {
    markers.push(...[...text.matchAll(plainTextPattern)].map(match => ({
      index: match.index,
      end: match.index + match[0].length,
      title: `${match[1][0]}${match[1].slice(1).toLowerCase()} ${match[2]}`,
      mode: match[1].toLowerCase() === "act" ? "script" : "story"
    })));
  }

  if (!markers.length) return null;
  const mode = markers[0].mode;
  const sections = markers.map((marker, index) => ({
    title: marker.title,
    content: text.slice(marker.end, markers[index + 1]?.index ?? text.length).replace(/^\r?\n/, "").trimEnd()
  }));
  return { mode, sections, titlePage };
}

function createSectionButton(index, title) {
  const button = document.createElement("button");
  button.className = `chapter${index === activeSection ? " active" : ""}`;
  button.dataset.chapter = index;
  const number = document.createElement("span");
  number.textContent = String(index).padStart(2, "0");
  const label = document.createElement("div");
  const strong = document.createElement("strong");
  strong.textContent = title;
  const status = document.createElement("small");
  status.textContent = "Draft";
  label.append(strong, status);
  button.append(number, label);
  return button;
}

function applyImportedDocument(text) {
  const parsed = parseImportedDocument(text);
  if (!parsed) {
    sectionDrafts.set(`${writingMode}:${activeSection}`, text);
    document.getElementById("writingArea").value = text;
    updateWordCount();
    showToast(`Imported into ${writingMode === "script" ? "the current act" : "the current chapter"}`);
    return;
  }

  sectionDrafts.clear();
  sectionTitles.clear();
  writingMode = parsed.mode;
  chapterCount = parsed.sections.length;
  activeSection = 1;
  const chapterList = document.getElementById("chapterList");
  chapterList.replaceChildren();
  parsed.sections.forEach((section, index) => {
    const number = index + 1;
    sectionTitles.set(`${writingMode}:${number}`, section.title);
    sectionDrafts.set(`${writingMode}:${number}`, section.content);
    chapterList.appendChild(createSectionButton(number, section.title));
  });

  document.querySelector(".writer-shell").classList.toggle("script-mode", writingMode === "script");
  document.getElementById("storyToolbar").hidden = writingMode === "script";
  document.getElementById("screenplayToolbar").hidden = writingMode !== "script";
  document.getElementById("screenplayTitlePage").hidden = writingMode !== "script";
  document.getElementById("manuscriptTitle").textContent = writingMode === "script" ? "Untitled Movie Script" : "Untitled Novel";
  if (writingMode === "script") {
    document.getElementById("screenplayTitle").value = parsed.titlePage.title;
    document.getElementById("screenplayAuthor").value = parsed.titlePage.author;
    document.getElementById("screenplayDate").value = /^\d{4}-\d{2}-\d{2}$/.test(parsed.titlePage.date) ? parsed.titlePage.date : "";
  }
  document.querySelector("#addChapter").innerHTML = `<i data-lucide="plus"></i> Add ${writingMode === "script" ? "act" : "chapter"}`;
  document.getElementById("chapterTitleInput").value = parsed.sections[0].title;
  document.getElementById("writingArea").value = parsed.sections[0].content;
  updateWordCount();
  lucide.createIcons();
  showToast(`Imported ${parsed.sections.length} ${writingMode === "script" ? "acts" : "chapters"}`);
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function printDocument() {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    showToast("Allow pop-ups to print or save your document as PDF");
    return;
  }

  const title = document.getElementById("manuscriptTitle").textContent;
  const sections = getDocumentSections();
  const titlePage = writingMode === "script" ? getScreenplayTitlePage() : null;
  const hasKhmer = sections.some(section => /[\u1780-\u17FF]/.test(section.content))
    || /[\u1780-\u17FF]/.test(`${titlePage?.title || ""}${titlePage?.author || ""}`);
  const documentLanguage = hasKhmer ? "km" : "en";
  const titlePageMarkup = titlePage ? `
    <section class="title-page">
      <div>
        <h1>${escapeHtml(titlePage.title || title)}</h1>
        ${titlePage.author ? `<p>Written by<br>${escapeHtml(titlePage.author)}</p>` : ""}
        ${titlePage.date ? `<p>${escapeHtml(titlePage.date)}</p>` : ""}
      </div>
    </section>
  ` : "";
  const printableSections = sections.map(section => `
    <section>
      <h2>${escapeHtml(section.title)}</h2>
      <pre>${escapeHtml(section.content)}</pre>
    </section>
  `).join("");
  printWindow.onload = () => {
    const fontsReady = printWindow.document.fonts?.ready || Promise.resolve();
    fontsReady.then(() => printWindow.print());
  };
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
    <html lang="${documentLanguage}">
      <head>
        <meta charset="utf-8">
        <title>${escapeHtml(title)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Khmer:wght@400;600;700&display=swap" rel="stylesheet">
        <style>
          body { max-width: 760px; margin: 40px auto; padding: 0 32px; color: #17241f; font: 12pt/1.7 "Noto Sans Khmer", "Khmer OS System", "Leelawadee UI", sans-serif; }
          h1, h2 { font-family: "Noto Sans Khmer", "Khmer OS System", "Leelawadee UI", sans-serif; }
          h1 { margin-bottom: 36px; font-size: 24pt; }
          section { margin: 0 0 32px; break-inside: auto; }
          .title-page { min-height: 9in; display: grid; place-items: center; text-align: center; break-after: page; page-break-after: always; }
          .title-page h1 { font-size: 24pt; }
          .title-page p { margin-top: 40px; }
          h2 { font-size: 16pt; }
          pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
          @media print { body { max-width: none; margin: 0; padding: 0; } }
        </style>
      </head>
      <body>${titlePageMarkup}${titlePage ? "" : `<h1>${escapeHtml(title)}</h1>`}${printableSections}</body>
    </html>`);
  printWindow.document.close();
}

function importDocumentFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== "string") {
      showToast("Could not read that document as text");
      return;
    }
    const imported = reader.result.replace(/^\uFEFF/, "");
    if (!window.confirm("Importing replaces the current section, or replaces all sections when the file contains Act or Chapter headings. Continue?")) return;
    applyImportedDocument(imported);
  };
  reader.onerror = () => showToast("Could not read that document");
  reader.readAsText(file, "UTF-8");
}

function addWritingSection() {
  saveActiveSection();
  chapterCount += 1;
  activeSection = chapterCount;
  const chapter = document.createElement("button");
  chapter.className = "chapter active";
  chapter.dataset.chapter = chapterCount;
  chapter.innerHTML = `<span>${String(chapterCount).padStart(2, "0")}</span><div><strong>${sectionTitle(chapterCount)}</strong><small>Blank</small></div>`;
  document.querySelectorAll(".chapter").forEach(item => item.classList.remove("active"));
  document.getElementById("chapterList").appendChild(chapter);
  document.getElementById("chapterTitleInput").value = sectionTitle(chapterCount);
  document.getElementById("writingArea").value = "";
  updateWordCount();
  document.getElementById("writingArea").focus();
}

function insertScreenplayBlock(type) {
  const area = document.getElementById("writingArea");
  const blocks = {
    scene: { before: "\n\n", text: "INT. LOCATION - DAY", after: "\n" },
    action: { before: "\n\n", text: "[Action description]", after: "\n" },
    character: { before: "\n\n                    ", text: "CHARACTER NAME", after: "\n" },
    parenthetical: { before: "\n                    (", text: "direction", after: ")\n" },
    dialogue: { before: "\n                    ", text: "[Dialogue]", after: "\n" },
    transition: { before: "\n\n                                      ", text: "CUT TO:", after: "\n\n" },
    shot: { before: "\n\n", text: "SHOT: [Describe the shot]", after: "\n" },
    lyrics: { before: "\n\n                    ", text: "[LYRICS: Add song lyrics]", after: "\n" },
    image: { before: "\n\n", text: "[IMAGE: Describe the image or visual]", after: "\n" },
    sequence: { before: "\n\n", text: "SEQUENCE: [Describe the sequence]\n1. [First beat]\n2. [Second beat]\n3. [Third beat]", after: "\n" },
    "dual-dialogue": { before: "\n\n", text: "CHARACTER ONE                     CHARACTER TWO\n[Dialogue line]                       [Dialogue line]", after: "\n" },
    outline: { before: "\n\n", text: "OUTLINE\n- [Story beat]\n- [Story beat]\n- [Story beat]", after: "\n" },
    "end-act": { before: "\n\n                     ", text: "END OF ACT", after: "\n\n" }
  };
  const block = blocks[type];
  if (!block) return;
  const start = area.selectionStart;
  const end = area.selectionEnd;
  const insertion = `${block.before}${block.text}${block.after}`;
  area.setRangeText(insertion, start, end, "end");
  const selectionStart = start + block.before.length;
  area.setSelectionRange(selectionStart, selectionStart + block.text.length);
  area.focus();
  updateWordCount();
}

function getAccounts() {
  try {
    return JSON.parse(localStorage.getItem("dreamoraAccounts") || "[]");
  } catch {
    return [];
  }
}

function getCurrentAccount() {
  try {
    return JSON.parse(localStorage.getItem("dreamoraSession") || "null");
  } catch {
    return null;
  }
}

function openAuth(tab = "signup") {
  const overlay = document.getElementById("authOverlay");
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.querySelector(`[data-auth-tab="${tab}"]`)?.click();
  window.setTimeout(() => document.querySelector(tab === "login" ? "#loginEmail" : "#signupName")?.focus(), 100);
}

function closeAuth() {
  document.getElementById("authOverlay").classList.remove("open");
  document.getElementById("authOverlay").setAttribute("aria-hidden", "true");
}

function switchAuthTab(tab) {
  document.querySelectorAll(".auth-tab").forEach(button => button.classList.toggle("active", button.dataset.authTab === tab));
  document.getElementById("signupForm").hidden = tab !== "signup";
  document.getElementById("loginForm").hidden = tab !== "login";
  document.getElementById("authTitle").textContent = tab === "login" ? "Welcome back" : "Create your account";
  document.getElementById("authSubtitle").textContent = tab === "login"
    ? "Log in to continue writing and reading."
    : "Write stories, discover books, and publish your work.";
  document.getElementById("authMessage").textContent = "";
}

function updateProfile(account) {
  const profile = document.getElementById("profileButton");
  if (!account) {
    profile.textContent = "M";
    profile.setAttribute("aria-label", "Sign in or create an account");
    return;
  }
  profile.textContent = account.name.trim().charAt(0).toUpperCase();
  profile.setAttribute("aria-label", `${account.name} account`);
}

function renderBooks(query = "") {
  const grid = document.getElementById("bookGrid");
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = books.filter(book => {
    const matchesCategory = activeCategory === "All" || book.category === activeCategory;
    const matchesSearch = !normalizedQuery || book.title.toLowerCase().includes(normalizedQuery) || book.author.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesSearch;
  });

  grid.innerHTML = filtered.map(book => `
    <article class="book-card">
      <div class="book-image">
        <img src="${book.image}" alt="${book.title} book cover">
        <button class="add-to-cart" data-id="${book.id}" aria-label="Add ${book.title} to cart"><i data-lucide="plus"></i></button>
      </div>
      <div class="book-meta">
        <h3>${book.title}</h3>
        <p>${book.author}</p>
        <strong>$${book.price.toFixed(2)}</strong>
      </div>
    </article>
  `).join("");

  lucide.createIcons();
}

function showView(viewName) {
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  document.querySelectorAll(".nav-link").forEach(link => link.classList.remove("active"));
  document.getElementById(`${viewName}View`).classList.add("active");
  document.querySelector(`.nav-link[data-view="${viewName}"]`)?.classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function updateCart() {
  document.getElementById("cartCount").textContent = cart.length;
  const items = document.getElementById("cartItems");
  if (!cart.length) {
    items.innerHTML = '<p class="empty-cart">Your cart is empty.</p>';
  } else {
    items.innerHTML = cart.map((book, index) => `
      <article class="cart-item">
        <img src="${book.image}" alt="${book.title}">
        <div><h3>${book.title}</h3><p>${book.author}</p><strong>$${book.price.toFixed(2)}</strong></div>
        <button data-remove="${index}" aria-label="Remove ${book.title}"><i data-lucide="trash-2"></i></button>
      </article>
    `).join("");
  }
  document.getElementById("cartTotal").textContent = `$${cart.reduce((total, book) => total + book.price, 0).toFixed(2)}`;
  lucide.createIcons();
}

function openCart() {
  document.getElementById("cartDrawer").classList.add("open");
  document.getElementById("cartDrawer").setAttribute("aria-hidden", "false");
  document.getElementById("drawerBackdrop").classList.add("open");
}

function closeCart() {
  document.getElementById("cartDrawer").classList.remove("open");
  document.getElementById("cartDrawer").setAttribute("aria-hidden", "true");
  document.getElementById("drawerBackdrop").classList.remove("open");
}

function updateWordCount() {
  const area = document.getElementById("writingArea");
  const text = area.value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  area.lang = /[\u1780-\u17FF]/.test(text) ? "km" : "en";
  document.getElementById("wordCount").textContent = words;
  area.style.height = "auto";
  area.style.height = `${Math.max(480, area.scrollHeight)}px`;
  document.getElementById("saveStatus").innerHTML = '<i data-lucide="check"></i> Saved';
  lucide.createIcons();
}

window.addEventListener("DOMContentLoaded", () => {
  lucide.createIcons();
  renderBooks();
  updateWordCount();

  const currentAccount = getCurrentAccount();
  updateProfile(currentAccount);
  if (!currentAccount) openAuth("signup");

  document.querySelectorAll(".auth-tab").forEach(button => {
    button.addEventListener("click", () => switchAuthTab(button.dataset.authTab));
  });
  document.getElementById("closeAuth").addEventListener("click", closeAuth);
  document.getElementById("profileButton").addEventListener("click", () => {
    const account = getCurrentAccount();
    if (account) {
      showToast(`Signed in as ${account.name}`);
    } else {
      openAuth("signup");
    }
  });

  document.getElementById("signupForm").addEventListener("submit", event => {
    event.preventDefault();
    const name = document.getElementById("signupName").value.trim();
    const email = document.getElementById("signupEmail").value.trim().toLowerCase();
    const password = document.getElementById("signupPassword").value;
    const message = document.getElementById("authMessage");
    const accounts = getAccounts();

    if (accounts.some(account => account.email === email)) {
      message.textContent = "An account with this email already exists. Please log in.";
      return;
    }

    const account = { name, email, password };
    accounts.push(account);
    localStorage.setItem("dreamoraAccounts", JSON.stringify(accounts));
    localStorage.setItem("dreamoraSession", JSON.stringify({ name, email }));
    updateProfile({ name, email });
    closeAuth();
    showToast(`Welcome to Dreamora, ${name}`);
  });

  document.getElementById("loginForm").addEventListener("submit", event => {
    event.preventDefault();
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;
    const message = document.getElementById("authMessage");
    const account = getAccounts().find(item => item.email === email && item.password === password);

    if (!account) {
      message.textContent = "Email or password is incorrect.";
      return;
    }

    localStorage.setItem("dreamoraSession", JSON.stringify({ name: account.name, email: account.email }));
    updateProfile(account);
    closeAuth();
    showToast(`Welcome back, ${account.name}`);
  });

  document.querySelectorAll(".nav-link[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));
  document.querySelector('[data-action="story"]').addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });
  document.querySelector('[data-action="script"]').addEventListener("click", () => {
    configureWritingMode("script");
    showView("writer");
  });
  document.querySelector('[data-view="store"]').addEventListener("click", () => showView("store"));
  document.querySelector('[data-view="library"]').addEventListener("click", () => showView("library"));
  document.getElementById("publishNovelButton").addEventListener("click", () => {
    showToast("Your novel is ready for publishing review");
  });
  document.getElementById("backToStore").addEventListener("click", () => showView("store"));
  document.getElementById("newStoryButton").addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });
  document.getElementById("libraryWriteButton").addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });

  document.getElementById("searchButton").addEventListener("click", () => {
    document.getElementById("searchPanel").classList.toggle("open");
    document.getElementById("searchInput").focus();
  });
  document.getElementById("closeSearch").addEventListener("click", () => {
    document.getElementById("searchPanel").classList.remove("open");
    document.getElementById("searchInput").value = "";
    renderBooks();
  });
  document.getElementById("searchInput").addEventListener("input", event => renderBooks(event.target.value));

  document.querySelectorAll(".category-tab").forEach(tab => tab.addEventListener("click", () => {
    document.querySelectorAll(".category-tab").forEach(item => item.classList.remove("active"));
    tab.classList.add("active");
    activeCategory = tab.dataset.category;
    renderBooks(document.getElementById("searchInput").value);
  }));

  document.getElementById("bookGrid").addEventListener("click", event => {
    const button = event.target.closest(".add-to-cart");
    if (!button) return;
    const book = books.find(item => item.id === Number(button.dataset.id));
    cart.push(book);
    updateCart();
    showToast(`${book.title} added to cart`);
  });

  document.getElementById("cartButton").addEventListener("click", openCart);
  document.getElementById("closeCart").addEventListener("click", closeCart);
  document.getElementById("drawerBackdrop").addEventListener("click", closeCart);
  document.getElementById("cartItems").addEventListener("click", event => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    cart.splice(Number(button.dataset.remove), 1);
    updateCart();
  });
  document.getElementById("checkoutButton").addEventListener("click", () => {
    if (!cart.length) return showToast("Your cart is empty");
    showToast("Checkout is ready for your payment provider");
  });

  document.getElementById("exploreButton").addEventListener("click", () => {
    document.querySelector(".catalog-section").scrollIntoView({ behavior: "smooth" });
  });
  document.getElementById("continueReading").addEventListener("click", () => showToast("Opening The Silent Map"));

  document.getElementById("writingArea").addEventListener("input", updateWordCount);
  document.getElementById("importDocumentButton").addEventListener("click", () => {
    document.getElementById("importDocumentInput").click();
  });
  document.getElementById("importDocumentInput").addEventListener("change", event => {
    const [file] = event.target.files;
    if (file) importDocumentFile(file);
    event.target.value = "";
  });
  document.getElementById("exportTextButton").addEventListener("click", () => exportDocument("txt"));
  document.getElementById("exportMarkdownButton").addEventListener("click", () => exportDocument("md"));
  document.getElementById("printDocumentButton").addEventListener("click", printDocument);
  document.getElementById("chapterTitleInput").addEventListener("input", event => {
    const activeChapter = document.querySelector(".chapter.active");
    if (activeChapter) activeChapter.querySelector("strong").textContent = event.target.value || sectionTitle(activeSection);
  });

  document.querySelectorAll("[data-screenplay]").forEach(button => {
    button.addEventListener("click", () => insertScreenplayBlock(button.dataset.screenplay));
  });
  document.getElementById("newActButton").addEventListener("click", addWritingSection);

  document.getElementById("boldButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("**bold text**", area.selectionStart, area.selectionEnd, "select");
    area.focus();
  });
  document.getElementById("italicButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("*italic text*", area.selectionStart, area.selectionEnd, "select");
    area.focus();
  });
  document.getElementById("headingButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("\n## Heading\n", area.selectionStart, area.selectionEnd, "end");
    area.focus();
  });
  document.getElementById("quoteButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("\n> Quote\n", area.selectionStart, area.selectionEnd, "end");
    area.focus();
  });

  document.getElementById("addChapter").addEventListener("click", () => {
    addWritingSection();
  });

  document.getElementById("chapterList").addEventListener("click", event => {
    const chapter = event.target.closest(".chapter");
    if (!chapter) return;
    saveActiveSection();
    document.querySelectorAll(".chapter").forEach(item => item.classList.remove("active"));
    chapter.classList.add("active");
    activeSection = Number(chapter.dataset.chapter);
    document.getElementById("chapterTitleInput").value = chapter.querySelector("strong").textContent;
    document.getElementById("writingArea").value = sectionDrafts.get(`${writingMode}:${activeSection}`) || "";
    updateWordCount();
  });

  let saveTimer;
  document.querySelector(".writer-shell").addEventListener("input", () => {
    const status = document.getElementById("saveStatus");
    status.textContent = "Saving...";
    saveActiveSection();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(updateWordCount, 700);
  });

  updateWordCount();
  updateCart();
});
